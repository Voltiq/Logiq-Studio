export default {
  name: "php-server",
  fixtures: ["php"],
  needs: ["php", "intelephense"],
  timeout: 240000,
  async run(d, ctx) {
    // The traffic with intelephense goes to the console, and into the report when this fails.
    await d.ev(`localStorage.setItem("logiq.lspTrace", "1"); location.reload(); return 1`);
    await d.wait(1500);
    await d.must(`document.querySelector("#root > *")`, "the window didn't come back", 20000);
    await d.skipTour();
    await d.open("hello.php");
    await ctx.step("completion knows PHP's functions", async () => {
      // A statement of its own at the end, as one writes: before another statement it would make one broken
      // statement with it, and intelephense offers nothing there.
      await d.cursor('"\\n";', true);
      await d.type("\n$x = strtou");
      // While intelephense still indexes PHP's own functions it answers with nothing; ask again, as a person would.
      const listed = `[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e=>e.textContent.includes("strtoupper"))`;
      let found = false;
      for (let i = 0; i < 24 && !found; i++) {
        await d.key("Escape");
        await d.key("Ctrl+ ");
        found = !!(await d.until(listed, 5000));
      }
      if (!found) throw new Error("no strtoupper in the completion list (asked for 2 minutes)");
      await d.key("Escape");
    });
  },
};
