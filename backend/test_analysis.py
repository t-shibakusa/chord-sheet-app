import json
import io
import subprocess
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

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
            constructor.assert_called_once_with(expected, device="cpu", compute_type="int8", local_files_only=True)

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
        self.assertIn("{time: 10.0}{time: 2.0}[C]あ{time: 11.0}[G]い{time: 12.0}[Am]うえお", output)
        self.assertIn("{time: 15.0}[F] |", output)
        self.assertEqual(output.count("{time: 11.0}"), 1)

    def test_chord_at_line_start_and_missing_word_timing(self):
        segments = [{"start": 10.0, "end": 14.0, "text": "あいうえ", "words": []}]
        output = main.build_estimated_chordpro(segments, [(5.0, "C"), (10.0, "G"), (12.0, "Am")])
        self.assertIn("{time: 10.0}{time: 10.0}[G]あい{time: 12.0}[Am]うえ", output)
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


if __name__ == "__main__":
    unittest.main()
