#[cfg(windows)]
mod imp {
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use windows::Win32::Foundation::HINSTANCE;
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CopyIcon, CreateCursor, DestroyCursor, SetSystemCursor, SystemParametersInfoW, HCURSOR,
        HICON, OCR_APPSTARTING, OCR_CROSS, OCR_HAND, OCR_IBEAM, OCR_NO, OCR_NORMAL, OCR_SIZEALL,
        OCR_SIZENESW, OCR_SIZENS, OCR_SIZENWSE, OCR_SIZEWE, OCR_WAIT, SPIF_SENDCHANGE,
        SPI_SETCURSORS, SYSTEM_CURSOR_ID,
    };

    static HIDDEN: AtomicBool = AtomicBool::new(false);
    static GENERATION: AtomicU64 = AtomicU64::new(0);

    const CURSOR_IDS: &[SYSTEM_CURSOR_ID] = &[
        OCR_NORMAL,
        OCR_IBEAM,
        OCR_HAND,
        OCR_WAIT,
        OCR_APPSTARTING,
        OCR_CROSS,
        OCR_SIZEALL,
        OCR_SIZENWSE,
        OCR_SIZENESW,
        OCR_SIZEWE,
        OCR_SIZENS,
        OCR_NO,
    ];

    pub fn generation() -> u64 {
        GENERATION.load(Ordering::Acquire)
    }

    pub fn set_hidden(hide: bool) {
        if hide {
            if HIDDEN.swap(true, Ordering::SeqCst) {
                return;
            }
            unsafe {
                let hinst = GetModuleHandleW(None)
                    .map(|m| HINSTANCE(m.0))
                    .unwrap_or_default();
                let and_mask: [u8; 4] = [0xFF, 0xFF, 0xFF, 0xFF];
                let xor_mask: [u8; 4] = [0x00, 0x00, 0x00, 0x00];
                let Ok(blank) = CreateCursor(
                    hinst,
                    0,
                    0,
                    1,
                    1,
                    and_mask.as_ptr() as *const _,
                    xor_mask.as_ptr() as *const _,
                ) else {
                    HIDDEN.store(false, Ordering::SeqCst);
                    return;
                };

                for &cid in CURSOR_IDS {
                    if let Ok(dup_icon) = CopyIcon(HICON(blank.0)) {
                        let _ = SetSystemCursor(HCURSOR(dup_icon.0), cid);
                    }
                }
                let _ = DestroyCursor(blank);
            }
            GENERATION.fetch_add(1, Ordering::Release);
        } else {
            restore_system_cursors();
        }
    }

    pub fn restore_system_cursors() {
        if HIDDEN.swap(false, Ordering::SeqCst) {
            unsafe {
                let _ = SystemParametersInfoW(SPI_SETCURSORS, 0, None, SPIF_SENDCHANGE);
            }
            GENERATION.fetch_add(1, Ordering::Release);
        }
    }
}

#[cfg(windows)]
pub use imp::{generation, restore_system_cursors, set_hidden};

#[cfg(not(windows))]
pub fn generation() -> u64 {
    0
}

#[cfg(not(windows))]
pub fn set_hidden(_hide: bool) {}

#[cfg(not(windows))]
pub fn restore_system_cursors() {}
