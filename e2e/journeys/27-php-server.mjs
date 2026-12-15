export default {
  name: "php-server",
  fixtures: ["php"],
  needs: ["php", "intelephense"],
  timeout: 180000,
  async run(d, ctx) {
    await d.open("hello.php");
    await ctx.step("completion knows PHP's functions", async () => {
      // On a line of its own: right before echo it would make one word, strtouecho.
      await d.cursor("<?php", true);
      await d.type("\nstrtou");
      await d.key("Ctrl+ ");
      await d.must(`[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e=>e.textContent.includes("strtoupper"))`, "no strtoupper in the completion list", 60000);
      await d.key("Escape");
    });
  },
};
