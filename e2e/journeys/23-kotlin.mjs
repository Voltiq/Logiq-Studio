export default {
  name: "kotlin",
  fixtures: ["kotlin"],
  needs: ["jdk", "kotlinc"],
  timeout: 240000,
  async run(d, ctx) {
    await d.open("Main.kt");
    await ctx.step("F5 compiles and runs it", async () => {
      await d.key("F5");
      await d.must(`document.body.innerText.includes("Hallo aus Kotlin 42")`, "no output", 180000);
    });
  },
};
