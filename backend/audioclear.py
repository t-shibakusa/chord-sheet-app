from __future__ import annotations

import time
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any, Callable

import requests

AUDIOCLEAR_API_BASE = "https://api.audioclear.app"

FIFTHS_TO_MAJOR_KEY = {
    -7: "Cb", -6: "Gb", -5: "Db", -4: "Ab", -3: "Eb", -2: "Bb", -1: "F",
    0: "C", 1: "G", 2: "D", 3: "A", 4: "E", 5: "B", 6: "F#", 7: "C#",
}
FIFTHS_TO_MINOR_KEY = {
    -7: "Abm", -6: "Ebm", -5: "Bbm", -4: "Fm", -3: "Cm", -2: "Gm", -1: "Dm",
    0: "Am", 1: "Em", 2: "Bm", 3: "F#m", 4: "C#m", 5: "G#m", 6: "D#m", 7: "A#m",
}

MUSICXML_KIND_MAP: dict[str, str] = {
    "major": "",
    "minor": "m",
    "augmented": "aug",
    "diminished": "dim",
    "dominant": "7",
    "major-seventh": "maj7",
    "minor-seventh": "m7",
    "diminished-seventh": "dim7",
    "augmented-seventh": "aug7",
    "half-diminished": "m7-5",
    "major-minor": "mMaj7",
    "major-sixth": "6",
    "minor-sixth": "m6",
    "dominant-ninth": "9",
    "major-ninth": "maj9",
    "minor-ninth": "m9",
    "dominant-11th": "11",
    "major-11th": "maj11",
    "minor-11th": "m11",
    "dominant-13th": "13",
    "major-13th": "maj13",
    "minor-13th": "m13",
    "suspended-second": "sus2",
    "suspended-fourth": "sus4",
    "power": "5",
    "none": "N.C.",
}

ALTER_MAP = {
    -2: "bb",
    -1: "b",
    0: "",
    1: "#",
    2: "##",
}

ENHARMONIC_NORMALIZE = {
    "Cb": "B",
    "Fb": "E",
    "E#": "F",
    "B#": "C",
    "Db": "C#",
    "Gb": "F#",
}


def _strip_ns(tag: str) -> str:
    if "}" in tag:
        return tag.split("}", 1)[1]
    return tag


def _find_child(elem: ET.Element, name: str) -> ET.Element | None:
    for child in elem:
        if _strip_ns(child.tag) == name:
            return child
    return None


def _find_children(elem: ET.Element, name: str) -> list[ET.Element]:
    return [child for child in elem if _strip_ns(child.tag) == name]


def _child_text(elem: ET.Element, name: str) -> str | None:
    child = _find_child(elem, name)
    if child is None or child.text is None:
        return None
    return child.text.strip()


def _format_pitch_step(step: str, alter_text: str | None) -> str:
    alter = 0
    if alter_text:
        try:
            alter = int(round(float(alter_text)))
        except ValueError:
            alter = 0
    raw = f"{step.upper()}{ALTER_MAP.get(alter, '')}"
    return ENHARMONIC_NORMALIZE.get(raw, raw)


def _format_harmony(harmony: ET.Element) -> str | None:
    kind_elem = _find_child(harmony, "kind")
    kind_value = (kind_elem.text or "").strip().lower() if kind_elem is not None else ""
    if kind_value == "none":
        return "N.C."

    root_elem = _find_child(harmony, "root")
    if root_elem is None:
        return None
    root_step = _child_text(root_elem, "root-step")
    if not root_step:
        return None
    root = _format_pitch_step(root_step, _child_text(root_elem, "root-alter"))

    quality = MUSICXML_KIND_MAP.get(kind_value)
    if quality is None:
        kind_text_attr = (kind_elem.attrib.get("text") or "").strip() if kind_elem is not None else ""
        quality = kind_text_attr

    # Handle <degree> modifications such as add9 or 7sus4
    degrees = _find_children(harmony, "degree")
    has_add9 = False
    has_sus4 = False
    for degree in degrees:
        d_type = (_child_text(degree, "degree-type") or "").lower()
        d_value = _child_text(degree, "degree-value") or ""
        d_alter = _child_text(degree, "degree-alter") or "0"
        if d_type == "add" and d_value == "9" and d_alter in {"0", ""}:
            has_add9 = True
        if d_type == "add" and d_value == "4" and d_alter in {"0", ""}:
            has_sus4 = True
    if has_add9 and quality == "":
        quality = "add9"
    elif has_sus4 and quality == "7":
        quality = "7sus4"

    bass_suffix = ""
    bass_elem = _find_child(harmony, "bass")
    if bass_elem is not None:
        bass_step = _child_text(bass_elem, "bass-step")
        if bass_step:
            bass = _format_pitch_step(bass_step, _child_text(bass_elem, "bass-alter"))
            if bass != root:
                bass_suffix = f"/{bass}"

    return f"{root}{quality}{bass_suffix}"


def _extract_tempo_from_element(elem: ET.Element) -> float | None:
    if _strip_ns(elem.tag) == "sound":
        tempo_attr = elem.attrib.get("tempo")
        if tempo_attr:
            try:
                tempo = float(tempo_attr)
                if 20.0 <= tempo <= 400.0:
                    return tempo
            except ValueError:
                pass
    for child in elem.iter():
        if _strip_ns(child.tag) == "sound" and "tempo" in child.attrib:
            try:
                tempo = float(child.attrib["tempo"])
                if 20.0 <= tempo <= 400.0:
                    return tempo
            except ValueError:
                pass
        if _strip_ns(child.tag) == "per-minute" and child.text:
            try:
                tempo = float(child.text.strip())
                if 20.0 <= tempo <= 400.0:
                    return tempo
            except ValueError:
                pass
    return None


def parse_musicxml_chords(xml_text: str) -> tuple[int | None, str | None, list[tuple[float, str]]]:
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError as exc:
        raise RuntimeError(f"AudioClear の MusicXML を解析できませんでした: {exc}") from exc

    parts = _find_children(root, "part")
    if not parts:
        return None, None, []

    part = parts[0]
    divisions = 1.0
    tempo = 120.0
    detected_bpm: int | None = None
    detected_key: str | None = None
    current_time = 0.0
    chords: list[tuple[float, str]] = []

    for measure in _find_children(part, "measure"):
        measure_start = current_time
        measure_max_time = current_time
        cursor_time = measure_start

        for elem in measure:
            tag = _strip_ns(elem.tag)
            if tag == "attributes":
                div_text = _child_text(elem, "divisions")
                if div_text:
                    try:
                        parsed_div = float(div_text)
                        if parsed_div > 0:
                            divisions = parsed_div
                    except ValueError:
                        pass
                key_elem = _find_child(elem, "key")
                if key_elem is not None and detected_key is None:
                    fifths_text = _child_text(key_elem, "fifths")
                    mode = (_child_text(key_elem, "mode") or "major").lower()
                    if fifths_text is not None:
                        try:
                            fifths = int(fifths_text)
                            table = FIFTHS_TO_MINOR_KEY if mode == "minor" else FIFTHS_TO_MAJOR_KEY
                            raw_key = table.get(fifths)
                            if raw_key:
                                detected_key = ENHARMONIC_NORMALIZE.get(raw_key, raw_key)
                        except ValueError:
                            pass
            elif tag in {"direction", "sound"}:
                found_tempo = _extract_tempo_from_element(elem)
                if found_tempo is not None:
                    tempo = found_tempo
                    if detected_bpm is None:
                        detected_bpm = int(round(found_tempo))
            elif tag == "harmony":
                chord_name = _format_harmony(elem)
                if chord_name:
                    offset_sec = 0.0
                    offset_text = _child_text(elem, "offset")
                    if offset_text:
                        try:
                            offset_sec = (float(offset_text) / divisions) * (60.0 / tempo)
                        except ValueError:
                            offset_sec = 0.0
                    timestamp = max(0.0, round(cursor_time + offset_sec, 2))
                    if not chords or chords[-1][1] != chord_name or abs(chords[-1][0] - timestamp) > 0.05:
                        if chords and chords[-1][1] == chord_name:
                            continue
                        chords.append((timestamp, chord_name))
            elif tag == "note":
                if _find_child(elem, "chord") is not None or _find_child(elem, "grace") is not None:
                    continue
                dur_text = _child_text(elem, "duration")
                if dur_text:
                    try:
                        cursor_time += (float(dur_text) / divisions) * (60.0 / tempo)
                        if cursor_time > measure_max_time:
                            measure_max_time = cursor_time
                    except ValueError:
                        pass
            elif tag == "forward":
                dur_text = _child_text(elem, "duration")
                if dur_text:
                    try:
                        cursor_time += (float(dur_text) / divisions) * (60.0 / tempo)
                        if cursor_time > measure_max_time:
                            measure_max_time = cursor_time
                    except ValueError:
                        pass
            elif tag == "backup":
                dur_text = _child_text(elem, "duration")
                if dur_text:
                    try:
                        cursor_time = max(measure_start, cursor_time - (float(dur_text) / divisions) * (60.0 / tempo))
                    except ValueError:
                        pass

        current_time = measure_max_time

    return detected_bpm, detected_key, chords


def _extract_error_message(response: requests.Response) -> str:
    try:
        payload = response.json()
        if isinstance(payload, dict):
            err = payload.get("error")
            if isinstance(err, dict) and isinstance(err.get("message"), str):
                return err["message"]
            if isinstance(payload.get("detail"), str):
                return payload["detail"]
    except ValueError:
        pass
    return response.text.strip()[:300] or f"HTTP {response.status_code}"


def _raise_for_audioclear_status(response: requests.Response, action: str) -> None:
    if response.ok:
        return
    detail = _extract_error_message(response)
    if response.status_code == 401:
        raise RuntimeError(f"AudioClear APIキーが無効です。設定を確認してください ({detail})")
    if response.status_code == 402:
        raise RuntimeError(f"AudioClear のウォレット残高が不足しているか、利用上限に達しています ({detail})")
    if response.status_code == 403:
        raise RuntimeError(f"AudioClear APIキーにこの機能の権限がありません ({detail})")
    if response.status_code == 429:
        raise RuntimeError(f"AudioClear の同時実行数またはレート制限に達しました。少し待って再試行してください ({detail})")
    raise RuntimeError(f"AudioClear {action}に失敗しました ({response.status_code}): {detail}")


def fetch_account_balance(api_key: str) -> dict[str, Any]:
    token = api_key.strip()
    if not token:
        raise RuntimeError("AudioClear APIキーを入力してください")
    try:
        response = requests.get(
            f"{AUDIOCLEAR_API_BASE}/v1/account/balance",
            headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
            timeout=20,
        )
    except requests.RequestException as exc:
        raise RuntimeError(f"AudioClear に接続できませんでした: {exc}") from exc
    _raise_for_audioclear_status(response, "残高確認")
    data = response.json()
    if not isinstance(data, dict):
        raise RuntimeError("AudioClear の残高レスポンス形式が不正です")
    return data


def run_chord_finder(
    wav_path: Path,
    api_key: str,
    *,
    cancel_check: Callable[[], bool] | None = None,
    stage_cb: Callable[[int, str], None] | None = None,
    idempotency_key: str | None = None,
    poll_interval: float = 2.0,
    timeout_seconds: float = 300.0,
) -> tuple[int | None, str | None, list[tuple[float, str]]]:
    token = api_key.strip()
    if not token:
        raise RuntimeError("AudioClear APIキーが設定されていません。メニューの「AudioClear設定」からAPIキーを入力してください")

    def check_cancelled() -> None:
        if cancel_check and cancel_check():
            raise InterruptedError("AudioClear 解析がキャンセルされました")

    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    size_bytes = wav_path.stat().st_size
    if size_bytes <= 0:
        raise RuntimeError("アップロードする音声ファイルが空です")

    upload_id: str | None = None
    remote_job_id: str | None = None
    try:
        check_cancelled()
        if stage_cb:
            stage_cb(74, "AudioClearへ音声をアップロード中…")
        create_upload_resp = requests.post(
            f"{AUDIOCLEAR_API_BASE}/v1/uploads",
            headers={**headers, "Content-Type": "application/json"},
            json={"filename": wav_path.name, "size_bytes": size_bytes, "content_type": "audio/wav"},
            timeout=30,
        )
        _raise_for_audioclear_status(create_upload_resp, "アップロード準備")
        upload_data = create_upload_resp.json()
        upload_id = str(upload_data["upload_id"])
        upload_url = str(upload_data["upload_url"])
        put_headers = dict(upload_data.get("upload_headers") or {})
        put_headers.setdefault("Content-Type", "audio/wav")
        put_headers["Content-Length"] = str(size_bytes)

        check_cancelled()
        with wav_path.open("rb") as audio_stream:
            put_resp = requests.put(upload_url, headers=put_headers, data=audio_stream, timeout=180)
        if not put_resp.ok:
            raise RuntimeError(f"AudioClear への音声アップロードに失敗しました ({put_resp.status_code})")

        check_cancelled()
        if stage_cb:
            stage_cb(80, "AudioClear Chord Finder でコード進行を解析中…")
        job_headers = {**headers, "Content-Type": "application/json"}
        if idempotency_key:
            job_headers["Idempotency-Key"] = idempotency_key[:128]
        create_job_resp = requests.post(
            f"{AUDIOCLEAR_API_BASE}/v1/chord-finder",
            headers=job_headers,
            json={"upload_id": upload_id},
            timeout=30,
        )
        _raise_for_audioclear_status(create_job_resp, "コード解析ジョブ作成")
        job_data = create_job_resp.json()
        remote_job_id = str(job_data["id"])

        deadline = time.monotonic() + timeout_seconds
        poll_count = 0
        while True:
            check_cancelled()
            status = str(job_data.get("status", ""))
            if status == "completed":
                break
            if status == "failed":
                err = job_data.get("error") or {}
                message = err.get("message") if isinstance(err, dict) else str(err)
                raise RuntimeError(f"AudioClear のコード解析に失敗しました: {message or '原因不明'}")
            if time.monotonic() >= deadline:
                raise RuntimeError("AudioClear のコード解析がタイムアウトしました")

            poll_count += 1
            if stage_cb:
                stage_cb(min(93, 80 + poll_count * 2), "AudioClear Chord Finder でコード進行を解析中…")

            slept = 0.0
            while slept < poll_interval:
                check_cancelled()
                step = min(0.25, poll_interval - slept)
                time.sleep(step)
                slept += step

            poll_resp = requests.get(
                f"{AUDIOCLEAR_API_BASE}/v1/jobs/{remote_job_id}",
                headers=headers,
                timeout=30,
            )
            _raise_for_audioclear_status(poll_resp, "ジョブ状態取得")
            job_data = poll_resp.json()

        output = job_data.get("output") or {}
        musicxml_url = output.get("musicxml") or output.get("musicxml_url") or output.get("download_url")
        if not isinstance(musicxml_url, str) or not musicxml_url:
            raise RuntimeError("AudioClear の解析結果に MusicXML URL が含まれていません")

        check_cancelled()
        if stage_cb:
            stage_cb(95, "解析結果のコード譜を読み込み中…")
        xml_resp = requests.get(musicxml_url, timeout=60)
        if not xml_resp.ok:
            raise RuntimeError(f"AudioClear の MusicXML ダウンロードに失敗しました ({xml_resp.status_code})")
        return parse_musicxml_chords(xml_resp.text)
    except requests.RequestException as exc:
        raise RuntimeError(f"AudioClear API 通信エラー: {exc}") from exc
    finally:
        # Best-effort cleanup of uploaded audio and hosted output files on AudioClear
        if upload_id:
            try:
                requests.delete(f"{AUDIOCLEAR_API_BASE}/v1/uploads/{upload_id}", headers=headers, timeout=10)
            except requests.RequestException:
                pass
        if remote_job_id:
            try:
                requests.delete(f"{AUDIOCLEAR_API_BASE}/v1/jobs/{remote_job_id}/files", headers=headers, timeout=10)
            except requests.RequestException:
                pass
