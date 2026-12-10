//! Windows taskbar thumbnail toolbar: the Previous / Play-Pause / Next / Favorite
//! buttons that appear under the preview when you hover drift's taskbar icon.
//!
//! Flow:
//!   JS -> `thumbbar_update` command -> `apply()` on the UI thread (adds or refreshes buttons)
//!   button click -> WM_COMMAND(THBN_CLICKED) in our window-proc hook -> `thumbbar` event -> JS
//!
//! Icons are rendered at runtime from the Segoe Fluent Icons font (Segoe MDL2 Assets on
//! Windows 10) so they match the native shell instead of shipping bitmaps.

use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};

use tauri::{AppHandle, Emitter, Manager};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Gdi::{
    CreateBitmap, CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject,
    DrawTextW, GetTextFaceW, SelectObject, SetBkMode, SetTextColor, ANTIALIASED_QUALITY,
    BITMAPINFO, BITMAPINFOHEADER, BI_RGB, CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DEFAULT_PITCH,
    DIB_RGB_COLORS, DT_CENTER, DT_NOCLIP, DT_SINGLELINE, DT_VCENTER, FW_NORMAL, HGDIOBJ,
    OUT_DEFAULT_PRECIS, TRANSPARENT,
};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::UI::HiDpi::GetDpiForWindow;
use windows::Win32::UI::Shell::{
    ITaskbarList3, TaskbarList, THBF_DISABLED, THBF_ENABLED, THBN_CLICKED, THB_FLAGS, THB_ICON,
    THB_TOOLTIP, THUMBBUTTON,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallWindowProcW, CreateIconIndirect, RegisterWindowMessageW, SetWindowLongPtrW, GWLP_WNDPROC,
    HICON, ICONINFO, WM_COMMAND, WNDPROC,
};

const ID_PREV: u32 = 1;
const ID_TOGGLE: u32 = 2;
const ID_NEXT: u32 = 3;
const ID_FAVORITE: u32 = 4;

// Segoe Fluent Icons / Segoe MDL2 Assets code points.
const GLYPH_PREV: char = '\u{E892}';
const GLYPH_PLAY: char = '\u{E768}';
const GLYPH_PAUSE: char = '\u{E769}';
const GLYPH_NEXT: char = '\u{E893}';
const GLYPH_HEART: char = '\u{EB51}';
const GLYPH_HEART_FILL: char = '\u{EB52}';

#[derive(Clone, Copy, Default)]
struct ThumbState {
    playing: bool,
    favorite: bool,
    has_track: bool,
}

struct Icons {
    prev: HICON,
    play: HICON,
    pause: HICON,
    next: HICON,
    heart: HICON,
    heart_fill: HICON,
}
// HICONs are process-wide handles; we only touch them on the UI thread.
unsafe impl Send for Icons {}

static APP: OnceLock<AppHandle> = OnceLock::new();
static HWND_RAW: AtomicIsize = AtomicIsize::new(0);
static PREV_PROC: AtomicIsize = AtomicIsize::new(0);
static BUTTONS_ADDED: AtomicBool = AtomicBool::new(false);
static TASKBAR_CREATED_MSG: OnceLock<u32> = OnceLock::new();
static STATE: Mutex<ThumbState> = Mutex::new(ThumbState {
    playing: false,
    favorite: false,
    has_track: false,
});
static ICONS: Mutex<Option<Icons>> = Mutex::new(None);

fn hwnd() -> HWND {
    HWND(HWND_RAW.load(Ordering::SeqCst) as *mut _)
}

/// Hook the main window. Call once from `setup`.
pub fn install(app: &AppHandle) -> Result<(), String> {
    let window = app
        .get_webview_window("main")
        .ok_or_else(|| "main window not found".to_string())?;
    let hwnd = window.hwnd().map_err(|e| e.to_string())?;
    let _ = APP.set(app.clone());
    HWND_RAW.store(hwnd.0 as isize, Ordering::SeqCst);

    unsafe {
        let msg = RegisterWindowMessageW(w!("TaskbarButtonCreated"));
        let _ = TASKBAR_CREATED_MSG.set(msg);
        let prev = SetWindowLongPtrW(hwnd, GWLP_WNDPROC, hook_proc as *const () as usize as isize);
        PREV_PROC.store(prev, Ordering::SeqCst);
    }

    // The taskbar button usually exists already by the time setup runs. If not,
    // TaskbarButtonCreated arrives later and the hook adds the buttons then.
    apply();
    Ok(())
}

/// Store new player state and refresh the buttons on the UI thread.
pub fn update(app: &AppHandle, playing: bool, favorite: bool, has_track: bool) {
    if let Ok(mut s) = STATE.lock() {
        *s = ThumbState {
            playing,
            favorite,
            has_track,
        };
    }
    let _ = app.run_on_main_thread(apply);
}

unsafe extern "system" fn hook_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if Some(&msg) == TASKBAR_CREATED_MSG.get() {
        // Explorer (re)created our taskbar button: buttons must be added again.
        BUTTONS_ADDED.store(false, Ordering::SeqCst);
        apply();
    } else if msg == WM_COMMAND && ((wparam.0 >> 16) & 0xffff) as u32 == THBN_CLICKED {
        let action = match (wparam.0 & 0xffff) as u32 {
            ID_PREV => Some("prev"),
            ID_TOGGLE => Some("toggle"),
            ID_NEXT => Some("next"),
            ID_FAVORITE => Some("favorite"),
            _ => None,
        };
        if let (Some(action), Some(app)) = (action, APP.get()) {
            let _ = app.emit("thumbbar", action);
            return LRESULT(0);
        }
    }

    let prev: WNDPROC = std::mem::transmute(PREV_PROC.load(Ordering::SeqCst));
    CallWindowProcW(prev, hwnd, msg, wparam, lparam)
}

/// Must run on the UI thread.
fn apply() {
    let hwnd = hwnd();
    if hwnd.0.is_null() {
        return;
    }
    let state = STATE.lock().map(|s| *s).unwrap_or_default();

    let mut icons_guard = match ICONS.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if icons_guard.is_none() {
        *icons_guard = Some(unsafe { build_icons(hwnd) });
    }
    let icons = icons_guard.as_ref().unwrap();

    let enabled = if state.has_track { THBF_ENABLED } else { THBF_DISABLED };
    let buttons = [
        button(ID_PREV, icons.prev, "Previous", enabled),
        button(
            ID_TOGGLE,
            if state.playing { icons.pause } else { icons.play },
            if state.playing { "Pause" } else { "Play" },
            enabled,
        ),
        button(ID_NEXT, icons.next, "Next", enabled),
        button(
            ID_FAVORITE,
            if state.favorite { icons.heart_fill } else { icons.heart },
            if state.favorite { "Remove from Favorites" } else { "Add to Favorites" },
            enabled,
        ),
    ];

    unsafe {
        let Ok(taskbar) = CoCreateInstance::<_, ITaskbarList3>(&TaskbarList, None, CLSCTX_INPROC_SERVER)
        else {
            return;
        };
        if taskbar.HrInit().is_err() {
            return;
        }
        // ThumbBarAddButtons only works once per window; after that, update in place.
        if BUTTONS_ADDED.load(Ordering::SeqCst) {
            let _ = taskbar.ThumbBarUpdateButtons(hwnd, &buttons);
        } else if taskbar.ThumbBarAddButtons(hwnd, &buttons).is_ok() {
            BUTTONS_ADDED.store(true, Ordering::SeqCst);
        }
    }
}

fn button(id: u32, icon: HICON, tip: &str, flags: windows::Win32::UI::Shell::THUMBBUTTONFLAGS) -> THUMBBUTTON {
    let mut sz_tip = [0u16; 260];
    for (slot, unit) in sz_tip.iter_mut().zip(tip.encode_utf16().take(259)) {
        *slot = unit;
    }
    THUMBBUTTON {
        dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
        iId: id,
        iBitmap: 0,
        hIcon: icon,
        szTip: sz_tip,
        dwFlags: flags,
    }
}

unsafe fn build_icons(hwnd: HWND) -> Icons {
    let dpi = GetDpiForWindow(hwnd).max(96);
    let size = (16 * dpi / 96) as i32;
    Icons {
        prev: glyph_icon(GLYPH_PREV, size),
        play: glyph_icon(GLYPH_PLAY, size),
        pause: glyph_icon(GLYPH_PAUSE, size),
        next: glyph_icon(GLYPH_NEXT, size),
        heart: glyph_icon(GLYPH_HEART, size),
        heart_fill: glyph_icon(GLYPH_HEART_FILL, size),
    }
}

/// Draw one icon-font glyph in white with anti-aliased alpha and wrap it as an HICON.
unsafe fn glyph_icon(glyph: char, size: i32) -> HICON {
    let hdc = CreateCompatibleDC(None);

    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size,
            biHeight: -size, // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
    let Ok(color) = CreateDIBSection(Some(hdc), &bmi, DIB_RGB_COLORS, &mut bits, None, 0) else {
        let _ = DeleteDC(hdc);
        return HICON::default();
    };
    let old_bmp = SelectObject(hdc, HGDIOBJ(color.0));

    let font = make_font(hdc, size, w!("Segoe Fluent Icons"))
        .unwrap_or_else(|| make_font(hdc, size, w!("Segoe MDL2 Assets")).unwrap_or_default());
    let old_font = SelectObject(hdc, HGDIOBJ(font.0));
    SetTextColor(hdc, windows::Win32::Foundation::COLORREF(0x00FF_FFFF));
    SetBkMode(hdc, TRANSPARENT);

    let mut text: Vec<u16> = glyph.to_string().encode_utf16().collect();
    let mut rect = windows::Win32::Foundation::RECT {
        left: 0,
        top: 0,
        right: size,
        bottom: size,
    };
    DrawTextW(hdc, &mut text, &mut rect, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOCLIP);

    // GDI wrote grey anti-aliased coverage into RGB and left alpha at 0.
    // Turn coverage into premultiplied white with matching alpha.
    let pixels = std::slice::from_raw_parts_mut(bits as *mut u8, (size * size * 4) as usize);
    for px in pixels.chunks_exact_mut(4) {
        let coverage = px[0].max(px[1]).max(px[2]);
        px[0] = coverage;
        px[1] = coverage;
        px[2] = coverage;
        px[3] = coverage;
    }

    SelectObject(hdc, old_font);
    SelectObject(hdc, old_bmp);
    let _ = DeleteObject(HGDIOBJ(font.0));

    let mask = CreateBitmap(size, size, 1, 1, None);
    let info = ICONINFO {
        fIcon: true.into(),
        xHotspot: 0,
        yHotspot: 0,
        hbmMask: mask,
        hbmColor: color,
    };
    let icon = CreateIconIndirect(&info).unwrap_or_default();

    let _ = DeleteObject(HGDIOBJ(mask.0));
    let _ = DeleteObject(HGDIOBJ(color.0));
    let _ = DeleteDC(hdc);
    icon
}

/// Create the font and confirm GDI didn't silently substitute another face.
unsafe fn make_font(
    hdc: windows::Win32::Graphics::Gdi::HDC,
    size: i32,
    face: PCWSTR,
) -> Option<windows::Win32::Graphics::Gdi::HFONT> {
    let font = CreateFontW(
        -size,
        0,
        0,
        0,
        FW_NORMAL.0 as i32,
        0,
        0,
        0,
        DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS,
        CLIP_DEFAULT_PRECIS,
        ANTIALIASED_QUALITY,
        DEFAULT_PITCH.0 as u32,
        face,
    );
    if font.is_invalid() {
        return None;
    }
    let old = SelectObject(hdc, HGDIOBJ(font.0));
    let mut buf = [0u16; 64];
    GetTextFaceW(hdc, Some(&mut buf));
    SelectObject(hdc, old);
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let got = String::from_utf16_lossy(&buf[..len]);
    let want = face.to_string().unwrap_or_default();
    if got.eq_ignore_ascii_case(&want) {
        Some(font)
    } else {
        let _ = DeleteObject(HGDIOBJ(font.0));
        None
    }
}
