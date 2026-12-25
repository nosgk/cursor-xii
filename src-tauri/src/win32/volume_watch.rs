#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    static RUNNING: AtomicBool = AtomicBool::new(false);

    unsafe fn read_system_volume() -> Option<(f32, bool)> {
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).ok()?;
        let device = enumerator.GetDefaultAudioEndpoint(eRender, eConsole).ok()?;
        let endpoint: IAudioEndpointVolume = device.Activate(CLSCTX_ALL, None).ok()?;
        let level = endpoint.GetMasterVolumeLevelScalar().ok()?;
        let muted = endpoint.GetMute().ok()?.as_bool();
        Some((level, muted))
    }

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }

        thread::Builder::new()
            .name("win32-volume-watch".into())
            .spawn(move || unsafe {
                let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
                let mut last: Option<(f32, bool)> = read_system_volume();

                while RUNNING.load(Ordering::Relaxed) {
                    if let Some((vol, muted)) = read_system_volume() {
                        let changed = match last {
                            Some((pv, pm)) => (vol - pv).abs() > 0.008 || muted != pm,
                            None => false,
                        };
                        last = Some((vol, muted));
                        if changed {
                            let _ = app.emit_to(
                                "overlay",
                                "pet://input",
                                GlobalInputEvent {
                                    kind: "volume".to_string(),
                                    x: 0.0,
                                    y: 0.0,
                                    delta: None,
                                    busy: None,
                                    volume: Some(vol as f64),
                                    muted: Some(muted),
                                },
                            );
                        }
                    }
                    thread::sleep(Duration::from_millis(140));
                }

                CoUninitialize();
            })
            .ok();
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

#[cfg(windows)]
pub use imp::{start, stop};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn stop() {}
