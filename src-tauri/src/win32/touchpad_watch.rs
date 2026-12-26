//! Global Windows Precision Touchpad (HID 0x0D/0x05) two-finger swipe detector.
//! Adapted from SpaceX-Vision/CatCursor PR #18 so Chrome, Firefox, and Electron apps
//! that consume WM_POINTERWHEEL without emitting mouse wheel raw input still trigger
//! the pet's scroll-roll animation.

#[cfg(windows)]
mod imp {
    use crate::events::GlobalInputEvent;
    use std::cell::RefCell;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
    use std::sync::OnceLock;
    use std::thread;
    use std::time::Instant;
    use tauri::{AppHandle, Emitter};
    use windows::core::w;
    use windows::Win32::Devices::HumanInterfaceDevice::{
        HidP_GetCaps, HidP_GetUsageValue, HidP_GetUsages, HidP_GetValueCaps, HidP_Input, HIDP_CAPS,
        HIDP_STATUS_SUCCESS, HIDP_VALUE_CAPS, PHIDP_PREPARSED_DATA,
    };
    use windows::Win32::Foundation::{HANDLE, HINSTANCE, HWND, LPARAM, LRESULT, POINT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Threading::GetCurrentThreadId;
    use windows::Win32::UI::Input::{
        GetRawInputData, GetRawInputDeviceInfoW, RegisterRawInputDevices, HRAWINPUT, RAWINPUT,
        RAWINPUTDEVICE, RAWINPUTHEADER, RIDEV_INPUTSINK, RIDI_PREPARSEDDATA, RID_INPUT,
        RIM_TYPEHID,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetCursorPos,
        GetMessageW, PostThreadMessageW, RegisterClassW, TranslateMessage, HWND_MESSAGE, MSG,
        WM_INPUT, WM_QUIT, WNDCLASSW,
    };

    static APP_HANDLE: OnceLock<AppHandle> = OnceLock::new();
    static RUNNING: AtomicBool = AtomicBool::new(false);
    static THREAD_ID: AtomicU32 = AtomicU32::new(0);

    struct PtpDevice {
        handle: HANDLE,
        raw: Vec<u8>,
        valid: bool,
        links: u16,
        range_x: f64,
        range_y: f64,
    }

    impl PtpDevice {
        fn preparsed(&mut self) -> PHIDP_PREPARSED_DATA {
            PHIDP_PREPARSED_DATA(self.raw.as_mut_ptr() as isize)
        }
    }

    struct PtpState {
        start: Instant,
        devices: Vec<PtpDevice>,
        raw_buf: Vec<u8>,
        tracking: bool,
        prev_x: f64,
        prev_y: f64,
        acc_x: f64,
        acc_y: f64,
        acc_t: f64,
        last_t: f64,
        last_emit_t: f64,
    }

    impl PtpState {
        fn new() -> Self {
            Self {
                start: Instant::now(),
                devices: Vec::new(),
                raw_buf: Vec::new(),
                tracking: false,
                prev_x: 0.0,
                prev_y: 0.0,
                acc_x: 0.0,
                acc_y: 0.0,
                acc_t: -1.0,
                last_t: -10.0,
                last_emit_t: -10.0,
            }
        }

        fn now_sec(&self) -> f64 {
            self.start.elapsed().as_secs_f64()
        }

        unsafe fn get_or_load_device(&mut self, handle: HANDLE) -> Option<usize> {
            if let Some(idx) = self.devices.iter().position(|d| d.handle == handle) {
                return self.devices[idx].valid.then_some(idx);
            }

            let mut dev = PtpDevice {
                handle,
                raw: Vec::new(),
                valid: false,
                links: 0,
                range_x: 0.0,
                range_y: 0.0,
            };

            let mut sz = 0u32;
            if GetRawInputDeviceInfoW(handle, RIDI_PREPARSEDDATA, None, &mut sz) != u32::MAX
                && sz > 0
            {
                dev.raw.resize(sz as usize, 0);
                if GetRawInputDeviceInfoW(
                    handle,
                    RIDI_PREPARSEDDATA,
                    Some(dev.raw.as_mut_ptr() as *mut _),
                    &mut sz,
                ) != u32::MAX
                {
                    let pp = dev.preparsed();
                    let mut caps = HIDP_CAPS::default();
                    if HidP_GetCaps(pp, &mut caps) == HIDP_STATUS_SUCCESS
                        && caps.UsagePage == 0x0D
                        && caps.Usage == 0x05
                    {
                        dev.valid = true;
                        dev.links = caps.NumberLinkCollectionNodes;
                        let mut n = caps.NumberInputValueCaps;
                        if n > 0 {
                            let mut vc = vec![HIDP_VALUE_CAPS::default(); n as usize];
                            if HidP_GetValueCaps(HidP_Input, vc.as_mut_ptr(), &mut n, pp)
                                == HIDP_STATUS_SUCCESS
                            {
                                for cap in vc.iter().take(n as usize) {
                                    if cap.IsRange.as_bool() || cap.UsagePage != 0x01 {
                                        continue;
                                    }
                                    let usage = cap.Anonymous.NotRange.Usage;
                                    if usage == 0x30 && dev.range_x <= 0.0 {
                                        dev.range_x = cap.LogicalMax as f64;
                                    } else if usage == 0x31 && dev.range_y <= 0.0 {
                                        dev.range_y = cap.LogicalMax as f64;
                                    }
                                }
                            }
                        }
                        if dev.range_x <= 0.0 {
                            dev.range_x = 4096.0;
                        }
                        if dev.range_y <= 0.0 {
                            dev.range_y = 4096.0;
                        }
                    }
                }
            }

            self.devices.push(dev);
            let idx = self.devices.len() - 1;
            self.devices[idx].valid.then_some(idx)
        }

        unsafe fn handle_raw_input(&mut self, hraw: HRAWINPUT) {
            let mut len = 0u32;
            let header_sz = size_of::<RAWINPUTHEADER>() as u32;
            GetRawInputData(hraw, RID_INPUT, None, &mut len, header_sz);
            if len < size_of::<RAWINPUT>() as u32 {
                return;
            }
            if self.raw_buf.len() < len as usize {
                self.raw_buf.resize(len as usize, 0);
            }
            if GetRawInputData(
                hraw,
                RID_INPUT,
                Some(self.raw_buf.as_mut_ptr() as *mut _),
                &mut len,
                header_sz,
            ) == u32::MAX
            {
                return;
            }

            let ri = &*(self.raw_buf.as_ptr() as *const RAWINPUT);
            if ri.header.dwType != RIM_TYPEHID.0 {
                return;
            }
            let hd = &ri.data.hid;
            let size_hid = hd.dwSizeHid as usize;
            let count = hd.dwCount as usize;
            if size_hid == 0 || count == 0 {
                return;
            }

            // Copy report payload so we can pass mutable slices safely to HidP_*
            let base_ptr = hd.bRawData.as_ptr();
            let base_offset = base_ptr as usize - self.raw_buf.as_ptr() as usize;
            let needed = base_offset.saturating_add(size_hid.saturating_mul(count));
            if needed > self.raw_buf.len() {
                return;
            }

            let Some(dev_idx) = self.get_or_load_device(ri.header.hDevice) else {
                return;
            };
            let links = self.devices[dev_idx].links;
            let range_x = self.devices[dev_idx].range_x;
            let range_y = self.devices[dev_idx].range_y;
            let pp = self.devices[dev_idx].preparsed();

            let t = self.now_sec();
            for c in 0..count {
                let start = base_offset + c * size_hid;
                let report = &mut self.raw_buf[start..start + size_hid];
                let mut sx = 0.0f64;
                let mut sy = 0.0f64;
                let mut contacts = 0i32;

                for link in 1..links {
                    if contacts >= 16 {
                        break;
                    }
                    let mut usages = [0u16; 16];
                    let mut usage_len = usages.len() as u32;
                    if HidP_GetUsages(
                        HidP_Input,
                        0x0D,
                        link,
                        usages.as_mut_ptr(),
                        &mut usage_len,
                        pp,
                        report,
                    ) != HIDP_STATUS_SUCCESS
                    {
                        continue;
                    }
                    let tip = usages[..usage_len as usize].contains(&0x42);
                    if !tip {
                        continue;
                    }

                    let mut x = 0u32;
                    let mut y = 0u32;
                    if HidP_GetUsageValue(HidP_Input, 0x01, link, 0x30, &mut x, pp, report)
                        != HIDP_STATUS_SUCCESS
                    {
                        continue;
                    }
                    if HidP_GetUsageValue(HidP_Input, 0x01, link, 0x31, &mut y, pp, report)
                        != HIDP_STATUS_SUCCESS
                    {
                        continue;
                    }
                    sx += x as f64;
                    sy += y as f64;
                    contacts += 1;
                }

                if contacts != 2 {
                    self.tracking = false;
                    self.acc_x = 0.0;
                    self.acc_y = 0.0;
                    continue;
                }

                let cx = sx * 0.5;
                let cy = sy * 0.5;
                if self.tracking && t - self.last_t < 0.12 {
                    let dx = (cx - self.prev_x) / range_x;
                    let dy = (cy - self.prev_y) / range_y;
                    // Ignore implausible single-frame jumps caused by contact slot re-ordering
                    if dx.abs() < 0.25 && dy.abs() < 0.25 {
                        self.acc_x += dx;
                        self.acc_y += dy;
                    }
                } else {
                    self.acc_x = 0.0;
                    self.acc_y = 0.0;
                    self.acc_t = t;
                }

                self.tracking = true;
                self.prev_x = cx;
                self.prev_y = cy;
                self.last_t = t;

                // Only count motion within a half-second window so resting-finger drift never triggers
                if t - self.acc_t > 0.5 {
                    self.acc_x = 0.0;
                    self.acc_y = 0.0;
                    self.acc_t = t;
                }

                // ~4% of touchpad span: real two-finger swipes cross quickly; ghost edge touches stay < 2%
                const THRESHOLD: f64 = 0.04;
                if self.acc_y.abs() >= THRESHOLD || self.acc_x.abs() >= THRESHOLD {
                    let delta_y = (-self.acc_y * 3000.0).round() as i32;
                    let delta_x = (self.acc_x * 3000.0).round() as i32;
                    self.acc_x = 0.0;
                    self.acc_y = 0.0;
                    self.acc_t = t;

                    // Rate-limit bursts slightly while staying crisp
                    if t - self.last_emit_t >= 0.05 {
                        self.last_emit_t = t;
                        if let Some(app) = APP_HANDLE.get() {
                            let mut pt = POINT::default();
                            let _ = GetCursorPos(&mut pt);
                            let mut ev = GlobalInputEvent::simple("wheel", pt.x as f64, pt.y as f64);
                            if delta_y != 0 {
                                ev.delta = Some(delta_y);
                            }
                            if delta_x != 0 {
                                ev.delta_x = Some(delta_x);
                            }
                            let _ = app.emit_to("overlay", "pet://input", ev);
                        }
                    }
                }
            }
        }
    }

    thread_local! {
        static STATE: RefCell<PtpState> = RefCell::new(PtpState::new());
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_INPUT {
            STATE.with(|st| {
                st.borrow_mut()
                    .handle_raw_input(HRAWINPUT(lparam.0 as *mut _));
            });
            return LRESULT(0);
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    pub fn start(app: AppHandle) {
        if RUNNING.swap(true, Ordering::SeqCst) {
            return;
        }
        let _ = APP_HANDLE.set(app);

        thread::Builder::new()
            .name("win32-touchpad-watch".into())
            .spawn(|| unsafe {
                THREAD_ID.store(GetCurrentThreadId(), Ordering::Release);

                let hinst = GetModuleHandleW(None)
                    .map(|m| HINSTANCE(m.0))
                    .unwrap_or_default();
                let class_name = w!("CursorXIIPtpSink");
                let wc = WNDCLASSW {
                    lpfnWndProc: Some(wnd_proc),
                    hInstance: hinst,
                    lpszClassName: class_name,
                    ..Default::default()
                };
                let _ = RegisterClassW(&wc);

                let Ok(hwnd) = CreateWindowExW(
                    Default::default(),
                    class_name,
                    w!(""),
                    Default::default(),
                    0,
                    0,
                    0,
                    0,
                    HWND_MESSAGE,
                    None,
                    hinst,
                    None,
                ) else {
                    RUNNING.store(false, Ordering::SeqCst);
                    return;
                };

                // Precision Touchpad HID collection (Digitizer / Touch Pad = 0x0D / 0x05)
                let rid = RAWINPUTDEVICE {
                    usUsagePage: 0x0D,
                    usUsage: 0x05,
                    dwFlags: RIDEV_INPUTSINK,
                    hwndTarget: hwnd,
                };
                if RegisterRawInputDevices(&[rid], size_of::<RAWINPUTDEVICE>() as u32).is_err() {
                    let _ = DestroyWindow(hwnd);
                    RUNNING.store(false, Ordering::SeqCst);
                    return;
                }

                let mut msg = MSG::default();
                while RUNNING.load(Ordering::Relaxed)
                    && GetMessageW(&mut msg, None, 0, 0).as_bool()
                {
                    let _ = TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }

                let _ = DestroyWindow(hwnd);
                THREAD_ID.store(0, Ordering::Release);
            })
            .ok();
    }

    pub fn stop() {
        RUNNING.store(false, Ordering::SeqCst);
        let tid = THREAD_ID.load(Ordering::Acquire);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_QUIT, WPARAM(0), LPARAM(0));
            }
        }
    }
}

#[cfg(windows)]
pub use imp::{start, stop};

#[cfg(not(windows))]
pub fn start(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn stop() {}
