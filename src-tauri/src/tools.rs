//! The JDK's other tools: a JShell session, runnable JARs, Javadoc, and
//! JUnit (whose console launcher can be downloaded into the project's lib).

use crate::runner::{class_path, java_bin, no_window, Utf8Stream};
use serde::Serialize;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// ----- JShell ---------------------------------------------------------------------------

struct Shell {
    child: Child,
    stdin: ChildStdin,
    group: Option<crate::job::Group>,
}

#[derive(Default)]
pub struct JShell(Mutex<Option<Shell>>);

/// Which JShell is the current one: the end of an earlier one (stopped, then started again) says nothing about it.
static SHELLS: AtomicU32 = AtomicU32::new(0);

fn pump(app: AppHandle, shell: u32, mut source: impl Read + Send + 'static) {
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        let mut text = Utf8Stream::default();
        while let Ok(n) = source.read(&mut buf) {
            if n == 0 {
                break;
            }
            let s = text.push(&buf[..n]).replace("\r\n", "\n");
            if !s.is_empty() && SHELLS.load(Ordering::SeqCst) == shell {
                let _ = app.emit("jshell-output", s);
            }
        }
        if SHELLS.load(Ordering::SeqCst) == shell {
            let _ = app.emit("jshell-exit", ());
        }
    });
}

/// JShell can't reach classes that have no package (Java's rule), and most small projects have only those. They are
/// compiled once more with a package of their own, which JShell then imports; each file keeps its imports. Returns
/// the folder of the classes; none when there are none, or they don't compile.
fn jshell_classes(root: &Path, jdk_home: &Option<String>, dir: &Path) -> Option<PathBuf> {
    let _ = std::fs::remove_dir_all(dir);
    let src = dir.join("src");
    std::fs::create_dir_all(&src).ok()?;
    let mut list = String::new();
    for f in crate::runner::java_sources(root) {
        let name = f.file_name()?.to_string_lossy().to_string();
        let Ok(bytes) = std::fs::read(&f) else { continue };
        let text = crate::fs::decode(&bytes);
        if name == "module-info.java" || text.lines().any(|l| l.trim_start().starts_with("package ")) {
            continue;
        }
        let copy = src.join(&name);
        std::fs::write(&copy, format!("package project; {}", text.trim_start_matches('\u{feff}'))).ok()?;
        list.push_str(&format!("\"{}\"\n", copy.to_string_lossy().replace('\\', "/")));
    }
    if list.is_empty() {
        return None;
    }
    let argfile = dir.join("files.txt");
    std::fs::write(&argfile, list).ok()?;
    let classes = dir.join("classes");
    let mut cmd = Command::new(java_bin(jdk_home, "javac"));
    cmd.current_dir(root)
        .args(["-encoding", "UTF-8", "-nowarn", "-proc:none", "-d"])
        .arg(&classes)
        .arg("-cp")
        .arg(class_path(root, &root.join("out")))
        .args(crate::runner::javafx_args(root))
        .arg(format!("@{}", argfile.to_string_lossy()));
    no_window(&mut cmd).output().ok()?.status.success().then_some(classes)
}

/// JShell with the project's classes: those in packages from `out`, the others imported (see jshell_classes).
fn jshell_command(root: &Path, jdk_home: &Option<String>, dir: &Path) -> Command {
    let mut cp = crate::runner::class_path_files(root, &root.join("out"));
    let mut startup = None;
    if let Some(classes) = jshell_classes(root, jdk_home, dir) {
        let file = dir.join("imports.jsh");
        if std::fs::write(&file, "import project.*;\n").is_ok() {
            cp = format!("{}{}{cp}", classes.to_string_lossy(), if cp.is_empty() { "" } else if cfg!(windows) { ";" } else { ":" });
            startup = Some(file);
        }
    }
    let mut cmd = Command::new(java_bin(jdk_home, "jshell"));
    cmd.current_dir(root)
        .args(["-J-Dfile.encoding=UTF-8", "-J-Dstdout.encoding=UTF-8", "-J-Dstdin.encoding=UTF-8", "-J-Duser.language=en"])
        .args(["-R-Dfile.encoding=UTF-8", "-R-Dstdout.encoding=UTF-8", "-R-Dstderr.encoding=UTF-8"]);
    if !cp.is_empty() {
        cmd.arg("--class-path").arg(cp);
    }
    cmd.args(crate::runner::javafx_args(root));
    if let Some(file) = startup {
        cmd.args(["--startup", "DEFAULT", "--startup"]).arg(file);
    }
    cmd
}

/// Starts JShell with the project's compiled classes.
#[tauri::command]
pub async fn jshell_start(app: AppHandle, root: String, jdk_home: Option<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || start_jshell(app, root, jdk_home)).await.map_err(err)?
}

fn start_jshell(app: AppHandle, root: String, jdk_home: Option<String>) -> Result<(), String> {
    let state = app.state::<JShell>();
    // Counted first: what an earlier JShell says while it ends isn't shown.
    let shell = SHELLS.fetch_add(1, Ordering::SeqCst) + 1;
    jshell_stop(app.state::<JShell>());
    let dir = std::env::temp_dir().join("logiq-jshell");
    let mut cmd = jshell_command(Path::new(&root), &jdk_home, &dir);
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = no_window(&mut cmd).spawn().map_err(|e| {
        if e.kind() == std::io::ErrorKind::NotFound {
            "JShell was not found. It comes with every JDK from Java 9 on.".to_string()
        } else {
            e.to_string()
        }
    })?;
    let group = crate::job::Group::adopt(&child);
    pump(app.clone(), shell, child.stdout.take().ok_or("no output")?);
    pump(app.clone(), shell, child.stderr.take().ok_or("no error output")?);
    let stdin = child.stdin.take().ok_or("no input")?;
    *state.0.lock().map_err(err)? = Some(Shell { child, stdin, group });
    Ok(())
}

#[tauri::command]
pub fn jshell_send(state: State<JShell>, text: String) -> Result<(), String> {
    let mut slot = state.0.lock().map_err(err)?;
    let s = slot.as_mut().ok_or("JShell isn't running.")?;
    s.stdin.write_all(text.as_bytes()).map_err(err)?;
    s.stdin.flush().map_err(err)
}

#[tauri::command]
pub fn jshell_stop(state: State<JShell>) {
    if let Ok(mut slot) = state.0.lock() {
        if let Some(mut s) = slot.take() {
            let _ = s.stdin.write_all(b"/exit\n");
            // The code runs in a second process, which an endless loop would keep alive: the group ends both.
            crate::job::kill(&mut s.child, s.group.as_ref());
        }
    }
}

// ----- JAR and Javadoc ---------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolResult {
    ok: bool,
    output: String,
    /// What was made: the JAR, or Javadoc's index.html.
    path: String,
}

fn jars_in_lib(root: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(root.join("lib"))
        .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.extension().map(|e| e.eq_ignore_ascii_case("jar")).unwrap_or(false)).collect())
        .unwrap_or_default()
}

/// Packs `<root>/out` into a JAR that runs `main_class` with `java -jar`. Libraries
/// from `lib` are copied into a `lib` folder beside it and listed in the manifest.
#[tauri::command]
pub async fn jar_export(root: String, jdk_home: Option<String>, main_class: String, dest: String) -> Result<ToolResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root);
        let dest = PathBuf::from(dest);
        let libs = jars_in_lib(&root);
        let manifest = std::env::temp_dir().join(format!("logiq-manifest-{}.txt", std::process::id()));
        let mut text = format!("Main-Class: {main_class}\nCreated-By: Logiq Studio\n");
        if !libs.is_empty() {
            let names: Vec<String> = libs.iter().map(|p| format!("lib/{}", p.file_name().unwrap().to_string_lossy())).collect();
            text.push_str(&format!("Class-Path: {}\n", names.join(" ")));
            let lib_dir = dest.parent().unwrap_or(Path::new(".")).join("lib");
            std::fs::create_dir_all(&lib_dir).map_err(err)?;
            for l in &libs {
                std::fs::copy(l, lib_dir.join(l.file_name().unwrap())).map_err(err)?;
            }
        }
        std::fs::write(&manifest, text).map_err(err)?;
        let _ = std::fs::remove_file(&dest);
        let out = no_window(
            Command::new(java_bin(&jdk_home, "jar"))
                .arg("--create")
                .arg("--file")
                .arg(&dest)
                .arg("--manifest")
                .arg(&manifest)
                .arg("-C")
                .arg(root.join("out"))
                .arg("."),
        )
        .output()
        .map_err(err)?;
        let _ = std::fs::remove_file(&manifest);
        Ok(ToolResult {
            ok: out.status.success(),
            output: format!("{}{}", crate::fs::decode(&out.stdout), crate::fs::decode(&out.stderr)),
            path: dest.to_string_lossy().to_string(),
        })
    })
    .await
    .map_err(err)?
}

/// Writes the Javadoc of every Java file to `<root>/doc`, private members included.
#[tauri::command]
pub async fn javadoc_generate(root: String, jdk_home: Option<String>) -> Result<ToolResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root);
        let mut files = Vec::new();
        crate::fs::walk(&root, 20_000, &mut |p| {
            if p.extension().map(|e| e.eq_ignore_ascii_case("java")).unwrap_or(false) {
                files.push(p.to_path_buf());
            }
        });
        if files.is_empty() {
            return Err("There are no .java files in this folder.".to_string());
        }
        let doc = root.join("doc");
        let argfile = std::env::temp_dir().join(format!("logiq-javadoc-{}.txt", std::process::id()));
        std::fs::write(&argfile, files.iter().map(|f| format!("\"{}\"\n", f.to_string_lossy().replace('\\', "/"))).collect::<String>()).map_err(err)?;
        let out = no_window(
            Command::new(java_bin(&jdk_home, "javadoc"))
                .current_dir(&root)
                .args(["-J-Duser.language=en", "-encoding", "UTF-8", "-docencoding", "UTF-8", "-charset", "UTF-8", "-private", "-quiet", "-Xdoclint:none", "-d"])
                .arg(&doc)
                .arg("-cp")
                .arg(class_path(&root, &root.join("out")))
                .args(crate::runner::javafx_args(&root))
                .arg(format!("@{}", argfile.to_string_lossy())),
        )
        .output()
        .map_err(err)?;
        let _ = std::fs::remove_file(&argfile);
        Ok(ToolResult {
            ok: out.status.success() && doc.join("index.html").is_file(),
            output: format!("{}{}", crate::fs::decode(&out.stdout), crate::fs::decode(&out.stderr)),
            path: doc.join("index.html").to_string_lossy().to_string(),
        })
    })
    .await
    .map_err(err)?
}

// ----- JUnit ------------------------------------------------------------------------------

pub const JUNIT_VERSION: &str = "1.12.2";

fn junit_name() -> String {
    format!("junit-platform-console-standalone-{JUNIT_VERSION}.jar")
}

/// The JUnit console launcher in the project's lib folder, if there is one.
#[tauri::command]
pub fn junit_find(root: String) -> Option<String> {
    jars_in_lib(Path::new(&root))
        .into_iter()
        .find(|p| p.file_name().map(|n| n.to_string_lossy().starts_with("junit-platform-console-standalone")).unwrap_or(false))
        .map(|p| p.to_string_lossy().to_string())
}

/// Downloads the JUnit console launcher from Maven Central into `<root>/lib`.
#[tauri::command]
pub async fn junit_download(root: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let url = format!("https://repo1.maven.org/maven2/org/junit/platform/junit-platform-console-standalone/{JUNIT_VERSION}/{}", junit_name());
        let resp = ureq::get(&url).call().map_err(|e| format!("The download failed: {e}"))?;
        let mut bytes = Vec::new();
        resp.into_reader().take(20 * 1024 * 1024).read_to_end(&mut bytes).map_err(err)?;
        if bytes.len() < 100_000 || &bytes[..2] != b"PK" {
            return Err("The download didn't give a JAR file.".into());
        }
        let lib = Path::new(&root).join("lib");
        std::fs::create_dir_all(&lib).map_err(err)?;
        let path = lib.join(junit_name());
        std::fs::write(&path, bytes).map_err(err)?;
        Ok(path.to_string_lossy().to_string())
    })
    .await
    .map_err(err)?
}

// ----- JavaFX ------------------------------------------------------------------------------

/// OpenJFX 21, the long-term release: it runs on Java 17 and newer.
pub const JAVAFX_VERSION: &str = "21.0.13";
const JAVAFX_MODULES: [&str; 4] = ["base", "graphics", "controls", "fxml"];

fn javafx_platform() -> &'static str {
    if cfg!(windows) {
        "win"
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            "mac-aarch64"
        } else {
            "mac"
        }
    } else {
        "linux"
    }
}

/// Whether the project has JavaFX (in `lib/javafx`).
#[tauri::command]
pub fn javafx_find(root: String) -> bool {
    crate::runner::javafx_dir(Path::new(&root)).is_some()
}

/// Downloads OpenJFX (base, graphics, controls and fxml, with this system's native code) from Maven Central into
/// `<root>/lib/javafx`, each checked against Maven's SHA-1. Returns the folder.
#[tauri::command]
pub async fn javafx_download(root: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = Path::new(&root).join("lib").join("javafx");
        std::fs::create_dir_all(&dir).map_err(err)?;
        for m in JAVAFX_MODULES {
            let name = format!("javafx-{m}-{JAVAFX_VERSION}-{}.jar", javafx_platform());
            let url = format!("https://repo1.maven.org/maven2/org/openjfx/javafx-{m}/{JAVAFX_VERSION}/{name}");
            let resp = ureq::get(&url).call().map_err(|e| format!("The download of {name} failed: {e}"))?;
            let mut bytes = Vec::new();
            resp.into_reader().take(40 * 1024 * 1024).read_to_end(&mut bytes).map_err(err)?;
            if bytes.len() < 10_000 || &bytes[..2] != b"PK" {
                return Err(format!("The download of {name} didn't give a JAR file."));
            }
            let want = ureq::get(&format!("{url}.sha1")).call().map_err(|e| format!("The checksum of {name} couldn't be read: {e}"))?.into_string().map_err(err)?;
            let got = sha1_hex(&bytes);
            if !want.trim().to_ascii_lowercase().starts_with(&got) {
                return Err(format!("{name} isn't what Maven Central says it is (its checksum differs)."));
            }
            std::fs::write(dir.join(&name), bytes).map_err(err)?;
        }
        Ok(dir.to_string_lossy().to_string())
    })
    .await
    .map_err(err)?
}

/// SHA-1, as hex: what Maven Central publishes beside each file.
fn sha1_hex(data: &[u8]) -> String {
    let mut h: [u32; 5] = [0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476, 0xC3D2E1F0];
    let mut msg = data.to_vec();
    let bits = (data.len() as u64).wrapping_mul(8);
    msg.push(0x80);
    while msg.len() % 64 != 56 {
        msg.push(0);
    }
    msg.extend_from_slice(&bits.to_be_bytes());
    for chunk in msg.chunks(64) {
        let mut w = [0u32; 80];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([chunk[4 * i], chunk[4 * i + 1], chunk[4 * i + 2], chunk[4 * i + 3]]);
        }
        for i in 16..80 {
            w[i] = (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16]).rotate_left(1);
        }
        let [mut a, mut b, mut c, mut d, mut e] = h;
        for (i, wi) in w.iter().enumerate() {
            let (f, k) = match i {
                0..=19 => ((b & c) | (!b & d), 0x5A827999),
                20..=39 => (b ^ c ^ d, 0x6ED9EBA1),
                40..=59 => ((b & c) | (b & d) | (c & d), 0x8F1BBCDC),
                _ => (b ^ c ^ d, 0xCA62C1D6),
            };
            let t = a.rotate_left(5).wrapping_add(f).wrapping_add(e).wrapping_add(k).wrapping_add(*wi);
            e = d;
            d = c;
            c = b.rotate_left(30);
            b = a;
            a = t;
        }
        for (x, y) in h.iter_mut().zip([a, b, c, d, e]) {
            *x = x.wrapping_add(y);
        }
    }
    h.iter().map(|x| format!("{x:08x}")).collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRun {
    ok: bool,
    output: String,
    /// The XML reports (legacy JUnit format): one for JUnit 5's tests, one for JUnit 4's.
    reports: Vec<String>,
}

/// The test run in progress, so that a test that never ends can be stopped.
#[derive(Default)]
pub struct Tests(Mutex<Option<(Child, Option<crate::job::Group>)>>);

#[tauri::command]
pub fn junit_stop(state: State<Tests>) {
    if let Some((child, group)) = state.0.lock().ok().as_mut().and_then(|c| c.as_mut()) {
        crate::job::kill(child, group.as_ref());
    }
}

fn read_all(source: Option<impl Read>) -> Vec<u8> {
    let mut bytes = Vec::new();
    if let Some(mut s) = source {
        let _ = s.read_to_end(&mut bytes);
    }
    bytes
}

/// Runs every test class in `<root>/out` (or one class / one method) with the console launcher.
#[tauri::command]
pub async fn junit_run(app: AppHandle, root: String, jdk_home: Option<String>, launcher: String, select: Option<String>) -> Result<TestRun, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root);
        let reports = root.join("out").join("test-reports");
        let _ = std::fs::remove_dir_all(&reports);
        let mut cmd = Command::new(java_bin(&jdk_home, "java"));
        cmd.current_dir(&root)
            .args(["-Dfile.encoding=UTF-8", "-Dstdout.encoding=UTF-8", "-Dstderr.encoding=UTF-8"])
            .args(crate::runner::javafx_run_args(&root, &jdk_home))
            .arg("-jar")
            .arg(&launcher)
            .arg("execute")
            .arg("--class-path")
            .arg(crate::runner::class_path_files(&root, &root.join("out")))
            .args(["--disable-banner", "--details=tree", "--details-theme=ascii"])
            // What each test prints goes into the report, next to the test.
            .args(["--config=junit.platform.output.capture.stdout=true", "--config=junit.platform.output.capture.stderr=true", "--reports-dir"])
            .arg(&reports);
        match select.as_deref() {
            Some(s) if s.contains('#') => {
                cmd.arg("--select-method").arg(s);
            }
            Some(s) if !s.is_empty() => {
                cmd.arg("--select-class").arg(s);
            }
            _ => {
                cmd.arg("--scan-class-path");
            }
        }
        cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut child = no_window(&mut cmd).spawn().map_err(err)?;
        let (stdout, stderr) = (child.stdout.take(), child.stderr.take());
        let tests = app.state::<Tests>();
        let group = crate::job::Group::adopt(&child);
        *tests.0.lock().map_err(err)? = Some((child, group));
        let errors = std::thread::spawn(move || read_all(stderr));
        let mut output = read_all(stdout);
        output.extend(errors.join().unwrap_or_default());
        let child = tests.0.lock().map_err(err)?.take();
        let ok = child
            .and_then(|(mut c, group)| {
                let status = c.wait().ok();
                if let Some(g) = group {
                    g.release();
                }
                status
            })
            .map(|s| s.success())
            .unwrap_or(false);
        let mut files: Vec<PathBuf> = std::fs::read_dir(&reports)
            .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.extension().map(|e| e == "xml").unwrap_or(false)).collect())
            .unwrap_or_default();
        files.sort();
        Ok(TestRun {
            ok,
            output: crate::fs::decode(&output).replace("\r\n", "\n"),
            reports: files.iter().filter_map(|p| std::fs::read_to_string(p).ok()).collect(),
        })
    })
    .await
    .map_err(err)?
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A class without a package, in a folder with a space and a library folder: JShell can use it.
    #[test]
    fn jshell_knows_classes_without_a_package() {
        let Some(jdk) = crate::testing::need(crate::runner::detect_jdks().into_iter().next(), "jdk") else { return };
        let home = Some(jdk.home);
        let base = std::env::temp_dir().join(format!("logiq jshell test {}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        let root = base.join("my project");
        std::fs::create_dir_all(root.join("lib")).unwrap();
        std::fs::write(root.join("Counter.java"), "import java.util.*;\npublic class Counter { private List<Integer> all = new ArrayList<>(); public void add(int n) { all.add(n); } public int total() { return all.stream().mapToInt(i -> i).sum(); } }").unwrap();
        std::fs::write(root.join("Uses.java"), "public class Uses { public static int two() { Counter c = new Counter(); c.add(2); return c.total(); } }").unwrap();
        let mut cmd = jshell_command(&root, &home, &base.join("shell"));
        let mut child = no_window(cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())).spawn().unwrap();
        child.stdin.take().unwrap().write_all(b"new Counter().total() + 41\nUses.two() + 5\n/exit\n").unwrap();
        let out = child.wait_with_output().unwrap();
        let text = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        assert!(text.contains("==> 41") && text.contains("==> 7"), "{text}");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn sha1_matches_known_values() {
        assert_eq!(sha1_hex(b""), "da39a3ee5e6b4b0d3255bfef95601890afd80709");
        assert_eq!(sha1_hex(b"abc"), "a9993e364706816aba3e25717850c26c9cd0d89d");
        // Longer than one block.
        assert_eq!(sha1_hex(&[b'a'; 1000]), "291e9a6c66994949b57ba5e650361e98fc36b1ba");
    }

    /// Builds a runnable JAR and Javadoc with the installed JDK.
    #[test]
    fn jar_and_javadoc() {
        let Some(jdk) = crate::testing::need(crate::runner::detect_jdks().into_iter().next(), "jdk") else { return };
        let dir = std::env::temp_dir().join(format!("logiq-tools-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("out")).unwrap();
        std::fs::write(dir.join("Hello.java"), "/** Says hello. */\npublic class Hello {\n    /** Starts. @param args unused */\n    public static void main(String[] args) { System.out.println(\"hi\"); }\n}\n").unwrap();
        let javac = Path::new(&jdk.home).join("bin").join(if cfg!(windows) { "javac.exe" } else { "javac" });
        assert!(Command::new(javac).args(["-encoding", "UTF-8", "-d"]).arg(dir.join("out")).arg(dir.join("Hello.java")).status().unwrap().success());
        let root = dir.to_string_lossy().to_string();
        let jar = dir.join("dist").join("hello.jar");
        std::fs::create_dir_all(jar.parent().unwrap()).unwrap();
        let r = tauri::async_runtime::block_on(jar_export(root.clone(), None, "Hello".into(), jar.to_string_lossy().to_string())).unwrap();
        assert!(r.ok, "{}", r.output);
        let java = Path::new(&jdk.home).join("bin").join(if cfg!(windows) { "java.exe" } else { "java" });
        let out = Command::new(java).arg("-jar").arg(&jar).output().unwrap();
        assert_eq!(String::from_utf8_lossy(&out.stdout).trim(), "hi");
        let d = tauri::async_runtime::block_on(javadoc_generate(root, None)).unwrap();
        assert!(d.ok, "{}", d.output);
        assert!(std::fs::read_to_string(dir.join("doc").join("Hello.html")).unwrap().contains("Says hello."));
        let _ = std::fs::remove_dir_all(dir);
    }
}
