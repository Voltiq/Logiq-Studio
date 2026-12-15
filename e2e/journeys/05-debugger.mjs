// The debugger: a breakpoint with F9, stopping there, the variables, running on, keyboard input.
import { answer } from "./lib.mjs";

export default {
  name: "debugger",
  fixtures: ["java"],
  needs: ["jdk"],
  timeout: 240000,
  async run(d, ctx) {
    // The Debug side bar: call stack, variables, breakpoints.
    const panel = `(document.querySelector(".sidebar")?.innerText ?? "")`;
    await d.open("Counter.java");
    await ctx.step("a breakpoint in add with F9", async () => {
      await d.cursor("total += n");
      await d.key("F9");
      await d.must(`document.querySelector("[class*=breakpoint]")`, "no breakpoint shows");
    });
    await d.open("Main.java");
    await ctx.step("F6 debugs and stops there, n = 1", async () => {
      await d.key("F6");
      await d.must(`/Counter\\.add/.test(${panel}) && /Paused/.test(${panel})`, "the debugger didn't stop in add", 90000);
      await d.must(`/\\bn\\s+int\\s*=\\s*1\\b/.test(${panel})`, "n isn't 1");
    });
    await ctx.step("F8 runs to the next stop, n = 2", async () => {
      await d.key("F8");
      await d.must(`/\\bn\\s+int\\s*=\\s*2\\b/.test(${panel})`, "n isn't 2 at the second stop");
    });
    await ctx.step("without the breakpoint, the program runs on and reads the keyboard", async () => {
      await d.key("F9");
      await d.key("F8");
      await d.must(`document.body.innerText.includes("Total: 3")`, "the program didn't go on", 20000);
      await answer(d, "Änne");
      await d.must(`document.body.innerText.includes("Grüße, Änne!")`, "keyboard input didn't reach the debugged program", 10000);
    });
  },
};
