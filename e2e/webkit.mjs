import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { startServer, freePort, sleep, tick } from "./harness.mjs";
import { createExtraScenarios } from "./webkit-extra.mjs";

const keys = {
  enter: "\uE006",
  backspace: "\uE003",
  tab: "\uE004",
  delete: "\uE017",
  right: "\uE014",
  control: "\uE009",
};

async function request(baseUrl, path, init = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    signal: AbortSignal.timeout(120000),
    headers: { "content-type": "application/json", ...(init.headers ?? {}) },
  });
  const body = await response.json();
  if (!response.ok || body.value?.error) {
    throw new Error(`${path}: ${body.value?.message ?? JSON.stringify(body)}`);
  }
  return body.value;
}

function post(baseUrl, path, value) {
  return request(baseUrl, path, {
    method: "POST",
    body: JSON.stringify(value ?? {}),
  });
}

function findDriver() {
  const command = process.env.WEBKIT_DRIVER_BIN ?? "WebKitWebDriver";
  if (process.env.DISPLAY) return { command, prefix: [] };
  if (process.env.WEBKIT_USE_XVFB === "0") return { command, prefix: [] };
  return { command: "xvfb-run", prefix: ["-a", command] };
}

async function startDriver(port) {
  const { command, prefix } = findDriver();
  const child = spawn(
    command,
    [...prefix, "--host=127.0.0.1", `--port=${port}`],
    { stdio: ["ignore", "ignore", "pipe"] },
  );
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += String(chunk);
  });
  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${baseUrl}/status`);
      if (response.ok) return { child, baseUrl };
    } catch {
      // Driver is still starting.
    }
    await sleep(120);
  }
  child.kill("SIGKILL");
  throw new Error(`WebKitWebDriver did not start: ${stderr.slice(-500)}`);
}

async function main() {
  const { server, url } = await startServer();
  const driverPort = await freePort();
  const { child, baseUrl } = await startDriver(driverPort);
  const session = await post(baseUrl, "/session", {
    capabilities: { alwaysMatch: { browserName: "MiniBrowser" } },
  });
  const sessionPath = `/session/${session.sessionId}`;
  let failed = 0;

  const execute = async (script, args = []) =>
    post(baseUrl, `${sessionPath}/execute/sync`, { script, args });
  const executeAsync = async (script, args = []) =>
    post(baseUrl, `${sessionPath}/execute/async`, { script, args });
  const element = async (selector) => {
    const found = await post(baseUrl, `${sessionPath}/element`, {
      using: "css selector",
      value: selector,
    });
    return found["element-6066-11e4-a52e-4f735466cecf"];
  };
  const click = async (selector) => {
    const id = await element(selector);
    await post(baseUrl, `${sessionPath}/element/${id}/click`, {});
    await tick(80);
  };
  const actions = async (items) => {
    await post(baseUrl, `${sessionPath}/actions`, {
      actions: [{ type: "key", id: "keyboard", actions: items }],
    });
    await tick(80);
  };
  const typeText = async (text) => {
    const items = [];
    for (const char of text) {
      items.push(
        { type: "keyDown", value: char },
        { type: "keyUp", value: char },
        { type: "pause", duration: 20 },
      );
    }
    await actions(items);
  };
  const press = (value) =>
    actions([
      { type: "keyDown", value },
      { type: "keyUp", value },
      { type: "pause", duration: 20 },
    ]);
  const setMarkdown = async (markdown) => {
    await execute(
      "window.__kulangsu.editor.setMarkdown(arguments[0]);",
      [markdown],
    );
    await tick(60);
  };
  const setSelection = async (blockIndex, anchor, head = anchor) => {
    const ok = await execute(
      "const editor = window.__kulangsu.editor;" +
        "const block = editor.getDocument().blocks[arguments[0]];" +
        "return block ? editor.setSelection(block.id, arguments[1], arguments[2]) : false;",
      [blockIndex, anchor, head],
    );
    assert.equal(ok, true, "setSelection failed");
    await tick(60);
  };
  const state = () =>
    execute(`const editor = window.__kulangsu.editor;
      const doc = editor.getDocument();
      const blocks = Array.from(document.querySelectorAll(".ne-block"));
      return {
        markdown: editor.getMarkdown(),
        selection: editor.getSelection(),
        blocks: doc.blocks.map((block) => ({
          id: block.id,
          type: block.type,
          source: block.source,
        })),
        dom: blocks.map((block) => block.textContent || ""),
        expanded: Array.from(document.querySelectorAll(".ne-expanded")).map(
          (item) => item.textContent || "",
        ),
        preview: document.querySelector(".ne-image-preview")
          ? document.querySelector(".ne-image-preview").getAttribute("src")
          : null,
      };`);
  const invariant = async (label) => {
    const current = await state();
    assert.equal(current.dom.length, current.blocks.length, `${label} count`);
    for (let index = 0; index < current.blocks.length; index += 1) {
      assert.equal(
        current.dom[index],
        current.blocks[index].source,
        `${label}: block ${index}`,
      );
    }
    return current;
  };

  const scenarios = [
    ["load and invariant", async () => {
      const markdown = [
        "# Heading **bold**",
        "",
        "- item",
        "- [x] done",
        "> quote",
        "```js",
        "const x = 1;",
        "```",
        "[link](https://e.test) and ![alt](img.png)",
        "![]()",
      ].join("\n");
      await setMarkdown(markdown);
      const current = await invariant("complex");
      assert.equal(current.markdown, markdown);
    }],
    ["selection expands token", async () => {
      await setMarkdown("Hello **world** today");
      await setSelection(0, 8);
      let current = await state();
      assert.equal(current.selection.anchor, 8);
      assert.deepEqual(current.expanded, ["**world**"]);
      await setSelection(0, 0);
      current = await state();
      assert.equal(current.selection.anchor, 0);
      assert.equal(current.expanded.length, 0);
    }],
    ["typing, enter, backspace, undo", async () => {
      await setMarkdown("");
      await execute("window.__kulangsu.editor.focus();");
      await tick(60);
      await typeText("hi");
      let current = await invariant("typed");
      assert.equal(current.markdown, "hi");
      await press(keys.enter);
      current = await invariant("enter");
      assert.equal(current.markdown, "hi\n\n");
      await typeText("x");
      current = await invariant("typed x");
      assert.equal(current.markdown, "hi\n\nx");
      await actions([
        { type: "keyDown", value: keys.control },
        { type: "keyDown", value: "z" },
        { type: "keyUp", value: "z" },
        { type: "keyUp", value: keys.control },
      ]);
      current = await invariant("undo");
      assert.equal(current.markdown, "hi\n\n");
      await setSelection(0, 2);
      await press(keys.backspace);
      current = await invariant("backspace");
      assert.equal(current.markdown, "h\n\n");
    }],
    ["auto-pair", async () => {
      await setMarkdown("");
      await execute("window.__kulangsu.editor.focus();");
      await typeText("(");
      let current = await invariant("pair");
      assert.equal(current.markdown, "()");
      assert.equal(current.selection.anchor, 1);
      await typeText("a");
      current = await invariant("inside");
      assert.equal(current.markdown, "(a)");
      await typeText(")");
      current = await invariant("skip");
      assert.equal(current.markdown, "(a)");
      assert.equal(current.selection.anchor, 3);
    }],
    ["empty image buttons and inline edit", async () => {
      await setMarkdown("![]()");
      let current = await invariant("empty image");
      assert.equal(current.expanded.length, 0);
      await click(".ne-image-input");
      current = await state();
      assert.equal(current.selection.anchor, 4);
      assert.deepEqual(current.expanded, ["![]()"]);
      await typeText("img.png");
      current = await invariant("typed path");
      assert.equal(current.markdown, "![](img.png)");
      await setSelection(0, 12);
      current = await state();
      assert.equal(current.expanded.length, 0);
      assert.equal(current.preview, "img.png");
    }],
    ["picker selects alt and ! converts link", async () => {
      await setMarkdown("![]()");
      await execute("window.__kulangsuPickImage = function () { return Promise.resolve({ src: 'pics/cat.png' }); };");
      await click(".ne-image-pick");
      await tick(180);
      let current = await state();
      assert.equal(current.markdown, "![cat](pics/cat.png)");
      assert.equal(current.selection.anchor, 2);
      assert.equal(current.selection.head, 5);

      await setMarkdown("[label](https://e.test) tail");
      await click("a.ne-anchor");
      current = await state();
      assert.equal(current.expanded.length, 1);
      assert.equal(current.expanded[0], "[label](https://e.test)");
      assert.ok(
        current.selection.anchor >= 1 && current.selection.anchor <= 7,
        "click caret lands in link label source",
      );
      await setSelection(0, 0);
      await typeText("!");
      current = await invariant("bang");
      assert.equal(current.markdown, "![label](https://e.test) tail");
      await setSelection(0, 29);
      current = await state();
      assert.equal(current.preview, "https://e.test");
    }],
    ["heading, list and quote splits", async () => {
      await setMarkdown("# heading");
      await setSelection(0, 2);
      await press(keys.enter);
      let current = await invariant("heading enter");
      assert.equal(current.markdown, "# \nheading");
      await setMarkdown("- item");
      await setSelection(0, 6);
      await press(keys.enter);
      current = await invariant("list enter");
      assert.equal(current.markdown, "- item\n- ");
      await press(keys.enter);
      current = await invariant("list exit");
      assert.equal(current.markdown, "- item\n");
      await setMarkdown("> quote");
      await setSelection(0, 4);
      await press(keys.enter);
      current = await invariant("quote enter");
      assert.equal(current.markdown, "> qu\n> ote");
    }],
    ["delete, tab and cross-block selection", async () => {
      await setMarkdown("a **b** c");
      await setSelection(0, 2);
      await press(keys.delete);
      let current = await invariant("delete token start");
      assert.equal(current.markdown, "a **** c");

      await setMarkdown("```js\nlet x;\n```");
      await setSelection(0, 6);
      await press(keys.tab);
      current = await invariant("code tab");
      assert.equal(current.markdown, "```js\n\tlet x;\n```");

      await setMarkdown("hello world");
      await execute(`const blocks = document.querySelectorAll(".ne-block");
        const range = document.createRange();
        range.setStart(blocks[0].firstChild, 2);
        range.setEnd(blocks[0].firstChild, 8);
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);`);
      await tick(60);
      await press(keys.backspace);
      current = await invariant("single selection delete");
      assert.equal(current.markdown, "herld");

      await setMarkdown("hello world\n\nsecond line");
      const crossed = await execute(`const blocks = Array.from(document.querySelectorAll(".ne-block"));
        function point(block, sourceOffset) {
          const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
          let cursor = 0;
          let node = walker.nextNode();
          while (node) {
            const parent = node.parentElement;
            const meta = parent ? parent.closest(".ne-meta") : null;
            const hidden = meta && getComputedStyle(meta).display === "none";
            const length = node.data.length;
            if (!hidden && sourceOffset >= cursor && sourceOffset <= cursor + length) {
              return { node, offset: sourceOffset - cursor };
            }
            cursor += length;
            node = walker.nextNode();
          }
          return { node: block, offset: 0 };
        }
        const a = point(blocks[0], 2);
        const b = point(blocks[2], 6);
        const range = document.createRange();
        range.setStart(a.node, a.offset);
        range.setEnd(b.node, b.offset);
        const selection = document.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        return true;`);
      assert.equal(crossed, true);
      await tick(60);
      await press(keys.backspace);
      current = await invariant("cross selection delete");
      assert.equal(current.markdown, "he line");
    }],
    ["gfm table, autolink and strikethrough", async () => {
      await setMarkdown(
        "| a | b |\n| :--- | ---: |\n| 1 | **2** |\n\nVisit www.example.com and ~~old~~.",
      );
      const current = await invariant("gfm webkit");
      assert.equal(current.blocks[0].type, "table");
      const rendered = await execute(`const grid = document.querySelector(".ne-table-grid");
        return {
          headers: Array.from(grid.querySelectorAll("th")).map((item) => item.style.textAlign),
          href: document.querySelector(".ne-autolink .ne-anchor")?.getAttribute("href") || "",
          strikes: document.querySelectorAll(".ne-token.ne-strike").length,
        };`);
      assert.deepEqual(rendered.headers, ["left", "right"]);
      assert.equal(rendered.href, "http://www.example.com");
      assert.equal(rendered.strikes, 1);
    }],
    ["latex and mermaid render in shadow hosts", async () => {
      await setMarkdown("Inline $E = mc^2$ math");
      const inline = await executeAsync(`const done = arguments[arguments.length - 1];
        const started = Date.now();
        const timer = setInterval(() => {
          const host = document.querySelector(".ne-inlineMath .ne-math-host");
          const ok = Boolean(host && host.shadowRoot && host.shadowRoot.querySelector("svg"));
          if (ok || Date.now() - started > 6000) {
            clearInterval(timer);
            done(ok);
          }
        }, 50);`);
      assert.equal(inline, true, "inline math shadow svg");

      await setMarkdown("```mermaid\ngraph TD\nA --> B\n```");
      await execute("if (document.activeElement) document.activeElement.blur(); return true;");
      const diagram = await executeAsync(`const done = arguments[arguments.length - 1];
        const started = Date.now();
        const timer = setInterval(() => {
          const host = document.querySelector(".ne-mermaid-host");
          const ok = Boolean(host && host.shadowRoot && host.shadowRoot.querySelector("svg"));
          if (ok || Date.now() - started > 15000) {
            clearInterval(timer);
            done(ok);
          }
        }, 100);`);
      assert.equal(diagram, true, "mermaid shadow svg");
      const current = await invariant("mermaid webkit invariant");
      assert.equal(current.blocks[0].type, "code");
    }],
    ...createExtraScenarios({ execute, executeAsync, setMarkdown, setSelection, invariant, tick, press, typeText }),
  ];

  try {
    await post(baseUrl, `${sessionPath}/url`, { url: `${url}/demo/index.html` });
    let ready = false;
    const deadline = Date.now() + 12000;
    while (Date.now() < deadline) {
      const probed = await execute(
        "return Boolean(window.__kulangsu && window.__kulangsu.editor);",
      ).catch(() => false);
      if (probed) {
        ready = true;
        break;
      }
      await sleep(100);
    }
    assert.equal(ready, true, "demo did not become ready in WebKit");
    for (const [name, run] of scenarios) {
      try {
        await run();
        console.log(`PASS ${name}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL ${name}`);
        console.log(`  ${error?.stack ?? error}`);
      }
    }
    console.log(`webkit e2e: ${scenarios.length - failed}/${scenarios.length} passed`);
  } finally {
    await request(baseUrl, `${sessionPath}`, { method: "DELETE" }).catch(
      () => undefined,
    );
    child.kill("SIGKILL");
    server.close();
  }
  if (failed > 0) process.exitCode = 1;
}

await main();
