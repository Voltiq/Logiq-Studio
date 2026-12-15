// Git: a change shows in source control, and a commit records it.
export default {
  name: "git",
  fixtures: ["java"],
  needs: ["git"],
  setup(ctx) {
    ctx.git("init", "-q", "-b", "main");
    // An identity of the test's own, never the person's.
    ctx.git("config", "user.name", "Logiq E2E");
    ctx.git("config", "user.email", "e2e@example.invalid");
    ctx.git("config", "commit.gpgsign", "false");
    ctx.git("add", "-A");
    ctx.git("commit", "-q", "-m", "Start");
  },
  async run(d, ctx) {
    await ctx.step("change Counter.java and save", async () => {
      await d.open("Counter.java");
      await d.cursor("public class Counter {", true);
      await d.type("\n    // counts");
      await d.key("Ctrl+S");
      await d.must(`!document.querySelector(".tab.is-on.is-dirty")`, "it wasn't saved");
    });
    await ctx.step("source control lists it", async () => {
      await d.key("Ctrl+Shift+G");
      await d.must(`[...document.querySelectorAll(".sidebar *, [class*=scm] *")].some(e=>e.children.length===0&&e.textContent.trim()==="Counter.java")`, "Counter.java isn't listed as changed", 10000);
    });
    await ctx.step("commit it with Ctrl+Enter", async () => {
      await d.click("textarea[aria-label='Commit message']");
      await d.type("Say what Counter does");
      await d.key("Ctrl+Enter");
      // Nothing is staged, so it asks whether to commit every change.
      if (await d.until(`[...document.querySelectorAll("[role=dialog] button")].find(b=>b.textContent.includes("Stage all and commit"))`, 5000)) await d.click("[role=dialog] button", "Stage all and commit");
      for (let i = 0; i < 50 && ctx.git("log", "-1", "--format=%s") !== "Say what Counter does"; i++) await d.wait(200);
      if (ctx.git("log", "-1", "--format=%s") !== "Say what Counter does") throw new Error("no commit was made");
      if (ctx.git("status", "--porcelain")) throw new Error(`not everything was committed: ${ctx.git("status", "--porcelain")}`);
    });
  },
};
