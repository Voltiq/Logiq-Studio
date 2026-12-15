// Builds the test build: the release app with the test identifier, its updater pointed at a local server, and
// copies it to e2e/app/logiq-studio-e2e.exe.
import { execSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
execSync("npx tauri build --no-bundle --config e2e/tauri.e2e.json", { cwd: root, stdio: "inherit" });
mkdirSync(join(root, "e2e", "app"), { recursive: true });
copyFileSync(join(root, "src-tauri", "target", "release", "logiq-studio.exe"), join(root, "e2e", "app", "logiq-studio-e2e.exe"));
console.log("Test build at e2e/app/logiq-studio-e2e.exe");
