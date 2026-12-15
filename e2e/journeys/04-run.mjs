import { answer } from "./lib.mjs";

// Running a program with F5 and answering it from the keyboard.
export default {
  name: "run",
  fixtures: ["java"],
  needs: ["jdk"],
  async run(d, ctx) {
    await d.open("Main.java");
    await ctx.step("F5 compiles and runs it", async () => {
      await d.key("F5");
      await d.must(`document.body.innerText.includes("Total: 3")`, "the program's output didn't show", 60000);
    });
    await ctx.step("typed input reaches the program", async () => {
      await answer(d, "Jürgen");
      await d.must(`document.body.innerText.includes("Grüße, Jürgen!")`, "the answer didn't reach the program", 10000);
    });
  },
};
