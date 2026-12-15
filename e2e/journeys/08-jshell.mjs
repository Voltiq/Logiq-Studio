// JShell: the project's classes, a result, and an endless loop that Stop ends.
export default {
  name: "jshell",
  fixtures: ["java"],
  needs: ["jdk"],
  timeout: 180000,
  async run(d, ctx) {
    const input = "input[aria-label='JShell input']";
    await ctx.step("JShell knows the project's classes", async () => {
      await d.command("Open JShell");
      await d.must(`document.querySelector("${input}") && !document.querySelector("${input}").disabled`, "JShell didn't start", 60000);
      await d.click(input);
      await d.type("var c = new Counter(); c.add(40); c.total() + 1\n");
      await d.must(`document.body.innerText.includes("==> 41")`, "no result", 30000);
    });
    await ctx.step("an endless loop, then Stop", async () => {
      await d.click(input);
      await d.type("while (true) {}\n");
      await d.wait(1500);
      await d.click("[aria-label='Stop JShell']");
      await d.must(`document.querySelector("[aria-label='Start JShell again']")`, "JShell didn't stop", 10000);
    });
    await ctx.step("and starts again", async () => {
      await d.click("[aria-label='Start JShell again']");
      await d.must(`document.querySelector("${input}") && !document.querySelector("${input}").disabled`, "JShell didn't start again", 60000);
      await d.click(input);
      await d.type("6 * 7\n");
      await d.must(`document.body.innerText.includes("==> 42")`, "no result after starting again", 30000);
    });
  },
};
