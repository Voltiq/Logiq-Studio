// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Notes } from "./ReleaseDialogs";
import { changesSince, compareVersions } from "../lib/updates";

describe("release notes in the update window", () => {
  it("formats lists, bold and code, and leaves out how to install by hand", () => {
    const html = renderToStaticMarkup(<Notes text={"Fixes:\r\n\r\n- **Tests** can be\r\n  stopped.\r\n- The `lib` folder.\r\n\r\n**Install:** download `setup.exe` below.\r\n"} />);
    expect(html).toContain('<p>Fixes:</p><p class="is-item"><strong>Tests</strong> can be stopped.</p><p class="is-item">The <code>lib</code> folder.</p></div>');
  });

  it("shows every version an update skips, newest first", () => {
    const log = "# Changelog\r\n\r\nIntro.\r\n\r\n## 1.13.0\r\n\r\n- c\r\n\r\n## 1.12.10\r\n\r\n- b\r\n\r\n## 1.12.2\r\n\r\n- a\r\n";
    expect(changesSince(log, "1.12.2", "1.13.0")).toBe("## 1.13.0\n\n- c\n\n## 1.12.10\n\n- b");
    expect(changesSince(log, "1.12.10", "1.13.0")).toBe("## 1.13.0\n\n- c");
    expect(compareVersions("1.12.10", "1.12.9")).toBe(1);
    expect(compareVersions("1.13", "1.13.0")).toBe(0);
    const html = renderToStaticMarkup(<Notes text={changesSince(log, "1.12.2", "1.13.0")} />);
    expect(html).toContain('<p class="is-heading">1.13.0</p><p class="is-item">c</p><p class="is-heading">1.12.10</p>');
  });

  it("shows HTML as text", () => {
    expect(renderToStaticMarkup(<Notes text="<img src=x onerror=alert(1)>" />)).toContain("&lt;img");
  });
});
