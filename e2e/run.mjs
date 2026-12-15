// Runs the journeys: each starts the test build on a fresh copy of its fixture with a fresh profile, drives it
// with real input, and closes it. A failing journey leaves a screenshot in e2e/out.
//
//   node e2e/run.mjs                 all journeys
//   node e2e/run.mjs run debugger    the journeys whose names contain "run" or "debugger"
//
// LOGIQ_E2E_EXE     the test build (default: e2e/app/logiq-studio-e2e.exe, made by npm run e2e:build)
// LOGIQ_NEED_TOOLS  tools that must be there (jdk,git,…): a journey that needs a missing one fails instead of
//                   being skipped
// LOGIQ_E2E_DOWNLOADS=1  lets journeys download what they need (JUnit, the Java language server)
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connect, wait } from "./driver.mjs";
import { IDENTIFIER, kill, launch, processesMentioning } from "./app.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXE = resolve(process.env.LOGIQ_E2E_EXE ?? join(HERE, "app", "logiq-studio-e2e.exe"));
const OUT = join(HERE, "out");
// The long form of the path (not C:\Users\NICOLA~1\…), as processes name it in their command lines.
const WORK = join(realpathSync.native(tmpdir()), "logiq-e2e");
const PORT = 9360;
const NEED = (process.env.LOGIQ_NEED_TOOLS ?? "").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
const ROAMING = join(process.env.APPDATA, IDENTIFIER);
const LOCAL = join(process.env.LOCALAPPDATA, IDENTIFIER);

const onPath = (program) => {
  try {
    return execFileSync("where.exe", [program], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split(/\r?\n/)[0] || null;
  } catch {
    return null;
  }
};

// The Java language server the test build uses: copied once from an installed Logiq Studio, so it isn't
// downloaded again; or, when downloads are allowed, downloaded from where the app downloads it.
function javaServer() {
  const mine = join(ROAMING, "jdtls");
  if (existsSync(join(mine, "plugins"))) return true;
  const installed = join(process.env.APPDATA, "com.voltiq.logiq-studio", "jdtls");
  if (existsSync(join(installed, "plugins"))) {
    cpSync(installed, mine, { recursive: true });
    return true;
  }
  if (process.env.LOGIQ_E2E_DOWNLOADS !== "1") return false;
  const archive = join(WORK, "jdtls.tar.gz");
  mkdirSync(mine, { recursive: true });
  execFileSync(join(process.env.SystemRoot, "System32", "curl.exe"), ["-sSfL", "-o", archive, "https://download.eclipse.org/jdtls/snapshots/jdt-language-server-latest.tar.gz"], { stdio: "inherit" });
  execFileSync(join(process.env.SystemRoot, "System32", "tar.exe"), ["-xzf", archive, "-C", mine], { stdio: "inherit" });
  rmSync(archive);
  return existsSync(join(mine, "plugins"));
}

/** Why JDT LS didn't come up: the tails of its logs, and what it says when started by hand for 20 s. */
async function jdtlsReport() {
  const out = [];
  const tail = (file) => {
    try {
      out.push(`${file}:`, ...readFileSync(file, "utf8").trim().split(/\r?\n/).slice(-25).map((l) => "  " + l));
    } catch {
      // Not there.
    }
  };
  const mine = join(ROAMING, "jdtls");
  const config = join(mine, "config_win");
  for (const f of existsSync(config) ? readdirSync(config) : []) if (f.endsWith(".log")) tail(join(config, f));
  const spaces = join(LOCAL, "jdtls-workspaces");
  for (const w of existsSync(spaces) ? readdirSync(spaces) : []) tail(join(spaces, w, ".metadata", ".log"));
  const plugins = existsSync(join(mine, "plugins")) ? readdirSync(join(mine, "plugins")) : [];
  const jar = plugins.find((n) => n.startsWith("org.eclipse.equinox.launcher_") && n.endsWith(".jar"));
  if (!jar) return [...out, "no launcher in " + mine].join("\n");
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java.exe") : "java";
  const probe = join(WORK, "jdtls-probe");
  mkdirSync(probe, { recursive: true });
  const { spawn } = await import("node:child_process");
  const p = spawn(java, ["-Declipse.application=org.eclipse.jdt.ls.core.id1", "-Dosgi.bundles.defaultStartLevel=4", "-Declipse.product=org.eclipse.jdt.ls.core.product", "-Dlog.level=ALL", "-Xmx1G", "--add-modules=ALL-SYSTEM", "-jar", join(mine, "plugins", jar), "-configuration", config, "-data", probe]);
  let text = "";
  p.stdout.on("data", (b) => (text += b));
  p.stderr.on("data", (b) => (text += b));
  let code = null;
  p.on("exit", (c) => (code = c));
  for (let i = 0; i < 40 && code === null; i++) await wait(500);
  if (code === null) p.kill();
  out.push(`started by hand (${jar}): ${code === null ? "still running after 20 s" : "ended with " + code}`, ...text.trim().split(/\r?\n/).slice(-25).map((l) => "  " + l));
  return out.join("\n");
}

const TOOLS = {
  jdk: () => !!(process.env.JAVA_HOME || onPath("java")),
  git: () => !!onPath("git"),
  jdtls: javaServer,
  downloads: () => process.env.LOGIQ_E2E_DOWNLOADS === "1",
  mvn: () => !!onPath("mvn"),
  gradle: () => !!onPath("gradle"),
  kotlinc: () => !!onPath("kotlinc"),
  python: () => !!onPath("python"),
  pylsp: () => !!(onPath("basedpyright-langserver") || onPath("pyright-langserver") || onPath("pylsp")),
  php: () => !!onPath("php"),
  intelephense: () => !!(onPath("intelephense") || onPath("phpactor")),
  clang: () => !!(onPath("clang") || onPath("gcc")),
  clangd: () => !!onPath("clangd"),
  jdk17: () => !!process.env.JAVA_HOME_17_X64,
  jdk21: () => !!process.env.JAVA_HOME_21_X64,
};

const filters = process.argv.slice(2);
const journeys = [];
for (const f of readdirSync(join(HERE, "journeys")).filter((f) => /^\d+-.*\.mjs$/.test(f)).sort()) {
  const j = (await import(pathToFileURL(join(HERE, "journeys", f)).href)).default;
  if (!filters.length || filters.some((x) => j.name.includes(x))) journeys.push(j);
}

/** Deletes a folder of the test's; WebView2 processes of an earlier run (they name their profile in it) end first. */
async function clear(dir) {
  for (let i = 0; i < 20 && processesMentioning(dir).length; i++) await wait(500);
  kill(processesMentioning(dir).map((l) => Number(l.split(" ")[0])));
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
  } catch (e) {
    console.log(`(${dir} couldn't be deleted: ${e.code})`);
  }
}

// A fresh start: nothing left from an earlier run but the language server.
await clear(WORK);
mkdirSync(WORK, { recursive: true });
rmSync(LOCAL, { recursive: true, force: true });
for (const e of existsSync(ROAMING) ? readdirSync(ROAMING) : []) if (e !== "jdtls") rmSync(join(ROAMING, e), { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const results = [];
let unstartable = 0;
for (const j of journeys) {
  // Two journeys in a row that couldn't start the app: the rest won't either.
  if (unstartable >= 2) {
    results.push({ name: j.name, status: "failed", note: "not run: the app doesn't start" });
    console.log(`✗ ${j.name}: not run, the app doesn't start`);
    continue;
  }
  const missing = (j.needs ?? []).filter((t) => !TOOLS[t]?.());
  if (missing.length) {
    const required = missing.filter((t) => NEED.includes(t));
    results.push({ name: j.name, status: required.length ? "failed" : "skipped", note: `needs ${missing.join(", ")}` });
    console.log(`${required.length ? "✗" : "-"} ${j.name}: ${required.length ? "missing" : "skipped, no"} ${missing.join(", ")}`);
    continue;
  }
  const home = join(WORK, j.name);
  const project = join(home, "project");
  const profile = join(home, "profile");
  mkdirSync(project, { recursive: true });
  for (const f of j.fixtures ?? []) cpSync(join(HERE, "fixtures", f), project, { recursive: true });
  const started = Date.now();
  let app = null;
  let d = null;
  const steps = [];
  const ctx = {
    project,
    home,
    out: OUT,
    path: (...p) => join(project, ...p),
    write: (rel, text) => writeFileSync(join(project, rel), text),
    git: (...args) => execFileSync("git", ["-C", project, ...args], { encoding: "utf8" }).trim(),
    /** Starts the app (again) on the same profile; the new driver. */
    async start(args = j.open === undefined ? [project] : j.open ? [join(project, j.open)] : []) {
      app = await launch({ exe: EXE, profile, port: PORT, args, env: j.env, log: join(home, "app.log"), shot: join(OUT, `${j.name}-start.png`) });
      d = await connect(PORT, OUT);
      await d.must(`document.querySelector(".app, #root > *")`, "the window stayed empty", 20000);
      await d.skipTour();
      return d;
    },
    /** Closes the app as a person would. */
    async stop() {
      d?.close();
      d = null;
      const ok = await app.close();
      if (!ok) throw new Error("the app didn't close within 15 s");
      await wait(500);
    },
    async step(name, f) {
      const t = Date.now();
      try {
        const v = await f();
        steps.push(`  ✓ ${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
        return v;
      } catch (e) {
        steps.push(`  ✗ ${name}: ${e.message.split("\n")[0]}`);
        e.step = name;
        throw e;
      }
    },
  };
  let failure = null;
  try {
    await j.setup?.(ctx);
    await ctx.start();
    await Promise.race([
      j.run(d, ctx),
      wait(j.timeout ?? 180000).then(() => {
        throw new Error(`took longer than ${(j.timeout ?? 180000) / 1000} s`);
      }),
    ]);
    // What language servers log ("[lsp] …") is theirs, not an error in the page.
    const errors = (d?.errors ?? []).filter((e) => !/^console: \[lsp\]/.test(e) && !(j.allowErrors ?? []).some((r) => r.test(e)));
    if (errors.length) throw new Error(`errors in the page: ${errors.slice(0, 3).join(" | ")}`);
  } catch (e) {
    failure = e;
    // The servers' talk without the completion requests (a journey asking again repeats them): its start and end.
    const talk = (d?.lsp ?? []).filter((l) => !/textDocument\/completion|"items":\[\]/.test(l));
    failure.lsp = talk.length > 60 ? [...talk.slice(0, 45), "…", ...talk.slice(-15)] : talk;
    if (d) await d.shot(j.name + "-failed").catch(() => {});
  }
  if (app && !app.exited()) await ctx.stop().catch((e) => (failure ??= e));
  // What its programs started must end with the app (a job object holds them).
  // WebView2's own processes (they name the profile) take a few seconds to go; they aren't the journey's.
  let left = [];
  for (let i = 0; i < 20; i++) {
    await wait(500);
    left = processesMentioning(home);
    if (!left.length) break;
  }
  if (left.every((l) => l.endsWith("msedgewebview2.exe"))) left = [];
  if (left.length) {
    failure ??= new Error(`still running after the app closed: ${left.join(", ")}`);
    kill(left.map((l) => Number(l.split(" ")[0])));
  }
  const seconds = ((Date.now() - started) / 1000).toFixed(0);
  results.push({ name: j.name, status: failure ? "failed" : "passed", note: failure?.message.split("\n")[0] });
  console.log(`${failure ? "✗" : "✓"} ${j.name} (${seconds} s)${failure ? ": " + failure.message.split("\n")[0] : ""}`);
  if (failure || process.env.LOGIQ_E2E_VERBOSE) console.log(steps.join("\n"));
  if (failure?.lsp?.length) console.log("  language servers said:\n    " + failure.lsp.join("\n    "));
  if (failure && /JDT LS|Java language server/.test(failure.message)) console.log(await jdtlsReport());
  const noStart = /debug port didn't open/.test(failure?.message ?? "");
  if (noStart) console.log(failure.message.split("\n").slice(1).join("\n"));
  unstartable = noStart ? unstartable + 1 : 0;
}

const failed = results.filter((r) => r.status === "failed");
const counts = ["passed", "failed", "skipped"].map((s) => `${results.filter((r) => r.status === s).length} ${s}`).join(", ");
console.log(`\n${counts}`);
writeFileSync(join(OUT, "results.json"), JSON.stringify(results, null, 2));
if (!failed.length) {
  await clear(WORK);
  rmSync(LOCAL, { recursive: true, force: true });
}
process.exit(failed.length ? 1 : 0);
