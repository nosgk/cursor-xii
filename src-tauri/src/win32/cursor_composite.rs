//! System Panel Pet Cursor Compositor (P0-3).
//!
//! Renders the user's active pet sticker cleanly beside the real Windows system arrow cursor
//! using GDI `CreateDIBSection` + `DrawIconEx` + `CreateIconIndirect` + `SetSystemCursor(OCR_NORMAL)`
//! when the mouse hovers over higher-Z Windows shell UI (Taskbar, Start Menu, Quick Settings,
//! Search, Notification Center) — keeping the pet visible ON TOP of system panels **without UAC**!
//!
//! Safety invariants:
//! - 220ms lease watchdog: if the watcher stops renewing, the system cursor auto-restores.
//! - Ownership check (`GetIconInfo` size + hotspot): avoids clobbering third-party cursors.
//! - Mutual exclusion with `cursor_hide.rs` + shared `--guard` crash-recovery event.

#[cfg(windows)]
mod imp {
    use crate::win32::cursor_hide;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Mutex, OnceLock};
    use std::thread;
    use std::time::{Duration, Instant};
    use windows::Win32::Graphics::Gdi::{
        CreateBitmap, CreateCompatibleDC, CreateDIBSection, DeleteDC, DeleteObject, GetObjectW,
        SelectObject, BITMAP, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP, HDC,
    };
    use windows::Win32::System::LibraryLoader::{GetModuleHandleA, GetProcAddress};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateIconIndirect, DestroyIcon, DrawIconEx, GetCursorInfo, GetIconInfo, GetSystemMetrics,
        LoadCursorW, SetSystemCursor, CURSORINFO, CURSOR_SHOWING, DI_NORMAL, HCURSOR, HICON,
        ICONINFO, IDC_ARROW, OCR_NORMAL, SM_CXCURSOR,
    };

    const PET_SRC_SIZE: usize = 64;
    const PET_RGBA_LEN: usize = PET_SRC_SIZE * PET_SRC_SIZE * 4;
    const LEASE_TIMEOUT: Duration = Duration::from_millis(240);

    #[derive(Clone)]
    struct PetBitmap {
        rgba: Vec<u8>,
        size_pct: u8,
        version: u64,
    }

    #[derive(Default)]
    struct CompositeState {
        bitmap: Option<PetBitmap>,
        active: bool,
        applied_version: u64,
        applied_dpi: u32,
        owned_size: Option<(i32, i32, u32, u32)>,
        last_renew: Option<Instant>,
    }

    static STATE: OnceLock<Mutex<CompositeState>> = OnceLock::new();
    static WATCHDOG_STARTED: AtomicBool = AtomicBool::new(false);

    fn state() -> &'static Mutex<CompositeState> {
        STATE.get_or_init(|| Mutex::new(CompositeState::default()))
    }

    fn ensure_watchdog() {
        if WATCHDOG_STARTED.swap(true, Ordering::SeqCst) {
            return;
        }
        thread::Builder::new()
            .name("win32-cursor-composite-lease".into())
            .spawn(|| loop {
                thread::sleep(Duration::from_millis(80));
                let expired = {
                    let guard = state().lock().unwrap();
                    guard.active
                        && guard
                            .last_renew
                            .map(|t| t.elapsed() >= LEASE_TIMEOUT)
                            .unwrap_or(true)
                };
                if expired {
                    leave();
                }
            })
            .ok();
    }

    unsafe fn system_cursor_px_for_dpi(dpi: u32) -> i32 {
        type GetSystemMetricsForDpiFn = unsafe extern "system" fn(i32, u32) -> i32;
        if dpi >= 96 {
            if let Ok(user32) = GetModuleHandleA(windows::core::s!("user32.dll")) {
                if let Some(proc_addr) =
                    GetProcAddress(user32, windows::core::s!("GetSystemMetricsForDpi"))
                {
                    let func: GetSystemMetricsForDpiFn = std::mem::transmute(proc_addr);
                    let px = func(SM_CXCURSOR.0, dpi);
                    if (16..=128).contains(&px) {
                        return px;
                    }
                }
            }
        }
        GetSystemMetrics(SM_CXCURSOR).clamp(24, 96)
    }

    /// Reads the current system cursor's `(width, height, xHotspot, yHotspot)` for ownership checks.
    unsafe fn inspect_current_cursor_fingerprint() -> Option<(i32, i32, u32, u32)> {
        let mut ci = CURSORINFO {
            cbSize: size_of::<CURSORINFO>() as u32,
            ..Default::default()
        };
        if GetCursorInfo(&mut ci).is_err()
            || (ci.flags.0 & CURSOR_SHOWING.0) == 0
            || ci.hCursor.0.is_null()
        {
            return None;
        }
        let mut ii = ICONINFO::default();
        if GetIconInfo(HICON(ci.hCursor.0), &mut ii).is_err() {
            return None;
        }
        let mut bm = BITMAP::default();
        let target_bmp = if !ii.hbmColor.0.is_null() {
            ii.hbmColor
        } else {
            ii.hbmMask
        };
        let got = GetObjectW(
            target_bmp,
            size_of::<BITMAP>() as i32,
            Some(&mut bm as *mut BITMAP as *mut c_void),
        );
        if !ii.hbmColor.0.is_null() {
            let _ = DeleteObject(ii.hbmColor);
        }
        if !ii.hbmMask.0.is_null() {
            let _ = DeleteObject(ii.hbmMask);
        }
        if got == 0 {
            return None;
        }
        let h = if ii.hbmColor.0.is_null() {
            bm.bmHeight.abs() / 2
        } else {
            bm.bmHeight.abs()
        };
        Some((bm.bmWidth, h, ii.xHotspot, ii.yHotspot))
    }

    /// Builds a 32-bpp BGRA composite cursor combining the Windows standard arrow at `(0,0)`
    /// with the cached 64x64 pet sticker positioned cleanly to the lower-right of the arrow.
    unsafe fn build_composite_cursor(
        pet: &PetBitmap,
        dpi: u32,
    ) -> Option<(HCURSOR, (i32, i32, u32, u32))> {
        let arrow = LoadCursorW(None, IDC_ARROW).ok()?;
        let mut arrow_ii = ICONINFO::default();
        let (hx, hy) = if GetIconInfo(HICON(arrow.0), &mut arrow_ii).is_ok() {
            let hs = (arrow_ii.xHotspot, arrow_ii.yHotspot);
            if !arrow_ii.hbmColor.0.is_null() {
                let _ = DeleteObject(arrow_ii.hbmColor);
            }
            if !arrow_ii.hbmMask.0.is_null() {
                let _ = DeleteObject(arrow_ii.hbmMask);
            }
            hs
        } else {
            (0, 0)
        };

        let arrow_px = system_cursor_px_for_dpi(dpi);
        let dpi_scale = (dpi.max(96) as f32) / 96.0;
        let user_pct = (pet.size_pct.clamp(40, 180) as f32) / 100.0;
        let pet_px = ((44.0 * dpi_scale * user_pct).round() as i32).clamp(28, 96);

        // Place arrow at top-left (hotspot stays exact!), pet sticker neatly to the lower-right
        let pet_ox = (arrow_px as f32 * 0.44).round() as i32;
        let pet_oy = (arrow_px as f32 * 0.34).round() as i32;
        let total_w = (pet_ox + pet_px).max(arrow_px).clamp(32, 128);
        let total_h = (pet_oy + pet_px).max(arrow_px).clamp(32, 128);

        let dc = CreateCompatibleDC(HDC::default());
        if dc.0.is_null() {
            return None;
        }

        let bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: total_w,
                biHeight: -total_h, // top-down DIB
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };

        let mut bits_ptr: *mut c_void = std::ptr::null_mut();
        let Ok(hbm_color) = CreateDIBSection(dc, &bmi, DIB_RGB_COLORS, &mut bits_ptr, None, 0)
        else {
            let _ = DeleteDC(dc);
            return None;
        };
        if bits_ptr.is_null() {
            let _ = DeleteObject(hbm_color);
            let _ = DeleteDC(dc);
            return None;
        }

        let total_pixels = (total_w as usize) * (total_h as usize);
        let dst = std::slice::from_raw_parts_mut(bits_ptr as *mut u8, total_pixels * 4);
        dst.fill(0);

        // 1. Bilinearly blit the 64x64 pet RGBA bitmap into the DIB (premultiplied BGRA)
        for dy in 0..pet_px {
            let dst_y = pet_oy + dy;
            if dst_y < 0 || dst_y >= total_h {
                continue;
            }
            let sy_f = ((dy as f32 + 0.5) * (PET_SRC_SIZE as f32) / (pet_px as f32)) - 0.5;
            let sy0 = (sy_f.floor() as i32).clamp(0, (PET_SRC_SIZE - 1) as i32) as usize;
            let sy1 = (sy0 + 1).min(PET_SRC_SIZE - 1);
            let fy = (sy_f - sy0 as f32).clamp(0.0, 1.0);

            for dx in 0..pet_px {
                let dst_x = pet_ox + dx;
                if dst_x < 0 || dst_x >= total_w {
                    continue;
                }
                let sx_f = ((dx as f32 + 0.5) * (PET_SRC_SIZE as f32) / (pet_px as f32)) - 0.5;
                let sx0 = (sx_f.floor() as i32).clamp(0, (PET_SRC_SIZE - 1) as i32) as usize;
                let sx1 = (sx0 + 1).min(PET_SRC_SIZE - 1);
                let fx = (sx_f - sx0 as f32).clamp(0.0, 1.0);

                let sample = |x: usize, y: usize| -> [f32; 4] {
                    let i = (y * PET_SRC_SIZE + x) * 4;
                    let a = pet.rgba[i + 3] as f32;
                    [
                        pet.rgba[i] as f32,
                        pet.rgba[i + 1] as f32,
                        pet.rgba[i + 2] as f32,
                        a,
                    ]
                };
                let p00 = sample(sx0, sy0);
                let p10 = sample(sx1, sy0);
                let p01 = sample(sx0, sy1);
                let p11 = sample(sx1, sy1);

                let w00 = (1.0 - fx) * (1.0 - fy);
                let w10 = fx * (1.0 - fy);
                let w01 = (1.0 - fx) * fy;
                let w11 = fx * fy;

                let r = p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11;
                let g = p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11;
                let b = p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11;
                let a = p00[3] * w00 + p10[3] * w10 + p01[3] * w01 + p11[3] * w11;

                if a > 1.0 {
                    let di = ((dst_y as usize) * (total_w as usize) + (dst_x as usize)) * 4;
                    let af = (a / 255.0).clamp(0.0, 1.0);
                    // Canvas 2D getImageData is straight RGBA -> premultiply to BGRA for Win32 alpha cursor
                    dst[di] = (b * af).round().clamp(0.0, 255.0) as u8;
                    dst[di + 1] = (g * af).round().clamp(0.0, 255.0) as u8;
                    dst[di + 2] = (r * af).round().clamp(0.0, 255.0) as u8;
                    dst[di + 3] = a.round().clamp(0.0, 255.0) as u8;
                }
            }
        }

        // 2. Render the native Windows arrow cursor ON TOP of the pet so pointer precision is 100% preserved!
        //    We draw into a temporary black-cleared DIB to capture the arrow's alpha cleanly, then source-over.
        let mut arrow_bits_ptr: *mut c_void = std::ptr::null_mut();
        let arrow_bmi = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: arrow_px,
                biHeight: -arrow_px,
                biPlanes: 1,
                biBitCount: 32,
                biCompression: BI_RGB.0,
                ..Default::default()
            },
            ..Default::default()
        };
        if let Ok(hbm_arrow) =
            CreateDIBSection(dc, &arrow_bmi, DIB_RGB_COLORS, &mut arrow_bits_ptr, None, 0)
        {
            if !arrow_bits_ptr.is_null() {
                let a_slice = std::slice::from_raw_parts_mut(
                    arrow_bits_ptr as *mut u8,
                    (arrow_px as usize) * (arrow_px as usize) * 4,
                );
                a_slice.fill(0);
                let old = SelectObject(dc, hbm_arrow);
                let _ = DrawIconEx(
                    dc,
                    0,
                    0,
                    HICON(arrow.0),
                    arrow_px,
                    arrow_px,
                    0,
                    None,
                    DI_NORMAL,
                );
                SelectObject(dc, old);

                // Source-over premultiplied arrow pixels onto pet DIB
                for ay in 0..arrow_px.min(total_h) {
                    for ax in 0..arrow_px.min(total_w) {
                        let si = ((ay as usize) * (arrow_px as usize) + (ax as usize)) * 4;
                        let sa = a_slice[si + 3];
                        let sb = a_slice[si];
                        let sg = a_slice[si + 1];
                        let sr = a_slice[si + 2];
                        // Classic monochrome/non-alpha cursors leave alpha=0 while writing RGB; handle both
                        let eff_a = if sa == 0 && (sb != 0 || sg != 0 || sr != 0) {
                            255u8
                        } else {
                            sa
                        };
                        if eff_a == 0 {
                            continue;
                        }
                        let di = ((ay as usize) * (total_w as usize) + (ax as usize)) * 4;
                        let inv_a = 255u32 - (eff_a as u32);
                        dst[di] = (sb as u32 + (dst[di] as u32 * inv_a) / 255).min(255) as u8;
                        dst[di + 1] =
                            (sg as u32 + (dst[di + 1] as u32 * inv_a) / 255).min(255) as u8;
                        dst[di + 2] =
                            (sr as u32 + (dst[di + 2] as u32 * inv_a) / 255).min(255) as u8;
                        dst[di + 3] =
                            (eff_a as u32 + (dst[di + 3] as u32 * inv_a) / 255).min(255) as u8;
                    }
                }
            }
            let _ = DeleteObject(hbm_arrow);
        }

        // 3. Build 1-bpp AND mask (all 0s -> alpha channel in hbmColor controls transparency)
        let stride_bytes = (((total_w + 15) / 16) * 2) as usize;
        let mask_buf = vec![0u8; stride_bytes * (total_h as usize)];
        let hbm_mask: HBITMAP =
            CreateBitmap(total_w, total_h, 1, 1, Some(mask_buf.as_ptr() as *const c_void));

        let ii = ICONINFO {
            fIcon: windows::Win32::Foundation::BOOL(0),
            xHotspot: hx,
            yHotspot: hy,
            hbmMask: hbm_mask,
            hbmColor: hbm_color,
        };
        let icon_res = CreateIconIndirect(&ii);

        let _ = DeleteObject(hbm_mask);
        let _ = DeleteObject(hbm_color);
        let _ = DeleteDC(dc);

        let hicon = icon_res.ok()?;
        Some((HCURSOR(hicon.0), (total_w, total_h, hx, hy)))
    }

    pub fn set_pet_bitmap(rgba: Vec<u8>, size_pct: u8) {
        if rgba.len() != PET_RGBA_LEN {
            return;
        }
        let mut guard = state().lock().unwrap();
        let next_ver = guard
            .bitmap
            .as_ref()
            .map(|b| b.version.wrapping_add(1))
            .unwrap_or(1);
        guard.bitmap = Some(PetBitmap {
            rgba,
            size_pct: size_pct.clamp(40, 180),
            version: next_ver,
        });
    }

    pub fn enter_or_renew(dpi: u32) -> bool {
        if cursor_hide::is_hidden() {
            return false;
        }
        ensure_watchdog();

        let (need_apply, pet_clone) = {
            let mut guard = state().lock().unwrap();
            let Some(pet_clone) = guard.bitmap.clone() else {
                return false;
            };
            guard.last_renew = Some(Instant::now());
            let changed = !guard.active
                || guard.applied_version != pet_clone.version
                || guard.applied_dpi != dpi;
            if !changed {
                return true;
            }
            (true, pet_clone)
        };

        if !need_apply {
            return true;
        }

        unsafe {
            let Some((hcursor, fp)) = build_composite_cursor(&pet_clone, dpi) else {
                return false;
            };
            cursor_hide::set_composite_flag(true);
            if SetSystemCursor(hcursor, OCR_NORMAL).is_ok() {
                let mut guard = state().lock().unwrap();
                guard.active = true;
                guard.applied_version = pet_clone.version;
                guard.applied_dpi = dpi;
                guard.owned_size = Some(fp);
                guard.last_renew = Some(Instant::now());
                cursor_hide::bump_generation();
                true
            } else {
                let _ = DestroyIcon(HICON(hcursor.0));
                cursor_hide::set_composite_flag(false);
                false
            }
        }
    }

    pub fn leave() {
        let owned = {
            let mut guard = state().lock().unwrap();
            if !guard.active {
                return;
            }
            guard.active = false;
            guard.last_renew = None;
            guard.owned_size.take()
        };

        unsafe {
            // Only restore if the active cursor matches our composite fingerprint (or if we couldn't inspect it)
            let cur_fp = inspect_current_cursor_fingerprint();
            let still_ours = match (owned, cur_fp) {
                (Some(o), Some(c)) => o == c,
                _ => true,
            };
            if still_ours && !cursor_hide::is_hidden() {
                let _ = cursor_hide::restore_scheme_unconditional();
                cursor_hide::bump_generation();
            }
            cursor_hide::set_composite_flag(false);
        }
    }
}

#[cfg(windows)]
pub use imp::{enter_or_renew, leave, set_pet_bitmap};

#[cfg(not(windows))]
pub fn set_pet_bitmap(_rgba: Vec<u8>, _size_pct: u8) {}
#[cfg(not(windows))]
pub fn enter_or_renew(_dpi: u32) -> bool {
    false
}
#[cfg(not(windows))]
pub fn leave() {}
