// The update window, from a local stand-in for GitHub: what's new shows, Later closes it, and an update that
// fails its signature check is refused with a message, the app still running. (The test build asks only
// 127.0.0.1 for updates, so it never installs a real one.)
import { createServer } from "node:http";

let server;
const requests = [];

export default {
  name: "update",
  fixtures: ["java"],
  async setup() {
    const latest = {
      version: "99.0.0",
      notes: "- Something new in the update window",
      pub_date: "2026-12-14T00:00:00Z",
      platforms: { "windows-x86_64": { signature: Buffer.from("not a signature").toString("base64"), url: "http://127.0.0.1:9361/setup.exe" } },
    };
    server = createServer((req, res) => {
      requests.push(req.url);
      if (req.url === "/latest.json") res.end(JSON.stringify(latest));
      else if (req.url === "/setup.exe") res.end(Buffer.alloc(64 * 1024));
      else res.writeHead(404).end();
    });
    await new Promise((ok) => server.listen(9361, "127.0.0.1", ok));
  },
  async run(d, ctx) {
    try {
      const dialog = `[...document.querySelectorAll("[role=dialog]")].find(e=>/99\.0\.0/.test(e.textContent))`;
      await ctx.step("the update window shows at start, with what's new", async () => {
        await d.must(dialog, "no update window", 30000);
        await d.must(`${dialog}.textContent.includes("Something new in the update window")`, "the notes aren't shown", 15000);
      });
      await ctx.step("Later closes it", async () => {
        await d.click("[role=dialog] button", "Later");
        await d.must(`!${dialog}`, "the window stayed");
      });
      await ctx.step("an update with a bad signature is refused", async () => {
        await d.command("Look for updates");
        await d.must(dialog, "no update window from the menu", 15000);
        await d.click("[role=dialog] button", "Update now");
        await d.must(`${dialog}?.querySelector(".update-warning:last-of-type")?.textContent.trim() || [...document.querySelectorAll(".toast-stack .toast")].length`, "no message about the failed update", 30000);
        if (!requests.includes("/setup.exe")) throw new Error("the update wasn't downloaded");
        await d.wait(1500);
        if (!(await d.ev(`return document.title !== undefined`))) throw new Error("the app went away");
      });
    } finally {
      server.close();
    }
  },
  allowErrors: [/signature|update/i],
};
