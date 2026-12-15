// The same program with JDK 17 and JDK 21, chosen as the settings choose them (CI sets JAVA_HOME_17_X64…).
import { answer, settings } from "./lib.mjs";

export default {
  name: "jdks",
  fixtures: ["java"],
  needs: ["jdk17", "jdk21"],
  timeout: 240000,
  async run(d, ctx) {
    for (const v of [17, 21]) {
      await ctx.step(`run with JDK ${v}`, async () => {
        await settings(d, { jdkHome: process.env[`JAVA_HOME_${v}_X64`] });
        await d.must(`document.querySelector(".statusbar, footer")?.innerText.includes("Java ${v}")`, `the status bar doesn't say Java ${v}`, 15000);
        await d.open("Main.java");
        await d.key("F5");
        await d.must(`document.body.innerText.includes("Total: 3")`, "no output", 60000);
        await answer(d, `Java ${v}`);
        await d.must(`document.body.innerText.includes("Grüße, Java ${v}!")`, "no answer", 10000);
      });
    }
  },
};
