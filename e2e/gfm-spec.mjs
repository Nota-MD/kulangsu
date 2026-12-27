import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  startServer,
  freePort,
  launchChrome,
  connectCdp,
  sleep,
} from "./harness.mjs";

const fixturePath = fileURLToPath(
  new URL("../tests/fixtures/cmark-gfm-spec-0.29.0.gfm.14.txt", import.meta.url),
);
const fence = "`".repeat(32);

function parseSpec(text) {
  const tests = [];
  let state = 0;
  let example = 0;
  let section = "";
  let extensions = [];
  let markdown = [];
  let html = [];
  let startLine = 0;
  const lines = text.split("\n");
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    if (trimmed.startsWith(`${fence} example`)) {
      state = 1;
      extensions = trimmed
        .slice(fence.length + " example".length)
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      markdown = [];
      html = [];
      startLine = index;
    } else if (trimmed === fence) {
      state = 0;
      example += 1;
      if (!extensions.includes("disabled")) {
        tests.push({
          example,
          section,
          extensions,
          startLine,
          endLine: index + 1,
          markdown: markdown.join("").replaceAll("\u2192", "\t"),
          html: html.join("").replaceAll("\u2192", "\t"),
        });
      }
      markdown = [];
      html = [];
      extensions = [];
    } else if (trimmed === ".") {
      state = 2;
    } else if (state === 1) {
      markdown.push(`${line}\n`);
    } else if (state === 2) {
      html.push(`${line}\n`);
    } else if (/^#+ /.test(line)) {
      section = line.replace(/^#+ /, "").trim();
    }
  }
  return { tests, total: example };
}

function browserSetup() {
  const VOID = new Set([
    "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
    "meta", "param", "source", "track", "wbr",
  ]);
  const BLOCK = new Set([
    "address", "article", "aside", "blockquote", "body", "center", "dd",
    "details", "dialog", "dir", "div", "dl", "dt", "fieldset", "figcaption",
    "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hgroup", "hr", "html", "legend", "li", "main", "menu", "nav", "ol", "p",
    "pre", "section", "summary", "table", "tbody", "td", "tfoot", "th",
    "thead", "tr", "ul",
  ]);
  const DROP_ACTUAL = [
    "md-rawblock-tooltip", "ne-meta", "ne-image-actions", "code-tooltip",
    "ne-table-toolbar", "ne-table-delimiter", "ne-table-resize-popover",
    "ne-table-menu", "ne-blank", "ne-list-blank", "ne-rowheaders-directive",
    "ne-math-preview", "ne-math-suggest", "ne-emoji-suggest",
  ];
  const PICKED_ATTRS = [
    "href", "title", "src", "alt", "start", "align", "colspan", "rowspan",
    "type", "checked", "disabled", "name", "value",
  ];

  const escapeText = (value) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escapeAttr = (value) =>
    value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

  function pickAttrs(element, names) {
    const attrs = {};
    for (const name of names) {
      if (element.hasAttribute(name)) attrs[name] = element.getAttribute(name);
    }
    return attrs;
  }

  function stripCodeNewline(nodes) {
    for (const node of nodes) {
      if (!node || typeof node !== "object") continue;
      stripCodeNewline(node.children);
      if (
        node.tag === "pre" &&
        node.children.length === 1 &&
        node.children[0] &&
        typeof node.children[0] === "object" &&
        node.children[0].tag === "code"
      ) {
        const code = node.children[0];
        if (code.children.length === 1 && typeof code.children[0] === "string") {
          code.children[0] = code.children[0].replace(/\n$/, "");
        }
      }
    }
  }

  function normalize(html, actual) {
    const template = document.createElement("template");
    template.innerHTML = html;
    let nodes = normalizeChildren(
      template.content,
      { actual, raw: false, pre: false },
      true,
      "root",
    );
    if (actual) {
      const maybeWrite = [];
      for (const node of nodes) {
        if (node && typeof node === "object" && node.tag === "div" && node.attrs.id === "write") {
          maybeWrite.push(...node.children);
        } else {
          maybeWrite.push(node);
        }
      }
      nodes = maybeWrite;
    }
    stripCodeNewline(nodes);
    return nodes.map(serialize).join("");
  }

  function tidyChildren(children, tag) {
    const out = [];
    for (let index = 0; index < children.length; index += 1) {
      let item = children[index];
      if (typeof item === "string") {
        if (BLOCK.has(tag) && !/^(p|h[1-6])$/.test(tag) && /^ +$/.test(item)) {
          continue;
        }
        const prev = out[out.length - 1];
        const next = children[index + 1];
        if (typeof prev === "object" && prev.tag === "br") item = item.replace(/^ +/, "");
        if (typeof next === "object" && next.tag === "br") item = item.replace(/ +$/, "");
        const nextBlock = next && typeof next === "object" && BLOCK.has(next.tag) && !VOID.has(next.tag);
        const prevBlock = prev && typeof prev === "object" && BLOCK.has(prev.tag) && !VOID.has(prev.tag);
        if (nextBlock) item = item.replace(/ +$/, "");
        if (prevBlock) item = item.replace(/^ +/, "");
        if (/^ +$/.test(item) && BLOCK.has(tag) && !/^(p|h[1-6])$/.test(tag)) {
          continue;
        }
        if (item) out.push(item);
        continue;
      }
      out.push(item);
    }
    return out;
  }

  function extractCodeText(pre) {
    const cm = pre.querySelector(".CodeMirror");
    let text;
    if (cm) {
      const lines = Array.from(cm.querySelectorAll(".CodeMirror-line")).map((line) => {
        const span = line.querySelector(':scope > span[role="presentation"]');
        return span ? (span.textContent ?? "") : (line.textContent ?? "");
      });
      text = lines.join("\n");
    } else {
      text = pre.textContent ?? "";
    }
    return text.replace(/\r\n/g, "\n").replace(/\n$/, "");
  }

  function codeLanguage(pre) {
    const raw = pre.getAttribute("data-lang") || pre.getAttribute("lang") || "";
    const info = (pre.getAttribute("data-info") || raw).trim();
    if (!info) return "";
    if (info.startsWith("{")) return "";
    return info.split(/\s+/, 1)[0].replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  }

  function normalizeChildren(parent, opts, rootLevel = false, parentTag = "root") {
    const out = [];
    for (const child of Array.from(parent.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        let text = child.nodeValue ?? "";
        if (opts.pre) {
          if (text) out.push(text);
          continue;
        }
        text = text.replace(/[ \t\r\n]+/g, " ");
        if (!text) continue;
        if (
          /^ +$/.test(text) &&
          (rootLevel || /^(ul|ol|li|blockquote|div|table|thead|tbody|tr|dl|dd|dt|figure|section|article)$/.test(parentTag))
        ) {
          continue;
        }
        out.push(text);
        continue;
      }
      if (child.nodeType === Node.COMMENT_NODE) {
        out.push(`<!--${child.nodeValue ?? ""}-->`);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child;
      const tag = el.tagName.toLowerCase();
      const cls = el.classList;
      if (opts.actual) {
        if (tag === "div" && el.id === "write") {
          out.push(...normalizeChildren(el, opts, false, tag));
          continue;
        }
        if (DROP_ACTUAL.some((name) => cls.contains(name))) continue;
        if (cls.contains("ne-html-host")) {
          out.push(...normalizeChildren(el, { ...opts, raw: true }, false, tag));
          continue;
        }
        if (cls.contains("ne-block") && cls.contains("ne-html")) {
          out.push(...normalizeChildren(el, { ...opts, raw: true }, false));
          continue;
        }
        if (cls.contains("ne-list-item")) {
          out.push(...normalizeChildren(el, opts, false));
          continue;
        }
        if (cls.contains("ne-content")) {
          out.push(...normalizeChildren(el, opts, false));
          continue;
        }
        if (tag === "figure" && cls.contains("md-table-fig")) {
          out.push(...normalizeChildren(el, opts, false, tag));
          continue;
        }
        if (tag === "pre" && cls.contains("ne-code")) {
          const text = extractCodeText(el);
          const lang = codeLanguage(el);
          const codeAttrs = lang ? { class: `language-${lang}` } : {};
          const code = { tag: "code", attrs: codeAttrs, children: text ? [text] : [] };
          out.push({ tag: "pre", attrs: {}, children: [code] });
          continue;
        }
        if (cls.contains("ne-token")) {
          if (tag === "span") {
            out.push(...normalizeChildren(el, opts, false));
            continue;
          }
          if (tag === "a") {
            out.push({
              tag: "a",
              attrs: pickAttrs(el, PICKED_ATTRS),
              children: normalizeChildren(el, opts, false),
            });
            continue;
          }
          out.push({
            tag,
            attrs: pickAttrs(el, PICKED_ATTRS),
            children: normalizeChildren(
              el,
              { ...opts, pre: tag === "code" || opts.pre },
              false,
              tag,
            ),
          });
          continue;
        }
        if (cls.contains("ne-html-source")) continue;
        if (cls.contains("ne-table-scroll") || cls.contains("ne-table-wrap")) {
          out.push(...normalizeChildren(el, opts, false));
          continue;
        }
        if (cls.contains("md-raw-inline")) {
          out.push(...normalizeChildren(el, opts, false));
          continue;
        }
        if (el.hasAttribute("data-block-id") && tag === "div" && cls.contains("ne-block")) {
          out.push(...normalizeChildren(el, opts, false));
          continue;
        }
      }
      if (tag === "style" && !opts.raw) continue;
      let attrs;
      if (opts.raw) {
        attrs = {};
        for (const attr of Array.from(el.attributes)) attrs[attr.name] = attr.value;
      } else if (opts.actual) {
        const marked = el.hasAttribute("data-block-id") ||
          el.hasAttribute("data-token-start") ||
          Array.from(el.classList).some(
            (name) => name.startsWith("ne-") || name.startsWith("md-"),
          );
        if (!marked) {
          attrs = {};
          for (const attr of Array.from(el.attributes)) attrs[attr.name] = attr.value;
        } else {
          attrs = pickAttrs(el, PICKED_ATTRS);
          const classes = Array.from(el.classList).filter(
            (name) => !name.startsWith("ne-") && !name.startsWith("md-"),
          );
          if (classes.length > 0) attrs.class = classes.join(" ");
        }
        if ((tag === "th" || tag === "td") && el.style.textAlign) {
          delete attrs.style;
          if (!attrs.align) attrs.align = el.style.textAlign;
        }
      } else {
        attrs = {};
        for (const attr of Array.from(el.attributes)) attrs[attr.name] = attr.value;
      }
      const isPre = tag === "pre" || tag === "code" || opts.pre;
      const rawInner = opts.raw || tag === "svg" || tag === "math";
      let children;
      if (VOID.has(tag)) {
        children = [];
      } else {
        children = normalizeChildren(
          el,
          { actual: opts.actual, raw: rawInner, pre: isPre },
          false,
          tag,
        );
      }
      children = tidyChildren(children, tag);
      if (opts.actual && tag === "tbody" && children.length === 0) continue;
      out.push({ tag, attrs, children });
    }
    return out;
  }

  function serialize(node) {
    if (typeof node === "string") {
      if (node.startsWith("<!--")) return node;
      return escapeText(node);
    }
    const attrs = Object.entries(node.attrs)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, value]) => ` ${key}="${escapeAttr(String(value))}"`)
      .join("");
    if (VOID.has(node.tag)) return `<${node.tag}${attrs}>`;
    return `<${node.tag}${attrs}>${node.children.map(serialize).join("")}</${node.tag}>`;
  }

  window.__gfmNormalize = normalize;
  window.__gfmRunCases = async (cases) => {
    const results = [];
    for (const item of cases) {
      try {
        const extensions = item.extensions ?? [];
        window.__kulangsu.editor.updateSettings({
          autolink: extensions.includes("autolink"),
          tagfilter: extensions.includes("tagfilter"),
        });
        const actual = await window.__kulangsu.exportHtml({
          markdown: item.markdown,
          fullDocument: false,
          includeStyles: false,
          preserveLineBreaks: false,
        });
        const expectedNorm = normalize(item.html, false);
        const actualNorm = normalize(actual, true);
        results.push({
          example: item.example,
          ok: expectedNorm === actualNorm,
          expectedNorm,
          actualNorm,
        });
      } catch (error) {
        results.push({ example: item.example, ok: false, error: String(error) });
      }
    }
    return results;
  };
}

async function main() {
  const specText = await readFile(fixturePath, "utf8");
  const { tests, total } = parseSpec(specText);
  assert.ok(tests.length > 600, `GFM spec fixture parsed too few examples: ${tests.length}`);
  const { server, url } = await startServer();
  const port = await freePort();
  const profile = await mkdtemp(join(tmpdir(), "kulangsu-gfm-"));
  const { child, socketUrl } = await launchChrome(port, profile);
  const cdp = await connectCdp(socketUrl);
  await cdp.send("Runtime.enable");
  await cdp.send("Page.enable");
  await cdp.send("Page.navigate", { url: `${url}/demo/index.html` });
  let ready = false;
  const readyDeadline = Date.now() + 15000;
  while (Date.now() < readyDeadline) {
    const probed = await cdp
      .send("Runtime.evaluate", {
        expression: "Boolean(window.__kulangsu && window.__kulangsu.editor)",
        returnByValue: true,
      })
      .then((result) => result.result.value)
      .catch(() => false);
    if (probed) {
      ready = true;
      break;
    }
    await sleep(80);
  }
  assert.equal(ready, true, "demo did not become ready");
  await cdp.send("Runtime.evaluate", {
    expression: `(() => {
      window.__kulangsu.editor.updateSettings({
        strictMode: true,
        autolink: true,
        inlineMath: false,
        subscript: false,
        superscript: false,
        highlight: false,
        githubAlerts: false,
        diagrams: false,
        latexDelimiters: false,
        codeBlockMath: false,
        legacyInlineMath: false,
        smartQuotes: false,
        smartDashes: false,
        smartPunctuationMode: "off",
      });
      return true;
    })()`,
    returnByValue: true,
  });
  await cdp.send("Runtime.evaluate", {
    expression: `(${browserSetup.toString()})()`,
    returnByValue: true,
  });
  const runCases = async (cases) => {
    const result = await cdp.send("Runtime.evaluate", {
      expression: `window.__gfmRunCases(${JSON.stringify(cases)})`,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text ??
          "browser evaluation failed",
      );
    }
    return result.result.value;
  };

  const results = [];
  const chunkSize = 25;
  for (let start = 0; start < tests.length; start += chunkSize) {
    const chunk = tests.slice(start, start + chunkSize).map(
      ({ example, section, extensions, markdown, html }) => ({
        example, section, extensions, markdown, html,
      }),
    );
    const batch = await runCases(chunk);
    const byExample = new Map(chunk.map((item) => [item.example, item]));
    for (const item of batch) {
      results.push({ ...byExample.get(item.example), ...item });
    }
  }
  const passed = results.filter((item) => item.ok);
  const failed = results.filter((item) => !item.ok);
  const sections = new Map();
  for (const item of results) {
    const bucket = sections.get(item.section) ?? { total: 0, pass: 0 };
    bucket.total += 1;
    if (item.ok) bucket.pass += 1;
    sections.set(item.section, bucket);
  }
  console.log(
    `cmark-gfm GFM 0.29 spec: ${passed.length}/${results.length} passed ` +
      `(${total} examples, ${total - results.length} disabled)`,
  );
  for (const [name, bucket] of sections) {
    if (bucket.pass === bucket.total) continue;
    console.log(`  ${name}: ${bucket.pass}/${bucket.total}`);
  }
  const reportPath = process.env.GFM_REPORT ??
    join(tmpdir(), "kulangsu-gfm-spec-results.json");
  await writeFile(
    reportPath,
    JSON.stringify(
      {
        total: results.length,
        passed: passed.length,
        sections: Object.fromEntries(sections),
        failures: failed,
      },
      null,
      1,
    ),
  );
  if (failed.length > 0) {
    console.log(`Failures (${failed.length}), first 30:`);
    for (const item of failed.slice(0, 30)) {
      console.log(`#${item.example} [${item.section}]`, JSON.stringify(item.markdown).slice(0, 140));
      if (item.error) {
        console.log(`  ERR: ${item.error}`);
      } else {
        console.log(`  EXP: ${JSON.stringify(item.expectedNorm).slice(0, 320)}`);
        console.log(`  ACT: ${JSON.stringify(item.actualNorm).slice(0, 320)}`);
      }
    }
    console.log(`report: ${reportPath}`);
  }
  cdp.socket.close();
  child.kill("SIGKILL");
  await new Promise((done) => {
    if (child.exitCode !== null) done();
    else child.once("exit", done);
  });
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }).catch(
    () => undefined,
  );
  if (failed.length > 0) process.exitCode = 1;
}

await main();
