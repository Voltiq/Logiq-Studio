// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Notes } from "./ReleaseDialogs";

describe("release notes in the update window", () => {
  it("formats lists, bold and code, and leaves out how to install by hand", () => {
    const html = renderToStaticMarkup(<Notes text={"Fixes:\r\n\r\n- **Tests** can be\r\n  stopped.\r\n- The `lib` folder.\r\n\r\n**Install:** download `setup.exe` below.\r\n"} />);
    expect(html).toContain('<p>Fixes:</p><p class="is-item"><strong>Tests</strong> can be stopped.</p><p class="is-item">The <code>lib</code> folder.</p></div>');
  });

  it("shows HTML as text", () => {
    expect(renderToStaticMarkup(<Notes text="<img src=x onerror=alert(1)>" />)).toContain("&lt;img");
  });
});
