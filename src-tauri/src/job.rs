//! Programs Logiq Studio starts for the user (runs, tests, JShell, the debugger, the object bench, PHP's web
//! server) each go into a Windows job object with what they start in turn. Stopping one ends the whole tree,
//! and when Logiq Studio closes, or crashes, Windows ends whatever is still running: the job's last handle is
//! gone. A program that ends by itself releases what it left behind (a browser it opened, say).
//!
//! Language servers, Git and the terminal stay outside: they end on their own, and killing a language server
//! in the middle of saving its index would spoil it.

use std::process::Child;

pub struct Group {
    #[cfg(windows)]
    handle: imp::Handle,
}

impl Group {
    /// Puts a process that has just started into a group of its own. None when Windows refuses (or elsewhere).
    pub fn adopt(child: &Child) -> Option<Group> {
        #[cfg(windows)]
        {
            imp::adopt(child).map(|handle| Group { handle })
        }
        #[cfg(not(windows))]
        {
            let _ = child;
            None
        }
    }

    /// Ends every process in the group.
    pub fn kill(&self) {
        #[cfg(windows)]
        imp::kill(&self.handle);
    }

    /// The program ended by itself: what it left running may go on after Logiq Studio closes.
    pub fn release(&self) {
        #[cfg(windows)]
        imp::release(&self.handle);
    }
}

/// Ends a process and everything it started: its group, or only the process when it has none.
pub fn kill(child: &mut Child, group: Option<&Group>) {
    if let Some(g) = group {
        g.kill();
    }
    let _ = child.kill();
}

#[cfg(windows)]
mod imp {
    use std::os::windows::io::AsRawHandle;
    use std::process::Child;
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject,
        JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    };

    pub struct Handle(HANDLE);

    // A job handle may be used from any thread.
    unsafe impl Send for Handle {}
    unsafe impl Sync for Handle {}

    impl Drop for Handle {
        fn drop(&mut self) {
            // With "kill on close" still set, this ends what is left in the job.
            unsafe { CloseHandle(self.0) };
        }
    }

    fn set_kill_on_close(job: HANDLE, on: bool) -> bool {
        let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = unsafe { std::mem::zeroed() };
        if on {
            info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        }
        unsafe {
            SetInformationJobObject(
                job,
                JobObjectExtendedLimitInformation,
                &info as *const _ as *const core::ffi::c_void,
                std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
            ) != 0
        }
    }

    pub fn adopt(child: &Child) -> Option<Handle> {
        let job = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
        if job.is_null() {
            return None;
        }
        let handle = Handle(job);
        if !set_kill_on_close(job, true) {
            return None;
        }
        if unsafe { AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) } == 0 {
            // Already ended, or in a job that allows no other: the process is ended the usual way.
            set_kill_on_close(job, false);
            return None;
        }
        Some(handle)
    }

    pub fn kill(h: &Handle) {
        unsafe { TerminateJobObject(h.0, 1) };
    }

    pub fn release(h: &Handle) {
        set_kill_on_close(h.0, false);
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    fn alive(pid: u32) -> bool {
        let out = Command::new("tasklist").args(["/FI", &format!("PID eq {pid}"), "/NH"]).output().unwrap();
        String::from_utf8_lossy(&out.stdout).contains(&pid.to_string())
    }

    fn wait_until(f: impl Fn() -> bool) -> bool {
        let end = Instant::now() + Duration::from_secs(10);
        while Instant::now() < end {
            if f() {
                return true;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        false
    }

    /// A process that starts another one, prints that one's id and waits.
    fn parent_and_child() -> Child {
        Command::new("powershell")
            .args(["-NoProfile", "-Command", "$p = Start-Process powershell -ArgumentList '-NoProfile','-Command','Start-Sleep 60' -PassThru -WindowStyle Hidden; Write-Output $p.Id; Start-Sleep 60"])
            .stdout(Stdio::piped())
            .spawn()
            .unwrap()
    }

    /// The id of the process the parent started.
    fn grandchild(child: &mut Child) -> u32 {
        use std::io::{BufRead, BufReader};
        let mut line = String::new();
        BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
        line.trim().parse().unwrap()
    }

    #[test]
    fn stopping_ends_what_the_program_started() {
        let mut child = parent_and_child();
        let group = Group::adopt(&child).expect("a job");
        let inner = grandchild(&mut child);
        assert!(alive(inner));
        kill(&mut child, Some(&group));
        assert!(wait_until(|| !alive(inner)), "the process the program started still runs");
    }

    #[test]
    fn closing_ends_what_is_left_and_released_processes_go_on() {
        let mut child = parent_and_child();
        let group = Group::adopt(&child).unwrap();
        let inner = grandchild(&mut child);
        drop(group);
        assert!(wait_until(|| !alive(inner)), "closing the group left a process running");
        let _ = child.wait();

        let mut child = parent_and_child();
        let group = Group::adopt(&child).unwrap();
        let inner = grandchild(&mut child);
        group.release();
        let _ = child.kill();
        let _ = child.wait();
        drop(group);
        std::thread::sleep(Duration::from_millis(500));
        assert!(alive(inner), "a released process was ended");
        let _ = Command::new("taskkill").args(["/F", "/PID", &inner.to_string()]).output();
    }
}
