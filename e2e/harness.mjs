import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer as createTcpServer } from "node:net";
import { tmpdir } from "node:os";
import { extname, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const tick = (ms = 45) => sleep(ms);

const mimeTypes = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
]);

function findChrome() {
  const requested = process.env.CHROME_BIN;
  const candidates = requested
    ? [requested]
    : ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"];
  for (const candidate of candidates) {
    const found = spawnSync(candidate, ["--version"], { encoding: "utf8" });
    if (found.status === 0) return candidate;
  }
  throw new Error("Chrome/Chromium was not found; set CHROME_BIN");
}

async function freePort() {
  const server = createTcpServer();
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  const address = server.address();
  await new Promise((done) => server.close(done));
  if (!address || typeof address === "string") throw new Error("no free port");
  return address.port;
}

async function staticFile(pathname) {
  const clean = decodeURIComponent((pathname.split("?")[0] || "/").replace(/^\/+/, ""));
  const relative = clean === "" ? "demo/index.html" : clean;
  const candidate = resolve(root, normalize(relative));
  if (candidate !== root && !candidate.startsWith(`${root}${sep}`)) return null;
  try {
    if (!(await stat(candidate)).isFile()) return null;
    return candidate;
  } catch {
    return null;
  }
}

async function startServer() {
  const server = createServer(async (request, response) => {
    const path = await staticFile(request.url ?? "/");
    if (!path) {
      response.writeHead(404);
      response.end("not found");
      return;
    }
    const body = await readFile(path);
    response.writeHead(200, {
      "cache-control": "no-store",
      "content-type": mimeTypes.get(extname(path)) ?? "application/octet-stream",
    });
    response.end(body);
  });
  await new Promise((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no server port");
  return { server, url: `http://127.0.0.1:${address.port}` };
}

async function launchChrome(port, profile) {
  const chrome = findChrome();
  const child = spawn(
    chrome,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const deadline = Date.now() + 15000;
  let socketUrl = null;
  while (Date.now() < deadline) {
    try {
      const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
      const page = targets.find((target) => target.type === "page" && target.webSocketDebuggerUrl);
      if (page) {
        socketUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // Chrome is still starting.
    }
    await sleep(100);
  }
  if (!socketUrl) throw new Error(`Chrome DevTools not ready: ${stderr.slice(-400)}`);
  return { child, socketUrl };
}

async function connectCdp(url) {
  const socket = new WebSocket(url);
  await new Promise((done, fail) => {
    socket.addEventListener("open", done, { once: true });
    socket.addEventListener("error", () => fail(new Error("CDP socket failed")), { once: true });
  });
  let nextId = 1;
  const pending = new Map();
  const browserErrors = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (message.method === "Runtime.exceptionThrown") {
      const detail = message.params?.exceptionDetails;
      browserErrors.push(detail?.exception?.description ?? detail?.text ?? "unknown exception");
    }
    if (!message.id) return;
    const waiter = pending.get(message.id);
    if (!waiter) return;
    pending.delete(message.id);
    if (message.error) waiter.reject(new Error(message.error.message));
    else waiter.resolve(message.result);
  });
  const send = (method, params = {}) =>
    new Promise((resolveSend, rejectSend) => {
      const id = nextId++;
      pending.set(id, { resolve: resolveSend, reject: rejectSend });
      socket.send(JSON.stringify({ id, method, params }));
    });
  return { socket, send, browserErrors };
}

const KEY_MAP = new Map([
  ["(", { code: "Digit9", keyCode: 57 }],
  [")", { code: "Digit0", keyCode: 48 }],
  ["[", { code: "BracketLeft", keyCode: 219 }],
  ["]", { code: "BracketRight", keyCode: 221 }],
  ["!", { code: "Digit1", keyCode: 49 }],
  ["*", { code: "Digit8", keyCode: 56 }],
  ["-", { code: "Minus", keyCode: 189 }],
  ["#", { code: "Digit3", keyCode: 51 }],
  [" ", { code: "Space", keyCode: 32 }],
  ["$", { code: "Digit4", keyCode: 52 }],
  ["+", { code: "Equal", keyCode: 187 }],
  ["`", { code: "Backquote", keyCode: 192 }],
  ["=", { code: "Equal", keyCode: 187 }],
  [".", { code: "Period", keyCode: 190 }],
  ["\"", { code: "Quote", keyCode: 222 }],
  ["'", { code: "Quote", keyCode: 222 }],
  ["\\", { code: "Backslash", keyCode: 220 }],
  ["{", { code: "BracketLeft", keyCode: 219 }],
  ["}", { code: "BracketRight", keyCode: 221 }],
  ["<", { code: "Comma", keyCode: 188 }],
  [">", { code: "Period", keyCode: 190 }],
  ["/", { code: "Slash", keyCode: 191 }],
]);

function keyInfo(char) {
  if (/^[a-z]$/i.test(char)) {
    const upper = char.toUpperCase();
    return { code: `Key${upper}`, keyCode: upper.charCodeAt(0) };
  }
  if (/^[0-9]$/.test(char)) return { code: `Digit${char}`, keyCode: char.charCodeAt(0) };
  if (KEY_MAP.has(char)) return KEY_MAP.get(char);
  throw new Error(`No key map for ${char}`);
}

function createPage(cdp) {
  const evaluate = async (expression) => {
    const result = await cdp.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true,
    });
    if (result.exceptionDetails) {
      const detail = result.exceptionDetails;
      throw new Error(detail.exception?.description ?? detail.text ?? "evaluate failed");
    }
    return result.result.value;
  };
  const keyDown = async (key, code, keyCode, options = {}) => {
    const base = {
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode,
      modifiers: options.modifiers ?? 0,
    };
    const down = { ...base, type: "keyDown" };
    if (options.text !== undefined) down.text = options.text;
    await cdp.send("Input.dispatchKeyEvent", down);
    await cdp.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" });
    await tick();
  };
  const typeChar = async (char) => {
    const info = keyInfo(char);
    await keyDown(char, info.code, info.keyCode, { text: char });
  };
  const typeText = async (text) => {
    await cdp.send("Input.insertText", { text });
    await tick();
  };
  const pressKey = async (key, code, keyCode, modifiers = 0) => {
    await keyDown(key, code, keyCode, { modifiers });
  };
  const click = async (selector) => {
    const found = await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      if (!element) return false;
      element.click();
      return true;
    })()`);
    assert.ok(found, `missing element: ${selector}`);
    await tick(70);
  };
  const setMarkdown = async (markdown) => {
    await evaluate(`window.__kulangsu.editor.setMarkdown(${JSON.stringify(markdown)})`);
    await tick();
  };
  const setSelection = async (blockIndex, anchor, head = anchor) => {
    const ok = await evaluate(`(() => {
      const editor = window.__kulangsu.editor;
      const block = editor.getDocument().blocks[${blockIndex}];
      if (!block) return false;
      return editor.setSelection(block.id, ${anchor}, ${head});
    })()`);
    assert.equal(ok, true, `setSelection failed for block ${blockIndex}`);
    await tick();
  };
  const state = () =>
    evaluate(`(() => {
      const editor = window.__kulangsu.editor;
      const doc = editor.getDocument();
      const blocks = [...document.querySelectorAll(".ne-block")];
      return {
        markdown: editor.getMarkdown(),
        selection: editor.getSelection(),
        blocks: doc.blocks.map((block) => ({
          id: block.id,
          type: block.type,
          source: block.source,
        })),
        dom: blocks.map((block) => block.textContent ?? ""),
        expanded: [...document.querySelectorAll(".ne-expanded")].map((item) => ({
          text: item.textContent ?? "",
          kind: item.getAttribute("data-kind") ?? "",
          start: item.getAttribute("data-token-start") ?? "",
        })),
        activeCount: document.querySelectorAll(".ne-image-actions").length,
        domSelection: (() => {
          const selection = document.getSelection();
          if (!selection || !selection.anchorNode) return null;
          return {
            node: selection.anchorNode.nodeName,
            parentClass:
              selection.anchorNode.parentElement?.className ??
              selection.anchorNode.className ??
              "",
            offset: selection.anchorOffset,
            focusOffset: selection.focusOffset,
          };
        })(),
      };
    })()`);
  const invariant = async (label) => {
    const current = await state();
    assert.equal(current.dom.length, current.blocks.length, `${label}: block count`);
    for (let index = 0; index < current.blocks.length; index += 1) {
      assert.equal(
        current.dom[index],
        current.blocks[index].source,
        `${label}: DOM source mismatch at block ${index}`,
      );
    }
    return current;
  };
  return {
    cdp,
    evaluate,
    typeChar,
    typeText,
    pressKey,
    click,
    setMarkdown,
    setSelection,
    state,
    invariant,
  };
}
async function pointerClick(page, point) {
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: point.x,
    y: point.y,
  });
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await page.cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
  await tick(80);
}

export {
  pointerClick,
  startServer,
  freePort,
  launchChrome,
  connectCdp,
  createPage,
  sleep,
  tick,
};
