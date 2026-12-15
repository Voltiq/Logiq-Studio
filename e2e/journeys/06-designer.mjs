// The GUI designer: a new Swing window, drawing, moving and resizing a component, double-clicking it for its
// handler, and running the window.
export default {
  name: "designer",
  fixtures: ["java"],
  needs: ["jdk"],
  timeout: 240000,
  async run(d, ctx) {
    const g = `[...document.querySelectorAll(".gd")].find(e=>e.getBoundingClientRect().width)`;
    const comp = (name) => d.ev(`const e=${g}?.querySelector('[data-name="${name}"]'); if(!e) return null; const r=e.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height}`);
    await ctx.step("a new Swing window", async () => {
      await d.command("New Swing window");
      await d.must(`document.querySelector("[role=dialog] input")`, "no name asked", 5000);
      await d.key("Enter");
      await d.must(`${g}?.querySelector(".gd-content")`, "the designer didn't open", 20000);
    });
    await ctx.step("draw a button: the tool, then a click", async () => {
      await d.click(".gd-palette-item", "Button");
      const c = await d.ev(`const r=${g}.querySelector(".gd-content").getBoundingClientRect(); return {x:r.left+40,y:r.top+40}`);
      await d.at(c.x, c.y);
      await d.must(`${g}.querySelector('[data-name="button1"]')`, "no button1");
    });
    let before = await comp("button1");
    await ctx.step("move it by dragging", async () => {
      await d.drag(before.x, before.y, before.x + 48, before.y + 80);
      await d.wait(600);
      const after = await comp("button1");
      if (Math.round(after.x - before.x) !== 48 || Math.round(after.y - before.y) !== 80) throw new Error(`moved by ${after.x - before.x}, ${after.y - before.y}`);
      before = after;
    });
    await ctx.step("resize it by its bottom handle", async () => {
      const h = await d.where(`[data-handle="s"]`);
      await d.drag(h.x, h.y, h.x, h.y + 32);
      await d.wait(600);
      const after = await comp("button1");
      // It snaps to the grid and to other components' edges, so near the 32 pixels dragged.
      if (Math.abs(after.h - before.h - 32) > 8) throw new Error(`grew by ${after.h - before.h}`);
    });
    await ctx.step("a double-click opens its handler in the code", async () => {
      const b = await comp("button1");
      await d.at(b.x, b.y, { count: 2 });
      await d.must(`${(await import("../driver.mjs")).EDITOR}?.state.doc.toString().includes("button1_Action")`, "no handler in the code", 10000);
    });
    await ctx.step("the window runs", async () => {
      await d.key("Ctrl+S");
      await d.click(".gd-toolbar button", "Run").catch(() => d.key("F5"));
      await d.must(`document.body.innerText.includes("Running MainWindow") && [...document.querySelectorAll("button")].some(b=>b.textContent.trim()==="Stop")`, "the window didn't start", 60000);
      await d.wait(2000);
    });
  },
};
