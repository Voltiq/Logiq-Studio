//! For tests that need a program installed (a JDK, PHP, a C compiler): without it they are skipped, and say so.
//! Where the program must be there, as in CI, `LOGIQ_NEED_TOOLS` lists it (`jdk,php`) and its absence fails.

use std::io::Write;

/// `found`, or a note that the test was skipped (a failure when `tool` is listed in LOGIQ_NEED_TOOLS).
pub fn need<T>(found: Option<T>, tool: &str) -> Option<T> {
    if found.is_none() {
        let required = std::env::var("LOGIQ_NEED_TOOLS").unwrap_or_default();
        if required.split(',').any(|t| t.trim().eq_ignore_ascii_case(tool)) {
            panic!("this test needs {tool}, and LOGIQ_NEED_TOOLS says it must be there");
        }
        // Straight to stderr: the test harness hides what print macros write in tests that pass.
        let _ = writeln!(std::io::stderr(), "    skipped: {} (no {tool} found)", std::thread::current().name().unwrap_or("a test"));
    }
    found
}
