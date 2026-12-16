// Intelephense: completion of PHP's own functions, and a mistake marked while typing (before saving, so not PHP's
// own lint). While it indexes, Intelephense answers completion with nothing and keeps that answer for the place;
// the app doesn't ask it then, so asking again once it is done finds them. The traffic with it goes into the
// report when this fails.
export default {
  name: "php-server",
  fixtures: ["php"],
  needs: ["php", "intelephense"],
  timeout: 240000,
  async run(d, ctx) {
    await d.ev(`localStorage.setItem("logiq.lspTrace", "1"); location.reload(); return 1`);
    await d.wait(1500);
    await d.must(`document.querySelector("#root > *")`, "the window didn't come back", 20000);
    await d.skipTour();
    await d.open("hello.php");
    await ctx.step("completion knows PHP's functions", async () => {
      await d.cursor('"\\n";', true);
      await d.type("\n$x = strtou");
      const listed = `[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e=>e.textContent.includes("strtoupper"))`;
      let found = false;
      for (let i = 0; i < 12 && !found; i++) {
        await d.key("Escape");
        await d.key("Ctrl+ ");
        found = !!(await d.until(listed, 5000));
      }
      if (!found) throw new Error("no strtoupper in the completion list (asked for a minute)");
      await d.key("Escape");
    });
    await ctx.step("Intelephense marks a mistake while typing", async () => {
      await d.type("per(;");
      await d.must(`document.querySelector(".cm-lintRange-error, .cm-lintRange-warning")`, "no mark for strtouper(;", 60000);
      await d.must(`document.querySelector(".statusbar, footer")?.innerText.includes("intelephense")`, "the status bar doesn't name Intelephense", 5000);
    });
  },
};
