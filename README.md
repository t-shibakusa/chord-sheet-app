# 弾き語り譜面アプリ

ChordPro形式の譜面編集・表示・トランスポーズ・運指図・ローカル保存を段階的に実装するデスクトップ／モバイル対応アプリです。

## 現在のフェーズ

**Phase 3: Python解析パイプライン（作業中）**

Phase 1の主要機能は実装済みです。Phase 2では、BPM連動スクロール、手動スクロール停止、Wake Lockを実装中です。

Phase 1の主要機能は実装済みですが、受入テストと追加検証が残っています。

Android SDKを設定し、Android debug APKのビルドとエミュレーターでの起動・画面表示を確認しました。エミュレーターでメモリ不足による終了とWebViewのクラッシュが記録されており、引き続き確認が必要です。

## 実装済み

- React 18 + TypeScript + Vite環境
- Tailwind CSSの導入
- Tauri v2のネイティブ構成
- Dexie.jsによるIndexedDB楽曲ストレージ
- Zustandによる楽曲一覧・選択状態
- ChordProパーサー
- コード・歌詞・コメント・タイムタグ・反復記号・シンコペーションの基本解析
- 12半音トランスポーズ
- カポ設定
- エディタ／ビューア切替
- 曲名・アーティスト・BPMの編集
- コードパレットからのカーソル位置挿入
- SVGuitarによる運指図表示
- 内蔵コード運指辞書と運指バリエーション切替
- 楽曲の新規作成・保存・選択・論理削除
- Vitestによるパーサー、移調、運指辞書テスト
- フロントエンド本番ビルド
- Tauriデバッグexeのビルド成功
- Capacitor Android debug APKのビルド成功
- `.cho/.txt`ファイルのインポートとエクスポート
- クリップボードへの譜面コピー
- キーボードショートカットの基盤
- 再生状態とスクロール倍率のZustandストア
- YouTube URL解析と埋め込みプレイヤー
- `{time: 秒数}`行クリックによる動画シーク
- 編集・分割・表示モード切替
- FastAPI解析ジョブAPI
- yt-dlp更新API
- faster-whisper／librosa解析パイプライン
- ローカル音声・動画ファイル解析
- PyAV互換版固定: av 14.1.0
- キャッシュ再利用の実機検証
- PC向け3ペインと右ペイン表示切替、編集・分割・表示ボタン
- コードパレットの種類別折りたたみと、m7、m7-5、sus4、7sus4、add9、6、m6の12ルート
- JSONによる譜面データ全体のバックアップと復元

### 譜面のバックアップ

「ファイル」→「エクスポート」でIndexedDB内の全譜面をJSONに保存します。論理削除済みのデータも含まれます。未保存の編集内容は含まれないため、先に保存してください。ファイルには譜面やURLなどのデータが含まれるため、取り扱いに注意してください。

「ファイル」→「インポート」でバックアップを選択し、「追加」または「置き換え」を選べます。追加では各譜面を新しいIDのコピーとして保存します。置き換えでは既存データをすべて削除して復元します。どちらも実行前に確認し、未保存の編集は失われます。単曲の`.cho`・`.txt`読み込みは「開く」、書き出しは「保存・出力」から行います。

譜面一覧の「＋ フォルダ」でルートにフォルダを作成できます。各項目の「⋯」（PCでは右クリックも可）からフォルダ内への移動、順序変更、削除などを行えます。PCではドラッグ＆ドロップでも移動できます。フォルダの中央にドロップするとその中に入り、上下端にドロップすると並び順を変更できます。「ルートにドロップ」の部分へドロップするとルートに移せます。フォルダを削除すると、直下の譜面とフォルダは一つ上の階層へ移動します。新規譜面はルートに保存されます。バックアップにはフォルダと並び順も含まれ、従来のバックアップも復元できます。新しいバックアップは旧バージョンのアプリでは読み込めません。同期では譜面のみを送受信し、フォルダ構成と並び順は端末ごとに保存されます。

右端のアイコンで右ペインを表示・非表示にできます。画面幅が1100 CSSピクセル以上では3ペイン、それ未満では右ペインが中央の下に並びます。再生ボタンは分割・表示モードの譜面の上に表示されます。コードの種類は一度に1つずつ開きます。画面はクリーム色とコーラル色を基調としています。Comic Sansは端末にインストールされている場合に使用し、利用できない文字や端末では代替フォントになります。ウィンドウの最小化・最大化・閉じるボタンはWindowsアプリで表示されます。ブラウザ版ではブラウザのウィンドウ操作を使ってください。

## 未完了のPhase 1タスク

- [ ] 楽曲タイトル・アーティスト編集時の保存競合確認
- [ ] 新規楽曲と既存楽曲の更新動作の実機テスト
- [ ] 削除・復元・論理削除の完全テスト
- [ ] コード運指辞書の網羅性強化
- [ ] 運指図バリエーションの画面崩れ確認
- [ ] ルビ、`[N.C.]`、未知ディレクティブの表示仕様の完成
- [ ] 反復記号のレイアウト対応
- [ ] 小画面でのエディタ／ビューア動作確認
- [ ] キーボードショートカットの実機テスト
- [ ] ダークモードの完全対応
- [ ] インポート／エクスポートの実機テスト
- [ ] Phase 1受入テストの記録

## 次に着手するタスク

優先順は次のとおりです。

1. 新規作成・保存・更新・削除の実機確認
2. コードパレットと運指図の選択・保存動作確認
3. `.cho/.txt`のインポート・エクスポート
4. キーボードショートカット
5. Phase 1受入テスト完了
6. Phase 2へ移行して自動スクロールを実装

## プロジェクト構成

```text
src/
  core/
    parser.ts
    parser.test.ts
    transpose.ts
    transpose.test.ts
    chordDict.ts
    chordDict.test.ts
  components/
    Diagram/ChordDiagram.tsx
  db/songDb.ts
  store/useSongStore.ts
  types/song.ts
  App.tsx
src-tauri/
  tauri.conf.json
  src/
backend/
  # Phase 3で作成
```

## 再開手順

VS Codeでこのフォルダーを開きます。

```powershell
cd "C:\Dev\chord-sheet-app"
$env:PATH="C:\Tools\node-v22.21.1;$env:PATH"
npm.cmd test
npm.cmd run build
npm.cmd run dev -- --host 127.0.0.1
```

Android APKをビルドする場合は、Java 21とAndroid SDKを設定してから実行します。

```powershell
$env:JAVA_HOME="<Java 21のインストール先>"
$env:PATH="$env:JAVA_HOME\bin;C:\Tools\node-v22.21.1;$env:PATH"
$env:ANDROID_HOME="$env:LOCALAPPDATA\Android\Sdk"
npx.cmd cap sync android
.\android\gradlew.bat -p .\android assembleDebug
```

debug APK:

```text
android\app\build\outputs\apk\debug\app-debug.apk
```

このAPKはデバッグ署名付きのテスト用です。正式配布にはリリース署名と実機検証が必要です。

Windows用インストーラー（NSIS）は、Node.js、Rust、C++ Build Toolsを用意してから作成できます。

```powershell
npm.cmd run tauri:build
```

インストーラーには解析用Pythonサーバーは含まれません。

### Androidエミュレーターから解析サーバーに接続する

デバッグ版と同じPCの解析サーバーを使う場合、別々のPowerShellターミナルで次を実行します。

```powershell
cd "C:\Dev\chord-sheet-app"
$env:CHORD_SHEET_ANDROID_EMULATOR="1"
& "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" -s emulator-5554 reverse tcp:8000 tcp:8000
```

端末IDは`adb devices`で確認してください。接続が切れた場合はポート転送を再設定します。この設定はエミュレーターのデバッグ用であり、実機やリリース版の接続には対応していません。サーバーはPCのローカル接続に限定し、外部ネットワークへ公開しないでください。`CHORD_SHEET_ANDROID_EMULATOR`は開発用のWebViewオリジンを許可するため、利用時以外は設定しないでください。

解析サーバーが停止している場合、解析・キャッシュ削除・yt-dlp更新は利用できません。キャッシュ削除はPC側の解析キャッシュを削除します。

ブラウザ確認先:

```text
http://127.0.0.1:5173/
```

Tauriデバッグビルド:

```powershell
$env:PATH="C:\Tools\node-v22.21.1;$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:CARGO_TARGET_DIR="C:\Tools\chord-sheet-target"
cargo tauri build --debug --no-bundle
```

生成exe:

```text
C:\Tools\chord-sheet-target\debug\chord_sheet_app.exe
```

## 現在確認済みの状態

- ユニットテスト: 12ファイル、43テスト成功
- フロントエンドビルド: 成功
- Android debug APKビルド: 成功（Android SDK Platform 35）
- Androidエミュレーター: APKのインストールと画面表示を確認。PC側の解析サーバーへの接続と、画面からのキャッシュ削除を確認
- Androidエミュレーター: 譜面の保存・一覧からの再選択と、アーティスト変更後の保存・アプリ再起動後の再表示を確認。削除操作も確認（再起動後の削除状態は未確認）
- Androidエミュレーター: コード入力と運指図表示を確認
- 運指辞書の構成音とフレット位置をテストで確認。修正版Bmの運指図をAndroidエミュレーターで確認
- Androidエミュレーター: `.cho`・`.txt`形式の出力、Downloadsでのファイル確認、アプリへの読み込みを確認
- Tauriデバッグexeビルド: 成功
- Tauriネイティブアプリ実行: 前回ビルド済み
- 開発サーバーは再起動時に確認し、既に稼働中なら二重起動しない
- 分離したブラウザのデータでフォルダ操作、再表示、バックアップの追加・置き換えと復元失敗時のロールバックを確認。更新後のAndroid／Windows実機確認は未実施

## 既知の制約

- AndroidビルドにはJava 21が必要
- ネイティブWindowsビルドではローカルターゲットとC++ Build Toolsが必要
- ビルドターゲットはOneDrive配下ではなく`C:\Tools\chord-sheet-target`に設定
- スマートアプリコントロールがブロックする場合、ビルドスクリプト実行を許可する必要がある
- コード運指辞書は主要コードを内蔵した簡易辞書で、完全な`chords-db`互換ではない
- 解析サーバーはインストーラーやAPKに同梱されません。Android実機・リリース版からの接続方法は未対応です
- 同期は接続先サーバーが別途必要で、実運用の検証は未完了です
- 開発用のCapacitor CLIが依存する`tar`にhighのセキュリティ警告が残っています。信頼できないアーカイブをビルド処理に渡さないでください
