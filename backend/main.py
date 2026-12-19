from __future__ import annotations

import gc
import hashlib
import hmac
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import uuid
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Callable, Literal

from fastapi import FastAPI, Header, HTTPException, Request, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field


BACKEND_DIR = Path(__file__).resolve().parent
CACHE_DIR = Path(os.environ["CHORD_SHEET_CACHE_DIR"]) if "CHORD_SHEET_CACHE_DIR" in os.environ else BACKEND_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
os.environ.setdefault("NUMBA_CACHE_DIR", str(CACHE_DIR / "numba-cache"))
ANALYSIS_VERSION = 3
MAX_LYRICS_LENGTH = 4000
JOB_TTL_SECONDS = 1800
MAX_STORED_JOBS = 100
DEFAULT_WHISPER_IDLE_SECONDS = 600.0
WINDOWS_BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
BTC_DIR = BACKEND_DIR / "btc-runtime"
ChordModel = Literal["simple", "btc", "none", "audioclear"]
_ORIGINAL_SUBPROCESS_RUN = subprocess.run


class JobCancelled(Exception):
    """Raised internally when a running analysis job has been cancelled."""


app = FastAPI(title="Chord Sheet Analysis API", version="0.1.0")
allowed_origins = ["http://127.0.0.1:5173", "tauri://localhost", "http://tauri.localhost"]
if os.environ.get("CHORD_SHEET_ANDROID_EMULATOR") == "1":
    allowed_origins.append("https://localhost")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*", "X-Chord-Sheet-Token", "X-AudioClear-Api-Key"],
)


@app.middleware("http")
async def verify_api_token(request: Request, call_next: Any) -> Any:
    expected = os.environ.get("CHORD_SHEET_API_TOKEN", "").strip()
    if expected and request.method != "OPTIONS":
        provided = request.headers.get("X-Chord-Sheet-Token", "")
        if not provided or not hmac.compare_digest(provided, expected):
            return JSONResponse(status_code=401, content={"detail": "解析サーバーの認証に失敗しました"})
    return await call_next(request)


class ExtractRequest(BaseModel):
    url: str = Field(min_length=1)
    chordModel: ChordModel = "simple"
    lyrics: str | None = Field(default=None, max_length=MAX_LYRICS_LENGTH)


class UpdateResult(BaseModel):
    success: bool
    output: str


jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.Lock()
job_cancels: dict[str, threading.Event] = {}
job_processes: dict[str, subprocess.Popen[Any]] = {}
job_timestamps: dict[str, float] = {}
_analysis_semaphore = threading.Semaphore(2)
_ytdlp_update_lock = threading.Lock()
_whisper_cache_lock = threading.Lock()
_whisper_model_cache: dict[tuple[str, int], Any] = {}
_whisper_last_used: dict[tuple[str, int], float] = {}
_whisper_unload_timer: threading.Timer | None = None
_active_transcriptions = 0
_priority_lowered = False


def get_whisper_cpu_threads() -> int:
    raw = os.environ.get("CHORD_SHEET_CPU_THREADS", "").strip()
    if raw:
        try:
            parsed = int(raw)
            if parsed > 0:
                return min(16, parsed)
        except ValueError:
            pass
    return max(1, min(4, (os.cpu_count() or 2) // 2))


def get_whisper_idle_seconds() -> float:
    raw = os.environ.get("CHORD_SHEET_WHISPER_IDLE_SECONDS", "").strip()
    if raw:
        try:
            return max(0.0, float(raw))
        except ValueError:
            pass
    return DEFAULT_WHISPER_IDLE_SECONDS


def _lower_process_priority_windows() -> None:
    global _priority_lowered
    if _priority_lowered or sys.platform != "win32":
        return
    _priority_lowered = True
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetCurrentProcess()
        kernel32.SetPriorityClass(handle, WINDOWS_BELOW_NORMAL_PRIORITY_CLASS)
    except Exception:
        pass


def _schedule_whisper_unload() -> None:
    global _whisper_unload_timer
    idle_seconds = get_whisper_idle_seconds()
    if _whisper_unload_timer is not None:
        _whisper_unload_timer.cancel()
        _whisper_unload_timer = None
    if idle_seconds <= 0 or not _whisper_model_cache:
        return
    timer = threading.Timer(idle_seconds, unload_idle_whisper_models)
    timer.daemon = True
    timer.start()
    _whisper_unload_timer = timer


def unload_idle_whisper_models(now: float | None = None) -> int:
    idle_seconds = get_whisper_idle_seconds()
    if idle_seconds <= 0:
        return 0
    current_time = time.monotonic() if now is None else now
    removed = 0
    with _whisper_cache_lock:
        if _active_transcriptions > 0:
            _schedule_whisper_unload()
            return 0
        expired_keys = [
            key for key, last_used in _whisper_last_used.items()
            if current_time - last_used >= idle_seconds
        ]
        for key in expired_keys:
            if _whisper_model_cache.pop(key, None) is not None:
                removed += 1
            _whisper_last_used.pop(key, None)
        if _whisper_model_cache:
            _schedule_whisper_unload()
    if removed:
        gc.collect()
    return removed


def get_cancel_event(job_id: str) -> threading.Event:
    with jobs_lock:
        event = job_cancels.get(job_id)
        if event is None:
            event = threading.Event()
            job_cancels[job_id] = event
        return event


def is_job_cancelled(job_id: str) -> bool:
    with jobs_lock:
        if jobs.get(job_id, {}).get("status") == "cancelled":
            return True
        event = job_cancels.get(job_id)
        return bool(event and event.is_set())


def cleanup_old_jobs(now: float | None = None) -> None:
    current_time = time.monotonic() if now is None else now
    with jobs_lock:
        expired = [
            jid for jid, job in jobs.items()
            if job.get("status") in {"completed", "failed", "cancelled"}
            and current_time - job_timestamps.get(jid, current_time) > JOB_TTL_SECONDS
        ]
        for jid in expired:
            jobs.pop(jid, None)
            job_cancels.pop(jid, None)
            job_processes.pop(jid, None)
            job_timestamps.pop(jid, None)

        if len(jobs) > MAX_STORED_JOBS:
            finished = sorted(
                (
                    (job_timestamps.get(jid, 0.0), jid)
                    for jid, job in jobs.items()
                    if job.get("status") in {"completed", "failed", "cancelled"}
                ),
            )
            excess = len(jobs) - MAX_STORED_JOBS
            for _, jid in finished[:excess]:
                jobs.pop(jid, None)
                job_cancels.pop(jid, None)
                job_processes.pop(jid, None)
                job_timestamps.pop(jid, None)


def detect_ytdlp_js_runtimes() -> dict[str, dict[str, str]]:
    runtimes: dict[str, dict[str, str]] = {}

    deno_candidates = [shutil.which("deno")]
    if sys.platform == "win32":
        userprofile = os.environ.get("USERPROFILE", "")
        if userprofile:
            deno_candidates.append(str(Path(userprofile) / ".deno" / "bin" / "deno.exe"))
    for candidate in deno_candidates:
        if candidate and Path(candidate).is_file():
            runtimes["deno"] = {"path": candidate}
            break

    node_candidates = [shutil.which("node")]
    if sys.platform == "win32":
        program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        program_files_x86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
        local_app_data = os.environ.get("LOCALAPPDATA", "")
        node_candidates.extend([
            str(Path(program_files) / "nodejs" / "node.exe"),
            str(Path(program_files_x86) / "nodejs" / "node.exe"),
        ])
        if local_app_data:
            node_candidates.append(str(Path(local_app_data) / "Programs" / "nodejs" / "node.exe"))
    for candidate in node_candidates:
        if candidate and Path(candidate).is_file():
            runtimes["node"] = {"path": candidate}
            break

    for extra in ("bun", "quickjs"):
        found = shutil.which(extra)
        if found and Path(found).is_file():
            runtimes[extra] = {"path": found}

    return runtimes or {"deno": {}}


def write_json_atomic(path: Path, data: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False)
        os.replace(tmp_path, path)
    except Exception:
        try:
            tmp_path.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def run_cancellable_subprocess(
    job_id: str | None,
    command: list[str],
    *,
    cwd: Path | None = None,
    timeout: float = 600,
    env: dict[str, str] | None = None,
    text: bool = True,
    encoding: str | None = None,
    errors: str | None = None,
) -> subprocess.CompletedProcess[str]:
    if job_id and is_job_cancelled(job_id):
        raise JobCancelled()

    # Preserve compatibility with unit tests that patch subprocess.run directly.
    if subprocess.run is not _ORIGINAL_SUBPROCESS_RUN:
        kwargs: dict[str, Any] = {
            "capture_output": True,
            "timeout": timeout,
            "check": False,
        }
        if cwd is not None:
            kwargs["cwd"] = cwd
        if env is not None:
            kwargs["env"] = env
        if encoding is not None:
            kwargs["encoding"] = encoding
            if errors is not None:
                kwargs["errors"] = errors
        else:
            kwargs["text"] = text
        return subprocess.run(command, **kwargs)

    popen_kwargs: dict[str, Any] = {
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
    }
    if cwd is not None:
        popen_kwargs["cwd"] = cwd
    if env is not None:
        popen_kwargs["env"] = env
    if encoding is not None:
        popen_kwargs["encoding"] = encoding
        if errors is not None:
            popen_kwargs["errors"] = errors
    else:
        popen_kwargs["text"] = text
    if sys.platform == "win32":
        popen_kwargs["creationflags"] = subprocess.CREATE_NO_WINDOW | WINDOWS_BELOW_NORMAL_PRIORITY_CLASS

    proc = subprocess.Popen(command, **popen_kwargs)
    if job_id:
        with jobs_lock:
            job_processes[job_id] = proc
            cancelled_now = jobs.get(job_id, {}).get("status") == "cancelled" or (
                job_id in job_cancels and job_cancels[job_id].is_set()
            )
        if cancelled_now:
            _terminate_process(proc)
            with jobs_lock:
                job_processes.pop(job_id, None)
            raise JobCancelled()

    deadline = time.monotonic() + timeout
    stdout_chunks: list[str] = []
    stderr_chunks: list[str] = []
    try:
        while True:
            if job_id and is_job_cancelled(job_id):
                _terminate_process(proc)
                raise JobCancelled()
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                _terminate_process(proc)
                raise subprocess.TimeoutExpired(command, timeout)
            try:
                out, err = proc.communicate(timeout=min(0.2, remaining))
                stdout_chunks.append(out or "")
                stderr_chunks.append(err or "")
                break
            except subprocess.TimeoutExpired:
                continue
        if job_id and is_job_cancelled(job_id):
            raise JobCancelled()
        return subprocess.CompletedProcess(
            command,
            proc.returncode,
            stdout="".join(stdout_chunks),
            stderr="".join(stderr_chunks),
        )
    finally:
        if job_id:
            with jobs_lock:
                if job_processes.get(job_id) is proc:
                    job_processes.pop(job_id, None)


def _terminate_process(proc: subprocess.Popen[Any]) -> None:
    try:
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait(timeout=2)
    except OSError:
        pass


def find_ffmpeg() -> str:
    from shutil import which

    bundled = os.environ.get("CHORD_SHEET_FFMPEG_DIR")
    if bundled:
        candidate = Path(bundled) / ("ffmpeg.exe" if os.name == "nt" else "ffmpeg")
        if not candidate.is_file():
            raise RuntimeError("同梱されたFFmpegが見つかりません")
        return str(candidate)
    ffmpeg = which("ffmpeg")
    if ffmpeg:
        return ffmpeg
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        winget_packages = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_packages.is_dir():
            for candidate in sorted(winget_packages.glob("Gyan.FFmpeg*/ffmpeg-*/bin/ffmpeg.exe"), reverse=True):
                if candidate.is_file():
                    return str(candidate)
    raise RuntimeError("FFmpegが見つかりません")


def get_video_id(url: str) -> str:
    from urllib.parse import parse_qs, urlparse

    parsed = urlparse(url)
    host = parsed.hostname or ""
    if host.lower() in {"youtu.be", "www.youtu.be"}:
        video_id = parsed.path.strip("/").split("/")[0]
    elif host.lower().replace("www.", "") in {
        "youtube.com",
        "m.youtube.com",
        "music.youtube.com",
    }:
        video_id = parse_qs(parsed.query).get("v", [""])[0]
        if not video_id:
            match = re.match(r"^/(?:embed|shorts|live)/([^/?]+)", parsed.path)
            video_id = match.group(1) if match else ""
    else:
        video_id = ""

    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise HTTPException(status_code=400, detail="有効なYouTube URLではありません")
    return video_id


def cache_key(video_id: str) -> str:
    return hashlib.sha256(video_id.encode("utf-8")).hexdigest()[:24]


def update_job(job_id: str, **values: Any) -> None:
    with jobs_lock:
        job = jobs.setdefault(job_id, {})
        if job.get("status") == "cancelled" and values.get("status") != "cancelled":
            return
        job.update(values)
        job_timestamps[job_id] = time.monotonic()


def tempo_to_bpm(tempo: Any) -> int:
    import numpy as np

    return int(round(float(np.asarray(tempo).item())))


def load_cached_result(result_path: Path) -> dict[str, Any] | None:
    if not result_path.exists():
        return None
    try:
        result = json.loads(result_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None
    if isinstance(result, dict) and result.get("analysisVersion") == ANALYSIS_VERSION:
        if result_path.name == "result-lyrics.json" and isinstance(result.get("chordPro"), str):
            result["chordPro"] = result["chordPro"].removeprefix(
                "{comment: 歌詞は自動推定です。内容を確認してください}\n"
            ).removeprefix("{comment: 歌詞は自動推定です。内容を確認してください}")
        return result
    return None


def _get_whisper_model() -> tuple[tuple[str, int], Any]:
    try:
        from faster_whisper import WhisperModel
        from huggingface_hub.errors import LocalEntryNotFoundError
    except ImportError as exc:
        raise RuntimeError("歌詞解析に必要なfaster-whisperがありません") from exc

    model_name = os.environ.get("CHORD_SHEET_WHISPER_MODEL", "small")
    # CTranslate2 cannot open Windows extended-length paths.
    if sys.platform == "win32" and model_name.startswith("\\\\?\\"):
        if model_name[4:8].lower() == "unc\\":
            model_name = "\\\\" + model_name[8:]
        elif len(model_name) >= 7 and model_name[5:7] == ":\\":
            model_name = model_name[4:]

    cache_id = (model_name, id(WhisperModel))
    with _whisper_cache_lock:
        cached = _whisper_model_cache.get(cache_id)
        if cached is not None:
            _whisper_last_used[cache_id] = time.monotonic()
            return cache_id, cached
        try:
            model = WhisperModel(
                model_name,
                device="cpu",
                compute_type="int8",
                cpu_threads=get_whisper_cpu_threads(),
                local_files_only=True,
            )
        except LocalEntryNotFoundError as exc:
            raise RuntimeError("small音声認識モデルが端末に見つかりません") from exc
        _whisper_model_cache[cache_id] = model
        _whisper_last_used[cache_id] = time.monotonic()
        return cache_id, model


def transcribe_audio(
    wav_path: Path,
    cancel_event: threading.Event | None = None,
    progress_cb: Callable[[float], None] | None = None,
) -> list[dict[str, Any]]:
    global _active_transcriptions
    if cancel_event and cancel_event.is_set():
        raise JobCancelled()
    _lower_process_priority_windows()
    cache_id: tuple[str, int] | None = None
    with _whisper_cache_lock:
        _active_transcriptions += 1
    try:
        cache_id, model = _get_whisper_model()
        if cancel_event and cancel_event.is_set():
            raise JobCancelled()
        segments, _ = model.transcribe(str(wav_path), language="ja", vad_filter=False, word_timestamps=True)
        collected: list[dict[str, Any]] = []
        for segment in segments:
            if cancel_event and cancel_event.is_set():
                raise JobCancelled()
            end_sec = round(float(segment.end), 2)
            collected.append(
                {
                    "text": segment.text.strip(),
                    "start": round(float(segment.start), 2),
                    "end": end_sec,
                    "words": [
                        {"text": word.word, "start": float(word.start), "end": float(word.end)}
                        for word in (segment.words or [])
                    ],
                }
            )
            if progress_cb is not None:
                progress_cb(end_sec)
        return collected
    finally:
        with _whisper_cache_lock:
            _active_transcriptions = max(0, _active_transcriptions - 1)
            if cache_id is not None and cache_id in _whisper_model_cache:
                _whisper_last_used[cache_id] = time.monotonic()
            if _active_transcriptions == 0:
                _schedule_whisper_unload()


def estimate_chords(audio: Any, sample_rate: int, chroma: Any, hop_length: int = 512) -> list[tuple[float, str]]:
    import numpy as np

    templates = []
    for suffix, third in (("", 4), ("m", 3)):
        for root, name in enumerate(NOTES):
            template = np.zeros(12)
            template[[root, (root + third) % 12, (root + 7) % 12]] = 1 / np.sqrt(3)
            templates.append((f"{name}{suffix}", template))

    chords: list[tuple[float, str]] = []
    previous: str | None = None
    for sample_start in range(0, len(audio), sample_rate):
        samples = audio[sample_start:sample_start + sample_rate]
        frame_start = sample_start // hop_length
        frame_end = min(chroma.shape[1], (sample_start + len(samples)) // hop_length)
        if not len(samples) or frame_end <= frame_start or np.sqrt(np.mean(samples ** 2)) < 0.003:
            previous = None
            continue
        vector = np.mean(chroma[:, frame_start:frame_end], axis=1)
        length = np.linalg.norm(vector)
        if not np.isfinite(length) or length == 0:
            previous = None
            continue
        scores = sorted(
            ((float(np.dot(vector / length, template)), name) for name, template in templates),
            reverse=True,
        )
        if scores[0][0] < 0.74 or scores[0][0] - scores[1][0] < 0.08:
            previous = None
            continue
        chord = scores[0][1]
        if chord != previous:
            chords.append((round(sample_start / sample_rate, 2), chord))
        previous = chord
    return chords


def estimate_btc_chords(wav_path: Path, job_id: str | None = None) -> list[tuple[float, str]]:
    executable = BTC_DIR / ("crispasr.exe" if os.name == "nt" else "crispasr")
    model = BTC_DIR / "btc-chords-large-f16.gguf"
    if not executable.is_file() or not model.is_file():
        raise RuntimeError("BTCモデルまたはCrispASRが見つかりません。解析サーバーの設定を確認してください")

    env = os.environ.copy()
    env.pop("CRISPASR_BTC_MAJ_MIN", None)
    try:
        completed = run_cancellable_subprocess(
            job_id,
            [
                str(executable.resolve()), "--chords", "--chords-format", "json",
                "-t", "2", "-m", str(model.resolve()), "-f", wav_path.name,
                "--accept-license", "cc-by-nc-sa-4.0",
            ],
            cwd=wav_path.resolve().parent,
            encoding="utf-8",
            errors="replace",
            timeout=600,
            env=env,
        )
    except JobCancelled:
        raise
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise RuntimeError(f"BTCコード解析を実行できませんでした: {exc}") from exc
    if completed.returncode != 0:
        raise RuntimeError(f"BTCコード解析に失敗しました: {completed.stderr[-1000:]}")
    try:
        result = json.loads(completed.stdout)
        if not isinstance(result, dict) or result.get("vocabulary") != 170:
            raise ValueError("170種類のコード出力ではありません")
        spans = result["chords"]
        if not isinstance(spans, list) or not spans or result.get("n_spans") != len(spans):
            raise ValueError("コード区間の形式が不正です")
        qualities = {
            "maj": "", "min": "m", "dim": "dim", "aug": "aug",
            "min6": "m6", "maj6": "6", "min7": "m7", "minmaj7": "mMaj7",
            "maj7": "maj7", "7": "7", "dim7": "dim7", "hdim7": "m7-5",
            "sus2": "sus2", "sus4": "sus4",
        }
        chords = []
        last_end = 0.0
        for span in spans:
            start = float(span["start_ms"])
            end = float(span["end_ms"])
            label = span["chord"]
            if not math.isfinite(start) or not math.isfinite(end) or start < 0 or start < last_end - 0.1 or end <= start:
                raise ValueError("コード区間の時刻が不正です")
            last_end = end
            if label == "X":
                chord = "?"
            elif label == "N":
                chord = "N.C."
            else:
                match = re.fullmatch(r"([A-G]#?)(?::([a-z0-9]+))?", label)
                if not match or (match.group(2) is not None and match.group(2) not in qualities):
                    raise ValueError(f"未対応のコード表記です: {label}")
                chord = match.group(1) + qualities[match.group(2) or "maj"]
            chords.append((round(start / 1000, 2), chord))
        return chords
    except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
        raise RuntimeError(f"BTCの解析結果が不正です: {exc}") from exc


def _resolve_audioclear_key(header_key: str | None) -> str:
    if isinstance(header_key, str) and header_key.strip():
        return header_key.strip()
    return os.environ.get("AUDIOCLEAR_API_KEY", "").strip()


def _result_filename(chord_model: ChordModel) -> str:
    if chord_model == "none":
        return "result-lyrics.json"
    if chord_model == "btc":
        return "result-btc.json"
    if chord_model == "audioclear":
        return "result-audioclear.json"
    return "result.json"


def _load_reusable_transcript(cache_dir: Path, wav_path: Path) -> dict[str, Any] | None:
    if not wav_path.is_file():
        return None
    for name in ("result-lyrics.json", "result-audioclear.json", "result-btc.json", "result.json"):
        candidate = load_cached_result(cache_dir / name)
        if candidate and isinstance(candidate.get("segments"), list):
            return candidate
    return None


def analyze_music(
    wav_path: Path,
    chord_model: ChordModel = "simple",
    job_id: str | None = None,
    audioclear_api_key: str | None = None,
    idempotency_key: str | None = None,
) -> tuple[int, str, list[tuple[float, str]]]:
    if job_id and is_job_cancelled(job_id):
        raise JobCancelled()

    if chord_model == "audioclear":
        from backend import audioclear

        key = _resolve_audioclear_key(audioclear_api_key)
        try:
            ac_bpm, ac_key, chords = audioclear.run_chord_finder(
                wav_path,
                key,
                cancel_check=(lambda: is_job_cancelled(job_id)) if job_id else None,
                stage_cb=(lambda p, s: update_job(job_id, status="running", progress=p, stage=s)) if job_id else None,
                idempotency_key=idempotency_key,
            )
        except InterruptedError as exc:
            raise JobCancelled() from exc
        if ac_bpm is not None and ac_key is not None:
            return ac_bpm, ac_key, chords
        try:
            import librosa
            import numpy as np

            audio, sample_rate = librosa.load(str(wav_path), sr=22050, mono=True)
            if len(audio) and np.isfinite(audio).all() and np.max(np.abs(audio)) >= 0.003:
                if ac_bpm is None:
                    tempo, _ = librosa.beat.beat_track(y=audio, sr=sample_rate)
                    ac_bpm = tempo_to_bpm(tempo)
                if ac_key is None:
                    chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate, hop_length=512)
                    ac_key = NOTES[int(chroma.mean(axis=1).argmax())]
        except Exception:
            pass
        return ac_bpm or 120, ac_key or "C", chords

    try:
        import librosa
        import numpy as np
    except ImportError as exc:
        raise RuntimeError("コード解析に必要なlibrosaまたはnumpyがありません") from exc
    audio, sample_rate = librosa.load(str(wav_path), sr=22050, mono=True)
    if not len(audio) or not np.isfinite(audio).all() or np.max(np.abs(audio)) < 0.003:
        raise RuntimeError("解析できる音声がありません")
    tempo, _ = librosa.beat.beat_track(y=audio, sr=sample_rate)
    bpm = tempo_to_bpm(tempo)
    chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate, hop_length=512)
    key = NOTES[int(chroma.mean(axis=1).argmax())]
    if chord_model == "none":
        chords = []
    elif chord_model == "btc":
        if job_id and estimate_btc_chords is _ORIGINAL_ESTIMATE_BTC_CHORDS:
            chords = estimate_btc_chords(wav_path, job_id=job_id)
        else:
            chords = estimate_btc_chords(wav_path)
    else:
        chords = estimate_chords(audio, sample_rate, chroma)
    return bpm, key, chords


_ORIGINAL_TRANSCRIBE_AUDIO = transcribe_audio
_ORIGINAL_ESTIMATE_BTC_CHORDS = estimate_btc_chords
_ORIGINAL_ANALYZE_MUSIC = analyze_music


def lyric_offset(segment: dict[str, Any], timestamp: float) -> int:
    text = segment["text"]
    cursor = 0
    for word in segment.get("words", []):
        word_text = word["text"].strip()
        if not word_text:
            continue
        offset = text.find(word_text, cursor)
        if offset < 0:
            continue
        cursor = offset + len(word_text)
        start, end = word["start"], word["end"]
        if timestamp < start:
            return offset
        if start <= timestamp < end:
            return offset + min(len(word_text) - 1, int((timestamp - start) / (end - start) * len(word_text)))
    if cursor:
        return min(cursor, len(text))
    start, end = segment["start"], segment["end"]
    return min(len(text) - 1, max(0, int((timestamp - start) / (end - start) * len(text))))


def build_estimated_chordpro(segments: list[dict[str, Any]], chords: list[tuple[float, str]]) -> str:
    ordered_chords = sorted(chords)
    used_chords: set[int] = set()
    events: list[tuple[float, int, str]] = []
    for segment in segments:
        text = segment["text"]
        if not text:
            continue
        start = segment.get("start")
        if start is None:
            events.append((segment["sort_time"], 1, text))
            continue
        end = segment.get("end", start)
        insertions: list[tuple[int, float, str]] = []
        if end > start:
            active = next(((time_val, chord) for time_val, chord in reversed(ordered_chords) if time_val < start), None)
            if active and not any(time_val == start for time_val, _ in ordered_chords):
                insertions.append((0, active[0], active[1]))
            for index, (time_val, chord) in enumerate(ordered_chords):
                if index not in used_chords and start <= time_val < end:
                    used_chords.add(index)
                    insertions.append((lyric_offset(segment, time_val), time_val, chord))
        line = []
        cursor = 0
        for offset, _time_val, chord in sorted(insertions):
            line.append(text[cursor:offset])
            line.append(f"[{chord}]")
            cursor = offset
        line.append(text[cursor:])
        events.append((start, 1, f'{{time: {start}}}{"".join(line)}'))
    events.extend(
        (start, 0, f"{{time: {start}}}[{chord}] |")
        for index, (start, chord) in enumerate(ordered_chords) if index not in used_chords
    )
    events.sort(key=lambda event: (event[0], event[1]))
    lines = [event[2] for event in events]
    if chords:
        lines.insert(0, "{comment: 歌詞・コードは自動推定です。内容を確認してください}")
    return "\n".join(lines)


def align_image_lyrics(text: str, audio_segments: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    audio_chars: list[str] = []
    audio_times: list[float] = []
    for segment in audio_segments:
        content = segment["text"]
        if not content:
            continue
        start, end = segment["start"], segment["end"]
        positions = [start + (end - start) * index / len(content) for index in range(len(content))]
        cursor = 0
        for word in segment.get("words", []):
            word_text = word["text"].strip()
            offset = content.find(word_text, cursor) if word_text else -1
            if offset < 0:
                continue
            cursor = offset + len(word_text)
            for index in range(len(word_text)):
                positions[offset + index] = word["start"] + (word["end"] - word["start"]) * index / len(word_text)
        for char, timestamp in zip(content, positions):
            for normalized in unicodedata.normalize("NFKC", char).casefold():
                if normalized.isalnum():
                    audio_chars.append(normalized)
                    audio_times.append(timestamp)

    image_chars: list[str] = []
    image_positions: list[tuple[int, int]] = []
    for line_index, line in enumerate(lines):
        for char_index, char in enumerate(line):
            for normalized in unicodedata.normalize("NFKC", char).casefold():
                if normalized.isalnum():
                    image_chars.append(normalized)
                    image_positions.append((line_index, char_index))

    if len(audio_chars) > 6000:
        raise RuntimeError("音声の文字数が多すぎるため画像の歌詞と照合できません")
    matches: list[dict[int, float]] = [{} for _ in lines]
    matcher = SequenceMatcher(None, audio_chars, image_chars, autojunk=False)
    for audio_index, image_index, size in matcher.get_matching_blocks():
        for offset in range(size):
            line_index, char_index = image_positions[image_index + offset]
            matches[line_index].setdefault(char_index, audio_times[audio_index + offset])

    aligned: list[dict[str, Any]] = []
    unmatched = 0
    for line, line_matches in zip(lines, matches):
        count = sum(char.isalnum() for char in unicodedata.normalize("NFKC", line))
        if not count or len(line_matches) < max(1, math.ceil(count * 0.5)):
            aligned.append({"text": line, "start": None})
            unmatched += 1
            continue
        ordered = sorted(line_matches.items())
        first, last = ordered[0][1], ordered[-1][1]
        words = [
            {"text": line[index], "start": timestamp, "end": timestamp + 0.01}
            for index, timestamp in ordered
        ]
        aligned.append({"text": line, "start": round(first, 2), "end": round(max(first + 0.1, last + 0.15), 2), "words": words})

    next_start = math.inf
    for segment in reversed(aligned):
        if segment["start"] is None:
            segment["sort_time"] = next_start
        else:
            next_start = segment["start"]
    return aligned, unmatched


def apply_image_lyrics(result: dict[str, Any], lyrics: str | None) -> dict[str, Any]:
    if lyrics is None:
        return result
    segments, unmatched = align_image_lyrics(lyrics, result["segments"])
    chords = result.get("chords")
    if chords is None:
        chords = sorted({
            (float(match.group(1)), match.group(2))
            for match in re.finditer(r"\{time:\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*\}\s*\[([^\]\r\n]+)\]", result["chordPro"])
        })
    updated = {**result, "chordPro": build_estimated_chordpro(segments, chords)}
    if unmatched:
        updated["warning"] = f"画像の歌詞のうち{unmatched}行は時刻を対応付けられませんでした。譜面を確認してください"
    return updated


def validate_image_lyrics(lyrics: str | None) -> None:
    if lyrics is not None and (not lyrics.strip() or re.search(r"[\[\]{}]", lyrics)):
        raise HTTPException(status_code=400, detail="歌詞を入力し、記号 [ ] { } を取り除いてください")


def analyze_audio(
    job_id: str,
    url: str,
    video_id: str,
    chord_model: ChordModel = "simple",
    lyrics: str | None = None,
    audioclear_api_key: str | None = None,
) -> None:
    cancel_event = get_cancel_event(job_id)
    cache_dir = CACHE_DIR / cache_key(video_id)
    cache_dir.mkdir(parents=True, exist_ok=True)
    result_path = cache_dir / _result_filename(chord_model)

    cached = load_cached_result(result_path)
    if cached:
        try:
            if is_job_cancelled(job_id):
                return
            update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(cached, lyrics))
        except (KeyError, TypeError, ValueError, RuntimeError) as exc:
            update_job(job_id, status="failed", progress=100, error={"code": "ANALYSIS_FAILED", "message": str(exc)})
        return

    with _analysis_semaphore:
        if is_job_cancelled(job_id):
            return
        wav_path = cache_dir / f"{video_id}.wav"

        try:
            reusable = _load_reusable_transcript(cache_dir, wav_path)
            if reusable is not None:
                title = str(reusable.get("title") or video_id)
                artist = str(reusable.get("artist") or "")
                duration = float(reusable.get("duration") or 0)
                segments = reusable["segments"]
                update_job(job_id, status="running", progress=70, stage="キャッシュ済み歌詞を再利用し、コード解析を実行中…")
            else:
                update_job(job_id, status="running", progress=10, stage="YouTube音声をダウンロード中…")
                import yt_dlp

                def _progress_hook(status: dict[str, Any]) -> None:
                    if is_job_cancelled(job_id):
                        raise JobCancelled()
                    if status.get("status") == "downloading":
                        total = status.get("total_bytes") or status.get("total_bytes_estimate") or 0
                        downloaded = status.get("downloaded_bytes") or 0
                        if total > 0:
                            pct = 10 + int(15 * min(1.0, downloaded / total))
                            update_job(job_id, status="running", progress=pct, stage="YouTube音声をダウンロード中…")

                ydl_options = {
                    "format": "bestaudio/best",
                    "outtmpl": str(cache_dir / "%(id)s.%(ext)s"),
                    "quiet": True,
                    "noplaylist": True,
                    "js_runtimes": detect_ytdlp_js_runtimes(),
                    "remote_components": ["ejs:github"],
                    "progress_hooks": [_progress_hook],
                }
                with yt_dlp.YoutubeDL(ydl_options) as ydl:
                    info = ydl.extract_info(url, download=True)

                if is_job_cancelled(job_id):
                    return

                title = str(info.get("title") or video_id)
                artist = str(info.get("channel") or info.get("uploader") or "")
                duration = float(info.get("duration") or 0)

                downloaded_file = cache_dir / f"{video_id}.{info.get('ext', '')}"
                if not downloaded_file.exists():
                    candidates = [
                        path for path in cache_dir.iterdir()
                        if path.is_file() and path.suffix.lower() not in {".wav", ".json", ".tmp"}
                    ]
                    if not candidates:
                        raise RuntimeError("ダウンロード音声の取得に失敗しました")
                    downloaded_file = candidates[0]

                update_job(job_id, status="running", progress=28, stage="音声をWAV形式へ変換中…")
                ffmpeg = find_ffmpeg()
                completed = run_cancellable_subprocess(
                    job_id,
                    [
                        ffmpeg,
                        "-y",
                        "-i", str(downloaded_file),
                        "-vn",
                        "-ac", "1",
                        "-ar", "16000",
                        "-acodec", "pcm_s16le",
                        str(wav_path),
                    ],
                    text=True,
                    timeout=600,
                )
                if completed.returncode != 0:
                    raise RuntimeError(f"16kHz WAV変換に失敗しました: {completed.stderr[-1000:]}")

                update_job(job_id, status="running", progress=35, stage="歌詞を文字起こし中…")
                if is_job_cancelled(job_id):
                    return

                def _on_whisper_progress(end_sec: float) -> None:
                    if duration > 0:
                        pct = 35 + int(34 * min(1.0, end_sec / duration))
                        update_job(job_id, status="running", progress=pct, stage=f"歌詞を文字起こし中… ({int(end_sec)}秒 / {int(duration)}秒)")
                    else:
                        update_job(job_id, status="running", progress=50, stage=f"歌詞を文字起こし中… ({int(end_sec)}秒)")

                segments = (
                    transcribe_audio(wav_path, cancel_event, _on_whisper_progress)
                    if transcribe_audio is _ORIGINAL_TRANSCRIBE_AUDIO
                    else transcribe_audio(wav_path)
                )

                update_job(
                    job_id,
                    status="running",
                    progress=70,
                    stage="AudioClearでコード進行を解析中…" if chord_model == "audioclear" else "BPM・キーを推定中…",
                )
            if is_job_cancelled(job_id):
                return

            if analyze_music is _ORIGINAL_ANALYZE_MUSIC:
                bpm, key, chords = analyze_music(
                    wav_path,
                    chord_model,
                    job_id,
                    audioclear_api_key=audioclear_api_key,
                    idempotency_key=f"yt-{cache_key(video_id)}",
                )
            else:
                bpm, key, chords = analyze_music(wav_path, chord_model)
            if is_job_cancelled(job_id):
                return

            result = {
                "analysisVersion": ANALYSIS_VERSION,
                "chordModel": chord_model,
                "title": title,
                "artist": artist,
                "bpm": bpm,
                "key": key,
                "chordPro": build_estimated_chordpro(segments, chords),
                "duration": duration,
                "segments": segments,
                "chords": chords,
            }
            write_json_atomic(result_path, result)
            if is_job_cancelled(job_id):
                return
            update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(result, lyrics))
        except JobCancelled:
            update_job(job_id, status="cancelled")
        except Exception as exc:
            update_job(
                job_id,
                status="failed",
                progress=100,
                error={
                    "code": "ANALYSIS_FAILED",
                    "message": str(exc),
                },
            )


def analyze_local_file(
    job_id: str,
    source_path: Path,
    cache_id: str,
    chord_model: ChordModel = "simple",
    lyrics: str | None = None,
    original_title: str | None = None,
    audioclear_api_key: str | None = None,
) -> None:
    cancel_event = get_cancel_event(job_id)
    cache_dir = CACHE_DIR / cache_id
    cache_dir.mkdir(parents=True, exist_ok=True)
    wav_path = cache_dir / "audio.wav"
    result_path = cache_dir / _result_filename(chord_model)

    cached = load_cached_result(result_path)
    if cached:
        try:
            if is_job_cancelled(job_id):
                return
            update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(cached, lyrics))
        except (KeyError, TypeError, ValueError, RuntimeError) as exc:
            update_job(job_id, status="failed", progress=100, error={"code": "ANALYSIS_FAILED", "message": str(exc)})
        return

    with _analysis_semaphore:
        if is_job_cancelled(job_id):
            return
        try:
            reusable = _load_reusable_transcript(cache_dir, wav_path)
            duration = 0.0
            if reusable is not None:
                segments = reusable["segments"]
                duration = float(reusable.get("duration") or 0)
                update_job(job_id, status="running", progress=75, stage="キャッシュ済み歌詞を再利用し、コード解析を実行中…")
            else:
                update_job(job_id, status="running", progress=15, stage="音声をWAV形式へ変換中…")
                ffmpeg = find_ffmpeg()
                completed = run_cancellable_subprocess(
                    job_id,
                    [
                        ffmpeg,
                        "-y",
                        "-i", str(source_path),
                        "-vn",
                        "-ac", "1",
                        "-ar", "16000",
                        "-acodec", "pcm_s16le",
                        str(wav_path),
                    ],
                    text=True,
                    timeout=600,
                )
                if completed.returncode != 0:
                    raise RuntimeError(f"音声変換に失敗しました: {completed.stderr[-1000:]}")

                if is_job_cancelled(job_id):
                    return

                try:
                    ffprobe_name = "ffprobe.exe" if os.name == "nt" else "ffprobe"
                    ffprobe = str(Path(find_ffmpeg()).with_name(ffprobe_name))
                    probed = run_cancellable_subprocess(
                        job_id,
                        [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(source_path)],
                        text=True,
                        timeout=30,
                    )
                    if probed.returncode == 0:
                        duration = float(json.loads(probed.stdout)["format"]["duration"])
                except JobCancelled:
                    raise
                except Exception:
                    duration = 0.0

                update_job(job_id, status="running", progress=35, stage="歌詞を文字起こし中…")

                def _on_local_whisper_progress(end_sec: float) -> None:
                    if duration > 0:
                        pct = 35 + int(35 * min(1.0, end_sec / duration))
                        update_job(job_id, status="running", progress=pct, stage=f"歌詞を文字起こし中… ({int(end_sec)}秒 / {int(duration)}秒)")
                    else:
                        update_job(job_id, status="running", progress=55, stage=f"歌詞を文字起こし中… ({int(end_sec)}秒)")

                segments = (
                    transcribe_audio(wav_path, cancel_event, _on_local_whisper_progress)
                    if transcribe_audio is _ORIGINAL_TRANSCRIBE_AUDIO
                    else transcribe_audio(wav_path)
                )

                if is_job_cancelled(job_id):
                    return

                update_job(
                    job_id,
                    status="running",
                    progress=75,
                    stage="AudioClearでコード進行を解析中…" if chord_model == "audioclear" else "BPM・キーを推定中…",
                )
            if analyze_music is _ORIGINAL_ANALYZE_MUSIC:
                bpm, key, chords = analyze_music(
                    wav_path,
                    chord_model,
                    job_id,
                    audioclear_api_key=audioclear_api_key,
                    idempotency_key=f"file-{cache_id}",
                )
            else:
                bpm, key, chords = analyze_music(wav_path, chord_model)
            if is_job_cancelled(job_id):
                return

            title = original_title or source_path.stem
            result = {
                "analysisVersion": ANALYSIS_VERSION,
                "chordModel": chord_model,
                "title": title,
                "artist": "",
                "bpm": bpm,
                "key": key,
                "chordPro": build_estimated_chordpro(segments, chords),
                "duration": duration,
                "segments": segments,
                "chords": chords,
            }
            write_json_atomic(result_path, result)
            if is_job_cancelled(job_id):
                return
            update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(result, lyrics))
        except JobCancelled:
            update_job(job_id, status="cancelled")
        except Exception as exc:
            update_job(
                job_id,
                status="failed",
                progress=100,
                error={"code": "ANALYSIS_FAILED", "message": str(exc)},
            )


def _run_windows_ocr(file: UploadFile) -> dict[str, Any]:
    if sys.platform != "win32":
        raise HTTPException(status_code=501, detail="画像の文字起こしはWindowsの解析サーバーで利用できます")
    if file.content_type not in {"image/png", "image/jpeg", "image/bmp", "image/gif", "image/tiff"}:
        raise HTTPException(status_code=400, detail="PNG、JPEG、BMP、GIF、TIFF画像を選んでください")
    content = file.file.read(10 * 1024 * 1024 + 1)
    if not content:
        raise HTTPException(status_code=400, detail="画像が空です")
    if len(content) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="画像は10MB以下にしてください")
    powershell = Path(os.environ["SystemRoot"]) / "System32" / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    try:
        with tempfile.TemporaryDirectory(prefix="chord-sheet-ocr-") as directory:
            image = Path(directory) / "image"
            image.write_bytes(content)
            completed = subprocess.run(
                [str(powershell), "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass",
                 "-File", str(BACKEND_DIR / "ocr.ps1"), "-ImagePath", str(image)],
                capture_output=True, encoding="utf-8", errors="replace", timeout=60, check=False,
                creationflags=subprocess.CREATE_NO_WINDOW,
            )
        if completed.returncode != 0:
            raise RuntimeError(completed.stderr[-1000:] or "Windows OCRを実行できませんでした")
        result = json.loads(completed.stdout)
        if not isinstance(result, dict) or not isinstance(result.get("text"), str):
            raise ValueError("OCRの出力形式が不正です")
        if not result["text"].strip():
            raise ValueError("画像から文字が見つかりませんでした")
        lines = result.get("lines")
        return {
            "text": result["text"],
            "lines": lines if isinstance(lines, list) else [],
        }
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError, RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"画像の文字起こしに失敗しました: {exc}") from exc


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "analysisVersion": ANALYSIS_VERSION,
        "chordModels": ["simple", "btc", "none", "audioclear"],
        "imageLyrics": True,
        "sheetOcr": True,
        "audioclearConfigured": bool(os.environ.get("AUDIOCLEAR_API_KEY", "").strip()),
        "tokenProtected": bool(os.environ.get("CHORD_SHEET_API_TOKEN", "").strip()),
        "cpuThreads": get_whisper_cpu_threads(),
        "whisperIdleSeconds": get_whisper_idle_seconds(),
    }


@app.get("/api/audioclear/balance")
def audioclear_balance(
    x_audioclear_api_key: str | None = Header(default=None, alias="X-AudioClear-Api-Key"),
) -> dict[str, Any]:
    from backend import audioclear

    api_key = _resolve_audioclear_key(x_audioclear_api_key)
    try:
        return audioclear.fetch_account_balance(api_key)
    except RuntimeError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/ocr")
def recognize_lyrics_image(file: UploadFile = File(...)) -> dict[str, str]:
    result = _run_windows_ocr(file)
    return {"text": result["text"]}


@app.post("/api/ocr-sheet")
def recognize_sheet_image(file: UploadFile = File(...)) -> dict[str, Any]:
    return _run_windows_ocr(file)


@app.post("/api/extract")
def extract(
    request: ExtractRequest,
    x_audioclear_api_key: str | None = Header(default=None, alias="X-AudioClear-Api-Key"),
) -> dict[str, str]:
    validate_image_lyrics(request.lyrics)
    video_id = get_video_id(request.url)
    api_key = _resolve_audioclear_key(x_audioclear_api_key)
    if request.chordModel == "audioclear":
        cached_path = CACHE_DIR / cache_key(video_id) / _result_filename("audioclear")
        if not load_cached_result(cached_path) and not api_key:
            raise HTTPException(
                status_code=400,
                detail="AudioClear APIキーが設定されていません。メニューの「AudioClear設定」からAPIキーを入力してください",
            )
    cleanup_old_jobs()
    job_id = str(uuid.uuid4())
    with jobs_lock:
        jobs[job_id] = {
            "id": job_id,
            "videoId": video_id,
            "status": "queued",
            "progress": 0,
        }
        job_cancels[job_id] = threading.Event()
        job_timestamps[job_id] = time.monotonic()

    thread = threading.Thread(
        target=analyze_audio,
        args=(job_id, request.url, video_id, request.chordModel, request.lyrics, api_key or None),
        daemon=True,
    )
    thread.start()
    return {"jobId": job_id}


@app.post("/api/analyze-file")
async def analyze_file(
    file: UploadFile = File(...),
    chord_model: ChordModel = Form("simple"),
    lyrics: str | None = Form(None, max_length=MAX_LYRICS_LENGTH),
    x_audioclear_api_key: str | None = Header(default=None, alias="X-AudioClear-Api-Key"),
) -> dict[str, str]:
    validate_image_lyrics(lyrics)
    allowed_suffixes = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".mp4", ".mkv"}
    filename = Path(file.filename or "audio")
    suffix = filename.suffix.lower()
    if suffix not in allowed_suffixes:
        raise HTTPException(status_code=400, detail="対応していない音声・動画形式です")

    content = await file.read(100 * 1024 * 1024 + 1)
    if len(content) > 100 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="ファイルサイズは100MB以下にしてください")

    cache_id = hashlib.sha256(content).hexdigest()[:24]
    api_key = _resolve_audioclear_key(x_audioclear_api_key)
    if chord_model == "audioclear":
        cached_path = CACHE_DIR / cache_id / _result_filename("audioclear")
        if not load_cached_result(cached_path) and not api_key:
            raise HTTPException(
                status_code=400,
                detail="AudioClear APIキーが設定されていません。メニューの「AudioClear設定」からAPIキーを入力してください",
            )
    upload_dir = CACHE_DIR / cache_id
    upload_dir.mkdir(parents=True, exist_ok=True)
    source_path = upload_dir / f"source{suffix}"
    source_path.write_bytes(content)

    cleanup_old_jobs()
    job_id = str(uuid.uuid4())
    with jobs_lock:
        jobs[job_id] = {
            "id": job_id,
            "videoId": cache_id,
            "status": "queued",
            "progress": 0,
        }
        job_cancels[job_id] = threading.Event()
        job_timestamps[job_id] = time.monotonic()

    thread = threading.Thread(
        target=analyze_local_file,
        args=(job_id, source_path, cache_id, chord_model, lyrics, filename.stem, api_key or None),
        daemon=True,
    )
    thread.start()
    return {"jobId": job_id}


@app.get("/api/jobs/{job_id}")
def get_job(job_id: str) -> dict[str, Any]:
    with jobs_lock:
        job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail="ジョブが見つかりません")
    return job


@app.delete("/api/jobs/{job_id}")
def cancel_job(job_id: str) -> dict[str, str]:
    proc: subprocess.Popen[Any] | None = None
    with jobs_lock:
        if job_id not in jobs:
            raise HTTPException(status_code=404, detail="ジョブが見つかりません")
        jobs[job_id]["status"] = "cancelled"
        job_timestamps[job_id] = time.monotonic()
        event = job_cancels.setdefault(job_id, threading.Event())
        event.set()
        proc = job_processes.get(job_id)
    if proc is not None:
        _terminate_process(proc)
    return {"status": "cancelled"}


@app.delete("/api/cache")
def clear_cache() -> dict[str, int]:
    removed = 0
    for cache_dir in CACHE_DIR.iterdir():
        if cache_dir.is_dir():
            import shutil

            shutil.rmtree(cache_dir)
            removed += 1
    return {"removed": removed}


@app.post("/api/update-ytdlp", response_model=UpdateResult)
def update_ytdlp() -> UpdateResult:
    if not _ytdlp_update_lock.acquire(blocking=False):
        raise HTTPException(status_code=409, detail="yt-dlpの更新が既に実行中です")
    try:
        command = [sys.executable, "-m", "pip", "install", "--upgrade", "yt-dlp"]
        update_dir = os.environ.get("CHORD_SHEET_PYTHON_UPDATES")
        if update_dir:
            command.extend(["--target", update_dir])
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
        output = (completed.stdout + "\n" + completed.stderr).strip()
        if completed.returncode != 0:
            raise HTTPException(status_code=500, detail=f"yt-dlp更新に失敗しました:\n{output}")
        return UpdateResult(success=True, output=output)
    finally:
        _ytdlp_update_lock.release()
