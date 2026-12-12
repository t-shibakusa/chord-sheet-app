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
  let builder = builder.invoke_handler(tauri::generate_handler![pick_audio_file, prepare_audio_file]);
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
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
