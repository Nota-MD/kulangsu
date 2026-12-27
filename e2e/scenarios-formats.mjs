import assert from "node:assert/strict";
import { pointerClick, tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function waitForShadow(page, hostSelector, childSelector, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await page.evaluate(`(() => {
      const host = document.querySelector(${JSON.stringify(hostSelector)});
      return Boolean(host && host.shadowRoot && host.shadowRoot.querySelector(${JSON.stringify(childSelector)}));
    })()`);
    if (found) return true;
    await tick(80);
  }
  return false;
}

scenario("github alerts put kind classes on blockquote and body", async (page) => {
  const markdown = "> [!NOTE]\n> body text";
  await page.setMarkdown(markdown);
  await page.setSelection(1, 0);
  await page.invariant("alert structure");
  const alert = await page.evaluate(`(() => {
    const quote = document.querySelector("blockquote");
    const text = document.querySelector(".md-alert-text-container");
    const title = document.querySelector(".md-alert-text");
    return {
      quoteClasses: quote?.className ?? "",
      quoteAlert: quote?.getAttribute("data-github-alert") ?? "",
      border: quote ? getComputedStyle(quote).borderLeftColor : "",
      dataText: text?.getAttribute("data-text") ?? "",
      titleLabel: title?.getAttribute("data-alert-label") ?? "",
      body: Boolean(document.querySelector(".md-alert-body")),
    };
  })()`);
  assert.equal(alert.quoteClasses.includes("md-alert"), true);
  assert.equal(alert.quoteClasses.includes("md-alert-note"), true);
  assert.equal(alert.quoteAlert, "note");
  assert.equal(alert.border, "rgb(9, 105, 218)");
  assert.equal(alert.dataText, "note");
  assert.equal(alert.titleLabel, "NOTE");
  assert.equal(alert.body, true);
});

scenario("emoji, sub, sup, highlight, footnotes and reference links render", async (page) => {
  const markdown = [
    ":smile: H~2~O x^2^ ==mark== note[^1] [ref][id] ![alt][img]",
    "",
    "[id]: https://example.com \"Title\"",
    "[img]: https://example.com/a.png",
    "[^1]: Foot body",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.invariant("typora inline formats");
  const rendered = await page.evaluate(`(() => {
    const emoji = document.querySelector(".ne-emoji-glyph");
    const footnote = document.querySelector("sup.md-footnote");
    const definition = document.querySelector("dl.md-footnote-definition");
    const anchor = document.querySelector("a.ne-anchor");
    const image = document.querySelector("img.ne-image-preview");
    return {
      emojiValue: emoji?.getAttribute("data-emoji") ?? "",
      emojiCode: emoji ? emoji.getAttribute("data-emoji").codePointAt(0) : 0,
      sub: document.querySelector("sub .ne-content")?.textContent ?? "",
      sup: document.querySelector("sup .ne-content")?.textContent ?? "",
      mark: document.querySelector("mark .ne-content")?.textContent ?? "",
      footnoteLabel: footnote?.getAttribute("data-label") ?? "",
      definitionLabel: definition?.getAttribute("data-label") ?? "",
      href: anchor?.getAttribute("href") ?? "",
      imageSrc: image?.getAttribute("src") ?? "",
      imageAlt: image?.getAttribute("alt") ?? "",
    };
  })()`);
  assert.equal(rendered.emojiCode, 0x1f604);
  assert.equal(rendered.sub, "2");
  assert.equal(rendered.sup, "2");
  assert.equal(rendered.mark, "mark");
  assert.equal(rendered.footnoteLabel, "1");
  assert.equal(rendered.definitionLabel, "1");
  assert.equal(rendered.href, "https://example.com");
  assert.equal(rendered.imageSrc, "https://example.com/a.png");
  assert.equal(rendered.imageAlt, "alt");
});

scenario("topic table of contents tracks heading slugs and updates", async (page) => {
  const markdown = "# Alpha\n\n## Beta One\n\n[toc]";
  await page.setMarkdown(markdown);
  await page.invariant("toc document");
  const tocFound = await waitForShadow(page, ".ne-toc-host", ".md-toc-inner");
  assert.equal(tocFound, true, "toc shadow content missing");
  const toc = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-toc-host");
    return {
      ids: Array.from(document.querySelectorAll(".ne-block.ne-heading")).map((item) => item.id),
      links: Array.from(host.shadowRoot.querySelectorAll(".md-toc-inner")).map((item) => ({
        href: item.getAttribute("href"),
        text: item.textContent,
      })),
    };
  })()`);
  assert.deepEqual(toc.ids, ["alpha", "beta-one"]);
  assert.deepEqual(toc.links, [
    { href: "#alpha", text: "Alpha" },
    { href: "#beta-one", text: "Beta One" },
  ]);

  await page.setSelection(0, 2);
  await page.typeChar("Z");
  await tick(60);
  const updated = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-toc-host");
    return {
      ids: Array.from(document.querySelectorAll(".ne-block.ne-heading")).map((item) => item.id),
      hrefs: Array.from(host.shadowRoot.querySelectorAll(".md-toc-inner")).map((item) => item.getAttribute("href")),
    };
  })()`);
  assert.equal(updated.ids[0], "zalpha");
  assert.equal(updated.hrefs[0], "#zalpha");

  await page.evaluate(`(() => {
    const host = document.querySelector(".ne-toc-host");
    const link = host.shadowRoot.querySelectorAll(".md-toc-inner")[1];
    link.dispatchEvent(new MouseEvent("click", {
      bubbles: true,
      composed: true,
      cancelable: true,
    }));
  })()`);
  await tick(60);
  const jumped = await page.state();
  assert.equal(jumped.blocks[2].type, "heading");
  assert.equal(jumped.selection.blockId, jumped.blocks[2].id);
  assert.equal(jumped.selection.anchor, 0);
});

scenario("table keyboard commands add rows, create tables and delete rows", async (page) => {
  const markdown = "| a | b |\n| - | - |\n| 1 | 2 |";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("2"));
  await page.pressKey("Enter", "Enter", 13, 2);
  let current = await page.invariant("table insert row");
  assert.equal(current.markdown, `${markdown}\n|  |  |`);
  assert.equal(current.blocks[0].type, "table");
  assert.equal(current.selection.blockId, current.blocks[0].id);
  assert.ok(current.selection.anchor > markdown.length);
  await page.pressKey("Backspace", "Backspace", 8, 10);
  current = await page.invariant("table delete row");
  assert.equal(current.markdown, markdown);
  assert.equal(current.blocks[0].type, "table");
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("table undo delete");
  assert.equal(current.markdown, `${markdown}\n|  |  |`);
  await page.pressKey("z", "KeyZ", 90, 2);
  current = await page.invariant("table undo insert");
  assert.equal(current.markdown, markdown);

  await page.setMarkdown("| a | b |");
  await page.setSelection(0, 9);
  await page.pressKey("Enter", "Enter", 13);
  current = await page.invariant("table created on enter");
  assert.equal(current.blocks[0].type, "table");
  assert.equal(
    current.markdown,
    "| a | b |\n| --- | --- |\n|  |  |",
  );
  assert.equal(current.selection.blockId, current.blocks[0].id);
});

scenario("raw html renders sanitized inside shadow with document css", async (page) => {
  await page.evaluate(`window.__kulangsu.theme.clear()`);
  const markdown = [
    "<div class=\"note\" data-probe=\"yes\">",
    "  <span style=\"color: rgb(1, 2, 3)\">Hello</span>",
    "  <script>window.__kulangsuXss = 1;</script>",
    "</div>",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.evaluate(`(() => {
    const root = document.querySelector(".ne-editor");
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (root) root.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return true;
  })()`);
  await tick(80);
  await page.invariant("raw html block");
  const html = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-html-block .ne-html-host");
    const shadow = host?.shadowRoot;
    return {
      hasHost: Boolean(host),
      shadowWrite: Boolean(shadow?.querySelector("#write.ne-shadow-html")),
      span: shadow?.querySelector("span")?.textContent ?? "",
      spanColor: shadow?.querySelector("span") ? getComputedStyle(shadow.querySelector("span")).color : "",
      classed: Boolean(shadow?.querySelector(".note")),
      dataProbe: Boolean(shadow?.querySelector("[data-probe]")),
      script: Boolean(shadow?.querySelector("script")),
      xss: Boolean(window.__kulangsuXss),
    };
  })()`);
  assert.equal(html.hasHost, true);
  assert.equal(html.shadowWrite, true);
  assert.equal(html.span, "Hello");
  assert.equal(html.spanColor, "rgb(1, 2, 3)");
  assert.equal(html.classed, false);
  assert.equal(html.dataProbe, false);
  assert.equal(html.script, false);
  assert.equal(html.xss, false);
});


scenario("invisible html shows raw source and embedded frames are sandboxed", async (page) => {
  const markdown = [
    "<style>",
    ".hidden { color: red; }",
    "</style>",
    "",
    "<iframe src=\"about:blank\"></iframe>",
    "",
    "<video src=\"clip.mp4\" controls></video>",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.evaluate(`(() => {
    const root = document.querySelector(".ne-editor");
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    if (root) root.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    return true;
  })()`);
  await tick(80);
  await page.invariant("invisible html");
  const result = await page.evaluate(`(() => {
    const hosts = Array.from(document.querySelectorAll(".ne-html-host"));
    return hosts.map((host) => {
      const shadow = host?.shadowRoot;
      return {
        raw: shadow?.querySelector(".ne-raw-html-source")?.textContent ?? "",
        sandbox: shadow?.querySelector("iframe")?.getAttribute("sandbox") ?? "",
        videoSrc: shadow?.querySelector("video")?.getAttribute("src") ?? "",
      };
    });
  })()`);
  assert.equal(result.length, 3);
  assert.ok(result[0].raw.includes("<style>"));
  assert.ok(result[0].raw.includes(".hidden"));
  assert.ok(result[1].sandbox.includes("allow-scripts"));
  assert.ok(result[1].sandbox.includes("allow-same-origin"));
  assert.equal(result[2].videoSrc, "clip.mp4");
});

scenario("typora theme css applies natively via variables and selectors", async (page) => {
  const css = [
    ":root {",
    "  --bg-color: rgb(16, 20, 24);",
    "  --text-color: rgb(230, 237, 243);",
    "  --primary-color: rgb(88, 166, 255);",
    "  --select-text-bg-color: rgb(38, 79, 120);",
    "  --monospace: \"Courier New\", monospace;",
    "}",
    "html, body { background: var(--bg-color); color: var(--text-color); }",
    "#write { max-width: 700px; padding: 20px 30px; font-family: Georgia, serif; }",
    "h1 { color: rgb(255, 0, 128); border-bottom: 2px solid rgb(0, 128, 255); }",
    "blockquote { border-left: 5px solid rgb(0, 200, 0); color: rgb(180, 180, 180); }",
    ".md-alert.md-alert-note { border-left-color: rgb(1, 2, 3); }",
    ".md-fences { background-color: rgb(10, 20, 30); font-family: \"Courier New\", monospace; padding: 8px 4px 6px; }",
    ".CodeMirror-lines { padding-left: 4px; }",
    "a { color: var(--primary-color); }",
    ".cm-keyword { color: rgb(200, 100, 50); }",
    "#write.ne-shadow-html span { color: rgb(9, 9, 9); }",
  ].join("\n");
  await page.evaluate(
    `window.__kulangsu.theme.applyCss(${JSON.stringify(css)})`,
  );
  const markdown = [
    "# Theme Title",
    "",
    "> plain quote",
    "",
    "> [!NOTE]",
    "> alert body",
    "",
    "```js",
    "const x = 1;",
    "```",
    "",
    "[link](https://example.com) and <span>inline</span>",
    "",
    "<div><span>shadow</span></div>",
  ].join("\n");
  await page.setMarkdown(markdown);
  await page.invariant("themed document");
  const styles = await page.evaluate(`(() => {
    const html = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    const write = getComputedStyle(document.querySelector("#write"));
    const heading = getComputedStyle(document.querySelector("#write h1"));
    const quotes = document.querySelectorAll("blockquote");
    const plain = getComputedStyle(quotes[0]);
    const alert = getComputedStyle(quotes[1]);
    const fence = getComputedStyle(document.querySelector(".md-fences"));
    const cmLines = getComputedStyle(document.querySelector(".CodeMirror-lines"));
    const cmLine = getComputedStyle(document.querySelector(".CodeMirror-line"));
    const keyword = getComputedStyle(document.querySelector(".cm-keyword"));
    const anchor = getComputedStyle(document.querySelector("a.ne-anchor"));
    const host = document.querySelector(".ne-html-block .ne-html-host");
    const inlineTarget = host?.shadowRoot?.querySelector("span");
    const lightHtml = document.querySelector(".ne-token.ne-html.md-html-inline mark, .ne-token.ne-html.md-html-inline span:not(.ne-meta)");
    const style = document.getElementById("kulangsu-theme-style");
    return {
      styleExact: style?.textContent === ${JSON.stringify(css)},
      htmlBg: html.backgroundColor,
      bodyColor: body.color,
      maxWidth: write.maxWidth,
      writeFont: write.fontFamily,
      headingColor: heading.color,
      headingBorder: heading.borderBottomColor,
      plainBorder: plain.borderLeftColor,
      alertBorder: alert.borderLeftColor,
      fenceBg: fence.backgroundColor,
      fenceFont: fence.fontFamily,
      fencePaddingLeft: fence.paddingLeft,
      cmLinesPaddingLeft: cmLines.paddingLeft,
      cmLinePaddingLeft: cmLine.paddingLeft,
      keywordColor: keyword.color,
      anchorColor: anchor.color,
      shadowColor: inlineTarget ? getComputedStyle(inlineTarget).color : "",
      lightHtml: Boolean(lightHtml),
    };
  })()`);
  assert.equal(styles.styleExact, true, "theme css must pass through unchanged");
  assert.equal(styles.htmlBg, "rgb(16, 20, 24)");
  assert.equal(styles.bodyColor, "rgb(230, 237, 243)");
  assert.equal(styles.maxWidth, "700px");
  assert.equal(styles.writeFont.includes("Georgia"), true);
  assert.equal(styles.headingColor, "rgb(255, 0, 128)");
  assert.equal(styles.headingBorder, "rgb(0, 128, 255)");
  assert.equal(styles.plainBorder, "rgb(0, 200, 0)");
  assert.equal(styles.alertBorder, "rgb(1, 2, 3)");
  assert.equal(styles.fenceBg, "rgb(10, 20, 30)");
  assert.equal(styles.fenceFont.includes("Courier New"), true);
  assert.equal(styles.fencePaddingLeft, "4px");
  assert.equal(styles.cmLinesPaddingLeft, "4px");
  assert.equal(styles.cmLinePaddingLeft, "4px");
  assert.equal(styles.keywordColor, "rgb(200, 100, 50)");
  assert.equal(styles.anchorColor, "rgb(88, 166, 255)");
  assert.equal(styles.shadowColor, "rgb(9, 9, 9)");
  assert.equal(styles.lightHtml, true);

  await page.evaluate(`window.__kulangsu.theme.clear()`);
  const cleared = await page.evaluate(`(() => ({
    styleGone: !document.getElementById("kulangsu-theme-style"),
    htmlBg: getComputedStyle(document.documentElement).backgroundColor,
    keywordColor: getComputedStyle(document.querySelector(".cm-keyword")).color,
  }))()`);
  assert.equal(cleared.styleGone, true);
  assert.equal(cleared.htmlBg, "rgb(255, 255, 255)");
  assert.notEqual(cleared.keywordColor, "rgb(200, 100, 50)");
});

scenario("theme stylesheet url loads directly as a link element", async (page) => {
  await page.evaluate(
    `window.__kulangsu.theme.applyUrl(new URL("typora-test.css", location.href).href)`,
  );
  const loaded = await page.evaluate(`(() => ({
    link: document.getElementById("kulangsu-theme-link")?.getAttribute("href") ?? "",
    styleGone: !document.getElementById("kulangsu-theme-style"),
    htmlBg: getComputedStyle(document.documentElement).backgroundColor,
    bodyColor: getComputedStyle(document.body).color,
  }))()`);
  assert.equal(loaded.styleGone, true);
  assert.equal(loaded.link.endsWith("/demo/typora-test.css"), true);
  assert.equal(loaded.htmlBg, "rgb(1, 2, 3)");
  assert.equal(loaded.bodyColor, "rgb(250, 250, 250)");
  await page.evaluate(`window.__kulangsu.theme.clear()`);
});

export { scenarios };
