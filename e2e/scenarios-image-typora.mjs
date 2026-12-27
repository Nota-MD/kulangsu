import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

const scenarios = [];
const scenario = (name, run) => scenarios.push({ name, run });

async function reset(page) {
  await page.evaluate(`(() => {
    window.__kulangsu.editor.updateSettings({
      codeLineWrap: true, codeIndentSize: 4, defaultCodeLanguage: "",
      autoCodeLanguage: "never", codeLanguagePicker: true, autoCorrect: false,
      autoPair: true, htmlTagAutocomplete: true,
      smartQuotes: false, smartDashes: false, smartPunctuationMode: "input",
      focusMode: false, focusScope: "paragraph", typewriterMode: false,
      spellcheck: false, preserveLineBreaks: true, preserveWhitespace: true,
      strictMode: true, mathNumbering: "none", mathLineBreaks: false,
      headingStyle: "atx", bulletMark: "-", orderedMark: ".",
      firstLineIndent: false, inlineMath: true, subscript: true,
      superscript: true, highlight: true, githubAlerts: true, diagrams: true,
      autolink: true, latexDelimiters: true, codeBlockMath: true,
    });
    delete window.__kulangsuImageAction;
    delete window.__kulangsuPlaceImage;
    delete window.__kulangsuResolveImage;
    window.__kulangsu.theme.clear();
    window.__kulangsu.theme.clearUser();
    return true;
  })()`);
  await tick(25);
}

scenario("typora image syntax renders markdown reference missing and html images", async (page) => {
  await reset(page);
  const markdown = [
    '![alt](img.png "Title") and ![r][id] and ![m][nope] and <img src="x.png" width="20" style="zoom:80%">',
    "",
    '[id]: other.png "Ref title"',
  ].join("\n");
  await page.setMarkdown(markdown);
  await tick(120);
  await page.invariant("image syntaxes");
  const result = await page.evaluate(`(() => {
    const items = Array.from(document.querySelectorAll(".md-image"));
    const htmlHost = document.querySelector(".ne-html-image .ne-html-host");
    const shadowImg = htmlHost?.shadowRoot?.querySelector("img");
    return {
      count: items.length,
      items: items.map((el) => ({
        cls: el.className,
        inline: el.getAttribute("md-inline"),
        syntax: el.getAttribute("data-syntax"),
        src: el.getAttribute("data-src") ?? el.querySelector("img")?.getAttribute("src") ?? "",
        alt: el.querySelector("img")?.getAttribute("alt") ?? "",
        title: el.querySelector("img")?.getAttribute("title") ?? "",
        ref: el.getAttribute("data-ref") ?? "",
        hint: el.getAttribute("data-hint") ?? "",
        text: el.textContent ?? "",
        classes: Array.from(el.querySelectorAll(".md-meta")).map((m) => m.className),
      })),
      shadowImg: shadowImg ? {
        src: shadowImg.getAttribute("src"),
        width: shadowImg.getAttribute("width"),
        style: shadowImg.getAttribute("style"),
        source: shadowImg.dataset.kulangsuSource ?? "",
        zoom: shadowImg.dataset.kulangsuImageZoom ?? "",
      } : null,
    };
  })()`);
  assert.equal(result.count, 4);
  assert.equal(result.items[0].inline, "image");
  assert.equal(result.items[0].src, "img.png");
  assert.equal(result.items[0].alt, "alt");
  assert.equal(result.items[0].title, "Title");
  assert.ok(result.items[0].text === '![alt](img.png "Title")');
  assert.ok(result.items[0].classes.some((name) => name.includes("md-image-before-src")));
  assert.ok(result.items[0].classes.some((name) => name.includes("md-image-src-span")));
  assert.ok(result.items[0].classes.some((name) => name.includes("md-image-after-src")));
  assert.equal(result.items[1].inline, "refimg");
  assert.equal(result.items[1].src, "other.png");
  assert.equal(result.items[1].title, "Ref title");
  assert.equal(result.items[1].ref, "id");
  assert.ok(result.items[2].cls.includes("md-no-ref"));
  assert.equal(result.items[2].text, "![m][nope]");
  assert.ok(result.items[2].hint.includes("[nope]: http://example.png"));
  assert.equal(result.items[3].syntax, "html");
  assert.equal(result.items[3].src, "x.png");
  assert.ok(result.shadowImg);
  assert.equal(result.shadowImg.src, "x.png");
  assert.equal(result.shadowImg.width, "20");
  assert.equal(result.shadowImg.style, "zoom:80%");
  assert.equal(result.shadowImg.source, "x.png");
  assert.equal(result.shadowImg.zoom, "80");
});

scenario("typora image click context menu zoom syntax and host actions work", async (page) => {
  await reset(page);
  await page.setMarkdown('![alt](old.png "T")');
  await tick(60);
  await page.evaluate(`document.querySelector(".md-image img").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))`);
  await tick(80);
  let state = await page.state();
  assert.ok(state.selection, "image click selects source range");
  const selected = await page.evaluate(`(() => {
    const sel = window.getSelection();
    return sel ? sel.toString() : "";
  })()`);
  assert.ok(selected.includes("alt") || selected.includes("old.png"));
  assert.equal(
    await page.evaluate(`Boolean(document.querySelector(".md-image.ne-expanded"))`),
    true,
  );

  await page.setMarkdown('![alt](old.png "T")');
  await tick(60);
  await page.evaluate(`(() => {
    const img = document.querySelector(".md-image img");
    const rect = img.getBoundingClientRect();
    img.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: rect.left + 2, clientY: rect.top + 2,
    }));
    return true;
  })()`);
  await tick(80);
  const menu = await page.evaluate(`(() => {
    const menu = document.querySelector(".ne-image-menu");
    return menu ? {
      items: Array.from(menu.querySelectorAll(".ne-image-menu-item")).map((b) => b.getAttribute("data-image-action")),
      text: menu.textContent ?? "",
    } : null;
  })()`);
  assert.ok(menu, "image context menu should open");
  assert.ok(menu.items.includes("zoom:80"));
  assert.ok(menu.items.includes("syntax:html"));
  assert.ok(menu.items.includes("delete"));
  await page.evaluate(`document.querySelector('.ne-image-menu-item[data-image-action="zoom:80"]').click()`);
  await tick(100);
  let current = await page.invariant("zoom by menu");
  assert.equal(current.markdown, '<img src="old.png" alt="alt" title="T" style="zoom:80%;" />');
  await page.setMarkdown('x <img src="a.png" alt="a" width="20" style="border:0; zoom:80%;">');
  await tick(60);
  await page.evaluate(`(() => {
    const image = document.querySelector(".ne-html-image");
    image.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true, cancelable: true, clientX: 10, clientY: 10,
    }));
    return true;
  })()`);
  await tick(60);
  await page.evaluate(`document.querySelector('.ne-image-menu-item[data-image-action="zoom:50"]').click()`);
  await tick(100);
  current = await page.invariant("html zoom preserve attrs");
  assert.equal(current.markdown, 'x <img src="a.png" alt="a" width="20" style="border:0;zoom:50%;">');

  await page.setMarkdown('[id]: old.png "T"\n\n![alt][id]');
  await tick(60);
  const uploaded = await page.evaluate(`(async () => {
    window.__kulangsuImageAction = async (action, image) => {
      if (action === "upload") return { src: "new-ref.png" };
      return null;
    };
    const doc = window.__kulangsu.editor.getDocument();
    const block = doc.blocks.find((item) => item.type === "paragraph");
    window.__kulangsu.editor.setSelection(block.id, 3, 3);
    return window.__kulangsu.editor.runImageAction("upload");
  })()`);
  assert.equal(uploaded, true);
  await tick(80);
  current = await page.invariant("reference upload updates definition");
  assert.equal(current.markdown.includes("[id]: new-ref.png"), true);
  assert.equal(current.markdown.includes("![alt][id]"), true);
});

scenario("typora image load state refresh and host resolver work", async (page) => {
  await reset(page);
  const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  await page.setMarkdown(`![ok](${pixel}) and ![bad](missing-image.png) and ![host](host.png)`);
  await tick(180);
  let current = await page.invariant("load states");
  const states = await page.evaluate(`Array.from(document.querySelectorAll(".md-image")).map((el) => ({
    state: el.getAttribute("data-image-state"),
    cls: el.className,
    src: el.querySelector("img")?.getAttribute("src") ?? "",
  }))`);
  assert.equal(states[0].cls.includes("md-img-loaded"), true);
  assert.equal(states[1].cls.includes("md-img-error"), true);
  const refreshed = await page.evaluate(`(() => {
    window.__kulangsuResolveImage = (request) =>
      request.src === "host.png" ? Promise.resolve("resolved://host.png") : "";
    window.__kulangsu.editor.refreshImages();
    return typeof window.__kulangsu.editor.refreshImages === "function";
  })()`);
  assert.equal(refreshed, true);
  await tick(120);
  current = await page.invariant("image refresh");
  const resolved = await page.evaluate(`(() => {
    const images = Array.from(document.querySelectorAll(".md-image img"));
    return images.map((img) => img.getAttribute("src"));
  })()`);
  assert.equal(resolved[2], "resolved://host.png");
});

scenario("editing markdown and inline html image sources keeps live preview below", async (page) => {
  await reset(page);
  const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const markdown = `![One](${pixel})`;
  await page.setMarkdown(markdown);
  await tick(100);
  await page.evaluate(`document.querySelector(".md-image img.ne-image-preview").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))`);
  await tick(100);
  const expanded = await page.evaluate(`(() => {
    const item = document.querySelector(".md-image");
    const preview = item?.querySelector(".ne-image-preview");
    const source = item?.querySelector(".ne-image-src");
    return {
      expanded: item?.classList.contains("ne-expanded") ?? false,
      previewDisplay: preview ? getComputedStyle(preview).display : "",
      previewSrc: preview?.getAttribute("src") ?? "",
      sourceDisplay: source ? getComputedStyle(source).display : "",
    };
  })()`);
  assert.equal(expanded.expanded, true);
  assert.equal(expanded.previewDisplay, "block");
  assert.equal(expanded.previewSrc, pixel);
  assert.equal(expanded.sourceDisplay, "block");
  await page.setSelection(0, 2, 5);
  await tick(70);
  for (const char of "Two") await page.typeChar(char);
  await tick(180);
  let current = await page.invariant("markdown image live edit");
  assert.equal(current.markdown, `![Two](${pixel})`);
  const markdownLive = await page.evaluate(`(() => {
    const item = document.querySelector(".md-image");
    let img = item?.querySelector(".ne-image-preview");
    return {
      expanded: item?.classList.contains("ne-expanded") ?? false,
      alt: img?.getAttribute("alt") ?? "",
      src: img?.getAttribute("src") ?? "",
    };
  })()`);
  assert.equal(markdownLive.expanded, true);
  assert.equal(markdownLive.alt, "Two");
  assert.equal(markdownLive.src, pixel);

  const html = `before <img src="${pixel}" alt="Inline" width="16" /> after`;
  await page.setMarkdown(html);
  await tick(100);
  await page.evaluate(`document.querySelector(".ne-html-image .ne-html-host").dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }))`);
  await tick(100);
  const inline = await page.evaluate(`(() => {
    const item = document.querySelector(".ne-html-image");
    const host = item?.querySelector(".ne-html-host");
    const img = host?.shadowRoot?.querySelector("img");
    return {
      expanded: item?.classList.contains("ne-expanded") ?? false,
      hostDisplay: host ? getComputedStyle(host).display : "",
      src: img?.getAttribute("src") ?? "",
      width: img?.getAttribute("width") ?? "",
    };
  })()`);
  assert.equal(inline.expanded, true);
  assert.equal(inline.hostDisplay, "block");
  assert.equal(inline.src, pixel);
  assert.equal(inline.width, "16");
  const start = html.indexOf('width="16"') + 'width="'.length;
  await page.setSelection(0, start, start + 2);
  await tick(70);
  await page.typeChar("3");
  await page.typeChar("2");
  await tick(180);
  current = await page.invariant("inline html image live edit");
  assert.equal(current.markdown, html.replace('width="16"', 'width="32"'));
  const inlineLive = await page.evaluate(`(() => {
    const item = document.querySelector(".ne-html-image");
    const img = item?.querySelector(".ne-html-host")?.shadowRoot?.querySelector("img");
    return {
      expanded: item?.classList.contains("ne-expanded") ?? false,
      src: img?.getAttribute("src") ?? "",
      alt: img?.getAttribute("alt") ?? "",
      width: img?.getAttribute("width") ?? "",
    };
  })()`);
  assert.equal(inlineLive.expanded, true);
  assert.equal(inlineLive.src, pixel);
  assert.equal(inlineLive.alt, "Inline");
  assert.equal(inlineLive.width, "32");
});

scenario("typora image paste drop html uri list and export work", async (page) => {
  await reset(page);
  await page.setMarkdown("");
  await page.setSelection(0, 0);
  const pastedHtml = await page.evaluate(`(() => {
    const dt = new DataTransfer();
    dt.setData("text/html", '<p><img src="https://e.test/a.png" alt="A"></p>');
    dt.setData("text/plain", "");
    const root = document.querySelector("#write");
    root.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true, cancelable: true, clipboardData: dt,
    }));
    return true;
  })()`);
  assert.equal(pastedHtml, true);
  await tick(120);
  let current = await page.invariant("html image paste");
  assert.equal(current.markdown, "![A](https://e.test/a.png)");

  await page.setMarkdown("");
  await page.setSelection(0, 0);
  await page.evaluate(`(() => {
    const dt = new DataTransfer();
    dt.setData("text/uri-list", "https://e.test/b.png");
    const root = document.querySelector("#write");
    root.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true, cancelable: true, clipboardData: dt,
    }));
    return true;
  })()`);
  await tick(100);
  current = await page.invariant("uri image paste");
  assert.equal(current.markdown, "![b](https://e.test/b.png)");

  await page.setMarkdown("");
  await page.setSelection(0, 0);
  await page.evaluate(`(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(["abc"], "one.png", { type: "image/png" }));
    dt.items.add(new File(["defg"], "two.png", { type: "image/png" }));
    const root = document.querySelector("#write");
    root.dispatchEvent(new ClipboardEvent("paste", {
      bubbles: true, cancelable: true, clipboardData: dt,
    }));
    return true;
  })()`);
  await tick(220);
  current = await page.invariant("multi file image paste");
  assert.ok(current.markdown.includes("![one](data:image/png;base64,"));
  assert.ok(current.markdown.includes("\n\n![two](data:image/png;base64,"));

  const exported = await page.evaluate(`window.__kulangsu.exportHtml({
    markdown: '![alt](img.png "Title") and ![m][none] and <img src="x.png" width="20" style="zoom:80%;">',
    fullDocument: false, includeStyles: false,
  })`);
  assert.ok(exported.includes('<img src="img.png" alt="alt" title="Title"'));
  assert.ok(exported.includes("![m][none]"));
  assert.ok(exported.includes('src="x.png"'));
  assert.ok(exported.includes('width="20"'));
  assert.ok(exported.includes("zoom:80%"));
  assert.equal(exported.includes("md-image"), false);
});


scenario("typora image drop inserts at the drop caret position", async (page) => {
  await reset(page);
  await page.setMarkdown("alpha omega");
  await page.setSelection(0, 0);
  await tick(80);
  const dropped = await page.evaluate(`(() => {
    const root = document.querySelector("#write");
    const block = root.querySelector(".ne-block");
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const node = walker.nextNode();
    const range = document.createRange();
    range.setStart(node, 5);
    range.setEnd(node, 5);
    const rect = range.getBoundingClientRect();
    const dt = new DataTransfer();
    dt.items.add(new File(["drop"], "drop.png", { type: "image/png" }));
    const event = new DragEvent("drop", {
      bubbles: true,
      cancelable: true,
      dataTransfer: dt,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    });
    root.dispatchEvent(event);
    return { x: rect.left, y: rect.top, canceled: event.defaultPrevented };
  })()`);
  assert.equal(dropped.canceled, true);
  await tick(220);
  const current = await page.invariant("image drop caret");
  assert.ok(current.markdown.startsWith("alpha![drop](data:image/png;base64,"));
  assert.ok(current.markdown.endsWith(" omega"));
});

export { scenarios };
