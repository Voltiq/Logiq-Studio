import { answer } from "./lib.mjs";

export default {
  name: "c",
  fixtures: ["c"],
  needs: ["clang"],
  timeout: 180000,
  async run(d, ctx) {
    await d.open("main.c");
    await ctx.step("F5 compiles and runs it, and it reads what is typed", async () => {
      await d.key("F5");
      await answer(d, "21");
      await d.must(`document.body.innerText.includes("Twice: 42")`, "no answer", 30000);
    });
  },
};
