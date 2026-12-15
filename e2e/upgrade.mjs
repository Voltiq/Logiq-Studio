// After a release: the previous version, installed for real, updates itself to the new one, and the open tabs,
// unsaved text and settings come through. It installs Logiq Studio, so it runs only in CI, on a fresh runner.
//
//   node e2e/upgrade.mjs <previous version's setup.exe> <new version>
import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, EDITOR, wait } from "./driver.mjs";

if (process.env.CI !== "true") {
  console.error("This installs Logiq Studio over what is there; it runs only in CI.");
  process.exit(1);
}
const [installer, expected] = process.argv.slice(2);
const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 9370;
const exe = join(process.env.LOCALAPPDATA, "Logiq Studio", "logiq-studio.exe");
const project = join(process.env.RUNNER_TEMP, "upgrade", "project");
const ps = (s) => execFileSync("powershell", ["-NoProfile", "-Command", s], { encoding: "utf8" }).trim();
const version = () => ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`);
const up = async () => {
  for (let i = 0; i < 240; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/json`).then((r) => r.ok, () => false)) return true;
    await wait(500);
  }
  return false;
};
const fail = (why) => {
  console.error(`✗ ${why}`);
  process.exit(1);
};

console.log(`Installing ${installer}`);
execFileSync(installer, ["/S"], { stdio: "inherit" });
const before = version();
console.log(`Installed ${before}`);
mkdirSync(project, { recursive: true });
cpSync(join(HERE, "fixtures", "java"), project, { recursive: true });

// The debug port: from this variable where the app runs unelevated, else from the WebView2 machine policy the
// workflow sets (an elevated app ignores WEBVIEW2_* variables). The restart after the update gets it too.
process.env.WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = `--remote-debugging-port=${PORT} --remote-allow-origins=http://127.0.0.1:${PORT}`;
spawn(exe, [project], { stdio: "ignore", detached: true }).unref();
if (!(await up())) fail("the installed version didn't start");
let d = await connect(PORT, join(HERE, "out"));
const dialog = `[...document.querySelectorAll("[role=dialog]")].find(e=>e.textContent.includes(${JSON.stringify(expected)}))`;

// The update window shows at start; later, once there is something to keep.
if (await d.until(dialog, 60000)) await d.click("[role=dialog] button", "Later");
await d.skipTour();
await d.ev(`const s=JSON.parse(localStorage.getItem("logiq.settings")??"{}"); localStorage.setItem("logiq.settings", JSON.stringify({...s, theme: "light", fontSize: 15})); setTimeout(()=>location.reload(), 50); return 1`);
await wait(4000);
await d.must(`document.querySelector("#root > *")`, "the window didn't come back after the settings changed", 20000);
if (await d.until(dialog, 30000)) await d.click("[role=dialog] button", "Later");
await d.skipTour();
await d.open("Counter.java");
await d.cursor("public class Counter {", true);
await d.type("\n    // typed before the update");
await d.must(`document.querySelector(".tab.is-on.is-dirty")`, "the tab isn't marked unsaved");

console.log(`Updating ${before} to ${expected}`);
await d.command("Look for updates");
await d.must(dialog, `no update to ${expected} offered`, 60000);
await d.click("[role=dialog] button", "Update now");
d.close();
// The old version goes, the installer runs, the new version starts.
for (let i = 0; i < 120 && (await fetch(`http://127.0.0.1:${PORT}/json`).then(() => true, () => false)); i++) await wait(500);
if (!(await up())) {
  console.log("The new version didn't start with the debug port; starting it again");
  spawn(exe, [], { stdio: "ignore", detached: true }).unref();
  if (!(await up())) fail("the new version didn't start");
}
await wait(3000);
d = await connect(PORT, join(HERE, "out"));
const after = version();
if (after !== expected) fail(`the installed version is ${after}, not ${expected}`);
await d.skipTour();
const checks = [
  [`document.querySelector(".tab.is-dirty")?.textContent.includes("Counter.java")`, "Counter.java isn't open as an unsaved tab"],
  [`${EDITOR}?.state.doc.toString().includes("// typed before the update")`, "the unsaved text is gone"],
  [`JSON.parse(localStorage.getItem("logiq.settings")).theme === "light" && JSON.parse(localStorage.getItem("logiq.settings")).fontSize === 15`, "the settings changed"],
];
for (const [expr, why] of checks) {
  if (!(await d.until(expr, 20000))) {
    await d.shot("upgrade-failed");
    fail(why);
  }
}
console.log(`✓ ${before} updated itself to ${after}; tabs, unsaved text and settings came through`);
d.close();
ps(`Get-Process logiq-studio -ErrorAction SilentlyContinue | Stop-Process -Force`);
process.exit(0);
