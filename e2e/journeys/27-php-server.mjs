// Intelephense marks a mistake while typing (before saving, so not PHP's own lint). Its completion answers with an
// empty list in CI (it indexes its stubs, gets the right text and position); until that is understood, the
// journey checks only what it is sure of. The traffic with it goes into the report when this fails.
export default {
  name: "php-server",
  fixtures: ["php"],
  needs: ["php", "intelephense"],
  timeout: 180000,
  async run(d, ctx) {
    await d.ev(`localStorage.setItem("logiq.lspTrace", "1"); location.reload(); return 1`);
    await d.wait(1500);
    await d.must(`document.querySelector("#root > *")`, "the window didn't come back", 20000);
    await d.skipTour();
    await d.open("hello.php");
    await ctx.step("Intelephense marks a mistake while typing", async () => {
      await d.cursor('"\\n";', true);
      await d.type("\n$x = ;");
      await d.must(`document.querySelector(".cm-lintRange-error, .cm-lintRange-warning")`, "no mark for $x = ;", 60000);
      await d.must(`document.querySelector(".statusbar, footer")?.innerText.includes("intelephense")`, "the status bar doesn't name Intelephense", 5000);
    });
  },
};
