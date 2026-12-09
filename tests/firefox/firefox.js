// Starts Firefox headless with a throwaway profile and drives it over WebDriver
// BiDi. No dependencies: Node's own WebSocket (Node 22+) and child_process.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// FIREFOX if set, then the usual macOS app, then `firefox` on the PATH (how
// Linux installs it). null when none is there.
function findFirefox() {
  if (process.env.FIREFOX) return process.env.FIREFOX;
  const mac = "/Applications/Firefox.app/Contents/MacOS/firefox";
  if (process.platform === "darwin" && fs.existsSync(mac)) return mac;
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    const file = path.join(dir, process.platform === "win32" ? "firefox.exe" : "firefox");
    if (dir && fs.existsSync(file)) return file;
  }
  return null;
}

// user.js: one user_pref line per pref.
function userJs(prefs) {
  return Object.entries(prefs)
    .map(([name, value]) => `user_pref(${JSON.stringify(name)}, ${JSON.stringify(value)});\n`)
    .join("");
}

// Waits for Firefox to say where BiDi listens, from its output.
function listeningUrl(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    let output = "";
    const timer = setTimeout(() => done(new Error(`Firefox didn't start BiDi in time. Output:\n${output}`)), timeoutMs);
    const onData = (chunk) => {
      output += chunk;
      const found = /WebDriver BiDi listening on (ws:\/\/\S+)/.exec(output);
      if (found) done(null, found[1]);
    };
    const onExit = (code) => done(new Error(`Firefox exited (${code}) before BiDi started. Output:\n${output}`));
    function done(error, url) {
      clearTimeout(timer);
      child.stdout.off("data", onData);
      child.stderr.off("data", onData);
      child.off("exit", onExit);
      if (error) reject(error);
      else resolve(url);
    }
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", onExit);
  });
}

class Bidi {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      const call = this.pending.get(msg.id);
      if (!call) return; // an event: none are subscribed to
      this.pending.delete(msg.id);
      if (msg.type === "error") call.reject(new Error(`${call.method}: ${msg.error}: ${msg.message}`));
      else call.resolve(msg.result);
    });
    socket.addEventListener("close", () => {
      for (const call of this.pending.values()) call.reject(new Error(`${call.method}: connection closed`));
      this.pending.clear();
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { method, resolve, reject });
      this.socket.send(JSON.stringify({ id, method, params }));
    });
  }
}

// Runs fn(...args) in a browsing context (a tab, or Firefox's own window) and
// returns its result, which must survive JSON. fn may be async. Exceptions
// come back as errors here.
async function evaluate(bidi, context, fn, ...args) {
  const expression = `(async () => JSON.stringify(await (${fn})(...${JSON.stringify(args)}) ?? null))()`;
  const out = await bidi.send("script.evaluate", { expression, target: { context }, awaitPromise: true });
  if (out.type === "exception") {
    throw new Error(`In the page: ${out.exceptionDetails.text}`);
  }
  return JSON.parse(out.result.value);
}

// Polls fn until it returns something truthy, and returns that. Fails with
// what fn returned last, after timeoutMs.
async function waitFor(bidi, context, fn, args = [], { timeoutMs = 5000, what = "condition" } = {}) {
  const end = Date.now() + timeoutMs;
  let last;
  for (;;) {
    last = await evaluate(bidi, context, fn, ...args);
    if (last) return last;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what} (last: ${JSON.stringify(last)})`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

// Starts Firefox. Returns { bidi, tab, chrome, close }: tab is the first
// tab's browsing context, chrome is Firefox's own window (for changing prefs
// while it runs, with Services.prefs).
async function launch(binary, { prefs = {}, timeoutMs = 30000 } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "darkmoder-firefox-"));
  fs.writeFileSync(path.join(profile, "user.js"), userJs(prefs));
  const child = spawn(binary, ["--headless", "--no-remote", "--profile", profile, "--remote-debugging-port=0"], {
    // Lets BiDi reach Firefox's own window and extension pages.
    env: { ...process.env, MOZ_REMOTE_ALLOW_SYSTEM_ACCESS: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const exited = new Promise((resolve) => child.on("exit", resolve));
  const close = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
      await exited;
      clearTimeout(timer);
    }
    fs.rmSync(profile, { recursive: true, force: true });
  };
  try {
    const url = await listeningUrl(child, timeoutMs);
    const socket = new WebSocket(`${url}/session`);
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve, { once: true });
      socket.addEventListener("error", () => reject(new Error(`Couldn't connect to ${url}`)), { once: true });
    });
    const bidi = new Bidi(socket);
    await bidi.send("session.new", { capabilities: {} });
    const { contexts } = await bidi.send("browsingContext.getTree", {});
    const chromeTree = await bidi.send("browsingContext.getTree", { "moz:scope": "chrome" });
    return {
      bidi,
      tab: contexts[0].context,
      chrome: chromeTree.contexts[0].context,
      close: async () => {
        await bidi.send("session.end").catch(() => {});
        socket.close();
        await close();
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}

module.exports = { findFirefox, launch, evaluate, waitFor };
