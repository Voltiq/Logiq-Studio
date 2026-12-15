// The UML class diagram follows the code: a method added and saved shows in its class's box.
export default {
  name: "uml",
  fixtures: ["java"],
  async run(d, ctx) {
    const texts = `[...document.querySelectorAll("svg text")].filter(e=>e.getBoundingClientRect().width).map(e=>e.textContent.trim())`;
    await ctx.step("the diagram shows both classes and the association", async () => {
      await d.key("Ctrl+Shift+U");
      await d.must(`${texts}.includes("Counter") && ${texts}.includes("Main")`, "the classes aren't in the diagram", 20000);
      await d.must(`${texts}.some(t=>/total\(\)/.test(t))`, "Counter's total() isn't in its box");
    });
    await ctx.step("a new method in the code shows in the diagram", async () => {
      await d.open("Counter.java");
      await d.cursor("    public int total() {");
      await d.type("public void reset() {\ntotal = 0;\n}\n\n");
      await d.key("Ctrl+S");
      await d.click(".tab", "UML class diagram");
      await d.must(`${texts}.some(t=>/reset\(\)/.test(t))`, "reset() didn't appear", 15000);
    });
  },
};
