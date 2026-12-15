// JUnit: Add JUnit downloads the console launcher; the tests run, with display names, output and a failure.
export default {
  name: "junit",
  fixtures: ["java", "junit"],
  needs: ["jdk", "downloads"],
  timeout: 240000,
  async run(d, ctx) {
    await ctx.step("running the tests offers to add JUnit, and adds it", async () => {
      await d.key("Ctrl+Shift+T");
      await d.must(`[...document.querySelectorAll("[role=dialog] button")].find(b=>/Download JUnit/.test(b.textContent))`, "no offer to add JUnit", 10000);
      await d.click("[role=dialog] button", "Download JUnit");
    });
    await ctx.step("the tests run: one passes, one fails", () => d.must(`/1 failed, 1 passed/.test(document.querySelector(".tests-summary")?.textContent ?? "")`, "no results", 120000));
    await ctx.step("the display name and what the test printed show", async () => {
      const text = await d.textOf(".tests");
      for (const want of ["adds up", "total is 5", "an empty counter"]) if (!text.includes(want)) throw new Error(`"${want}" isn't in the Tests panel`);
    });
    await ctx.step("clicking the failed test opens it at its line", async () => {
      await d.click(".test-row", "wrong");
      await d.must(`document.querySelector(".tab.is-on")?.textContent.includes("CounterTest.java")`, "CounterTest.java didn't open");
    });
  },
};
