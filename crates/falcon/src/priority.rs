//! The threads that keep a motor's command alive must not wait for the computer's other work. With
//! every core busy an ordinary thread was woken up to 84 ms late, one like this 5 ms
//! (docs/evidence/2026-12-27-wakeup-delay).

/// Puts the calling thread ahead of ordinary ones. Where that is not possible it stays as it is.
#[cfg(windows)]
#[allow(unsafe_code)]
pub(crate) fn raise() {
    use windows_sys::Win32::System::Threading::{GetCurrentThread, SetThreadPriority, THREAD_PRIORITY_HIGHEST};
    // SAFETY: the handle GetCurrentThread gives always stands for the calling thread, and the call takes no pointers.
    unsafe { SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST) };
}

#[cfg(not(windows))]
pub(crate) fn raise() {}
