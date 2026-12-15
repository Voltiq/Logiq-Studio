export default {
  name: "python-server",
  fixtures: ["python"],
  needs: ["python", "pylsp"],
  timeout: 180000,
  async run(d, ctx) {
    await d.open("main.py");
    await ctx.step("completion knows a string's methods", async () => {
      await d.cursor('word = "logiq"', true);
      await d.type("\nword.upp");
      await d.key("Ctrl+ ");
      await d.must(`[...document.querySelectorAll(".cm-tooltip-autocomplete li")].some(e=>e.textContent.includes("upper"))`, "no upper in the completion list", 60000);
      await d.key("Escape");
    });
  },
};
