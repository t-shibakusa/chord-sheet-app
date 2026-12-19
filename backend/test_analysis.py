import json
import io
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

os.environ.setdefault("NUMBA_CACHE_DIR", str(Path(tempfile.gettempdir()) / "chord-sheet-numba-cache"))

import librosa
import numpy as np
from fastapi import HTTPException, UploadFile
from starlette.datastructures import Headers

from backend import main


class TempoTests(unittest.TestCase):
    def test_tempo_supports_scalar_and_single_element_array(self):
        for tempo in (117.5, np.array(117.5), np.array([117.5])):
            with self.subTest(tempo=tempo):
                self.assertEqual(main.tempo_to_bpm(tempo), 118)
        with self.assertRaises(ValueError):
            main.tempo_to_bpm(np.array([100.0, 120.0]))

    def test_tempo_from_librosa_beat_track(self):
        audio = librosa.clicks(times=np.arange(0, 8, 0.5), sr=22050, length=22050 * 8)
        tempo, _ = librosa.beat.beat_track(y=audio, sr=22050)
        self.assertAlmostEqual(main.tempo_to_bpm(tempo), 120, delta=4)


class AnalysisTests(unittest.TestCase):
    def test_bundled_ffmpeg_is_used_and_missing_binary_is_reported(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            ffmpeg = Path(temp_dir) / ("ffmpeg.exe" if main.os.name == "nt" else "ffmpeg")
            with patch.dict(main.os.environ, {"CHORD_SHEET_FFMPEG_DIR": temp_dir}):
                with self.assertRaisesRegex(RuntimeError, "同梱されたFFmpeg"):
                    main.find_ffmpeg()
                ffmpeg.touch()
                self.assertEqual(main.find_ffmpeg(), str(ffmpeg))

    def test_bundled_model_is_used_without_downloading(self):
        model = MagicMock()
        model.transcribe.return_value = (iter([]), None)
        paths = [
            ("bundled-model", "bundled-model"),
            (r"\\?\C:\Users\テスト\model", r"C:\Users\テスト\model"),
            (r"\\?\UNC\server\share\model", r"\\server\share\model"),
        ]
        for path, expected in paths:
            with self.subTest(path=path), \
                    patch.object(main.sys, "platform", "win32"), \
                    patch.dict(main.os.environ, {"CHORD_SHEET_WHISPER_MODEL": path}), \
                    patch("faster_whisper.WhisperModel", return_value=model) as constructor:
                self.assertEqual(main.transcribe_audio(Path("audio.wav")), [])
            constructor.assert_called_once_with(
                expected,
                device="cpu",
                compute_type="int8",
                cpu_threads=main.get_whisper_cpu_threads(),
                local_files_only=True,
            )

    def test_bundled_ytdlp_updates_target_user_data(self):
        completed = subprocess.CompletedProcess([], 0, stdout="updated", stderr="")
        with patch.dict(main.os.environ, {"CHORD_SHEET_PYTHON_UPDATES": "updates"}), \
                patch.object(main.subprocess, "run", return_value=completed) as run:
            self.assertTrue(main.update_ytdlp().success)
        self.assertEqual(run.call_args.args[0][-2:], ["--target", "updates"])

    def test_lyrics_only_skips_both_chord_models(self):
        fake_librosa = SimpleNamespace(
            load=lambda *args, **kwargs: (np.full(22050, 0.1), 22050),
            beat=SimpleNamespace(beat_track=lambda **kwargs: (120, [])),
            feature=SimpleNamespace(chroma_cqt=lambda **kwargs: np.eye(12)),
        )
        with patch.dict("sys.modules", {"librosa": fake_librosa}), \
                patch.object(main, "estimate_chords") as simple, \
                patch.object(main, "estimate_btc_chords") as btc:
            bpm, key, chords = main.analyze_music(Path("audio.wav"), "none")
        self.assertEqual((bpm, key, chords), (120, "C", []))
        simple.assert_not_called()
        btc.assert_not_called()

    def test_lyrics_only_uses_separate_cache_for_both_sources(self):
        segment = {"text": "test words", "start": 1.0, "end": 2.0, "words": []}
        ydl = MagicMock()
        ydl.extract_info.return_value = {"title": "test", "ext": "webm", "duration": 3}
        fake_yt_dlp = MagicMock()
        fake_yt_dlp.YoutubeDL.return_value.__enter__.return_value = ydl
        completed = subprocess.CompletedProcess([], 0, stdout='{"format":{"duration":3}}', stderr="")
        with tempfile.TemporaryDirectory() as temp_dir:
            cache = Path(temp_dir)
            video_id = "testvideo01"
            video_dir = cache / main.cache_key(video_id)
            video_dir.mkdir()
            (video_dir / f"{video_id}.webm").touch()
            source = cache / "source.wav"
            source.touch()
            with patch.object(main, "CACHE_DIR", cache), patch.object(main, "jobs", {}), \
                    patch.object(main, "find_ffmpeg", return_value="ffmpeg.exe"), \
                    patch.object(main.subprocess, "run", return_value=completed), \
                    patch.object(main, "transcribe_audio", return_value=[segment]), \
                    patch.object(main, "analyze_music", return_value=(120, "C", [])) as analyze, \
                    patch.dict("sys.modules", {"yt_dlp": fake_yt_dlp}):
                main.analyze_audio("youtube", "https://example.invalid", video_id, "none")
                main.analyze_local_file("local", source, "local-cache", "none", "test words")
                for job_id in ("youtube", "local"):
                    result = main.jobs[job_id]["result"]
                    self.assertEqual(main.jobs[job_id]["status"], "completed")
                    self.assertIn("test words", result["chordPro"])
                    self.assertNotIn("[", result["chordPro"])
                    self.assertNotIn("歌詞は自動推定です", result["chordPro"])
                self.assertEqual(analyze.call_count, 2)
                self.assertTrue((video_dir / "result-lyrics.json").exists())
                self.assertTrue((cache / "local-cache" / "result-lyrics.json").exists())
                self.assertFalse((video_dir / "result.json").exists())

    def test_transcription_keeps_word_times_for_alignment(self):
        segments = [
            SimpleNamespace(
                text=" あいう ", start=1.0, end=3.0,
                words=[SimpleNamespace(word=" あい", start=1.0, end=2.0),
                       SimpleNamespace(word="う", start=2.0, end=3.0)],
            ),
            SimpleNamespace(text="え", start=4.0, end=5.0, words=None),
        ]
        model = MagicMock(return_value=SimpleNamespace(transcribe=lambda *args, **kwargs: (iter(segments), None)))
        with patch.dict("sys.modules", {"faster_whisper": SimpleNamespace(WhisperModel=model)}):
            result = main.transcribe_audio(Path("audio.wav"))
        self.assertEqual(result[0]["text"], "あいう")
        self.assertEqual(result[0]["end"], 3.0)
        self.assertEqual(result[0]["words"][1], {"text": "う", "start": 2.0, "end": 3.0})
        self.assertEqual(result[1]["words"], [])

    def test_both_analysis_paths_accept_array_tempo(self):
        fake_librosa = SimpleNamespace(
            load=lambda *args, **kwargs: (np.full(22050, 0.1), 22050),
            beat=SimpleNamespace(beat_track=lambda **kwargs: (np.array([117.5]), [])),
            feature=SimpleNamespace(chroma_cqt=lambda **kwargs: np.eye(12)),
        )
        transcribe = MagicMock(return_value=([], None))
        model = MagicMock(return_value=SimpleNamespace(transcribe=transcribe))
        fake_whisper = SimpleNamespace(WhisperModel=model)
        ydl = MagicMock()
        ydl.extract_info.return_value = {"title": "test", "ext": "webm", "duration": 1}
        fake_yt_dlp = MagicMock()
        fake_yt_dlp.YoutubeDL.return_value.__enter__.return_value = ydl
        completed = subprocess.CompletedProcess([], 0, stdout='{"format":{"duration":1}}', stderr="")

        with tempfile.TemporaryDirectory() as temp_dir:
            cache_dir = Path(temp_dir)
            video_id = "testvideo01"
            video_cache = cache_dir / main.cache_key(video_id)
            video_cache.mkdir()
            (video_cache / f"{video_id}.webm").touch()
            source = cache_dir / "source.wav"
            source.touch()
            with (
                patch.object(main, "CACHE_DIR", cache_dir),
                patch.object(main, "jobs", {}),
                patch.object(main, "find_ffmpeg", return_value="ffmpeg.exe"),
                patch.object(main.subprocess, "run", return_value=completed),
                patch.dict("sys.modules", {
                    "librosa": fake_librosa,
                    "faster_whisper": fake_whisper,
                    "yt_dlp": fake_yt_dlp,
                }),
            ):
                main.analyze_audio("youtube", "https://example.invalid", video_id)
                main.analyze_local_file("local", source, "local-cache")
                for job_id in ("youtube", "local"):
                    with self.subTest(job_id=job_id):
                        self.assertEqual(main.jobs[job_id]["status"], "completed")
                        self.assertEqual(main.jobs[job_id]["result"]["bpm"], 118)
                        self.assertEqual(main.jobs[job_id]["result"]["analysisVersion"], main.ANALYSIS_VERSION)
                self.assertEqual(transcribe.call_count, 2)
                for call in transcribe.call_args_list:
                    self.assertFalse(call.kwargs["vad_filter"])
                    self.assertTrue(call.kwargs["word_timestamps"])
                for call in model.call_args_list:
                    self.assertTrue(call.kwargs["local_files_only"])

    def test_chord_estimates_and_silence_from_synthetic_audio(self):
        sample_rate = 22050
        seconds = np.arange(sample_rate * 2) / sample_rate
        notes = ([48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48])
        audio = np.concatenate([
            sum(np.sin(2 * np.pi * librosa.midi_to_hz(note) * seconds) for note in chord) / 3
            for chord in notes
        ])
        audio = np.concatenate((audio, np.zeros(sample_rate * 2)))
        chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate, hop_length=512)
        self.assertEqual(main.estimate_chords(audio, sample_rate, chroma), [
            (0.0, "C"), (2.0, "G"), (4.0, "Am"), (6.0, "F"),
        ])
        self.assertEqual(main.estimate_chords(np.zeros(sample_rate), sample_rate, np.zeros((12, 44))), [])

    def test_estimated_events_and_cache_version(self):
        output = main.build_estimated_chordpro([{"start": 2.5, "text": "test"}], [(2.0, "Am")])
        self.assertIn("{time: 2.0}[Am] |", output)
        self.assertLess(output.index("[Am]"), output.index("test"))
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "result.json"
            path.write_text(json.dumps({"chordPro": "old"}), encoding="utf-8")
            self.assertIsNone(main.load_cached_result(path))
            expected = {"analysisVersion": main.ANALYSIS_VERSION, "chordPro": "new"}
            path.write_text(json.dumps(expected), encoding="utf-8")
            self.assertEqual(main.load_cached_result(path), expected)

    def test_lyrics_only_cached_comment_is_removed_without_changing_cache(self):
        comment = "{comment: 歌詞は自動推定です。内容を確認してください}"
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "result-lyrics.json"
            original = {"analysisVersion": main.ANALYSIS_VERSION, "chordPro": f"{comment}\n{{time: 1.0}}test"}
            path.write_text(json.dumps(original), encoding="utf-8")
            self.assertEqual(main.load_cached_result(path)["chordPro"], "{time: 1.0}test")
            self.assertEqual(json.loads(path.read_text(encoding="utf-8")), original)
            path.write_text(json.dumps({**original, "chordPro": comment}), encoding="utf-8")
            self.assertEqual(main.load_cached_result(path)["chordPro"], "")

    def test_chords_follow_word_timing_and_preserve_instrumental_events(self):
        segments = [{
            "start": 10.0, "end": 14.0, "text": "あいうえお",
            "words": [
                {"text": "あい", "start": 10.0, "end": 12.0},
                {"text": "うえお", "start": 12.0, "end": 14.0},
            ],
        }]
        output = main.build_estimated_chordpro(segments, [
            (2.0, "C"), (11.0, "G"), (12.0, "Am"), (15.0, "F"),
        ])
        self.assertIn("{time: 2.0}[C] |", output)
        self.assertIn("{time: 10.0}[C]あ[G]い[Am]うえお", output)
        self.assertIn("{time: 15.0}[F] |", output)
        self.assertNotIn("{time: 11.0}", output)
        self.assertNotIn("{time: 12.0}", output)

    def test_chord_at_line_start_and_missing_word_timing(self):
        segments = [{"start": 10.0, "end": 14.0, "text": "あいうえ", "words": []}]
        output = main.build_estimated_chordpro(segments, [(5.0, "C"), (10.0, "G"), (12.0, "Am")])
        self.assertIn("{time: 10.0}[G]あい[Am]うえ", output)
        self.assertEqual(output.count("{time: 10.0}"), 1)
        self.assertEqual(output.count("{time: 5.0}"), 1)

    def test_image_lyrics_use_audio_times_and_keep_unmatched_lines(self):
        segments = [{
            "text": "あいうえお", "start": 10.0, "end": 15.0,
            "words": [{"text": "あいうえお", "start": 10.0, "end": 15.0}],
        }]
        cached = {
            "segments": segments,
            "chordPro": "{time: 8.0}[C] |\n{time: 10.0}{time: 12.0}[G]あいうえお",
        }
        result = main.apply_image_lyrics(cached, "あいうえお\nかきくけこ")
        self.assertIn("{time: 10.0}", result["chordPro"])
        self.assertIn("[G]", result["chordPro"])
        self.assertIn("かきくけこ", result["chordPro"])
        self.assertIn("1行", result["warning"])
        self.assertNotIn("かきくけこ", cached["chordPro"])

    def test_image_lyrics_without_matches_have_no_invented_times(self):
        result = main.apply_image_lyrics({
            "segments": [], "chordPro": "{time: 1.0}[C] |",
        }, "あいう\nかきく")
        self.assertIn("あいう\nかきく", result["chordPro"])
        self.assertIn("2行", result["warning"])

    def test_image_lyrics_validation_rejects_empty_and_chordpro_syntax(self):
        for value in ("  ", "歌詞[C]", "{time: 1}"):
            with self.subTest(value=value), self.assertRaises(HTTPException):
                main.validate_image_lyrics(value)
        main.validate_image_lyrics("歌詞\n続き")
        main.validate_image_lyrics(None)

    @unittest.skipUnless(main.sys.platform == "win32", "Windows OCR is required")
    def test_ocr_upload_is_temporary_and_errors_are_explicit(self):
        captured = []
        def fake_run(command, **kwargs):
            image = Path(command[-1])
            self.assertTrue(image.is_file())
            captured.append(image)
            return subprocess.CompletedProcess(command, 0, stdout='{"text":"テスト"}', stderr="")

        upload = UploadFile(file=io.BytesIO(b"image"), filename="sample.png", headers=Headers({"content-type": "image/png"}))
        with patch.object(main.subprocess, "run", side_effect=fake_run):
            self.assertEqual(main.recognize_lyrics_image(upload), {"text": "テスト"})
        self.assertFalse(captured[0].exists())
        invalid = UploadFile(file=io.BytesIO(b"bad"), filename="bad.pdf", headers=Headers({"content-type": "application/pdf"}))
        with self.assertRaises(HTTPException) as error:
            main.recognize_lyrics_image(invalid)
        self.assertEqual(error.exception.status_code, 400)

    def test_btc_converts_chord_qualities_and_no_chord(self):
        labels = ["C", "D:min", "E:min7", "F:hdim7", "G:minmaj7", "A:aug", "B:sus2", "N", "X"]
        spans = [
            {"start_ms": index * 1000, "end_ms": (index + 1) * 1000, "chord": label}
            for index, label in enumerate(labels)
        ]
        result = json.dumps({"vocabulary": 170, "n_spans": len(spans), "chords": spans})
        with tempfile.TemporaryDirectory() as temp_dir:
            runtime = Path(temp_dir) / "runtime"
            runtime.mkdir()
            (runtime / ("crispasr.exe" if main.os.name == "nt" else "crispasr")).touch()
            (runtime / "btc-chords-large-f16.gguf").touch()
            wav = Path(temp_dir) / "audio.wav"
            wav.touch()
            with patch.object(main, "BTC_DIR", runtime), patch.object(
                main.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout=result, stderr="")
            ) as run:
                self.assertEqual(main.estimate_btc_chords(wav), [
                    (0.0, "C"), (1.0, "Dm"), (2.0, "Em7"), (3.0, "Fm7-5"),
                    (4.0, "GmMaj7"), (5.0, "Aaug"), (6.0, "Bsus2"), (7.0, "N.C."), (8.0, "?"),
                ])
                self.assertEqual(run.call_args.kwargs["cwd"], wav.parent)
                self.assertEqual(run.call_args.args[0][run.call_args.args[0].index("-f") + 1], "audio.wav")
                self.assertNotIn("CRISPASR_BTC_MAJ_MIN", run.call_args.kwargs["env"])

    def test_btc_invalid_output_and_missing_model_fail_explicitly(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            runtime = Path(temp_dir)
            wav = runtime / "audio.wav"
            with patch.object(main, "BTC_DIR", runtime):
                with self.assertRaisesRegex(RuntimeError, "見つかりません"):
                    main.estimate_btc_chords(wav)
                (runtime / ("crispasr.exe" if main.os.name == "nt" else "crispasr")).touch()
                (runtime / "btc-chords-large-f16.gguf").touch()
                invalid_results = [
                    "not json",
                    json.dumps({"vocabulary": 25, "n_spans": 0, "chords": []}),
                    json.dumps({"vocabulary": 170, "n_spans": 1, "chords": [
                        {"start_ms": 1000, "end_ms": 500, "chord": "C"},
                    ]}),
                    json.dumps({"vocabulary": 170, "n_spans": 1, "chords": [
                        {"start_ms": 0, "end_ms": 500, "chord": "C:unknown"},
                    ]}),
                ]
                for output in invalid_results:
                    with self.subTest(output=output), patch.object(
                        main.subprocess, "run",
                        return_value=subprocess.CompletedProcess([], 0, stdout=output, stderr=""),
                    ), self.assertRaisesRegex(RuntimeError, "解析結果が不正"):
                        main.estimate_btc_chords(wav)
                with patch.object(
                    main.subprocess, "run",
                    return_value=subprocess.CompletedProcess([], 1, stdout="", stderr="failure"),
                ), self.assertRaisesRegex(RuntimeError, "BTCコード解析に失敗"):
                    main.estimate_btc_chords(wav)

    def test_btc_uses_separate_cache_for_both_sources(self):
        ydl = MagicMock()
        ydl.extract_info.return_value = {"title": "test", "ext": "webm", "duration": 1}
        fake_yt_dlp = MagicMock()
        fake_yt_dlp.YoutubeDL.return_value.__enter__.return_value = ydl
        completed = subprocess.CompletedProcess([], 0, stdout='{"format":{"duration":1}}', stderr="")
        with tempfile.TemporaryDirectory() as temp_dir:
            cache_dir = Path(temp_dir)
            video_id = "testvideo01"
            video_cache = cache_dir / main.cache_key(video_id)
            local_cache = cache_dir / "local-cache"
            for directory in (video_cache, local_cache):
                directory.mkdir()
                (directory / "result.json").write_text(
                    json.dumps({"analysisVersion": main.ANALYSIS_VERSION, "chordPro": "old"}),
                    encoding="utf-8",
                )
            (video_cache / f"{video_id}.webm").touch()
            source = cache_dir / "source.wav"
            source.touch()
            with (
                patch.object(main, "CACHE_DIR", cache_dir),
                patch.object(main, "jobs", {}),
                patch.object(main, "find_ffmpeg", return_value="ffmpeg.exe"),
                patch.object(main.subprocess, "run", return_value=completed),
                patch.object(main, "transcribe_audio", return_value=[]),
                patch.object(main, "analyze_music", return_value=(120, "C", [(0.0, "Am7")])) as analyze,
                patch.dict("sys.modules", {"yt_dlp": fake_yt_dlp}),
            ):
                main.analyze_audio("youtube-btc", "https://example.invalid", video_id, "btc")
                main.analyze_local_file("local-btc", source, "local-cache", "btc")
                for job_id, directory in (("youtube-btc", video_cache), ("local-btc", local_cache)):
                    self.assertEqual(main.jobs[job_id]["status"], "completed")
                    self.assertEqual(main.jobs[job_id]["result"]["chordModel"], "btc")
                    self.assertIn("[Am7]", main.jobs[job_id]["result"]["chordPro"])
                    self.assertEqual(json.loads((directory / "result.json").read_text())["chordPro"], "old")
                    self.assertTrue((directory / "result-btc.json").exists())
                self.assertEqual([call.args[1] for call in analyze.call_args_list], ["btc", "btc"])

    def test_cancelled_job_stops_whisper_and_is_not_overwritten(self):
        cancel_event = main.threading.Event()
        def segment_generator():
            yield SimpleNamespace(text="one", start=0.0, end=1.0, words=[])
            cancel_event.set()
            yield SimpleNamespace(text="two", start=1.0, end=2.0, words=[])

        fake_model = SimpleNamespace(transcribe=lambda *args, **kwargs: (segment_generator(), None))
        with patch.dict("sys.modules", {"faster_whisper": SimpleNamespace(WhisperModel=MagicMock(return_value=fake_model))}):
            with self.assertRaises(main.JobCancelled):
                main.transcribe_audio(Path("audio.wav"), cancel_event)

        with patch.object(main, "jobs", {"j1": {"id": "j1", "status": "cancelled"}}):
            main.update_job("j1", status="completed", progress=100)
            self.assertEqual(main.jobs["j1"]["status"], "cancelled")

    def test_cleanup_old_jobs_removes_expired_finished_jobs_only(self):
        with patch.object(main, "jobs", {
            "old-done": {"status": "completed"},
            "fresh-done": {"status": "completed"},
            "old-running": {"status": "running"},
        }), patch.object(main, "job_timestamps", {
            "old-done": 10.0,
            "fresh-done": 2000.0,
            "old-running": 10.0,
        }), patch.object(main, "job_cancels", {}):
            main.cleanup_old_jobs(now=2100.0)
            self.assertNotIn("old-done", main.jobs)
            self.assertIn("fresh-done", main.jobs)
            self.assertIn("old-running", main.jobs)

    def test_video_id_parsing_and_health_endpoint(self):
        for url in (
            "https://youtu.be/dQw4w9WgXcQ",
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/shorts/dQw4w9WgXcQ",
            "https://music.youtube.com/embed/dQw4w9WgXcQ",
        ):
            self.assertEqual(main.get_video_id(url), "dQw4w9WgXcQ")
        with self.assertRaises(HTTPException):
            main.get_video_id("https://example.com/watch?v=dQw4w9WgXcQ")

        with patch.dict(main.os.environ, {"CHORD_SHEET_API_TOKEN": "tok-123"}):
            h = main.health()
            self.assertTrue(h["sheetOcr"])
            self.assertTrue(h["tokenProtected"])

    def test_api_token_middleware_enforces_token_when_configured(self):
        def run_coro(coro):
            try:
                coro.send(None)
            except StopIteration as stop:
                return stop.value
            raise AssertionError("Coroutine unexpectedly suspended")

        async def call_next(_request):
            return main.JSONResponse({"ok": True})

        def make_request(method: str, token: str | None = None):
            headers = {"X-Chord-Sheet-Token": token} if token is not None else {}
            return SimpleNamespace(method=method, headers=headers)

        with patch.dict(main.os.environ, {"CHORD_SHEET_API_TOKEN": "secret-xyz"}):
            denied = run_coro(main.verify_api_token(make_request("POST"), call_next))
            self.assertEqual(denied.status_code, 401)
            wrong = run_coro(main.verify_api_token(make_request("POST", "wrong"), call_next))
            self.assertEqual(wrong.status_code, 401)
            allowed = run_coro(main.verify_api_token(make_request("POST", "secret-xyz"), call_next))
            self.assertEqual(allowed.status_code, 200)
            preflight = run_coro(main.verify_api_token(make_request("OPTIONS"), call_next))
            self.assertEqual(preflight.status_code, 200)

    def test_job_endpoints_cache_clear_atomic_write_and_ytdlp_lock(self):
        def run_coro(coro):
            try:
                coro.send(None)
            except StopIteration as stop:
                return stop.value
            raise AssertionError("Coroutine unexpectedly suspended")

        def make_upload(data: bytes, filename: str):
            async def read(_size: int = -1):
                return data
            return SimpleNamespace(filename=filename, read=read)

        with tempfile.TemporaryDirectory() as temp_dir:
            cache = Path(temp_dir)
            target = cache / "sub" / "data.json"
            main.write_json_atomic(target, {"key": "値"})
            self.assertEqual(json.loads(target.read_text(encoding="utf-8")), {"key": "値"})

            with patch.object(main, "CACHE_DIR", cache), \
                    patch.object(main, "jobs", {}), \
                    patch.object(main, "job_cancels", {}), \
                    patch.object(main, "job_processes", {}), \
                    patch.object(main, "job_timestamps", {}), \
                    patch.object(main, "analyze_audio") as fake_analyze_audio, \
                    patch.object(main, "analyze_local_file") as fake_analyze_local:
                extracted = main.extract(main.ExtractRequest(url="https://youtu.be/dQw4w9WgXcQ", chordModel="none"))
                jid = extracted["jobId"]
                self.assertIn(main.get_job(jid)["status"], {"queued", "running", "completed"})
                fake_analyze_audio.assert_called_once()

                fake_proc = MagicMock()
                fake_proc.poll.return_value = None
                main.job_processes[jid] = fake_proc
                self.assertEqual(main.cancel_job(jid), {"status": "cancelled"})
                fake_proc.terminate.assert_called_once()

                with self.assertRaises(HTTPException) as err:
                    main.get_job("nonexistent")
                self.assertEqual(err.exception.status_code, 404)

                with self.assertRaises(HTTPException) as err:
                    main.cancel_job("nonexistent")
                self.assertEqual(err.exception.status_code, 404)

                good_upload = make_upload(b"wavdata", "song.wav")
                analyzed = run_coro(main.analyze_file(good_upload, chord_model="none", lyrics=None))
                self.assertIn("jobId", analyzed)
                fake_analyze_local.assert_called_once()

                bad_upload = make_upload(b"data", "song.txt")
                with self.assertRaises(HTTPException) as err:
                    run_coro(main.analyze_file(bad_upload, chord_model="none", lyrics=None))
                self.assertEqual(err.exception.status_code, 400)

                cleared = main.clear_cache()
                self.assertGreaterEqual(cleared["removed"], 1)

        with patch.object(main, "_ytdlp_update_lock", MagicMock(acquire=MagicMock(return_value=False))):
            with self.assertRaises(HTTPException) as err:
                main.update_ytdlp()
            self.assertEqual(err.exception.status_code, 409)

    @unittest.skipUnless(main.sys.platform == "win32", "Windows OCR is required")
    def test_ocr_sheet_returns_lines_and_coordinates(self):
        ocr_payload = json.dumps({
            "text": "C G\n歌詞",
            "lines": [{"text": "C G", "x": 0, "y": 0, "width": 50, "height": 20, "words": []}],
        })
        upload = UploadFile(file=io.BytesIO(b"image"), filename="sheet.png", headers=Headers({"content-type": "image/png"}))
        with patch.object(main.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, stdout=ocr_payload, stderr="")):
            res = main.recognize_sheet_image(upload)
        self.assertEqual(res["text"], "C G\n歌詞")
        self.assertEqual(len(res["lines"]), 1)

    def test_whisper_cpu_threads_and_idle_unload(self):
        with patch.dict(main.os.environ, {"CHORD_SHEET_CPU_THREADS": "2"}):
            self.assertEqual(main.get_whisper_cpu_threads(), 2)
        with patch.dict(main.os.environ, {"CHORD_SHEET_CPU_THREADS": "99"}):
            self.assertEqual(main.get_whisper_cpu_threads(), 16)
        with patch.dict(main.os.environ, {"CHORD_SHEET_WHISPER_IDLE_SECONDS": "60"}):
            with patch.object(main, "_whisper_model_cache", {("small", 1): object(), ("small", 2): object()}), \
                    patch.object(main, "_whisper_last_used", {("small", 1): 100.0, ("small", 2): 190.0}), \
                    patch.object(main, "_active_transcriptions", 0), \
                    patch.object(main, "_schedule_whisper_unload"):
                evicted = main.unload_idle_whisper_models(now=200.0)
                self.assertEqual(evicted, 1)
                self.assertNotIn(("small", 1), main._whisper_model_cache)
                self.assertIn(("small", 2), main._whisper_model_cache)

            with patch.object(main, "_whisper_model_cache", {("small", 1): object()}), \
                    patch.object(main, "_whisper_last_used", {("small", 1): 0.0}), \
                    patch.object(main, "_active_transcriptions", 1), \
                    patch.object(main, "_schedule_whisper_unload"):
                self.assertEqual(main.unload_idle_whisper_models(now=999.0), 0)
                self.assertIn(("small", 1), main._whisper_model_cache)

    def test_audioclear_musicxml_parser_and_chord_finder_flow(self):
        from backend import audioclear

        sample_xml = """<?xml version="1.0" encoding="UTF-8"?>
        <score-partwise version="4.0">
          <part id="P1">
            <measure number="1">
              <attributes>
                <divisions>2</divisions>
                <key><fifths>1</fifths><mode>major</mode></key>
              </attributes>
              <direction><sound tempo="120"/></direction>
              <harmony>
                <root><root-step>G</root-step></root>
                <kind>major</kind>
              </harmony>
              <note><duration>4</duration></note>
              <harmony>
                <root><root-step>D</root-step></root>
                <kind>major</kind>
                <bass><bass-step>F</bass-step><bass-alter>1</bass-alter></bass>
              </harmony>
              <note><duration>4</duration></note>
            </measure>
            <measure number="2">
              <harmony>
                <root><root-step>E</root-step></root>
                <kind>minor-seventh</kind>
              </harmony>
              <note><duration>4</duration></note>
              <harmony>
                <root><root-step>C</root-step></root>
                <kind>major</kind>
                <degree><degree-value>9</degree-value><degree-alter>0</degree-alter><degree-type>add</degree-type></degree>
              </harmony>
              <note><duration>4</duration></note>
            </measure>
          </part>
        </score-partwise>"""

        bpm, key, chords = audioclear.parse_musicxml_chords(sample_xml)
        self.assertEqual(bpm, 120)
        self.assertEqual(key, "G")
        self.assertEqual(chords, [(0.0, "G"), (1.0, "D/F#"), (2.0, "Em7"), (3.0, "Cadd9")])

        with tempfile.TemporaryDirectory() as temp_dir:
            wav = Path(temp_dir) / "sample.wav"
            wav.write_bytes(b"RIFFdata")

            def fake_resp(status=200, payload=None, text=""):
                r = MagicMock()
                r.status_code = status
                r.ok = 200 <= status < 300
                r.text = text
                r.json.return_value = payload if payload is not None else {}
                return r

            with patch.object(audioclear.requests, "post", side_effect=[
                fake_resp(201, {"upload_id": "upl_1", "upload_url": "https://upload.invalid/1", "upload_headers": {"Content-Type": "audio/wav"}}),
                fake_resp(202, {"id": "job_1", "status": "processing"}),
            ]), patch.object(audioclear.requests, "put", return_value=fake_resp(200)), \
                patch.object(audioclear.requests, "get", side_effect=[
                    fake_resp(200, {"id": "job_1", "status": "completed", "output": {"musicxml": "https://dl.invalid/score.xml"}}),
                    fake_resp(200, text=sample_xml),
                ]), patch.object(audioclear.requests, "delete", return_value=fake_resp(200)) as delete_mock:
                result = audioclear.run_chord_finder(wav, "ac_live_test", poll_interval=0.01)
                self.assertEqual(result, (120, "G", [(0.0, "G"), (1.0, "D/F#"), (2.0, "Em7"), (3.0, "Cadd9")]))
                self.assertEqual(delete_mock.call_count, 2)

    def test_detect_ytdlp_js_runtimes_finds_node_and_falls_back(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            fake_node = Path(temp_dir) / "node.exe"
            fake_node.write_bytes(b"")
            with patch.object(main.shutil, "which", side_effect=lambda name: str(fake_node) if name == "node" else None):
                runtimes = main.detect_ytdlp_js_runtimes()
                self.assertEqual(runtimes.get("node"), {"path": str(fake_node)})


if __name__ == "__main__":
    unittest.main()
