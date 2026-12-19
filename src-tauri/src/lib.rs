#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
fn prepare_audio_file(app: tauri::AppHandle, path: String) -> Result<String, String> {
  use tauri::Manager;

  let path = std::fs::canonicalize(&path).map_err(|error| {
    if error.kind() == std::io::ErrorKind::NotFound {
      "音声ファイルが見つかりません。再設定してください".to_string()
    } else {
      format!("音声ファイルを開けません: {error}")
    }
  })?;
  if !path.is_file() {
    return Err("選択された音源はファイルではありません".into());
  }
  std::fs::File::open(&path).map_err(|error| format!("音声ファイルを開けません: {error}"))?;
  let extension = path.extension().and_then(|value| value.to_str()).unwrap_or("");
  if !["wav", "mp3", "m4a", "aac", "flac", "ogg", "opus", "mp4", "mkv"]
    .iter().any(|allowed| extension.eq_ignore_ascii_case(allowed)) {
    return Err("対応していない音声ファイル形式です".into());
  }
  app.asset_protocol_scope().allow_file(&path)
    .map_err(|error| format!("音声ファイルを開けません: {error}"))?;
  Ok(path.to_string_lossy().into_owned())
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn pick_audio_file(app: tauri::AppHandle) -> Result<Option<String>, String> {
  let selected = rfd::FileDialog::new()
    .add_filter("音声・動画", &["wav", "mp3", "m4a", "aac", "flac", "ogg", "opus", "mp4", "mkv"])
    .pick_file();
  match selected {
    Some(path) => prepare_audio_file(app, path.to_string_lossy().into_owned()).map(Some),
    None => Ok(None),
  }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
#[tauri::command]
async fn save_text_file(
  default_name: String,
  content: String,
  filter_name: String,
  extensions: Vec<String>,
) -> Result<Option<String>, String> {
  let mut dialog = rfd::FileDialog::new().set_file_name(&default_name);
  let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
  if !ext_refs.is_empty() {
    dialog = dialog.add_filter(&filter_name, &ext_refs);
  }
  match dialog.save_file() {
    Some(path) => {
      std::fs::write(&path, content.as_bytes())
        .map_err(|error| format!("ファイルの保存に失敗しました: {error}"))?;
      Ok(Some(path.to_string_lossy().into_owned()))
    }
    None => Ok(None),
  }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  #[cfg(not(any(target_os = "android", target_os = "ios")))]
  let builder = builder.plugin(
    tauri_plugin_window_state::Builder::new()
      .with_state_flags(
        tauri_plugin_window_state::StateFlags::SIZE
          | tauri_plugin_window_state::StateFlags::POSITION
          | tauri_plugin_window_state::StateFlags::MAXIMIZED,
      )
      .build(),
  );
  #[cfg(not(any(target_os = "android", target_os = "ios")))]
  #[cfg(not(target_os = "windows"))]
  let builder = builder.invoke_handler(tauri::generate_handler![pick_audio_file, prepare_audio_file, save_text_file]);
  #[cfg(target_os = "windows")]
  let builder = builder.manage(AnalysisServerState::default())
    .invoke_handler(tauri::generate_handler![pick_audio_file, prepare_audio_file, save_text_file, analysis_server_url]);
  builder
    .on_window_event(|window, event| {
      #[cfg(not(any(target_os = "android", target_os = "ios")))]
      if matches!(event, tauri::WindowEvent::CloseRequested { .. }) {
        use tauri::Manager;
        use tauri_plugin_window_state::{AppHandleExt, StateFlags};
        if let Err(error) = window.app_handle().save_window_state(
          StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED,
        ) {
          eprintln!("Failed to save window state: {error}");
          log::error!("Failed to save window state: {error}");
        }
      }
      #[cfg(any(target_os = "android", target_os = "ios"))]
      let _ = (window, event);
    })
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .build(tauri::generate_context!())
    .expect("error while building tauri application")
    .run(|app, event| {
      #[cfg(target_os = "windows")]
      if matches!(event, tauri::RunEvent::Exit) {
        use tauri::Manager;
        if let Ok(mut state) = app.state::<AnalysisServerState>().0.lock() {
          if let Some(mut server) = state.take() {
            let _ = server.child.kill();
            let _ = server.child.wait();
          }
        }
      }
      #[cfg(not(target_os = "windows"))]
      let _ = (app, event);
    });
}
#[cfg(target_os = "windows")]
struct AnalysisServer {
  child: std::process::Child,
  port: u16,
  token: String,
}

#[cfg(target_os = "windows")]
#[derive(serde::Serialize)]
struct AnalysisServerInfo {
  url: String,
  token: String,
}

#[cfg(target_os = "windows")]
#[derive(Default)]
struct AnalysisServerState(std::sync::Mutex<Option<AnalysisServer>>);

#[cfg(target_os = "windows")]
fn generate_api_token() -> String {
  use std::collections::hash_map::RandomState;
  use std::hash::{BuildHasher, Hasher};

  let mut token = String::with_capacity(64);
  for index in 0u64..4 {
    let mut hasher = RandomState::new().build_hasher();
    hasher.write_u64(index);
    let value = hasher.finish();
    token.push_str(&format!("{value:016x}"));
  }
  token
}

#[cfg(target_os = "windows")]
fn start_analysis_server(app: &tauri::AppHandle) -> Result<Option<AnalysisServerInfo>, String> {
  use std::io::{BufRead, BufReader};
  use std::os::windows::process::CommandExt;
  use std::process::{Command, Stdio};
  use std::time::Duration;
  use tauri::Manager;

  if cfg!(debug_assertions) {
    return Ok(None);
  }
  let state = app.state::<AnalysisServerState>();
  let mut server = state.0.lock().map_err(|error| format!("解析サーバーの状態を取得できません: {error}"))?;
  if let Some(existing) = server.as_mut() {
    match existing.child.try_wait() {
      Ok(None) => {
        return Ok(Some(AnalysisServerInfo {
          url: format!("http://127.0.0.1:{}", existing.port),
          token: existing.token.clone(),
        }));
      }
      Ok(Some(_)) => *server = None,
      Err(error) => return Err(format!("解析サーバーの状態を確認できません: {error}")),
    }
  }

  let resources = app.path().resource_dir().map_err(|error| format!("解析サーバーを探せません: {error}"))?.join("analysis");
  let data = app.path().app_local_data_dir().map_err(|error| format!("解析データの保存先を取得できません: {error}"))?.join("analysis");
  std::fs::create_dir_all(&data).map_err(|error| format!("解析データの保存先を作成できません: {error}"))?;
  let log_path = data.join("server.log");
  let log = std::fs::OpenOptions::new().create(true).append(true).open(&log_path)
    .map_err(|error| format!("解析ログを開けません: {error}"))?;
  let stdout_log = log.try_clone().map_err(|error| format!("解析ログを開けません: {error}"))?;
  let token = generate_api_token();
  let mut child = Command::new(resources.join("python").join("python.exe"))
    .args(["-B", "-m", "backend.server"])
    .current_dir(&resources)
    .env("CHORD_SHEET_CACHE_DIR", data.join("cache"))
    .env("CHORD_SHEET_FFMPEG_DIR", resources.join("ffmpeg"))
    .env("CHORD_SHEET_WHISPER_MODEL", resources.join("model"))
    .env("CHORD_SHEET_PYTHON_UPDATES", data.join("python-updates"))
    .env("CHORD_SHEET_API_TOKEN", &token)
    .env("NUMBA_CACHE_DIR", data.join("numba-cache"))
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::from(log))
    .creation_flags(0x08000000 | 0x00004000)
    .spawn()
    .map_err(|error| format!("解析サーバーを起動できません: {error}"))?;
  let stdout = child.stdout.take().ok_or("解析サーバーの起動状態を取得できません")?;
  let (sender, receiver) = std::sync::mpsc::channel();
  std::thread::spawn(move || {
    let mut line = String::new();
    let mut reader = BufReader::new(stdout);
    let result = reader.read_line(&mut line).map(|_| line);
    let _ = sender.send(result);
    let _ = std::io::copy(&mut reader, &mut std::io::BufWriter::new(stdout_log));
  });
  let port = match receiver.recv_timeout(Duration::from_secs(60)) {
    Ok(Ok(line)) => line.trim().strip_prefix("PORT=").and_then(|value| value.parse::<u16>().ok()).filter(|port| *port != 0),
    _ => None,
  };
  if let Some(port) = port {
    let info = AnalysisServerInfo {
      url: format!("http://127.0.0.1:{port}"),
      token: token.clone(),
    };
    *server = Some(AnalysisServer { child, port, token });
    Ok(Some(info))
  } else {
    let _ = child.kill();
    let _ = child.wait();
    Err(format!("解析サーバーの起動に失敗しました。詳細ログ: {}", log_path.display()))
  }
}

#[cfg(target_os = "windows")]
#[tauri::command]
async fn analysis_server_url(app: tauri::AppHandle) -> Result<Option<AnalysisServerInfo>, String> {
  tauri::async_runtime::spawn_blocking(move || start_analysis_server(&app)).await
    .map_err(|error| format!("解析サーバーの起動処理に失敗しました: {error}"))?
}
