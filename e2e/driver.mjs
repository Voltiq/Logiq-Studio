// Drives the real app over WebView2's local debug port (the Chrome DevTools Protocol): real mouse and key
// events, as a person makes them, and real screenshots. One connection per launch of the app.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CODES = { Enter: 13, Escape: 27, Tab: 9, Backspace: 8, Delete: 46, End: 35, Home: 36, PageUp: 33, PageDown: 34, ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, " ": 32, "`": 192 };
for (let i = 1; i <= 12; i++) CODES["F" + i] = 111 + i;

/** The CodeMirror view of the editor that is visible and focused (or the first visible one). */
export const EDITOR = `(()=>{const c=[...document.querySelectorAll(".cm-content")].filter(e=>e.getBoundingClientRect().width);const f=c.find(e=>e.closest(".cm-editor")?.classList.contains("cm-focused"))??c[0];return f?.cmTile?.view??f?.cmView?.view})()`;

/** Connects to the app's page on `port`; screenshots go to `shots`. */
export async function connect(port, shots) {
  // At first the WebView may show about:blank; the app's page comes after (slowly on a cold machine).
  const isApp = (p) => p.type === "page" && /tauri\.localhost|localhost:1420/.test(p.url);
  let pages = [];
  for (let i = 0; i < 200 && !pages.some(isApp); i++) {
    pages = await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json(), () => []);
    if (!pages.some(isApp)) await wait(300);
  }
  const page = pages.find(isApp);
  if (!page) throw new Error("the app's page isn't there");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = () => no(new Error("no connection to the app's page")))));
  let id = 0;
  const waiting = new Map();
  const errors = [];
  /** What the language servers logged ("[lsp] …"), for a failing journey's report. */
  const lsp = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) {
      waiting.get(d.id)?.(d);
      waiting.delete(d.id);
    } else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text);
    else if (d.method === "Runtime.consoleAPICalled") {
      const text = d.params.args.map((a) => a.value ?? a.description).join(" ");
      if (d.params.type === "error") errors.push("console: " + text);
      if (/^\[lsp\]/.test(text)) lsp.push(text.slice(0, 300));
    }
  };
  ws.onclose = () => {
    for (const f of waiting.values()) f({ error: { message: "the app's page closed" } });
    waiting.clear();
  };
  const send = (method, params = {}) =>
    new Promise((ok, no) => {
      if (ws.readyState !== WebSocket.OPEN) return no(new Error("the app's page closed"));
      const n = ++id;
      waiting.set(n, (d) => (d.error ? no(new Error(method + ": " + d.error.message)) : ok(d.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  await send("Runtime.enable");

  const d = {
    errors,
    lsp,
    send,
    wait,
    /** Runs `body` (a function body, may await) in the page and returns its value. */
    async ev(body) {
      const r = await send("Runtime.evaluate", { expression: `(async()=>{${body}})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    /** Waits until an expression is truthy; its value, or null after the time. */
    async until(expr, ms = 15000) {
      const end = Date.now() + ms;
      for (;;) {
        // A page element comes back as true: elements don't cross over.
        const v = await d.ev(`const v = (${expr}); return v instanceof Node ? true : v`).catch(() => null);
        if (v) return v;
        if (Date.now() > end) return null;
        await wait(200);
      }
    },
    /** Like until, but a failure when the time runs out. */
    async must(expr, what, ms = 15000) {
      const v = await d.until(expr, ms);
      if (!v) throw new Error(`${what} (waited ${ms / 1000} s)`);
      return v;
    },
    async shot(name) {
      const r = await send("Page.captureScreenshot", { format: "png" });
      const file = join(shots, name + ".png");
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, Buffer.from(r.data, "base64"));
      return file;
    },
    async at(x, y, o = {}) {
      const b = { x, y, button: o.button ?? "left", clickCount: o.count ?? 1, modifiers: o.modifiers ?? 0 };
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
      for (let i = 1; i <= b.clickCount; i++) {
        await send("Input.dispatchMouseEvent", { type: "mousePressed", ...b, clickCount: i });
        await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...b, clickCount: i });
      }
    },
    async drag(x1, y1, x2, y2) {
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1 });
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", buttons: 1, clickCount: 1 });
      for (let i = 1; i <= 8; i++) {
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1 + ((x2 - x1) * i) / 8, y: y1 + ((y2 - y1) * i) / 8, button: "left", buttons: 1 });
        await wait(25);
      }
      // A person rests a moment before letting go.
      for (const j of [1, 0, 1, 0]) {
        await wait(70);
        await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x2 + j, y: y2, button: "left", buttons: 1 });
      }
      await wait(80);
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 });
    },
    /** The middle of the visible element a selector finds (with that text, when given), or null. */
    where(selector, text) {
      return d.ev(`const e=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>{const r=e.getBoundingClientRect();return r.width&&r.height&&${text ? `e.textContent.trim().includes(${JSON.stringify(text)})` : "true"}});
        if(!e)return null; e.scrollIntoView({block:"nearest"}); const r=e.getBoundingClientRect(); return {x:r.left+r.width/2,y:r.top+r.height/2}`);
    },
    /** Clicks the visible element a selector finds (with that text, when given). */
    async click(selector, text, o) {
      const p = await d.where(selector, text);
      if (!p) throw new Error(`nothing to click: ${selector} ${text ?? ""}`);
      await d.at(p.x, p.y, o);
    },
    /** key("Ctrl+Shift+P") */
    async key(combo) {
      const parts = combo.split("+");
      const k = parts.pop() || "+";
      const modifiers = (parts.includes("Alt") ? 1 : 0) | (parts.includes("Ctrl") ? 2 : 0) | (parts.includes("Shift") ? 8 : 0);
      const one = k.length === 1 && k !== " " && k !== "`";
      const base = {
        key: one ? (parts.includes("Shift") ? k.toUpperCase() : k.toLowerCase()) : k,
        code: one ? (/\d/.test(k) ? "Digit" + k : "Key" + k.toUpperCase()) : k === " " ? "Space" : k === "`" ? "Backquote" : k,
        windowsVirtualKeyCode: one ? k.toUpperCase().charCodeAt(0) : CODES[k],
        modifiers,
      };
      const text = modifiers & 3 ? undefined : k === "Enter" ? "\r" : undefined;
      await send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, text });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...base });
    },
    /** Types text as key presses, character by character (so the editor sees typing). */
    async type(text) {
      for (const c of text) {
        if (c === "\n") await d.key("Enter");
        else await send("Input.dispatchKeyEvent", { type: "char", text: c, key: c });
        await wait(8);
      }
    },
    /** Runs a command by name from the palette; the name of the command it chose. */
    async command(name) {
      await d.key("Ctrl+Shift+P");
      await d.must(`document.querySelector(".palette input")`, "the command palette didn't open", 4000);
      await d.type(name);
      await wait(300);
      const first = await d.ev(`return document.querySelector(".palette-item.is-active")?.textContent ?? null`);
      await d.key("Enter");
      await wait(400);
      return first;
    },
    /** Opens a file by name with Ctrl+P and waits for its tab. */
    async open(name) {
      await d.key("Ctrl+P");
      await d.must(`document.querySelector(".palette input")`, "quick open didn't open", 4000);
      await d.type(name);
      await wait(500);
      await d.key("Enter");
      await d.must(`[...document.querySelectorAll("[role=tab][aria-selected=true]")].some(t=>t.textContent.includes(${JSON.stringify(name)}))`, `${name} didn't open`, 8000);
      await wait(400);
    },
    /** The text of the editor in front. */
    text: () => d.ev(`return ${EDITOR}?.state.doc.toString() ?? null`),
    /** Puts the cursor just before the first `find` in the editor (after it with `after`), and focuses it. */
    async cursor(find, after = false) {
      const ok = await d.ev(`const v=${EDITOR}; if(!v) return false; const s=v.state.doc.toString(); let i=s.indexOf(${JSON.stringify(find)}); if(i<0) return false;
        ${after ? `i+=${find.length};` : ""} v.dispatch({selection:{anchor:i},scrollIntoView:true}); v.focus(); return true`);
      if (!ok) throw new Error(`"${find}" isn't in the editor`);
    },
    /** The texts of the toasts on screen. */
    toasts: () => d.ev(`return [...document.querySelectorAll(".toast-stack .toast")].map(e=>e.innerText.trim()).filter(Boolean)`),
    /** The editor tabs: their names, "*" after unsaved ones, "!" before the one in front. */
    tabs: () => d.ev(`return [...document.querySelectorAll(".tab")].map(t=>(t.classList.contains("is-on")?"!":"")+t.textContent.trim()+(t.classList.contains("is-dirty")?"*":""))`),
    /** The text of the largest visible element matching a selector (a panel's content). */
    textOf: (selector) => d.ev(`return [...document.querySelectorAll(${JSON.stringify(selector)})].filter(e=>e.getBoundingClientRect().width).map(e=>e.innerText).sort((a,b)=>b.length-a.length)[0]??""`),
    /** Skips the first-start tour, if it shows. */
    async skipTour() {
      if (await d.until(`[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Skip"&&b.getBoundingClientRect().width)`, 3000)) {
        await d.click("button", "Skip");
        await wait(300);
      }
    },
    close: () => ws.close(),
  };
  return d;
}
