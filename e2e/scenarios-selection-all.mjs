import assert from "node:assert/strict";
import { tick } from "./harness.mjs";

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
    await tick(100);
  }
  return false;
}

scenario("code tooltip stays transparent and language suggestions use raised opaque menu", async (page) => {
  const markdown = "```ts\nconst x = 1;\n```\n\nafter";
  await page.setMarkdown(markdown);
  await page.setSelection(0, markdown.indexOf("x"));
  await tick(120);
  const tooltip = await page.evaluate(`(() => {
    const tip = document.querySelector(".ne-code-tooltip");
    const input = document.querySelector(".ty-cm-lang-input");
    const read = (el) => {
      const style = getComputedStyle(el);
      return {
        background: style.backgroundColor,
        shadow: style.boxShadow,
        borderTop: style.borderTopWidth,
      };
    };
    return { tip: read(tip), input: read(input) };
  })()`);
  assert.equal(tooltip.tip.background, "rgba(0, 0, 0, 0)");
  assert.notEqual(tooltip.tip.shadow, "none");
  assert.ok(tooltip.tip.shadow.includes("rgba(0, 28, 36, 0.3)"));
  assert.equal(tooltip.tip.borderTop, "1px");
  assert.equal(tooltip.input.background, "rgba(0, 0, 0, 0)");

  await page.evaluate(`(() => {
    const input = document.querySelector(".ty-cm-lang-input");
    input.focus();
    input.select();
    return true;
  })()`);
  await page.typeChar("j");
  await page.typeChar("a");
  await tick(120);
  const menu = await page.evaluate(`(() => {
    const box = document.querySelector("#ne-auto-suggest");
    const style = getComputedStyle(box);
    return {
      shown: box?.classList.contains("ty-show") ?? false,
      background: style.backgroundColor,
      shadow: style.boxShadow,
      border: style.borderTopWidth,
      zIndex: style.zIndex,
      opacity: style.opacity,
      items: Array.from(box.querySelectorAll("li")).map((item) => item.textContent),
    };
  })()`);
  assert.equal(menu.shown, true);
  assert.match(menu.background, /^rgb\(/);
  assert.equal(menu.border, "1px");
  assert.ok(Number(menu.zIndex) >= 1000);
  assert.equal(menu.opacity, "1");
  assert.ok(menu.shadow.includes("rgba(0, 0, 0, 0.18) 0px 6px 20px"));
  assert.deepEqual(menu.items, ["jade", "java", "javascript"]);
});

scenario("inline math aligns with surrounding text baseline", async (page) => {
  await page.setMarkdown("Inline math $E = mc^2$ and text after.");
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  const rendered = await waitForShadow(
    page, ".ne-inlineMath .ne-math-host", "svg",
  );
  assert.equal(rendered, true, "inline math rendered");
  const metrics = await page.evaluate(`(() => {
    const host = document.querySelector(".ne-inlineMath .ne-math-host");
    const paragraph = host.closest("p");
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    const textRect = (() => {
      let node = walker.nextNode();
      while (node) {
        if (node.nodeValue.trim().length > 0 && !node.parentElement.closest(".ne-meta")) {
          const range = document.createRange();
          range.selectNodeContents(node);
          return range.getBoundingClientRect();
        }
        node = walker.nextNode();
      }
      return null;
    })();
    const hostRect = host.getBoundingClientRect();
    return {
      hostAlign: getComputedStyle(host).verticalAlign,
      hostCenter: hostRect.top + hostRect.height / 2,
      textCenter: textRect.top + textRect.height / 2,
    };
  })()`);
  assert.equal(metrics.hostAlign, "baseline");
  assert.ok(
    Math.abs(metrics.hostCenter - metrics.textCenter) < 1.2,
    `math center ${metrics.hostCenter} vs text center ${metrics.textCenter}`,
  );
});

const mixedDocument = [
  "Intro with **bold**, inline math $E = mc^2$ and `code`.",
  "",
  "$$",
  "\\frac{a}{b} = c",
  "$$",
  "",
  "```mermaid",
  "graph LR",
  "  A --> B",
  "```",
  "",
  "<div class=\"html-box\" style=\"color: #c0392b\">HTML block <strong>strong</strong></div>",
  "",
  "| Name | Value |",
  "| --- | --- |",
  "| Alpha | 1 |",
  "",
  "```js",
  "const x = 1;",
  "```",
  "",
  "- item one",
  "",
  "> quote text",
  "",
  "---",
  "",
  "End paragraph.",
].join("\n");

scenario("ctrl+a spans rendered math, mermaid, html and table", async (page) => {
  await page.setMarkdown(mixedDocument);
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  assert.equal(
    await waitForShadow(page, ".ne-block.ne-math .ne-math-host", "svg"),
    true,
    "block math rendered",
  );
  assert.equal(
    await waitForShadow(page, ".ne-inlineMath .ne-math-host", "svg"),
    true,
    "inline math rendered",
  );
  assert.equal(
    await waitForShadow(page, ".ne-mermaid-host", "svg"),
    true,
    "mermaid rendered",
  );
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(80);
  await page.pressKey("a", "KeyA", 65, 2);
  await tick(120);
  const selected = await page.evaluate(`(() => {
    const selection = document.getSelection();
    const range = selection && selection.rangeCount ? selection.getRangeAt(0) : null;
    const blockAt = (node) => {
      const el = node.nodeType === 3 ? node.parentElement : node;
      return el?.closest(".ne-block")?.getAttribute("data-block-id") ?? "";
    };
    const blocks = window.__kulangsu.editor.getDocument().blocks;
    const inlineToken = document.querySelector(".ne-inlineMath");
    const inlineHost = inlineToken?.querySelector(".ne-math-host");
    const paragraph = inlineToken?.closest("p");
    const codeToken = paragraph?.querySelector(".ne-token.ne-code");
    const boldToken = paragraph?.querySelector(".ne-token.ne-strong");
    let lineLeft = Infinity;
    let lineRight = -Infinity;
    if (paragraph) {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        if (node.nodeValue.trim() && !node.parentElement.closest(".ne-meta")) {
          const textRange = document.createRange();
          textRange.selectNodeContents(node);
          for (const rect of Array.from(textRange.getClientRects())) {
            lineLeft = Math.min(lineLeft, rect.left);
            lineRight = Math.max(lineRight, rect.right);
          }
        }
        node = walker.nextNode();
      }
    }
    for (const token of Array.from(paragraph?.querySelectorAll(".ne-token") ?? [])) {
      if (token.closest(".ne-meta")) continue;
      for (const rect of Array.from(token.getClientRects())) {
        lineLeft = Math.min(lineLeft, rect.left);
        lineRight = Math.max(lineRight, rect.right);
      }
    }
    const paragraphRect = paragraph?.getBoundingClientRect();
    const bands = Array.from(document.querySelectorAll(".ne-selection-band"))
      .map((band) => band.getBoundingClientRect());
    const paragraphBand = paragraphRect
      ? bands.find((rect) =>
          Math.abs(rect.top - paragraphRect.top) < 1 &&
          rect.left <= lineLeft + 0.5) ?? null
      : null;
    const mathSvg = document.querySelector(".ne-block.ne-math .ne-math-host")
      ?.shadowRoot?.querySelector("svg");
    const mermaidSvg = document.querySelector(".ne-mermaid-host")
      ?.shadowRoot?.querySelector("svg");
    const htmlRoot = document.querySelector(".ne-block.ne-html .ne-html-host")
      ?.shadowRoot?.querySelector(".ne-shadow-html");
    return {
      collapsed: range?.collapsed ?? true,
      from: range ? blockAt(range.startContainer) : "",
      to: range ? blockAt(range.endContainer) : "",
      first: blocks[0].id,
      last: blocks[blocks.length - 1].id,
      text: selection ? selection.toString() : "",
      selectedHosts: document.querySelectorAll(".ne-in-text-selection").length,
      inlineExpanded: inlineToken?.classList.contains("ne-expanded") ?? false,
      inlineHost: Boolean(inlineHost),
      inlineSource: inlineToken?.querySelector(".ne-content.ne-math-source")?.textContent ?? "",
      inlineText: inlineToken?.textContent ?? "",
      boldExpanded: boldToken?.classList.contains("ne-expanded") ?? false,
      codeExpanded: codeToken?.classList.contains("ne-expanded") ?? false,
      paragraphLayered: Boolean(paragraph?.classList.contains("ne-selection-layered")),
      inlineBg: inlineToken ? getComputedStyle(inlineToken).backgroundColor : "",
      codeBg: codeToken ? getComputedStyle(codeToken).backgroundColor : "",
      layerCount: document.querySelectorAll(".ne-selection-layer").length,
      bandHeights: bands.map((rect) => +rect.height.toFixed(2)),
      bandColors: Array.from(document.querySelectorAll(".ne-selection-band"))
        .map((band) => getComputedStyle(band).backgroundColor),
      lineLeft: +lineLeft.toFixed(2),
      lineRight: +lineRight.toFixed(2),
      band: paragraphBand
        ? {
            left: +paragraphBand.left.toFixed(2),
            right: +paragraphBand.right.toFixed(2),
            height: +paragraphBand.height.toFixed(2),
          }
        : null,
      blockMathBg: mathSvg ? getComputedStyle(mathSvg).backgroundColor : "",
      mermaidBg: mermaidSvg ? getComputedStyle(mermaidSvg).backgroundColor : "",
      htmlBg: htmlRoot ? getComputedStyle(htmlRoot).backgroundColor : "",
    };
  })()`);
  assert.equal(selected.collapsed, false);
  assert.equal(selected.from, selected.first);
  assert.equal(selected.to, selected.last);
  assert.ok(selected.selectedHosts >= 3, "shadow hosts highlighted");
  assert.equal(selected.inlineExpanded, true);
  assert.equal(selected.inlineHost, false);
  assert.equal(selected.inlineSource, "E = mc^2");
  assert.equal(selected.inlineText, "$E = mc^2$");
  assert.equal(selected.boldExpanded, true);
  assert.equal(selected.codeExpanded, true);
  assert.equal(selected.paragraphLayered, true);
  assert.equal(selected.inlineBg, "rgba(0, 0, 0, 0)");
  assert.equal(selected.codeBg, "rgba(0, 0, 0, 0)");
  assert.equal(selected.layerCount, 1);
  assert.ok(selected.bandHeights.length >= 4, "line bands rendered");
  assert.ok(
    Math.max(...selected.bandHeights) - Math.min(...selected.bandHeights) < 0.1,
    `uniform band heights ${selected.bandHeights}`,
  );
  assert.ok(selected.bandHeights[0] > 20 && selected.bandHeights[0] < 30);
  assert.equal(selected.bandColors.every((color) => color === "rgb(181, 214, 252)"), true);
  assert.ok(selected.band, "paragraph band exists");
  assert.ok(
    selected.band.left <= selected.lineLeft + 0.5 &&
      selected.band.right >= selected.lineRight - 0.5,
    `band ${selected.band.left}-${selected.band.right} covers line ${selected.lineLeft}-${selected.lineRight}`,
  );
  assert.equal(selected.blockMathBg, "rgb(181, 214, 252)");
  assert.equal(selected.mermaidBg, "rgb(181, 214, 252)");
  assert.equal(selected.htmlBg, "rgb(181, 214, 252)");
  assert.ok(selected.text.includes("Intro with **bold**"));
  assert.ok(selected.text.includes("$E = mc^2$"));
  assert.ok(selected.text.includes("Alpha"));
  assert.ok(selected.text.includes("End paragraph."));

  const copied = await page.evaluate(`(() => {
    const block = document.querySelector(".ne-block");
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      clipboardData: data, bubbles: true, cancelable: true,
    });
    block.dispatchEvent(event);
    return {
      prevented: event.defaultPrevented,
      plain: data.getData("text/plain"),
      html: data.getData("text/html"),
    };
  })()`);
  assert.equal(copied.prevented, true);
  assert.equal(copied.plain, mixedDocument);
  assert.ok(copied.html.includes('class="md-inline-math"'));
  assert.ok(copied.html.includes("E = mc^2"));
  assert.ok(copied.html.includes("frac{a}{b} = c"));
  assert.ok(copied.html.includes('class="language-mermaid"'));
  assert.ok(copied.html.includes("graph LR"));
  assert.ok(copied.html.includes('<div class="html-box"'));
  assert.ok(copied.html.includes("<table"));
  assert.ok(copied.html.includes("<th>Name</th>"));
  assert.ok(copied.html.includes("<td>Alpha</td>"));
  assert.ok(copied.html.includes('<code class="language-js">const x = 1;</code>'));
  assert.equal(copied.html.includes("ne-meta"), false);
  assert.equal(copied.html.includes("ne-math-host"), false);

  await page.setSelection(0, 1);
  await tick(100);
  assert.equal(
    await page.evaluate(`document.querySelectorAll(".ne-in-text-selection").length`),
    0,
  );
  assert.equal(
    await page.evaluate(`document.querySelectorAll(".ne-selection-layer, .ne-selection-layered").length`),
    0,
  );
});

scenario("ctrl+a selection bands stay uniform across wrapped inline tokens", async (page) => {
  const markdown = [
    "Long wrapping line with **bold text**, inline math $E = mc^2$,",
    "some `inline code` and more words including `another code span`",
    "plus $x^2$ and text that definitely wraps onto several lines because",
    "this paragraph keeps going and going with extra padding words to",
    "force at least three visual lines in the editor column.",
  ].join(" ");
  await page.setMarkdown(markdown);
  await page.evaluate(`document.activeElement && document.activeElement.blur()`);
  assert.equal(
    await waitForShadow(page, ".ne-inlineMath .ne-math-host", "svg"),
    true,
    "inline math rendered",
  );
  await page.evaluate(`window.__kulangsu.editor.focus()`);
  await tick(60);
  await page.pressKey("a", "KeyA", 65, 2);
  await tick(120);
  const data = await page.evaluate(`(() => {
    const paragraph = document.querySelector(".ne-block.ne-paragraph");
    const bands = Array.from(document.querySelectorAll(".ne-selection-band"))
      .map((band) => {
        const rect = band.getBoundingClientRect();
        return {
          left: rect.left, right: rect.right, top: rect.top,
          bottom: rect.bottom, height: rect.height,
        };
      })
      .sort((a, b) => a.top - b.top);
    const fragments = [];
    const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if (node.nodeValue.trim() && !node.parentElement.closest(".ne-meta")) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const rect of Array.from(range.getClientRects())) fragments.push(rect);
      }
      node = walker.nextNode();
    }
    for (const token of Array.from(paragraph.querySelectorAll(".ne-token"))) {
      if (token.closest(".ne-meta")) continue;
      for (const rect of Array.from(token.getClientRects())) fragments.push(rect);
    }
    const covered = fragments.every((fragment) => {
      const center = (fragment.top + fragment.bottom) / 2;
      return bands.some((band) =>
        center >= band.top && center <= band.bottom &&
        fragment.left >= band.left - 0.6 &&
        fragment.right <= band.right + 0.6);
    });
    const contiguous = bands.every((band, index) =>
      index === 0 || Math.abs(band.top - bands[index - 1].bottom) < 0.1);
    return {
      layered: paragraph.classList.contains("ne-selection-layered"),
      count: bands.length,
      heights: bands.map((band) => +band.height.toFixed(2)),
      widths: bands.map((band) => +((band.right - band.left)).toFixed(2)),
      covered,
      contiguous,
      fragmentCount: fragments.length,
    };
  })()`);
  assert.equal(data.layered, true);
  assert.ok(data.count >= 3, `wrapped line bands ${data.count}`);
  assert.ok(
    Math.max(...data.heights) - Math.min(...data.heights) < 0.1,
    `uniform wrapped band heights ${data.heights}`,
  );
  assert.equal(data.contiguous, true);
  assert.equal(data.covered, true, "every visible fragment sits inside one band");
  assert.ok(data.widths.every((width) => width > 300));
  assert.ok(data.fragmentCount > 10);
});

scenario("ctrl+a inside a table cell selects only that cell", async (page) => {
  const markdown = [
    "Before",
    "",
    "| Name | Value |",
    "| --- | --- |",
    "| Alpha | 1 |",
    "| Beta | 2 |",
    "",
    "After",
  ].join("\n");
  await page.setMarkdown(markdown);
  const info = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const blocks = editor.getDocument().blocks;
    const index = blocks.findIndex((block) => block.type === "table");
    const block = blocks[index];
    editor.setSelection(block.id, block.source.indexOf("Alpha") + 2);
    return { index, id: block.id };
  })()`);
  await tick(80);
  await page.pressKey("a", "KeyA", 65, 2);
  await tick(80);
  const selected = await page.evaluate(`(() => {
    const editor = window.__kulangsu.editor;
    const selection = document.getSelection();
    const data = new DataTransfer();
    const event = new ClipboardEvent("copy", {
      clipboardData: data, bubbles: true, cancelable: true,
    });
    document.querySelector(".ne-block[data-block-id='" + ${JSON.stringify(info.id)} + "']")
      ?.dispatchEvent(event);
    return {
      text: selection ? selection.toString() : "",
      copy: data.getData("text/plain"),
      source: editor.getMarkdown(),
      selection: editor.getSelection(),
    };
  })()`);
  assert.equal(selected.copy, "Alpha");
  assert.ok(selected.text.includes("Alpha"));
  assert.equal(selected.text.includes("Before"), false);
  assert.equal(selected.text.includes("After"), false);
  assert.equal(selected.source, markdown);
  assert.equal(
    await page.evaluate(`document.querySelectorAll(".ne-in-text-selection").length`),
    0,
  );
});

export { scenarios };
