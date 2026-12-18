# 弾き語り譜面アプリ

ChordPro形式の譜面編集・表示・トランスポーズ・運指図・自動スクロール・音声／画像解析・ローカル保存に対応するデスクトップ（Tauri v2）／Web／モバイル（Capacitor Android）アプリです。

## 現在の開発状況

**Phase 3: Python解析パイプライン・運用安定化フェーズ**

- Phase 1（ChordPro編集・表示・移調・カポ・運指図・ローカル保存・バックアップ・削除／ゴミ箱復元・印刷）は主要機能実装済み。
- Phase 2（`{time:}` 連動スクロール・BPMスクロール・手動スクロール一時停止・Wake Lock 自動再取得・YouTube／音源再生連動）実装済み。
- Phase 3（FastAPI 解析サーバー・YouTube／ローカル音声解析・単独の画像コード／歌詞OCR解析・APIトークン認証・キャンセル時プロセス即停止）実装済み。実機受入テスト・Androidメモリ対策が今後の検証項目です。

## 主な実装済み機能

- **環境・基盤**: React 18 + TypeScript + Vite / Tailwind CSS / Zustand（編集中ドラフト・保存状態・ゴミ箱を一元管理）/ Dexie.js（IndexedDB）/ Tauri v2 / Capacitor Android
- **ChordProパーサー・表示**:
  - コード・歌詞・コメント・タイムタグ（`{time: 秒}`）・複数／行中ルビ（`{ruby: 漢字|ふりがな}`）・反復記号（`|:` / `:|`）・小節線（`|`）・シンコペーション（`>[C]`）・`[N.C.]`・未知メタディレクティブの安全な非表示処理
  - 単独行の `[F]` や `[N.C.]` はコードとして表示。`[A]` のようなコード名と重なる見出しは `{comment: A}` と入力
- **移調・カポ・運指図・コードパレット**:
  - 12半音トランスポーズ、カポ（0〜7）、BPM（30〜300）
  - 16種類のコードクオリティ（メジャー、`m`、`7`、`maj7`、`m7`、`m7-5`、`sus4`、`7sus4`、`add9`、`6`、`m6`、`sus2`、`dim`、`dim7`、`aug`、`mMaj7`）× 全12ルートをコードパレットおよび運指辞書（SVGuitar・ローコード／5弦・6弦ルート切替）で網羅
  - 分数コード（オンコード）入力および主要39種の運指図（同音異名対応）
- **自動保存・終了時保護・変更履歴・ゴミ箱**:
  - 自動保存の ON / OFF 切替（設定バーで切替可能、未保存インジケーター表示）
  - 自動保存 ON 時は入力停止10秒／最大60秒間隔で保存。印刷用DOMは印刷時のみ生成し、入力負荷を抑制
  - 終了時保護：Tauriデスクトップ版は `onCloseRequested` で未保存ドラフトを保存してから終了（ウィンドウ位置・サイズも復元）。ブラウザ版は `beforeunload` で未保存警告を表示
  - 変更履歴（各譜面最新30件、ローカル端末のみ保存）と復元
  - 論理削除した譜面を「ゴミ箱」から復元、または履歴・フォルダ・音源紐付けを含めて完全削除
- **ライブラリ管理・バックアップ・印刷**:
  - フォルダ階層・並び替え（ドラッグ＆ドロップ／メニュー）・曲名／アーティスト検索
  - `.cho` / `.txt` の単曲インポート・エクスポート、クリップボードコピー
  - JSONによるDB全体のバックアップ（追加／置き換え復元）
  - 印刷出力（キー・移調・カポ・BPMと使用コードの運指図を印刷時のみ展開）
- **再生・自動スクロール・Wake Lock**:
  - YouTube埋め込みプレイヤーおよびローカル音源再生（Windowsデスクトップ版は譜面ごとの音源パスを記憶）
  - `{time:}` 付きの譜面では、ローカル音源・YouTubeの再生時刻または自動スクロールの仮想クロックに連動して現在行をハイライト＆スムーズ追従。`{time:}` のない譜面は BPM×速度倍率でスクロール
  - スクロール速度倍率（`0.5x〜3.0x`）は設定バーの `−` / `＋` ボタンおよび上下キーで変更可能
  - タブ復帰（`visibilitychange`）時の Wake Lock 自動再取得
- **音声・YouTube解析 & 単独の画像コード／歌詞解析**:
  - FastAPI解析サーバーによる YouTube（`yt-dlp`）およびローカル音声・動画解析（`faster-whisper` smallモデルによる歌詞＋`librosa`によるBPM・キー推定。コード自動推定は精度上の理由で画面既定を `none` とし、API側の `simple`/`btc` 実装・キャッシュは保持）
  - **単独「画像からコード・歌詞解析」**（ヘッダー「画像から譜面作成」または「ファイル」→「画像から譜面作成…」）：Windows日本語OCR（行・単語座標付き）で画像からコード行＋歌詞行を自動判定して ChordPro 形式へ変換し、コードが無ければ歌詞のみで新規譜面を作成（ドラッグ＆ドロップ・貼り付け対応、PNG/JPEG/BMP/GIF/TIFF・10MB以下）
  - 音声・YouTube解析前の歌詞画像指定＋音声時刻照合にも対応
  - キャンセル時は `ffmpeg` / `crispasr` サブプロセス、`yt-dlp`、`faster-whisper` の処理ループを即停止。Whisperモデルはメモリにキャッシュ再利用し、完了ジョブはTTLで自動掃除
- **ローカルWi-Fi同期**:
  - 削除状態（論理削除トゥームストーン）を含めて送受信
  - リビジョン・更新日時・別端末競合のルールを画面表示し、検出された競合を「ローカル版を採用 / リモート版を採用」で個別解決可能
- **セキュリティ**:
  - Windows同梱版ではTauri起動ごとにランダムなAPIトークンを生成して解析サーバーへ渡し、`X-Chord-Sheet-Token` ヘッダで検証（開発サーバーでも `CHORD_SHEET_API_TOKEN` で有効化可能）
  - `src-tauri/tauri.conf.json` に YouTube埋め込み・ローカルAPI・asset再生に必要な範囲の CSP を設定

## プロジェクト構成

```text
src/
  core/
    analysisSong.ts / .test.ts    # 解析結果→譜面生成・未保存差分判定
    autoSave.ts / .test.ts        # 自動保存ディレイ・履歴作成条件
    chordDict.ts / .test.ts       # 16クオリティ×12ルート＋分数コード39種の運指辞書
    deviceId.ts                   # 端末IDの生成・永続化
    editor.ts / .test.ts          # コメント挿入ヘルパー
    fileFormat.ts / .test.ts      # .cho/.txt 入出力
    library.ts / .test.ts         # フォルダ階層・並び順管理
    mediaPlayback.ts / .test.ts   # 音源シーク再生
    ocrSheet.ts / .test.ts        # 画像OCR結果のコード／歌詞自動判定・ChordPro変換
    parser.ts / .test.ts          # ChordProパーサー（ルビ・反復・小節線・N.C.対応）
    scrollEngine.ts / .test.ts    # BPMスクロール＆{time:}連動スクロール計算
    songBackup.ts / .test.ts      # JSONバックアップ検証・複製
    syncMerge.ts / .test.ts       # 削除伝播・競合検出付き同期マージ
    transpose.ts / .test.ts       # 12半音移調
    youtube.ts / .test.ts         # YouTube URL解析
  components/
    Diagram/ChordDiagram.tsx      # SVGuitar運指図
    Sync/SyncModal.tsx            # ローカルWi-Fi同期・競合解決モーダル
    YoutubePlayer/YoutubePlayer.tsx
    BackupRestoreModal.tsx        # DB復元モーダル
    HistoryModal.tsx              # 変更履歴モーダル
    ImageSheetModal.tsx           # 単独の画像コード／歌詞解析モーダル
    LibrarySidebar.tsx            # フォルダ・検索・ゴミ箱付きサイドバー
    LyricsImageModal.tsx          # 音声解析用 歌詞画像指定モーダル
    PrintSheet.tsx                # 印刷時のみ描画する譜面＆運指図ビュー
    SongLines.tsx / .test.tsx     # 譜面ビューア・印刷行レンダラー
    TrashModal.tsx                # ゴミ箱（復元・完全削除）モーダル
    WindowControls.tsx            # Tauriカスタムウィンドウボタン
  db/songDb.ts                    # Dexie IndexedDB（songs / library / history / songAudio）
  hooks/
    useAutoScroll.ts              # {time:}連動・BPM自動スクロール・Wake Lock再取得
    useCloseSave.ts               # Tauri終了時保存＆ブラウザbeforeunload保護
    useKeyboardShortcuts.ts       # ショートカットキー
  services/
    analysisApi.ts / .test.ts     # 解析APIクライアント（トークン認証・OCR対応）
    localAudio.ts / .test.ts      # ローカル音源読み込み
    syncApi.ts                    # 同期HTTPクライアント（URL検証・タイムアウト付き）
  store/
    usePlayerStore.ts / .test.ts  # 再生状態・スクロール倍率ストア
    useSongStore.ts / .test.ts    # 譜面一覧・編集中ドラフト・ゴミ箱・保存キュー一元管理
  types/
    api.ts, song.ts
  App.tsx
src-tauri/
  tauri.conf.json
  capabilities/default.json
  src/lib.rs
backend/
  main.py                         # FastAPI解析サーバー（キャンセル停止・モデル再利用・OCR・トークン認証）
  server.py                       # Windows同梱版エントリポイント
  ocr.ps1                         # Windows日本語OCR（行・単語座標付きJSON出力）
  prepare-bundle.ps1              # Windows配布バンドル作成スクリプト
  test_analysis.py                # Python単体テスト
android/                          # Capacitor Androidプロジェクト
```

## 開発・テスト手順

```powershell
cd "c:\devs\chord-sheet-app"
npm run lint
npm test
npm run build
npm run dev -- --host 127.0.0.1
```

Python解析サーバーの単体テストおよび起動:

```powershell
python -m unittest backend.test_analysis -v
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

開発サーバーでもローカルAPI認証を有効にする場合は、任意のトークンを環境変数に設定します:

```powershell
$env:CHORD_SHEET_API_TOKEN="<任意のランダム文字列>"
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Tauriデバッグビルド／Windowsインストーラー（NSIS）ビルド:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\backend\prepare-bundle.ps1
npm run tauri:build
```

Android APKビルド（Java 21 + Android SDK が必要）:

```powershell
npx cap sync android
.\android\gradlew.bat -p .\android assembleDebug
```

## 残タスク・実機検証項目

- [ ] Node.js / Python / Rust 環境での全テスト・ビルド実行確認（`npm run lint`, `npm test`, `npm run build`, `python -m unittest backend.test_analysis -v`, `cargo check`）
- [ ] Windowsデスクトップ実機確認（終了時自動保存、単独画像コード／歌詞OCR、ゴミ箱復元、解析キャンセル即停止）
- [ ] Androidエミュレーター／実機でのWebViewメモリ対策・クラッシュ検証
- [ ] ローカルWi-Fi同期サーバーとの実運用テスト（競合解決・削除伝播の実機確認）
- [ ] ダークモード対応（必要に応じて）

## 既知の制約

- 画像OCR（`/api/ocr`・`/api/ocr-sheet`）は Windows の日本語OCR（WinRT）を使用するため、Windows解析サーバーで利用できます。
- BTCコード推定を利用する場合は、[CrispASR](https://github.com/CrispStrobe/CrispASR) および [BTC GGUFモデル](https://huggingface.co/cstr/btc-chords-GGUF)（**CC BY-NC-SA 4.0**）のライセンスを確認のうえ `backend\btc-runtime` に手動配置してください。
- 開発用の Capacitor CLI が依存する `tar` にセキュリティ警告が残っているため、信頼できないアーカイブをビルド処理に渡さないでください。
