import { buildTask, file } from "./lib.mjs";

export default {
  name: "gradle",
  fixtures: ["gradle"],
  needs: ["jdk", "gradle"],
  timeout: 400000,
  async run(d, ctx) {
    await ctx.step("Build from the build tool menu", async () => {
      await buildTask(d, "build");
      await file(ctx.path("build", "libs", "e2e.jar"), "Gradle didn't build the jar", 360000);
    });
  },
};
