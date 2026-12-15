export default {
  name: "php",
  fixtures: ["php"],
  needs: ["php"],
  async run(d, ctx) {
    await d.open("hello.php");
    await ctx.step("F5 runs it", async () => {
      await d.key("F5");
      await d.must(`document.body.innerText.includes("Hallo 42")`, "no output", 30000);
    });
  },
};
