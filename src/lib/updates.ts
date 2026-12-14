/*
 * Updates from GitHub Releases. The app asks the address in tauri.conf.json
 * for the newest version; an update only installs if it is signed with the
 * key whose public half is in that file. The installer runs on its own
 * (passive mode), then Logiq Studio starts again.
 */
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";

const SKIPPED = "logiq.skippedUpdate";

export type { Update };

/** The newer version, if there is one. Throws when the check itself fails (offline, say). */
export async function findUpdate(): Promise<Update | null> {
  return (await check()) ?? null;
}

/** At every start: never complains when offline, and leaves out a version the user chose to skip. */
export async function findUpdateQuietly(): Promise<Update | null> {
  try {
    const update = await findUpdate();
    return update && update.version !== skippedVersion() ? update : null;
  } catch {
    return null;
  }
}

function skippedVersion(): string | null {
  try {
    return localStorage.getItem(SKIPPED);
  } catch {
    return null;
  }
}

/** The start-up question is not asked again for this version. Settings → Updates still offers it. */
export function skipVersion(version: string) {
  try {
    localStorage.setItem(SKIPPED, version);
  } catch {
    // Asked again next time.
  }
}

/** -1, 0 or 1 as version `a` is older than, the same as or newer than `b` ("1.12.2" < "1.13.0"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(/[.-]/).map(Number);
  const pb = b.split(/[.-]/).map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return Math.sign(d);
  }
  return 0;
}

/** The changelog's sections after version `from`, up to and including `to`, newest first, each under its heading. */
export function changesSince(changelog: string, from: string, to: string): string {
  const text = changelog.replace(/\r/g, "");
  return text
    .split(/^(?=## )/m)
    .filter((s) => {
      const v = /^## (\d+(?:\.\d+)*)/.exec(s)?.[1];
      return v !== undefined && compareVersions(v, from) > 0 && compareVersions(v, to) <= 0;
    })
    .map((s) => s.trim())
    .join("\n\n");
}

/** What changed since this version, from the new version's changelog on GitHub; null when it can't be read. */
export async function notesSince(update: Update): Promise<string | null> {
  try {
    const r = await fetch(`https://raw.githubusercontent.com/Voltiq/Logiq-Studio/v${update.version}/CHANGELOG.md`, { cache: "no-store" });
    if (!r.ok) return null;
    const notes = changesSince(await r.text(), update.currentVersion, update.version);
    return notes || null;
  } catch {
    return null;
  }
}

/** Downloads and installs `update`, reporting progress from 0 to 1, then restarts. */
export async function installUpdate(update: Update, onProgress?: (fraction: number | null) => void): Promise<void> {
  let total = 0;
  let done = 0;
  await update.downloadAndInstall((event) => {
    if (event.event === "Started") total = event.data.contentLength ?? 0;
    else if (event.event === "Progress") {
      done += event.data.chunkLength;
      onProgress?.(total ? done / total : null);
    }
  });
  await relaunch();
}
