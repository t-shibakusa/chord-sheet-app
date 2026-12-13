from __future__ import annotations

import hashlib
import json
import math
import os
import re
import subprocess
import sys
import tempfile
import threading
import unicodedata
import uuid
from difflib import SequenceMatcher
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


BACKEND_DIR = Path(__file__).resolve().parent
CACHE_DIR = Path(os.environ["CHORD_SHEET_CACHE_DIR"]) if "CHORD_SHEET_CACHE_DIR" in os.environ else BACKEND_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)
ANALYSIS_VERSION = 3
MAX_LYRICS_LENGTH = 4000
NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
BTC_DIR = BACKEND_DIR / "btc-runtime"
ChordModel = Literal["simple", "btc", "none"]

app = FastAPI(title="Chord Sheet Analysis API", version="0.1.0")
allowed_origins = ["http://127.0.0.1:5173", "tauri://localhost", "http://tauri.localhost"]
if os.environ.get("CHORD_SHEET_ANDROID_EMULATOR") == "1":
    allowed_origins.append("https://localhost")
app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ExtractRequest(BaseModel):
    url: str = Field(min_length=1)
    chordModel: ChordModel = "simple"
    lyrics: str | None = Field(default=None, max_length=MAX_LYRICS_LENGTH)


class UpdateResult(BaseModel):
    success: bool
    output: str


jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.Lock()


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
    candidate = (
        Path(local_app_data)
        / "Microsoft"
        / "WinGet"
        / "Packages"
        / "Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe"
        / "ffmpeg-9.1-full_build"
        / "bin"
        / "ffmpeg.exe"
    )
    if candidate.exists():
        return str(candidate)
    raise RuntimeError("FFmpegが見つかりません")


def get_video_id(url: str) -> str:
    import re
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
        jobs.setdefault(job_id, {})
        jobs[job_id].update(values)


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


def transcribe_audio(wav_path: Path) -> list[dict[str, Any]]:
    try:
        from faster_whisper import WhisperModel
        from huggingface_hub.errors import LocalEntryNotFoundError
    except ImportError as exc:
        raise RuntimeError("歌詞解析に必要なfaster-whisperがありません") from exc
    try:
        model_name = os.environ.get("CHORD_SHEET_WHISPER_MODEL", "small")
        # CTranslate2 cannot open Windows extended-length paths.
        if sys.platform == "win32" and model_name.startswith("\\\\?\\"):
            if model_name[4:8].lower() == "unc\\":
                model_name = "\\\\" + model_name[8:]
            elif len(model_name) >= 7 and model_name[5:7] == ":\\":
                model_name = model_name[4:]
        model = WhisperModel(model_name, device="cpu", compute_type="int8", local_files_only=True)
    except LocalEntryNotFoundError as exc:
        raise RuntimeError("small音声認識モデルが端末に見つかりません") from exc
    segments, _ = model.transcribe(str(wav_path), language="ja", vad_filter=False, word_timestamps=True)
    return [
        {
            "text": segment.text.strip(),
            "start": round(float(segment.start), 2),
            "end": round(float(segment.end), 2),
            "words": [
                {"text": word.word, "start": float(word.start), "end": float(word.end)}
                for word in (segment.words or [])
            ],
        }
        for segment in segments
    ]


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


def estimate_btc_chords(wav_path: Path) -> list[tuple[float, str]]:
    executable = BTC_DIR / ("crispasr.exe" if os.name == "nt" else "crispasr")
    model = BTC_DIR / "btc-chords-large-f16.gguf"
    if not executable.is_file() or not model.is_file():
        raise RuntimeError("BTCモデルまたはCrispASRが見つかりません。解析サーバーの設定を確認してください")

    env = os.environ.copy()
    env.pop("CRISPASR_BTC_MAJ_MIN", None)
    try:
        completed = subprocess.run(
            [
                str(executable.resolve()), "--chords", "--chords-format", "json",
                "-t", "2", "-m", str(model.resolve()), "-f", wav_path.name,
                "--accept-license", "cc-by-nc-sa-4.0",
            ],
            cwd=wav_path.resolve().parent,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=600,
            check=False,
            env=env,
        )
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


def analyze_music(wav_path: Path, chord_model: ChordModel = "simple") -> tuple[int, str, list[tuple[float, str]]]:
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
    else:
        chords = estimate_btc_chords(wav_path) if chord_model == "btc" else estimate_chords(audio, sample_rate, chroma)
    return bpm, key, chords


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
            active = next(((time, chord) for time, chord in reversed(ordered_chords) if time < start), None)
            if active and not any(time == start for time, _ in ordered_chords):
                insertions.append((0, active[0], active[1]))
            for index, (time, chord) in enumerate(ordered_chords):
                if index not in used_chords and start <= time < end:
                    used_chords.add(index)
                    insertions.append((lyric_offset(segment, time), time, chord))
        line = []
        cursor = 0
        for offset, time, chord in sorted(insertions):
            line.append(text[cursor:offset])
            line.append(f"{{time: {time}}}[{chord}]")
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


def analyze_audio(job_id: str, url: str, video_id: str, chord_model: ChordModel = "simple", lyrics: str | None = None) -> None:
    cache_dir = CACHE_DIR / cache_key(video_id)
    cache_dir.mkdir(parents=True, exist_ok=True)
    result_path = cache_dir / ("result-lyrics.json" if chord_model == "none" else "result-btc.json" if chord_model == "btc" else "result.json")

    cached = load_cached_result(result_path)
    if cached:
        try:
            update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(cached, lyrics))
        except (KeyError, TypeError, ValueError, RuntimeError) as exc:
            update_job(job_id, status="failed", progress=100, error={"code": "ANALYSIS_FAILED", "message": str(exc)})
        return

    wav_path = cache_dir / f"{video_id}.wav"
    update_job(job_id, status="running", progress=10)

    try:
        import yt_dlp

        ydl_options = {
            "format": "bestaudio/best",
            "outtmpl": str(cache_dir / "%(id)s.%(ext)s"),
            "quiet": True,
            "noplaylist": True,
        }
        with yt_dlp.YoutubeDL(ydl_options) as ydl:
            info = ydl.extract_info(url, download=True)

        title = str(info.get("title") or video_id)
        artist = str(info.get("channel") or info.get("uploader") or "")
        duration = float(info.get("duration") or 0)

        downloaded_file = cache_dir / f"{video_id}.{info.get('ext', '')}"
        if not downloaded_file.exists():
            candidates = [
                path for path in cache_dir.iterdir()
                if path.is_file() and path.suffix.lower() not in {".wav", ".json"}
            ]
            if not candidates:
                raise RuntimeError("ダウンロード音声の取得に失敗しました")
            downloaded_file = candidates[0]

        wav_path = cache_dir / f"{video_id}.wav"
        ffmpeg = find_ffmpeg()
        completed = subprocess.run(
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
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
        if completed.returncode != 0:
            raise RuntimeError(f"16kHz WAV変換に失敗しました: {completed.stderr[-1000:]}")

        update_job(job_id, status="running", progress=35)
        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        segments = transcribe_audio(wav_path)

        update_job(job_id, status="running", progress=70)
        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        bpm, key, chords = analyze_music(wav_path, chord_model)
        if jobs.get(job_id, {}).get("status") == "cancelled":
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
        result_path.write_text(
            json.dumps(result, ensure_ascii=False),
            encoding="utf-8",
        )
        update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(result, lyrics))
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


def analyze_local_file(job_id: str, source_path: Path, cache_id: str, chord_model: ChordModel = "simple", lyrics: str | None = None) -> None:
    cache_dir = CACHE_DIR / cache_id
    cache_dir.mkdir(parents=True, exist_ok=True)
    wav_path = cache_dir / "audio.wav"
    result_path = cache_dir / ("result-lyrics.json" if chord_model == "none" else "result-btc.json" if chord_model == "btc" else "result.json")

    cached = load_cached_result(result_path)
    if cached:
        try:
            update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(cached, lyrics))
        except (KeyError, TypeError, ValueError, RuntimeError) as exc:
            update_job(job_id, status="failed", progress=100, error={"code": "ANALYSIS_FAILED", "message": str(exc)})
        return

    try:
        update_job(job_id, status="running", progress=15)
        ffmpeg = find_ffmpeg()
        completed = subprocess.run(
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
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
        if completed.returncode != 0:
            raise RuntimeError(f"音声変換に失敗しました: {completed.stderr[-1000:]}")

        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        update_job(job_id, status="running", progress=40)
        segments = transcribe_audio(wav_path)

        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        update_job(job_id, status="running", progress=75)
        bpm, key, chords = analyze_music(wav_path, chord_model)
        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        duration = 0.0
        try:
            ffprobe = str(Path(find_ffmpeg()).with_name("ffprobe.exe"))
            probed = subprocess.run(
                [ffprobe, "-v", "error", "-show_entries", "format=duration", "-of", "json", str(source_path)],
                capture_output=True,
                text=True,
                timeout=30,
                check=False,
            )
            if probed.returncode == 0:
                duration = float(json.loads(probed.stdout)["format"]["duration"])
        except Exception:
            duration = 0.0

        title = source_path.stem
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
        result_path.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
        update_job(job_id, status="completed", progress=100, result=apply_image_lyrics(result, lyrics))
    except Exception as exc:
        update_job(
            job_id,
            status="failed",
            progress=100,
            error={"code": "ANALYSIS_FAILED", "message": str(exc)},
        )


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "analysisVersion": ANALYSIS_VERSION, "chordModels": ["simple", "btc", "none"], "imageLyrics": True}


@app.post("/api/ocr")
def recognize_lyrics_image(file: UploadFile = File(...)) -> dict[str, str]:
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
        return {"text": result["text"]}
    except (OSError, subprocess.TimeoutExpired, json.JSONDecodeError, RuntimeError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"画像の文字起こしに失敗しました: {exc}") from exc


@app.post("/api/extract")
def extract(request: ExtractRequest) -> dict[str, str]:
    validate_image_lyrics(request.lyrics)
    video_id = get_video_id(request.url)
    job_id = str(uuid.uuid4())
    with jobs_lock:
        jobs[job_id] = {
            "id": job_id,
            "videoId": video_id,
            "status": "queued",
            "progress": 0,
        }

    thread = threading.Thread(
        target=analyze_audio,
        args=(job_id, request.url, video_id, request.chordModel, request.lyrics),
        daemon=True,
    )
    thread.start()
    return {"jobId": job_id}


@app.post("/api/analyze-file")
async def analyze_file(file: UploadFile = File(...), chord_model: ChordModel = Form("simple"), lyrics: str | None = Form(None, max_length=MAX_LYRICS_LENGTH)) -> dict[str, str]:
    validate_image_lyrics(lyrics)
    allowed_suffixes = {".wav", ".mp3", ".m4a", ".aac", ".flac", ".ogg", ".opus", ".mp4", ".mkv"}
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in allowed_suffixes:
        raise HTTPException(status_code=400, detail="対応していない音声・動画形式です")

    content = await file.read(100 * 1024 * 1024 + 1)
    if len(content) > 100 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="ファイルサイズは100MB以下にしてください")

    cache_id = hashlib.sha256(content).hexdigest()[:24]
    upload_dir = CACHE_DIR / cache_id
    upload_dir.mkdir(parents=True, exist_ok=True)
    source_path = upload_dir / f"source{suffix}"
    source_path.write_bytes(content)

    job_id = str(uuid.uuid4())
    with jobs_lock:
        jobs[job_id] = {
            "id": job_id,
            "videoId": cache_id,
            "status": "queued",
            "progress": 0,
        }

    thread = threading.Thread(
        target=analyze_local_file,
        args=(job_id, source_path, cache_id, chord_model, lyrics),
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
    with jobs_lock:
        if job_id not in jobs:
            raise HTTPException(status_code=404, detail="ジョブが見つかりません")
        jobs[job_id]["status"] = "cancelled"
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
