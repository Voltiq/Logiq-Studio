export default {
  name: "c-server",
  fixtures: ["c"],
  needs: ["clang", "clangd"],
  timeout: 180000,
  async run(d, ctx) {
    await d.open("main.c");
    await ctx.step("clangd marks a mistake while typing", async () => {
      await d.cursor("    return 0;");
      await d.type("nope();\n");
      await d.must(`document.querySelector(".cm-lintRange-error, .cm-lintRange-warning")`, "no mark for nope()", 60000);
    });
  },
};
