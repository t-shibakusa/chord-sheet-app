# 弾き語り譜面アプリ

ChordPro形式の譜面編集・表示・トランスポーズ・カポ提案・運指図・自動スクロール・音声／画像解析・セットリスト・ローカル保存に対応するデスクトップ（Tauri v2）／Web／モバイル（Capacitor Android）アプリです。

## 現在の開発状況

**Phase 3 完了・練習／本番機能および E2E テスト整備済み**

- **Phase 1**: ChordPro編集・表示・移調・カポ（0〜9）・カポ自動提案・運指図・曲メモ／チューニング・テキスト譜面一括変換・ローカル保存・変更履歴・ゴミ箱・バックアップ・単曲／セットリスト印刷 実装済み。
- **Phase 2**: `{time:}` 連動スクロール・時刻タップ同期・BPMスクロール・再生速度変更・A-B区間リピート・メトロノーム（Web Audio API）・3秒カウントイン・手動スクロール一時停止・Wake Lock 自動再取得・YouTube／音源の右ペイン設定／解除・演奏モード・2段組表示・ダークモード・Bluetooth フットペダル対応 実装済み。
- **Phase 3**: FastAPI 解析サーバー・YouTube（`yt-dlp`＋`yt-dlp-ejs`＋Node.jsランタイム自動検出）／ローカル音声解析・AudioClear Chord Finder API 連携・複数画像ファイル対応＆連続 `Ctrl+V` 貼り付け OCR・アイドル時 Whisper モデル自動解放＆CPUスレッド制御・APIトークン認証・キャンセル時プロセス即停止 実装済み。
- **品質保証**: `oxlint`・Vitest 単体テスト（29 ファイル / 143 テスト）・Python 単体テスト（30 テスト）・Playwright 実ブラウザ E2E テスト（`npm run test:e2e`）・ErrorBoundary によるクラッシュ保護を整備済み。

## 主な実装済み機能

- **環境・基盤**: React 18 + TypeScript + Vite / Tailwind CSS / Zustand（編集中ドラフト・保存状態・ゴミ箱を一元管理）/ Dexie.js（IndexedDB v4: songs / library / history / setlists / songAudio）/ Tauri v2 / Capacitor Android
- **ChordProパーサー・編集支援**:
  - コード・歌詞・コメント・行頭タイムタグ（`{time: 秒}`）・複数／行中ルビ（`{ruby: 漢字|ふりがな}`）・反復記号（`|:` / `:|`）・小節線（`|`）・シンコペーション（`>[C]`）・`[N.C.]`・未知ディレクティブの安全な非表示処理
  - `Alt + ← / →` でカーソル付近の `[コード]` を 1 文字ずつ左右移動、選択文字へのワンクリック「ルビ」挿入
  - **テキスト譜面を ChordPro 変換**: 「上にコード行・下に歌詞行」の貼り付けテキストをワンクリックで `[C]歌詞[G]歌詞` 形式へ変換
  - **コード側の時刻タグ整理**: 既存譜面内の冗長なコード側 `{time:}` を 1 クリックで行頭時刻のみへ整理
  - 曲ごとの **チューニング**（レギュラー / 半音下げ / Drop D / DADGAD 等）および **演奏メモ**（ビューア・印刷・`.cho`/`.txt` 入出力対応）
- **移調・カポ提案・運指図・コードパレット**:
  - 12半音トランスポーズ、カポ（0〜9）、BPM（30〜300）、実音／押さえ方キーガイド表示
  - **おすすめカポ提案（かんたんコード化）**: 曲内のコードからバレーコードが最少になるカポ位置を自動ランキング・ワンクリック適用
  - 16種類のコードクオリティ（`maj7`・`sus2`・`dim`・`dim7`・`aug`・`mMaj7` を含む）× 全12ルート＋定番分数コード120種以上の個別フォーム＆全2,112通りの分数コード（12ルート×16クオリティ×11ベース音）をパレット・SVGuitar 運指図で網羅（6弦/5弦/4弦ベースの複数ポジション切替に対応）
- **練習・演奏・セットリスト**:
  - **右ペインでの YouTube URL／音声ファイルのあと付け設定・変更・解除**（Web / Tauri 両対応）
  - **再生速度変更**（`0.5x / 0.75x / 0.9x / 1x / 1.25x`）および **A-B 区間リピート**（ローカル音源・YouTube 両対応）
  - **軽量メトロノーム**（Web Audio API・BPM リアルタイム連動・3秒カウントイン音付き）
  - **時刻タップ同期**: 音源を再生しながら Space / ボタンで行ごとに `{time:}` を打刻可能
  - **演奏モード（フォーカス表示）**・**2段組（見開き）表示**・**ダークモード**・文字サイズ（`A- / A+`）・フォント切替（ゴシック / 等幅 / 手書き風）
  - **セットリスト機能**: 複数セットリストの作成・曲順並び替え・演奏モードでの曲送り（`[` / `]`・`Shift + PgUp/PgDn`）・セットリストまとめて印刷
  - **Bluetooth フットペダル対応**: `PageDown / PageUp` を「半画面ページ送り」または「自動スクロール開始/停止」に切替可能
- **自動保存・終了時保護・変更履歴・ゴミ箱・同期**:
  - 自動保存 ON/OFF 切替、Tauri 終了時自動保存（`onCloseRequested`）、ブラウザ `beforeunload` 保護
  - 変更履歴（各曲30件）・ゴミ箱（復元／完全削除）・JSON 全体バックアップ／復元
  - ローカル Wi-Fi 同期（論理削除トゥームストーン伝播・競合の個別解決 UI）
- **音声・YouTube解析 & 複数画像 OCR**:
  - FastAPI 解析サーバーによる YouTube（`yt-dlp` + `yt-dlp-ejs` + Node.js JS ランタイム自動検出）およびローカル音声・動画解析（`faster-whisper` small + `librosa`）
  - **AudioClear Chord Finder API 連携**（`/v1/chord-finder`・MusicXML 4.0 解析・残高確認・API キーはブラウザローカルまたは環境変数 `AUDIOCLEAR_API_KEY` に保持）
  - 工程ごとの細かい進捗％・ステータス表示、および別コードモデル間の歌詞キャッシュ再利用
  - **複数画像対応 OCR**（単独「画像からコード・歌詞解析」および解析時「歌詞画像を使う」の両対応）：複数選択・ドロップ・解析中でも止めない連続 `Ctrl+V` 貼り付け、1枚目からの順次結合、サムネイル一覧でのワンクリック解除・並べ替え・再試行
  - アイドル時の Whisper モデル自動解放（`CHORD_SHEET_WHISPER_IDLE_SECONDS`、既定 600 秒）と CPU スレッド制限（`CHORD_SHEET_CPU_THREADS`）
- **セキュリティ・安定性**:
  - Windows 同梱版では起動ごとのランダム API トークンを `X-Chord-Sheet-Token` で検証（開発時も `CHORD_SHEET_API_TOKEN` で有効化可能）
  - `index.html` の日本語指定＆自動翻訳抑止（`lang="ja" translate="no"`）と `ErrorBoundary` によるクラッシュ保護

## プロジェクト構成

```text
src/
  core/
    analysisSong.ts / .test.ts    # 解析結果→譜面生成・未保存差分判定
    autoSave.ts / .test.ts        # 自動保存ディレイ・履歴作成条件
    capoSuggest.ts / .test.ts     # バレーコード判定・おすすめカポ提案
    chordDict.ts / .test.ts       # 16クオリティ×12ルート＋分数コード全2,112通りの運指辞書・ソルバー
    deviceId.ts                   # 端末IDの生成・永続化
    editor.ts / .test.ts          # コメント／ルビ挿入・コード左右移動・時刻タップ打刻
    fileFormat.ts / .test.ts      # .cho/.txt 入出力（tuning / memo 含む）
    library.ts / .test.ts         # フォルダ階層・並び順管理
    mediaLoop.ts / .test.ts       # 再生速度・A-B区間リピート判定
    mediaPlayback.ts / .test.ts   # 音源シーク再生
    multiImageOcr.ts / .test.ts   # 複数画像検証・クリップボード抽出・順次結合
    ocrSheet.ts / .test.ts        # 画像／テキスト譜面のコード判定・ChordPro変換
    parser.ts / .test.ts          # ChordProパーサー・コード側時刻タグ整理
    scrollEngine.ts / .test.ts    # BPMスクロール＆{time:}連動スクロール計算
    setlist.ts / .test.ts         # セットリスト操作・曲送り
    songBackup.ts / .test.ts      # JSONバックアップ検証・複製
    syncMerge.ts / .test.ts       # 削除伝播・競合検出付き同期マージ
    transpose.ts / .test.ts       # 12半音移調
    uiPrefs.ts / .test.ts         # テーマ・2段組・ペダル・フォント等のUI設定永続化
    youtube.ts / .test.ts         # YouTube URL／動画ID解析
  components/
    Diagram/ChordDiagram.tsx      # SVGuitar運指図
    Sync/SyncModal.tsx            # ローカルWi-Fi同期・競合解決モーダル
    YoutubePlayer/YoutubePlayer.tsx
    AudioClearModal.tsx           # AudioClear APIキー設定・残高確認モーダル
    BackupRestoreModal.tsx        # DB復元モーダル
    CapoSuggestModal.tsx          # おすすめカポ提案モーダル
    ErrorBoundary.tsx             # ランタイムエラー保護UI
    HistoryModal.tsx              # 変更履歴モーダル
    ImageSheetModal.tsx           # 複数画像対応 コード／歌詞解析モーダル
    LibrarySidebar.tsx            # フォルダ・検索・ゴミ箱付きサイドバー
    LyricsImageModal.tsx          # 複数画像対応 歌詞画像指定モーダル
    PrintSheet.tsx                # 単曲／セットリスト一括印刷ビュー
    SetlistModal.tsx              # セットリスト管理・演奏開始・まとめ印刷モーダル
    ShortcutsModal.tsx            # ショートカット一覧・フットペダル設定モーダル
    SongLines.tsx / .test.tsx     # 譜面ビューア・印刷行レンダラー
    TextSheetImportModal.tsx      # テキスト譜面→ChordPro変換モーダル
    TrashModal.tsx                # ゴミ箱（復元・完全削除）モーダル
    WindowControls.tsx            # Tauriカスタムウィンドウボタン
  db/songDb.ts                    # Dexie IndexedDB（songs / library / history / setlists / songAudio）
  hooks/
    useAutoScroll.ts              # {time:}連動・BPM自動スクロール・Wake Lock再取得
    useCloseSave.ts               # Tauri終了時保存＆ブラウザbeforeunload保護
    useKeyboardShortcuts.ts       # ショートカット・フットペダル・タップ同期キー制御
  services/
    analysisApi.ts / .test.ts     # 解析APIクライアント（トークン認証・AudioClear・OCR対応）
    localAudio.ts / .test.ts      # ローカル音源読み込み
    metronome.ts / .test.ts       # Web Audio API 軽量メトロノーム
    syncApi.ts                    # 同期HTTPクライアント
  store/
    usePlayerStore.ts / .test.ts  # 再生状態・スクロール倍率ストア
    useSongStore.ts / .test.ts    # 譜面一覧・編集中ドラフト・ゴミ箱・保存キュー一元管理
e2e/
  app.spec.ts                     # Playwright 実ブラウザ E2E テスト
backend/
  main.py                         # FastAPI解析サーバー（キャンセル停止・アイドル解放・OCR・トークン認証）
  audioclear.py                   # AudioClear Chord Finder API クライアント＆MusicXMLパーサー
  server.py                       # Windows同梱版エントリポイント
  ocr.ps1                         # Windows日本語OCR（行・単語座標付きJSON出力）
  prepare-bundle.ps1              # Windows配布バンドル作成スクリプト
  test_analysis.py                # Python単体テスト
src-tauri/                        # Tauri v2 デスクトップアプリ
android/                          # Capacitor Androidプロジェクト
```

## 開発・テスト手順

### 前提ツール
- **Node.js**（フロントエンド開発および `yt-dlp` の YouTube JS チャレンジ実行にも使用）
- **Python 3.12+**（`pip install -r backend/requirements.txt`）
- **FFmpeg**（YouTube／音声ファイルの 16kHz WAV 変換に使用）

### フロントエンド（lint・単体テスト・ビルド・開発サーバー）

```powershell
cd "c:\devs\chord-sheet-app"
npm run lint
npm test
npm run build
npm run dev -- --host 127.0.0.1
```

### 実ブラウザ E2E テスト（Playwright）

```powershell
npm run test:e2e
```

### Python 解析サーバー（単体テスト・起動）

```powershell
python -m unittest backend.test_analysis -v
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

利用可能な環境変数（任意）:
- `AUDIOCLEAR_API_KEY`: AudioClear Chord Finder の API キー（画面の「AudioClear設定」からも設定可能）
- `CHORD_SHEET_API_TOKEN`: ローカル解析 API 認証トークン
- `CHORD_SHEET_CPU_THREADS`: Whisper 推論時の CPU スレッド上限（未指定時はコア数の半分、最大 4）
- `CHORD_SHEET_WHISPER_IDLE_SECONDS`: Whisper モデル自動解放までのアイドル秒数（既定 `600`）

### Tauri / Android ビルド

```powershell
# Windows デスクトップ版インストーラー（NSIS）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\backend\prepare-bundle.ps1
npm run tauri:build

# Android APK（Java 21 + Android SDK が必要）
npx cap sync android
.\android\gradlew.bat -p .\android assembleDebug
```

## 残タスク・実機検証項目

- [x] Node.js / Python 環境での全単体テスト・ビルド・Playwright 実ブラウザ E2E テスト通過
- [ ] Tauri デスクトップ実機ビルド（`cargo check` / `npm run tauri:build`）および終了時自動保存の確認
- [ ] Android エミュレーター／実機での WebView メモリ対策・クラッシュ検証
- [ ] ローカル Wi-Fi 同期サーバーとの実運用テスト（競合解決・削除伝播の実機確認）

## 既知の制約

- 画像 OCR（`/api/ocr`・`/api/ocr-sheet`）は Windows の日本語 OCR（WinRT）を使用するため、Windows 解析サーバーで利用できます。
- Web ブラウザ版でのローカル音声ファイル選択はブラウザのセキュリティ制約によりセッション内のみ有効です（譜面ごとのファイルパス記憶は Tauri デスクトップ版で対応）。
