/*
 * Language servers: Java through Eclipse JDT LS (a native process), JavaScript
 * and TypeScript through the TypeScript language service, HTML and CSS
 * through the VS Code language services (both in web workers). They all
 * speak LSP to one client per server, which gives the editors completion,
 * hover, signature help, go to definition, rename and references; problems
 * go into the same markers as the compiler's, and quick fixes are menus.
 */
import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Text, type Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import {
  findReferencesKeymap,
  hoverTooltips,
  jumpToDefinitionKeymap,
  LSPClient,
  LSPPlugin,
  renameKeymap,
  serverCompletionSource,
  signatureHelp,
  type Transport,
} from "@codemirror/lsp-client";
import { keymap, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { EditorState, Prec } from "@codemirror/state";
import { autocompletion, type CompletionSource } from "@codemirror/autocomplete";
import { api, errorText } from "../lib/api";
import { get, openMenu, set, toast } from "../lib/store";
import { t } from "../lib/i18n";
import { languageFor, type LanguageId } from "../editor/languages";
import { getDoc } from "../editor/docs";
import { javaIndex } from "../uml/javaIndex";
import { join } from "../lib/paths";
import { AppWorkspace } from "./workspace";
import { pathToUri, uriToPath } from "./uri";
import type { MenuItem } from "../components/ui/Menu";
import { PLUGINS, pluginById } from "../languages";
import type { ServerSpec } from "../languages/plugin";
import { javaServerJdk, runtimeName } from "./javaJdk";

/** "java", "ts", "web", or a plug-in's server ("clangd", "python", "php", "kotlin"). */
export type ServerId = string;

export interface LspDiagnostic {
  range: { start: { line: number; character: number }; end: { line: number; character: number } };
  severity?: number;
  message: string;
  source?: string;
  code?: string | number;
}

export type PluginServerState = "missing" | "starting" | "ready" | "failed";

interface LspState {
  java: "off" | "missing" | "installing" | "starting" | "ready" | "failed";
  ts: "off" | "starting" | "ready";
  web: "off" | "starting" | "ready";
  /** The plug-ins' servers, by id, with the program's name. */
  plugins: Record<string, { state: PluginServerState; name: string }>;
}

export const useLsp = create<LspState>(() => ({ java: "off", ts: "off", web: "off", plugins: {} }));

const clients: Partial<Record<ServerId, LSPClient>> = {};
const diagnostics = new Map<string, LspDiagnostic[]>();
let refreshLanguages: ((ids: LanguageId[]) => void) | null = null;

export function setLanguageRefresher(f: (ids: LanguageId[]) => void) {
  refreshLanguages = f;
}

function serverFor(lang: LanguageId): ServerId | null {
  if (lang === "java") return "java";
  if (lang === "javascript" || lang === "typescript") return "ts";
  if (lang === "html" || lang === "css") return "web";
  return pluginById(lang)?.server?.id ?? null;
}

const LANGUAGE_ID: Partial<Record<LanguageId, string>> = {
  java: "java",
  javascript: "javascript",
  typescript: "typescript",
  html: "html",
  css: "css",
  python: "python",
  c: "c",
  cpp: "cpp",
  php: "php",
  kotlin: "kotlin",
};

/** Whether a file's editor gets the language server's features. */
export function hasServer(path: string): boolean {
  const id = serverFor(languageFor(path).id);
  return !!id && !!clients[id];
}

/** The language server extensions for a file's editor (none when its server isn't running). */
export function lspExtension(path: string): Extension {
  const lang = languageFor(path).id;
  const id = serverFor(lang);
  const client = id && clients[id];
  if (!client) return [];
  return client.plugin(pathToUri(path), LANGUAGE_ID[lang]);
}

/** The jars in a folder and the folders in it. */
async function jarsIn(dir: string, depth = 0): Promise<string[]> {
  const entries = await api.listDir(dir).catch(() => []);
  const deeper = depth < 3 ? await Promise.all(entries.filter((e) => e.isDir).map((e) => jarsIn(e.path, depth + 1))) : [];
  return [...entries.filter((e) => !e.isDir && /\.jar$/i.test(e.name)).map((e) => e.path), ...deeper.flat()];
}

async function tellLibraries(client: LSPClient) {
  const root = get().root;
  const jars = root ? await jarsIn(join(root, "lib")) : [];
  if (jars.length) client.notification("workspace/didChangeWatchedFiles", { changes: jars.map((p) => ({ uri: pathToUri(p), type: 1 })) });
}

/** Files changed on disk: the Java server is told of sources and libraries that came, changed or went. */
export async function tellJavaServer(paths: string[]) {
  const client = clients.java;
  const mine = paths.filter((p) => /\.(java|jar)$/i.test(p));
  if (!client || !mine.length || useLsp.getState().java !== "ready") return;
  const changes = await Promise.all(mine.map(async (p) => ({ uri: pathToUri(p), type: (await api.exists(p).catch(() => true)) ? 1 : 3 })));
  client.notification("workspace/didChangeWatchedFiles", { changes });
}

/** The server's problems for a file, for the editor's lint markers. */
export function serverDiagnosticsFor(path: string): LspDiagnostic[] {
  return diagnostics.get(path.toLowerCase()) ?? [];
}

/** All server problems, for the Problems panel. */
export function allServerDiagnostics(): { path: string; diagnostics: LspDiagnostic[] }[] {
  return [...diagnostics.entries()].map(([k, d]) => ({ path: pathsByKey.get(k) ?? k, diagnostics: d }));
}
const pathsByKey = new Map<string, string>();

// ----- Applying edits from servers -------------------------------------------------------------

interface TextEdit {
  range: LspDiagnostic["range"];
  newText: string;
}

function offset(doc: Text, p: { line: number; character: number }): number {
  const line = doc.line(Math.min(doc.lines, p.line + 1));
  return Math.min(line.to, line.from + p.character);
}

/** Applies an LSP WorkspaceEdit: open files change in their editors, others on disk. */
export async function applyWorkspaceEdit(edit: { changes?: Record<string, TextEdit[]>; documentChanges?: unknown[] }): Promise<boolean> {
  const byUri = new Map<string, TextEdit[]>();
  for (const [uri, edits] of Object.entries(edit.changes ?? {})) byUri.set(uri, edits);
  for (const dc of (edit.documentChanges ?? []) as { textDocument?: { uri: string }; edits?: TextEdit[]; kind?: string; uri?: string }[]) {
    if (dc.textDocument && dc.edits) byUri.set(dc.textDocument.uri, [...(byUri.get(dc.textDocument.uri) ?? []), ...dc.edits]);
    else if (dc.kind === "create" && dc.uri) await api.createFile(uriToPath(dc.uri), "").catch(() => {});
  }
  const { changeDoc } = await import("../lib/actions");
  for (const [uri, edits] of byUri) {
    const path = uriToPath(uri);
    const doc = getDoc(path);
    const text = doc ? doc.state.doc : Text.of((await api.readText(path)).text.split("\n"));
    const changes = edits.map((e) => ({ from: offset(text, e.range.start), to: offset(text, e.range.end), insert: e.newText.replace(/\r\n/g, "\n") })).sort((a, b) => a.from - b.from);
    if (doc) changeDoc(path, changes);
    else {
      let out = text.toString();
      for (const c of [...changes].reverse()) out = out.slice(0, c.from) + c.insert + out.slice(c.to);
      await api.writeText(path, out);
      if (path.toLowerCase().endsWith(".java")) javaIndex.set(path, out);
    }
  }
  return true;
}

// ----- Transports --------------------------------------------------------------------------------

/** Requests the server makes of the client, answered here (the client library leaves them unanswered). */
async function answerServerRequest(method: string, params: any, spec?: ServerSpec): Promise<unknown> {
  switch (method) {
    case "workspace/applyEdit":
      return { applied: await applyWorkspaceEdit(params.edit) };
    case "workspace/configuration":
      return (params.items ?? []).map((item: { section?: string }) => (item.section && spec?.configuration ? (spec.configuration(item.section) ?? null) : null));
    case "client/registerCapability":
    case "client/unregisterCapability":
    case "window/workDoneProgress/create":
      return null;
    case "window/showMessageRequest":
      return null;
    default:
      throw { code: -32601, message: "Method not implemented" };
  }
}

/** With localStorage "logiq.lspTrace" set, the traffic with the servers goes to the console (for finding faults). */
const trace = (() => {
  try {
    return !!localStorage.getItem("logiq.lspTrace");
  } catch {
    return false;
  }
})();

function makeTransport(rawSend: (msg: string) => void, onMessage: (deliver: (msg: string) => void) => void, spec?: ServerSpec): Transport {
  const handlers = new Set<(msg: string) => void>();
  const send = (msg: string) => {
    if (trace) console.debug(`[lsp] ${spec?.id ?? "worker"} → ${msg.slice(0, 400)}`);
    rawSend(msg);
  };
  onMessage((msg) => {
    if (trace) console.debug(`[lsp] ${spec?.id ?? "worker"} ← ${msg.slice(0, 400)}`);
    let value: any;
    try {
      value = JSON.parse(msg);
    } catch {
      return;
    }
    if (value && "id" in value && "method" in value) {
      answerServerRequest(value.method, value.params, spec).then(
        (result) => send(JSON.stringify({ jsonrpc: "2.0", id: value.id, result })),
        (error) => send(JSON.stringify({ jsonrpc: "2.0", id: value.id, error })),
      );
      return;
    }
    handlers.forEach((h) => h(msg));
  });
  return {
    send,
    subscribe: (h) => void handlers.add(h),
    unsubscribe: (h) => void handlers.delete(h),
  };
}

function workerTransport(worker: Worker): Transport {
  return makeTransport(
    (msg) => worker.postMessage(msg),
    (deliver) => worker.addEventListener("message", (e) => deliver(String(e.data))),
  );
}

let nativeListening = false;
const nativeDeliver: Partial<Record<string, (msg: string) => void>> = {};

async function nativeTransport(id: string, spec?: ServerSpec): Promise<Transport> {
  if (!nativeListening) {
    nativeListening = true;
    await listen<{ id: string; message: string }>("lsp-message", (e) => nativeDeliver[e.payload.id]?.(e.payload.message));
    await listen<string>("lsp-exit", (e) => {
      if (e.payload === "java" && useLsp.getState().java !== "off") {
        const starting = useLsp.getState().java === "starting";
        useLsp.setState({ java: "failed" });
        stopServer("java");
        if (starting) void javaServerEnded();
      }
      const plugin = useLsp.getState().plugins[e.payload];
      if (plugin && plugin.state !== "missing") {
        setPluginServer(e.payload, { ...plugin, state: "failed" });
        stopServer(e.payload);
      }
    });
  }
  return makeTransport(
    (msg) => void invoke("lsp_send", { id, message: msg }).catch(() => {}),
    (deliver) => {
      nativeDeliver[id] = deliver;
    },
    spec,
  );
}

function setPluginServer(id: string, v: { state: PluginServerState; name: string } | null) {
  useLsp.setState((s) => {
    const plugins = { ...s.plugins };
    if (v) plugins[id] = v;
    else delete plugins[id];
    return { plugins };
  });
}

// ----- Clients -----------------------------------------------------------------------------------

/** Sends edits to the server half a second after typing stops, so problems update as you type. */
const autoSync = ViewPlugin.fromClass(
  class {
    pending = 0;
    constructor(readonly view: EditorView) {}
    update(u: ViewUpdate) {
      if (!u.docChanged) return;
      clearTimeout(this.pending);
      this.pending = window.setTimeout(() => LSPPlugin.get(this.view)?.client.sync(), 500);
    }
    destroy() {
      clearTimeout(this.pending);
    }
  },
);

/** The clients whose server says it is indexing (Intelephense: indexingStarted … indexingEnded). */
const indexing = new WeakSet<LSPClient>();

/**
 * Completion from the server, but not while it indexes: Intelephense answers with nothing then, and keeps that
 * answer for the place until the text changes, so a Ctrl+Space there afterwards would show nothing again.
 */
const readyCompletion: CompletionSource = (ctx) => {
  const plugin = ctx.view && LSPPlugin.get(ctx.view);
  if (plugin && indexing.has(plugin.client)) return null;
  return serverCompletionSource(ctx);
};

function newClient(rootUri: string | undefined, initializationOptions?: unknown, timeout = 8000): LSPClient {
  return new LSPClient({
    rootUri,
    initializationOptions,
    timeout,
    workspace: (c) => new AppWorkspace(c),
    notificationHandlers: {
      "textDocument/publishDiagnostics": (_c, params: { uri: string; diagnostics: LspDiagnostic[] }) => {
        const path = uriToPath(params.uri);
        const key = path.toLowerCase();
        pathsByKey.set(key, path);
        if (params.diagnostics.length) diagnostics.set(key, params.diagnostics);
        else diagnostics.delete(key);
        set((s) => ({ problemsVersion: s.problemsVersion + 1 }));
        return true;
      },
      // Progress and status notes from JDT LS. Once its projects are there, it hears of the libraries in lib:
      // it keeps a project's class path across restarts and doesn't look for new ones itself.
      "language/status": (c, params: { type?: string }) => {
        if (params.type === "ServiceReady") void tellLibraries(c);
        return true;
      },
      "language/progressReport": () => true,
      indexingStarted: (c) => {
        indexing.add(c);
        return true;
      },
      indexingEnded: (c) => {
        indexing.delete(c);
        return true;
      },
      "$/progress": () => true,
    },
    extensions: [
      autocompletion(),
      { editorExtension: EditorState.languageData.of(() => [{ autocomplete: readyCompletion }]) },
      hoverTooltips(),
      signatureHelp(),
      { clientCapabilities: { textDocument: { codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ["quickfix", "refactor", "source", "source.organizeImports"] } }, resolveSupport: { properties: ["edit"] } } } } },
      Prec.high(keymap.of([...jumpToDefinitionKeymap, ...renameKeymap, ...findReferencesKeymap])),
      { editorExtension: autoSync },
    ],
  });
}

function stopServer(id: ServerId) {
  const client = clients[id];
  if (!client) return;
  delete clients[id];
  try {
    client.disconnect();
  } catch {
    // Already gone.
  }
  for (const [k, list] of [...diagnostics]) {
    if (list.length && serverFor(languageFor(pathsByKey.get(k) ?? k).id) === id) diagnostics.delete(k);
  }
  set((s) => ({ problemsVersion: s.problemsVersion + 1 }));
}

const LANGS: Record<ServerId, LanguageId[]> = { java: ["java"], ts: ["javascript", "typescript"], web: ["html", "css"] };
for (const p of PLUGINS) if (p.server) LANGS[p.server.id] = [...(LANGS[p.server.id] ?? []), ...p.languages];

/** Starts the language server of a plug-in's language when it is installed (once per folder). */
export async function ensureLanguageServer(lang: LanguageId) {
  const spec = pluginById(lang)?.server;
  if (!spec || !get().settings.languageServers || clients[spec.id] || useLsp.getState().plugins[spec.id]) return;
  setPluginServer(spec.id, { state: "starting", name: spec.name() });
  const found = await spec.find().catch(() => null);
  if (!found) {
    setPluginServer(spec.id, { state: "missing", name: spec.name() });
    return;
  }
  const root = get().root;
  try {
    await invoke("lsp_start_program", { id: spec.id, program: found.program, args: found.args, cwd: root });
  } catch (e) {
    setPluginServer(spec.id, { state: "failed", name: found.name });
    toast("error", t("{0} didn't start", found.name), errorText(e));
    return;
  }
  setPluginServer(spec.id, { state: "starting", name: found.name });
  const client = newClient(root ? pathToUri(root) : undefined, spec.initializationOptions?.(), 30000);
  clients[spec.id] = client;
  client.connect(await nativeTransport(spec.id, spec));
  refreshLanguages?.(LANGS[spec.id]);
  client.initializing.then(
    () => setPluginServer(spec.id, { state: "ready", name: found.name }),
    () => setPluginServer(spec.id, { state: "failed", name: found.name }),
  );
}

/** Stops the plug-ins' servers (another folder opens; they start again with its files). */
export function stopPluginServers() {
  for (const p of PLUGINS) {
    if (!p.server) continue;
    stopServer(p.server.id);
    void invoke("lsp_stop", { id: p.server.id }).catch(() => {});
  }
  useLsp.setState({ plugins: {} });
}

let workers: Partial<Record<ServerId, Worker>> = {};

async function startWorkerServer(id: "ts" | "web") {
  if (clients[id]) return;
  useLsp.setState({ [id]: "starting" } as Partial<LspState>);
  const worker = id === "ts" ? new Worker(new URL("./tsServer.ts", import.meta.url), { type: "module" }) : new Worker(new URL("./webServer.ts", import.meta.url), { type: "module" });
  workers[id] = worker;
  const root = get().root;
  const client = newClient(root ? pathToUri(root) : undefined);
  clients[id] = client;
  client.connect(workerTransport(worker));
  refreshLanguages?.(LANGS[id]);
  client.initializing.then(
    () => useLsp.setState({ [id]: "ready" } as Partial<LspState>),
    () => useLsp.setState({ [id]: "off" } as Partial<LspState>),
  );
}

/** Starts the in-app servers for the web languages. */
export function startWebServers() {
  void startWorkerServer("ts");
  void startWorkerServer("web");
}

export async function javaServerInstalled(): Promise<boolean> {
  return !!(await invoke<string | null>("jdtls_status").catch(() => null));
}

/** The Java version JDT LS needed when it last started, and whether it was started again for a newer one. */
let javaNeeded = 0;
let javaRetried = false;

/** The Java version JDT LS needs, as far as known (21 before it first started). */
export function javaServerNeeds(): number {
  return javaNeeded || 21;
}

/** JDT LS ended while it started: when it turned out to need a newer Java, it starts again once on one. */
async function javaServerEnded() {
  const needs = await invoke<number>("jdtls_needs").catch(() => javaNeeded);
  if (needs > javaNeeded && !javaRetried) {
    javaRetried = true;
    await startJavaServer();
    return;
  }
  const newest = get().jdks[0];
  toast(
    "error",
    t("The Java language server didn't start"),
    newest && newest.major < needs ? t("It needs Java {0} or newer; the newest JDK here is {1}. Install JDK {0} (for example from adoptium.net); your projects can keep their JDK.", needs, newest.major) : t("It ended as it started."),
  );
}

/** Starts JDT LS for the open folder when it is installed and switched on. */
export async function startJavaServer() {
  stopServer("java");
  await invoke("lsp_stop", { id: "java" }).catch(() => {});
  const root = get().root;
  if (!root || !get().settings.javaServer) {
    useLsp.setState({ java: "off" });
    refreshLanguages?.(["java"]);
    return;
  }
  if (!(await javaServerInstalled())) {
    useLsp.setState({ java: "missing" });
    refreshLanguages?.(["java"]);
    return;
  }
  const needs = await invoke<number>("jdtls_needs").catch(() => 21);
  javaNeeded = needs;
  const jdk = javaServerJdk(get().jdks, get().settings.jdkHome, needs);
  if (!jdk && get().jdks.length) {
    useLsp.setState({ java: "failed" });
    refreshLanguages?.(["java"]);
    toast(
      "error",
      t("The Java language server didn't start"),
      t("It needs Java {0} or newer; the newest JDK here is {1}. Install JDK {0} (for example from adoptium.net); your projects can keep their JDK.", needs, get().jdks[0].major),
    );
    return;
  }
  useLsp.setState({ java: "starting" });
  try {
    await invoke("jdtls_start", { root, jdkHome: jdk?.home ?? null });
  } catch (e) {
    useLsp.setState({ java: "failed" });
    toast("error", t("The Java language server didn't start"), errorText(e));
    return;
  }
  const client = newClient(
    pathToUri(root),
    {
      settings: {
        java: {
          project: { referencedLibraries: ["lib/**/*.jar"] },
          // On a newer JDK than the project's, JDT LS still compiles for the project's.
          ...(jdk?.project ? { configuration: { runtimes: [{ name: runtimeName(jdk.project.major), path: jdk.project.home, default: true }] } } : {}),
          format: { enabled: false },
          signatureHelp: { enabled: true },
          completion: {
            importOrder: ["java", "javax", "", "#"],
            // Leave the JDK's internal packages out of completion and "Import ..." fixes.
            filteredTypes: ["java.awt.List", "com.sun.*", "sun.*", "jdk.*", "org.graalvm.*", "io.micrometer.shaded.*"],
          },
        },
      },
      extendedClientCapabilities: { classFileContentsSupport: false },
    },
    // The first start in a project indexes the JDK, which takes minutes on a slow computer.
    300000,
  );
  clients.java = client;
  client.connect(await nativeTransport("java"));
  refreshLanguages?.(["java"]);
  client.initializing.then(
    () => {
      javaRetried = false;
      useLsp.setState({ java: "ready" });
    },
    (e) => {
      // When the process ended, that was reported already.
      if (clients.java !== client) return;
      useLsp.setState({ java: "failed" });
      toast("error", t("The Java language server didn't start"), errorText(e?.message ?? e));
    },
  );
}

export async function installJavaServer() {
  useLsp.setState({ java: "installing" });
  try {
    await invoke("jdtls_install");
    toast("success", t("Java language server installed"), t("Starting it for this folder."));
    set((s) => ({ settings: { ...s.settings, javaServer: true } }));
    await startJavaServer();
  } catch (e) {
    useLsp.setState({ java: "missing" });
    toast("error", t("The Java language server wasn't installed"), errorText(e));
  }
}

// ----- Quick fixes and source actions ----------------------------------------------------------

interface CodeAction {
  title: string;
  kind?: string;
  edit?: { changes?: Record<string, TextEdit[]>; documentChanges?: unknown[] };
  command?: { command: string; arguments?: unknown[] } | string;
  data?: unknown;
  isPreferred?: boolean;
}

async function runAction(client: LSPClient, a: CodeAction) {
  let action = a;
  if (!action.edit && !action.command && action.data !== undefined) {
    action = await client.request<CodeAction, CodeAction>("codeAction/resolve", action).catch(() => action);
  }
  if (action.edit) await applyWorkspaceEdit(action.edit);
  const cmd = typeof action.command === "string" ? { command: action.command, arguments: [] } : action.command;
  if (!cmd) return;
  if (cmd.command === "java.apply.workspaceEdit") {
    for (const e of cmd.arguments ?? []) await applyWorkspaceEdit(e as never);
    return;
  }
  await client.request("workspace/executeCommand", { command: cmd.command, arguments: cmd.arguments ?? [] }).catch((e) => toast("error", action.title, errorText(e?.message ?? e)));
}

/** Asks the server what it can fix or do at the cursor, and offers it as a menu. */
export async function quickFix(view: EditorView, path: string, only?: string[], opts: { menu?: boolean; heading?: string; empty?: string } = {}) {
  const plugin = LSPPlugin.get(view);
  if (!plugin) {
    toast("info", t("No quick fixes here"), t("Quick fixes come from a language server; for Java, install it in Settings."));
    return;
  }
  const client = plugin.client;
  client.sync();
  const sel = view.state.selection.main;
  const doc = view.state.doc;
  const toPos = (o: number) => {
    const l = doc.lineAt(o);
    return { line: l.number - 1, character: o - l.from };
  };
  const line = doc.lineAt(sel.head).number - 1;
  const here = serverDiagnosticsFor(path).filter((d) => d.range.start.line <= line && d.range.end.line >= line);
  let actions: CodeAction[] = [];
  try {
    actions =
      (await client.request<unknown, CodeAction[] | null>("textDocument/codeAction", {
        textDocument: { uri: plugin.uri },
        range: { start: toPos(sel.from), end: toPos(sel.to) },
        context: { diagnostics: here, ...(only ? { only } : {}) },
      })) ?? [];
  } catch (e) {
    toast("error", t("No quick fixes here"), errorText((e as { message?: string })?.message ?? e));
    return;
  }
  actions = actions.filter((a) => typeof a === "object" && a.title);
  if (only && !opts.menu && actions.length === 1) return runAction(client, actions[0]);
  const coords = view.coordsAtPos(sel.head) ?? { left: 200, bottom: 200 };
  const items: MenuItem[] = actions.length
    ? [...actions.filter((a) => a.isPreferred), ...actions.filter((a) => !a.isPreferred)].map((a) => ({ label: a.title, onSelect: () => void runAction(client, a) }))
    : [{ label: opts.empty ?? t("No quick fixes here"), disabled: true, onSelect: () => {} }];
  if (opts.heading) items.unshift({ type: "heading", label: opts.heading });
  openMenu({ items, x: coords.left, y: coords.bottom + 4 });
}

/** Refactorings for the selection: extract to a variable, constant or method, inline, convert… */
export function refactor(view: EditorView, path: string) {
  if (!LSPPlugin.get(view)) {
    toast("info", t("No refactorings here"), t("Refactorings come from a language server; for Java, install it in Settings."));
    return;
  }
  return quickFix(view, path, ["refactor"], { menu: true, heading: t("Refactor"), empty: t("Select an expression or some lines to extract them.") });
}

export function organizeImports(view: EditorView, path: string) {
  return quickFix(view, path, ["source.organizeImports"]);
}

export function restartServersForFolder() {
  stopPluginServers();
  stopServer("ts");
  stopServer("web");
  workers.ts?.terminate();
  workers.web?.terminate();
  workers = {};
  startWebServers();
  void startJavaServer();
}
