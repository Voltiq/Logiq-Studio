// The main views in light and dark and in all four languages: a screenshot of each (in e2e/out/looks, kept by
// CI to compare with the last release) and a check for text that doesn't fit its button, tab or label.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { settings } from "./lib.mjs";

// Controls whose text overflows its box without ending in "…" on purpose.
const CLIPPED = `
  const bad = [];
  const sel = "button, [role=tab], [role=menuitem], [role=option], label, h1, h2, h3, legend, th, .tab, .status-item, .dialog-title";
  for (const e of document.querySelectorAll(sel)) {
    const r = e.getBoundingClientRect();
    // Labels only screen readers see are one pixel on purpose.
    if (r.width <= 2 || r.height <= 2 || e.closest(".cm-editor, .xterm, svg, .visually-hidden")) continue;
    if (!e.textContent.trim()) continue;
    const shortened = [e, ...e.querySelectorAll("*")].some((c) => getComputedStyle(c).textOverflow === "ellipsis");
    if (shortened) continue;
    const wide = e.scrollWidth - e.clientWidth;
    const tall = getComputedStyle(e).overflowY === "visible" ? 0 : e.scrollHeight - e.clientHeight;
    const out = r.right - innerWidth;
    if (wide > 1 || tall > 2 || out > 1) bad.push(e.textContent.trim().replace(/\\s+/g, " ").slice(0, 50) + " (" + [wide > 1 && wide + " px too wide", tall > 2 && tall + " px too tall", out > 1 && out + " px past the window"].filter(Boolean).join(", ") + ")");
  }
  // A placeholder wider than its field.
  const ctx = document.createElement("canvas").getContext("2d");
  for (const i of document.querySelectorAll("input[placeholder], textarea[placeholder]")) {
    const r = i.getBoundingClientRect();
    if (r.width <= 2 || i.value || i.closest(".cm-editor")) continue;
    const cs = getComputedStyle(i);
    ctx.font = cs.font;
    const room = i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const need = ctx.measureText(i.placeholder).width;
    if (i.tagName === "INPUT" && need > room + 1) bad.push("placeholder " + i.placeholder.slice(0, 50) + " (" + Math.round(need - room) + " px too wide)");
  }
  return [...new Set(bad)];`;

export default {
  name: "looks",
  fixtures: ["java"],
  timeout: 600000,
  async run(d, ctx) {
    const found = [];
    const look = async (view, tag) => {
      await d.wait(700);
      await d.shot(join("looks", `${view}-${tag}`));
      for (const b of await d.ev(CLIPPED)) found.push(`${view} ${tag}: ${b}`);
    };
    await d.open("Main.java");
    for (const theme of ["light", "dark"]) {
      for (const language of ["en", "de", "es", "fr"]) {
        const tag = `${theme}-${language}`;
        await ctx.step(tag, async () => {
          await settings(d, { theme, language });
          await d.must(`document.querySelector(".tab.is-on")?.textContent.includes("Main.java")`, "Main.java isn't open after the restart", 15000);
          await look("main", tag);
          await d.key("Ctrl+,");
          await d.must(`document.querySelector("[role=dialog]")`, "no settings dialog", 5000);
          await look("settings", tag);
          await d.key("Escape");
          await d.key("Ctrl+Shift+U");
          await d.must(`[...document.querySelectorAll("svg text")].some(e=>e.textContent.trim()==="Counter")`, "no UML diagram", 15000);
          await look("uml", tag);
          await d.key("Ctrl+W");
        });
      }
    }
    writeFileSync(join(ctx.out, "looks", "clipped.txt"), found.join("\n") + "\n");
    if (found.length) throw new Error(`${found.length} texts don't fit, e.g. ${found.slice(0, 3).join("; ")} (all in e2e/out/looks/clipped.txt)`);
  },
};
