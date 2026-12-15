// Unsaved text survives closing and starting again (hot exit), without touching the file.
import { readFileSync } from "node:fs";

export default {
  name: "hot-exit",
  fixtures: ["java"],
  async run(d, ctx) {
    const disk = readFileSync(ctx.path("Counter.java"), "utf8");
    await ctx.step("type into Counter.java without saving", async () => {
      await d.open("Counter.java");
      await d.cursor("public class Counter {", true);
      await d.type("\n    // not saved yet");
      await d.must(`document.querySelector(".tab.is-on.is-dirty")`, "the tab isn't marked unsaved");
    });
    await ctx.step("close the app", () => ctx.stop());
    if (readFileSync(ctx.path("Counter.java"), "utf8") !== disk) throw new Error("closing wrote the unsaved text into the file");
    d = await ctx.start();
    await ctx.step("the text is back, still unsaved", async () => {
      await d.must(`document.querySelector(".tab.is-on.is-dirty")?.textContent.includes("Counter.java")`, "Counter.java isn't back as an unsaved tab");
      await d.must(`${(await import("../driver.mjs")).EDITOR}?.state.doc.toString().includes("// not saved yet")`, "the unsaved text is gone");
    });
  },
};
