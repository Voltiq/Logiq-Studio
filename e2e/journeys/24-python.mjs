import { answer } from "./lib.mjs";

export default {
  name: "python",
  fixtures: ["python"],
  needs: ["python"],
  async run(d, ctx) {
    await d.open("main.py");
    await ctx.step("F5 runs it, and it reads what is typed", async () => {
      await d.key("F5");
      await answer(d, "Änne");
      await d.must(`document.body.innerText.includes("Hallo, Änne!")`, "no answer", 20000);
    });
  },
};
