// Opening Logiq Studio with a file, as a double-click in Explorer does.
export default {
  name: "start-with-file",
  fixtures: ["java"],
  open: "Main.java",
  async run(d, ctx) {
    await ctx.step("the file is open in front", () => d.must(`document.querySelector(".tab.is-on")?.textContent.includes("Main.java")`, "Main.java isn't the tab in front"));
    await ctx.step("its text is in the editor", async () => {
      if (!(await d.text())?.includes("public class Main")) throw new Error("the editor doesn't show Main.java");
    });
  },
};
