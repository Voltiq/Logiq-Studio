import { buildTask, file } from "./lib.mjs";

export default {
  name: "maven",
  fixtures: ["maven"],
  needs: ["jdk", "mvn"],
  timeout: 300000,
  async run(d, ctx) {
    await ctx.step("Compile from the build tool menu", async () => {
      await buildTask(d, "compile");
      await file(ctx.path("target", "classes", "app", "App.class"), "Maven didn't compile App.java");
    });
  },
};
