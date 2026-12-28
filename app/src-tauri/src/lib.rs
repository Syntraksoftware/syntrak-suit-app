use tauri::Manager;

/// The packaged app carries the Python backend (packaging/build.py) and starts it here. It holds the backend's
/// stdin: when the app ends, however it ends, stdin closes and the backend stops. In dev the page starts
/// `python -m backend` from the repo instead (backendProcess.js).
fn start_backend(app: &tauri::App) -> Result<std::process::Child, Box<dyn std::error::Error>> {
  use std::process::{Command, Stdio};
  let exe = if cfg!(windows) { "syntrak-backend.exe" } else { "syntrak-backend" };
  let logs = app.path().app_log_dir()?;
  std::fs::create_dir_all(&logs)?;
  let log = std::fs::File::create(logs.join("backend.log"))?;
  let mut cmd = Command::new(app.path().resource_dir()?.join("backend").join(exe));
  cmd.arg("--exit-with-parent").stdin(Stdio::piped()).stdout(log.try_clone()?).stderr(log);
  #[cfg(windows)]
  {
    use std::os::windows::process::CommandExt;
    cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW: no console behind the app
  }
  Ok(cmd.spawn()?)
}

struct Backend(#[allow(dead_code)] std::process::Child); // kept for its stdin

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .plugin(tauri_plugin_shell::init())
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      } else {
        match start_backend(app) {
          Ok(child) => { app.manage(Backend(child)); }
          Err(e) => eprintln!("the backend did not start: {e}"), // the window still opens and says it has no backend
        }
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
