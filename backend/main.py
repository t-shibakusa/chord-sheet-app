from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import threading
import uuid
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field


BACKEND_DIR = Path(__file__).resolve().parent
CACHE_DIR = BACKEND_DIR / "cache"
CACHE_DIR.mkdir(parents=True, exist_ok=True)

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


class UpdateResult(BaseModel):
    success: bool
    output: str


jobs: dict[str, dict[str, Any]] = {}
jobs_lock = threading.Lock()


def find_ffmpeg() -> str:
    from shutil import which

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


def load_cached_result(video_id: str) -> dict[str, Any] | None:
    result_path = CACHE_DIR / cache_key(video_id) / "result.json"
    if not result_path.exists():
        return None
    try:
        return json.loads(result_path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return None


def analyze_audio(job_id: str, url: str, video_id: str) -> None:
    cache_dir = CACHE_DIR / cache_key(video_id)
    cache_dir.mkdir(parents=True, exist_ok=True)
    result_path = cache_dir / "result.json"

    cached = load_cached_result(video_id)
    if cached:
        update_job(job_id, status="completed", progress=100, result=cached)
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

        segments: list[dict[str, Any]] = []
        try:
            from faster_whisper import WhisperModel

            model = WhisperModel("small", device="cpu", compute_type="int8")
            found_segments, _ = model.transcribe(
                str(wav_path),
                language="ja",
                vad_filter=True,
            )
            for segment in found_segments:
                segments.append({
                    "text": segment.text.strip(),
                    "start": round(float(segment.start), 2),
                })
        except ImportError:
            segments = [{"text": "", "start": 0.0}]

        update_job(job_id, status="running", progress=70)
        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        bpm = 120
        key = "C"
        try:
            import librosa

            audio, sample_rate = librosa.load(str(wav_path), sr=22050, mono=True)
            tempo, _ = librosa.beat.beat_track(y=audio, sr=sample_rate)
            bpm = int(round(float(tempo)))

            chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate)
            chroma_mean = chroma.mean(axis=1)
            notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
            key = notes[int(chroma_mean.argmax())]
        except ImportError:
            pass

        transcript_chordpro = "\n".join(
            f'{{time: {segment["start"]}}}{segment["text"]}'
            for segment in segments
            if segment["text"]
        )

        result = {
            "title": title,
            "artist": artist,
            "bpm": bpm,
            "key": key,
            "chordPro": transcript_chordpro,
            "duration": duration,
            "segments": segments,
        }
        result_path.write_text(
            json.dumps(result, ensure_ascii=False),
            encoding="utf-8",
        )
        update_job(job_id, status="completed", progress=100, result=result)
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


def analyze_local_file(job_id: str, source_path: Path, cache_id: str) -> None:
    cache_dir = CACHE_DIR / cache_id
    cache_dir.mkdir(parents=True, exist_ok=True)
    wav_path = cache_dir / "audio.wav"
    result_path = cache_dir / "result.json"

    if result_path.exists():
        try:
            cached = json.loads(result_path.read_text(encoding="utf-8"))
            update_job(job_id, status="completed", progress=100, result=cached)
            return
        except (json.JSONDecodeError, OSError):
            pass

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
        segments: list[dict[str, Any]] = []
        try:
            from faster_whisper import WhisperModel

            model = WhisperModel("small", device="cpu", compute_type="int8")
            found_segments, _ = model.transcribe(
                str(wav_path),
                language="ja",
                vad_filter=True,
            )
            segments = [
                {"text": segment.text.strip(), "start": round(float(segment.start), 2)}
                for segment in found_segments
            ]
        except ImportError:
            segments = [{"text": "", "start": 0.0}]

        if jobs.get(job_id, {}).get("status") == "cancelled":
            return

        update_job(job_id, status="running", progress=75)
        bpm = 120
        key = "C"
        try:
            import librosa

            audio, sample_rate = librosa.load(str(wav_path), sr=22050, mono=True)
            tempo, _ = librosa.beat.beat_track(y=audio, sr=sample_rate)
            bpm = int(round(float(tempo)))
            chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate)
            notes = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
            key = notes[int(chroma.mean(axis=1).argmax())]
        except ImportError:
            pass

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

        transcript_chordpro = "\n".join(
            f'{{time: {segment["start"]}}}{segment["text"]}'
            for segment in segments
            if segment["text"]
        )
        title = source_path.stem
        result = {
            "title": title,
            "artist": "",
            "bpm": bpm,
            "key": key,
            "chordPro": transcript_chordpro,
            "duration": duration,
            "segments": segments,
        }
        result_path.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
        update_job(job_id, status="completed", progress=100, result=result)
    except Exception as exc:
        update_job(
            job_id,
            status="failed",
            progress=100,
            error={"code": "ANALYSIS_FAILED", "message": str(exc)},
        )


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/api/extract")
def extract(request: ExtractRequest) -> dict[str, str]:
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
        args=(job_id, request.url, video_id),
        daemon=True,
    )
    thread.start()
    return {"jobId": job_id}


@app.post("/api/analyze-file")
async def analyze_file(file: UploadFile = File(...)) -> dict[str, str]:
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
        args=(job_id, source_path, cache_id),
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
