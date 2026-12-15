// The same program with JDK 17 and JDK 21, chosen as the settings choose them (CI sets JAVA_HOME_17_X64…).
// The program says which Java runs it.
import { answer, settings } from "./lib.mjs";

const VERSION = `public class Version {
    public static void main(String[] args) {
        System.out.println("java.version=" + System.getProperty("java.version"));
    }
}
`;

export default {
  name: "jdks",
  fixtures: ["java"],
  needs: ["jdk17", "jdk21"],
  timeout: 240000,
  setup(ctx) {
    ctx.write("Version.java", VERSION);
  },
  async run(d, ctx) {
    for (const v of [17, 21]) {
      await ctx.step(`run with JDK ${v}`, async () => {
        await settings(d, { jdkHome: process.env[`JAVA_HOME_${v}_X64`] });
        await d.open("Version.java");
        await d.key("F5");
        await d.must(`/java\\.version=${v}[.\\s]/.test(document.body.innerText)`, `Version.java didn't run on Java ${v}`, 60000);
        await d.open("Main.java");
        await d.key("F5");
        await d.must(`document.body.innerText.includes("Total: 3")`, "no output", 60000);
        await answer(d, `Java ${v}`);
        await d.must(`document.body.innerText.includes("Grüße, Java ${v}!")`, "no answer", 10000);
      });
    }
  },
};
