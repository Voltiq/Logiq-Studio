// Editing: a snippet, completion of a type's members (with the Java language server), an error while typing.
import { EDITOR } from "../driver.mjs";

export default {
  name: "editing",
  fixtures: ["java"],
  needs: ["jdk", "jdtls"],
  timeout: 480000,
  async run(d, ctx) {
    await d.open("Main.java");
    await ctx.step("sysout and Ctrl+Space give System.out.println", async () => {
      await d.cursor("        }\n        System.out.println(\"Total", false);
      await d.key("End");
      await d.key("Enter");
      await d.type("sysout");
      await d.key("Ctrl+ ");
      // With one match the snippet goes in at once; with several, Enter takes the first.
      if (await d.until(`document.querySelector(".cm-tooltip-autocomplete")`, 1500)) await d.key("Enter");
      await d.must(`${EDITOR}.state.doc.toString().includes("System.out.println();")`, "sysout didn't expand", 4000);
      await d.type('"typed"');
      await d.key("End");
      await d.key("Enter");
      await d.must(`${EDITOR}.state.doc.toString().includes('System.out.println("typed");')`, "the snippet didn't expand", 4000);
    });
    // The first start in a project indexes the JDK: minutes on a slow computer.
    await ctx.step("the Java language server is ready", async () => {
      const state = await d.must(`document.querySelector(".statusbar, footer")?.innerText.match(/JDT LS(?! starting)( stopped)?/)?.[0]`, "JDT LS isn't ready", 300000);
      if (state.includes("stopped")) throw new Error(`JDT LS stopped: ${(await d.toasts()).join(" | ") || "no message"}`);
    });
    await ctx.step("completion lists Counter's methods after c.", async () => {
      await d.type("c.");
      const list = await d.must(
        `[...document.querySelectorAll(".cm-tooltip-autocomplete li")].map(e=>e.textContent).join(" | ").match(/total.*add|add.*total/)`,
        "completion didn't offer add and total",
        90000,
      );
      await d.key("Escape");
      return list;
    });
    await ctx.step("a mistake is marked while typing, and the mark goes with it", async () => {
      await d.type("nope();");
      await d.must(`document.querySelector(".cm-lintRange-error")`, "no error mark", 30000);
      for (let i = 0; i < "c.nope();".length; i++) await d.key("Backspace");
      await d.must(`!document.querySelector(".cm-lintRange-error")`, "the error mark stayed", 30000);
    });
  },
};
