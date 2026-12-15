// Starts and closes the test build of Logiq Studio. It must never reach a copy someone uses: the test build has
// an identifier of its own (so the single-instance check can't hand its folder to the installed app), its own
// WebView profile, and its own debug port, which is checked to belong to the process started here.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, openSync, readSync, closeSync, statSync } from "node:fs";
import { wait } from "./driver.mjs";

export const IDENTIFIER = "com.voltiq.logiq-studio-e2e";

function ps(script) {
  return execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true }).trim();
}

/** Whether the exe is a test build: its embedded configuration carries the test identifier. */
export function isTestBuild(exe) {
  if (!existsSync(exe)) return false;
  const needle = Buffer.from(IDENTIFIER);
  const fd = openSync(exe, "r");
  try {
    const size = statSync(exe).size;
    const chunk = Buffer.alloc(8 << 20);
    for (let pos = 0; pos < size; pos += chunk.length - needle.length) {
      const n = readSync(fd, chunk, 0, chunk.length, pos);
      if (chunk.subarray(0, n).includes(needle)) return true;
    }
    return false;
  } finally {
    closeSync(fd);
  }
}

/** The process listening on a local port, or null. */
function listener(port) {
  const out = ps(`(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess`);
  return out ? Number(out) : null;
}

function parentOf(pid) {
  const out = ps(`(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").ParentProcessId`);
  return out ? Number(out) : null;
}

/**
 * Starts the test build with `args` (a folder or file to open), its WebView profile in `profile`, and the
 * debug port `port`. Resolves once the port is open and known to be its own.
 */
export async function launch({ exe, profile, port, args = [], env = {} }) {
  if (!isTestBuild(exe)) throw new Error(`${exe} isn't a test build (build it with npm run e2e:build)`);
  if (listener(port)) throw new Error(`port ${port} is in use already; close what uses it`);
  const child = spawn(exe, args, {
    env: {
      ...process.env,
      ...env,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} --remote-allow-origins=http://127.0.0.1:${port}`,
    },
    stdio: "ignore",
    windowsHide: false,
  });
  let exited = null;
  child.on("exit", (code) => (exited = code ?? -1));
  for (let i = 0; i < 120; i++) {
    await wait(500);
    if (exited !== null) throw new Error(`the app ended as it started (exit code ${exited})`);
    const owner = listener(port);
    if (!owner) continue;
    // WebView2 listens in a browser process the app started.
    if (owner !== child.pid && parentOf(owner) !== child.pid) {
      child.kill();
      throw new Error(`port ${port} belongs to another program (process ${owner})`);
    }
    return {
      pid: child.pid,
      exited: () => exited !== null,
      /** Closes the window as a person would; ends the process if it doesn't go within `ms`. */
      async close(ms = 15000) {
        if (exited !== null) return true;
        try {
          ps(`$p = Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue; if ($p) { [void]$p.CloseMainWindow() }`);
        } catch {
          // Gone already.
        }
        for (let t = 0; t < ms / 250 && exited === null; t++) await wait(250);
        if (exited !== null) return true;
        try {
          execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
        } catch {
          // Gone in the meantime.
        }
        return false;
      },
    };
  }
  child.kill();
  throw new Error("the app's debug port didn't open within a minute");
}

/** Processes whose command line mentions `text` (what a journey's programs left running), as "pid name". */
export function processesMentioning(text) {
  const q = text.replace(/'/g, "''");
  const out = ps(
    `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${q}') -and $_.ProcessId -ne $PID } | ForEach-Object { "$($_.ProcessId) $($_.Name)" }`,
  );
  return out ? out.split(/\r?\n/) : [];
}

export function kill(pids) {
  for (const pid of pids) {
    try {
      execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // Ended already.
    }
  }
}
