// Steps several journeys share.

/** Types a line into the running program's input field. */
export async function answer(d, text) {
  const field = `[...document.querySelectorAll("input")].find(i=>/input/i.test(i.placeholder+" "+i.getAttribute("aria-label"))&&i.getBoundingClientRect().width&&!i.disabled)`;
  await d.must(field, "no input field for the program", 20000);
  await d.ev(`${field}.focus()`);
  await d.type(text + "\n");
}

/** Changes settings as the settings dialog stores them, and starts the window's page again. */
export async function settings(d, patch) {
  await d.ev(`const s=JSON.parse(localStorage.getItem("logiq.settings")??"{}"); localStorage.setItem("logiq.settings", JSON.stringify({...s, ...${JSON.stringify(patch)}})); setTimeout(()=>location.reload(), 50); return 1`);
  await d.wait(1500);
  await d.must(`document.readyState === "complete" && document.querySelector("#root > *")`, "the window didn't come back", 20000);
  await d.wait(1500);
}

/** Runs a build tool task from the Build tool tasks menu (the item whose text contains `task`). */
export async function buildTask(d, task) {
  await d.must(`document.querySelector(".statusbar, footer")?.innerText.match(/Maven|Gradle/)`, "the build tool wasn't recognised", 20000);
  await d.command("Build tool tasks");
  await d.must(`[...document.querySelectorAll("[role=menuitem]")].find(e=>e.textContent.includes(${JSON.stringify(task)}))`, `no ${task} in the menu`, 5000);
  await d.click("[role=menuitem]", task);
}

/** Waits for a file to appear (what a build makes). */
export async function file(path, what, ms = 180000) {
  const { existsSync } = await import("node:fs");
  const end = Date.now() + ms;
  while (!existsSync(path)) {
    if (Date.now() > end) throw new Error(what);
    await new Promise((r) => setTimeout(r, 500));
  }
}
