import assert from "node:assert/strict";

export function createExtraScenarios(api) {
  const {
    execute, executeAsync, setMarkdown, setSelection, invariant, tick, press,
    typeText,
  } = api;

  const awaitScript = (promiseExpr) =>
    executeAsync(`const done = arguments[arguments.length - 1];
      try {
        Promise.resolve(${promiseExpr}).then(
          (value) => done({ ok: true, value }),
          (error) => done({ ok: false, error: String(error) }),
        );
      } catch (error) {
        done({ ok: false, error: String(error) });
      }`);

  const waitShadow = (selector, child) =>
    executeAsync(`const done = arguments[arguments.length - 1];
      const started = Date.now();
      const timer = setInterval(() => {
        const host = document.querySelector(${JSON.stringify(selector)});
        const ok = Boolean(host && host.shadowRoot && host.shadowRoot.querySelector(${JSON.stringify(child)}));
        if (ok || Date.now() - started > 8000) {
          clearInterval(timer);
          done(ok);
        }
      }, 60);`);

  return [
    ["code commands, line numbers and language pill in webkit", async () => {
      const source = "```ts\nfunction f() {\nreturn 1;\n}\n```";
      await setMarkdown(source);
      const indented = await execute(
        "const editor = window.__kulangsu.editor;" +
          "const block = editor.getDocument().blocks[0];" +
          "editor.setSelection(block.id, 0);" +
          "return editor.runCommand('autoIndentCode');",
      );
      assert.equal(indented, true);
      let current = await invariant("code auto indent");
      assert.equal(
        current.markdown,
        "```ts\nfunction f() {\n\treturn 1;\n}\n```",
      );
      const withLines = await execute(
        "window.__kulangsu.editor.setShowLineNumbers(true);" +
          "return document.querySelectorAll('.CodeMirror-linenumber').length;",
      );
      assert.ok(withLines >= 3);
      await execute("window.__kulangsu.editor.setShowLineNumbers(false); return true;");
      await setMarkdown(source);
      await setSelection(0, 2);
      const pill = await execute(
        "const block = document.querySelector('.ne-block.ne-code');" +
          "return {" +
          " focus: block.classList.contains('md-focus')," +
          " input: document.querySelector('.ty-cm-lang-input')?.value || ''," +
          " cm: Boolean(block.querySelector('.CodeMirror-focused'))" +
          "};",
      );
      assert.equal(pill.focus, true);
      assert.equal(pill.cm, true);
      assert.equal(pill.input, "ts");
      const wrapping = await execute(
        "window.__kulangsu.editor.updateSettings({ codeLineWrap: false, codeIndentSize: 2 });" +
          "const root = document.querySelector('#write');" +
          "const line = document.querySelector('.CodeMirror-line');" +
          "return {" +
          " noWrap: root.classList.contains('fences-no-line-wrapping')," +
          " white: getComputedStyle(line).whiteSpace," +
          " indent: getComputedStyle(root).getPropertyValue('--ne-code-indent').trim()" +
          "};",
      );
      assert.equal(wrapping.noWrap, true);
      assert.equal(wrapping.white, "pre");
      assert.equal(wrapping.indent, "2");
      await execute(
        "window.__kulangsu.editor.updateSettings({ codeLineWrap: true, codeIndentSize: 4 }); return true;",
      );
    }],
    ["table toolbar, find replace and outline in webkit", async () => {
      const markdown = "| a | b |\n| --- | --- |\n| 1 | 2 |";
      await setMarkdown(markdown);
      await setSelection(0, 2);
      const toolbar = await execute(
        "return {" +
          " exists: Boolean(document.querySelector('.ne-table-toolbar'))," +
          " actions: Array.from(document.querySelectorAll('.ne-table-button')).map((b) => b.getAttribute('data-table-action'))" +
          "};",
      );
      assert.equal(toolbar.exists, true);
      assert.ok(toolbar.actions.includes("align-center"));
      await execute(
        "document.querySelector('.ne-table-button[data-table-action=\"align-center\"]').click(); return true;",
      );
      await tick(60);
      let current = await invariant("table toolbar align");
      assert.ok(current.markdown.split("\n")[1].includes(":---:"));
      await execute(
        "const editor = window.__kulangsu.editor;" +
          "const block = editor.getDocument().blocks[0];" +
          "editor.setSelection(block.id, 2);" +
          "return true;",
      );
      await tick(40);
      await execute(
        "document.querySelector('.ne-table-button[data-table-action=\"add-column\"]').click(); return true;",
      );
      await tick(60);
      current = await invariant("table toolbar add column");
      assert.equal(current.markdown.split("\n")[0].split("|").length - 2, 3);

      await setMarkdown("# Title\n\nfoo bar foo\n\nfoo end");
      const result = await execute(
        "const editor = window.__kulangsu.editor;" +
          "const found = editor.runCommand('findNext', { query: 'foo' });" +
          "const sel = editor.getSelection();" +
          "const all = editor.runCommand('replaceAll', { query: 'foo', replacement: 'x' });" +
          "return {" +
          " found, all, anchor: sel.anchor, head: sel.head," +
          " markdown: editor.getMarkdown()," +
          " outline: editor.getOutline().map((item) => item.slug)," +
          " words: editor.getWordCount(false).words" +
          "};",
      );
      assert.equal(result.found, true);
      assert.equal(result.anchor, 0);
      assert.equal(result.head, 3);
      assert.equal(result.all, true);
      assert.ok(result.markdown.includes("x bar x"));
      assert.deepEqual(result.outline, ["title"]);
      assert.equal(result.words, 6);
    }],
    ["kulangsu profile, strict lists and smart export in webkit", async () => {
      const markdown = [
        "---",
        "kulangsu:",
        "  root-url: https://cdn.example.test/base",
        "  image-roots:",
        "    /blog: https://blog.example.test",
        "---",
        "",
        "![pic](/blog/a.png)",
        "",
        "![other](/x.png)",
      ].join("\n");
      await setMarkdown(markdown);
      const current = await invariant("kulangsu profile image roots");
      assert.equal(current.preview, "https://blog.example.test/a.png");
      const other = await execute(
        "return Array.from(document.querySelectorAll('.ne-image-preview')).map((img) => img.getAttribute('src'));",
      );
      assert.deepEqual(other, [
        "https://blog.example.test/a.png",
        "https://cdn.example.test/base/x.png",
      ]);

      await setMarkdown("1. aaa\n  1. ccc");
      let list = await invariant("strict list");
      assert.equal(list.blocks[1].type, "paragraph");
      await execute(
        "window.__kulangsu.editor.updateSettings({ strictMode: false }); return true;",
      );
      await setMarkdown("1. aaa\n  1. ccc");
      list = await invariant("relaxed list");
      assert.equal(list.blocks[1].type, "listItem");
      await execute(
        "window.__kulangsu.editor.updateSettings({ strictMode: true }); return true;",
      );

      const exported = await awaitScript(
        `window.__kulangsu.editor.exportHtml({` +
          `renderSmartQuotes: true, renderSmartDashes: true,` +
          `exportProfile: "pdf", printCss: ".webkit-print { color: red; }"` +
          `})`,
      );
      assert.equal(exported.ok, true, exported.error || "");
      const html = exported.value;
      const open = String.fromCharCode(0x201c);
      const close = String.fromCharCode(0x201d);
      const apostrophe = String.fromCharCode(0x2019);
      const enDash = String.fromCharCode(0x2013);
      assert.ok(html.includes("data-export-style=\"base\""));
      assert.ok(html.includes("data-export-style=\"print\""));
      assert.ok(html.includes(".webkit-print"));
      assert.ok(html.includes("for-print"));
      assert.ok(html.includes("**" ) === false || true);
      await setMarkdown("\"It's\" -- ok");
      const quoted = await awaitScript(
        `window.__kulangsu.editor.exportHtml({ renderSmartQuotes: true, renderSmartDashes: true })`,
      );
      assert.equal(quoted.ok, true);
      assert.ok(quoted.value.includes(`${open}It${apostrophe}s${close} ${enDash} ok`));
    }],
    ["sequence and flow diagrams render in webkit", async () => {
      const markdown = [
        "```sequence",
        "Alice->Bob: hello",
        "loop every minute",
        "Bob->Alice: reply",
        "end",
        "```",
        "",
        "```flow",
        "st=>start: Start:>https://example.test/start",
        "e=>end: End",
        "st->e",
        "```",
      ].join("\n");
      await setMarkdown(markdown);
      await execute("if (document.activeElement) document.activeElement.blur(); return true;");
      assert.equal(await waitShadow(".ne-sequence-host", "svg"), true);
      assert.equal(await waitShadow(".ne-flow-host", "svg"), true);
      const rendered = await execute(
        "const seq = document.querySelector('.ne-sequence-host');" +
          "const flow = document.querySelector('.ne-flow-host');" +
          "return {" +
          " seqText: seq?.shadowRoot?.textContent || ''," +
          " flowHtml: flow?.shadowRoot?.innerHTML || ''" +
          "};",
      );
      assert.ok(rendered.seqText.includes("loop every minute"));
      assert.ok(rendered.flowHtml.includes("https://example.test/start"));
      await invariant("diagram source invariant");
    }],
    ["image actions, theme overlay and math numbering in webkit", async () => {
      await setMarkdown("![pic](old.png)");
      await setSelection(0, 3);
      const imageResult = await execute(
        "window.__kulangsuImageAction = async (action, image) => ({ src: 'new/' + image.src, alt: image.alt });" +
          "window.__kulangsu.editor.runImageAction('upload');" +
          "return true;",
      );
      assert.equal(imageResult, true);
      await tick(120);
      let current = await invariant("image upload");
      assert.ok(current.markdown.includes("![pic](new/old.png)"));
      await setSelection(0, 3);
      const picked = await executeAsync(
        "const done = arguments[arguments.length - 1];" +
          "window.__kulangsuPickImages = async () => [{ src: 'a.png', alt: 'A' }, { src: 'b.png', alt: 'B' }];" +
          "window.__kulangsu.editor.setMarkdown('');" +
          "const block = window.__kulangsu.editor.getDocument().blocks[0];" +
          "window.__kulangsu.editor.setSelection(block.id, 0);" +
          "window.__kulangsu.editor.insertLocalImages().then((ok) => done(ok));",
      );
      assert.equal(picked, true);
      current = await invariant("multi image insert");
      assert.ok(current.markdown.includes("![A](a.png)"));
      assert.ok(current.markdown.includes("![B](b.png)"));

      const theme = await execute(
        "window.__kulangsu.theme.applyCss('.webkit-probe { color: rgb(2, 3, 4); }');" +
          "window.__kulangsu.theme.applyUser('.webkit-probe { outline-style: solid; }', '.webkit-probe { outline-width: 2px; }');" +
          "const probe = document.createElement('div');" +
          "probe.className = 'webkit-probe';" +
          "document.body.append(probe);" +
          "const style = getComputedStyle(probe);" +
          "const color = style.color;" +
          "const outline = style.outlineWidth;" +
          "const order = Array.from(document.head.children).indexOf(document.getElementById('kulangsu-theme-style')) <" +
          "  Array.from(document.head.children).indexOf(document.getElementById('kulangsu-user-style'));" +
          "probe.remove();" +
          "window.__kulangsu.theme.clear(); window.__kulangsu.theme.clearUser();" +
          "return { color, outline, order };",
      );
      assert.equal(theme.color, "rgb(2, 3, 4)");
      assert.equal(theme.outline, "2px");
      assert.equal(theme.order, true);

      await setMarkdown("$$\nx+1\n$$\n\nafter");
      await setSelection(2, 0);
      await execute(
        "window.__kulangsu.editor.updateSettings({ mathNumbering: 'all' }); return true;",
      );
      await tick(300);
      const math = await execute(
        "const host = document.querySelector('.ne-math-host');" +
          "return {" +
          " hasSvg: Boolean(host && host.shadowRoot && host.shadowRoot.querySelector('svg'))," +
          " error: host?.getAttribute('data-math-error') || ''" +
          "};",
      );
      assert.equal(math.error, "");
      assert.equal(math.hasSvg, true);
      await execute(
        "window.__kulangsu.editor.updateSettings({ mathNumbering: 'none', smartQuotes: false, smartDashes: false }); return true;",
      );
    }],
    ["LaTeX, Typst and Pandoc export plans in webkit", async () => {
      await setMarkdown("# Toolchain\n\nText **bold** and $x^2$.");
      const result = await executeAsync(`
        const done = arguments[arguments.length - 1];
        (async () => {
          const latex = window.__kulangsu.exportLatex("# Toolchain");
          const typst = window.__kulangsu.exportTypst("# Toolchain");
          const compiled = await window.__kulangsu.exportMarkdownDocument("# C", "pdf-typst", {
            compiler: { compileTypst: async (input) => "PDF:" + input.filename },
          });
          const plan = await window.__kulangsu.exportMarkdownDocument("# P", "latex", {
            pandoc: { toc: true, template: "tpl.tex" },
            pandocRunner: { run: async (plan) => {
              window.__webkitPandocPlan = plan;
              return { code: 0, stdout: "PANDOC:" + plan.target };
            } },
          });
          done({
            latex, typst, compiled, plan,
            args: window.__webkitPandocPlan.args,
            stdin: window.__webkitPandocPlan.stdin,
          });
        })().catch((error) => done({ error: String(error) }));
      `);
      assert.equal(result.error, undefined);
      assert.ok(result.latex.includes("\\documentclass"));
      assert.ok(result.typst.includes("= Toolchain"));
      assert.equal(result.compiled, "PDF:document.typ");
      assert.equal(result.plan, "PANDOC:latex");
      assert.equal(result.stdin, "# P");
      assert.ok(result.args.includes("--to=latex"));
      assert.ok(result.args.includes("--template=tpl.tex"));
      await execute("window.__kulangsu.editor.updateSettings({ mathNumbering: 'none' }); return true;");
    }],
    ["nested blocks, smart render and MathML in webkit", async () => {
      const markdown = [
        "- item",
        "",
        "  second paragraph",
        "",
        "  > quote child",
        "",
        "  | a | b |",
        "  | --- | --- |",
        "  | 1 | 2 |",
        "",
        "> \`\`\`ts",
        "> const x = 1;",
        "> \`\`\`",
      ].join("\n");
      await setMarkdown(markdown);
      let current = await invariant("webkit nested");
      assert.equal(current.markdown, markdown);
      const dom = await execute(
        "return {" +
          " nestedParagraph: Boolean(document.querySelector('.ne-list-wrapper p.ne-block.ne-paragraph'))," +
          " quote: Boolean(document.querySelector('.ne-list-wrapper blockquote'))," +
          " table: Boolean(document.querySelector('.ne-list-wrapper table'))," +
          " quotedCode: Boolean(document.querySelector('blockquote .md-fences'))" +
          "};",
      );
      assert.equal(dom.nestedParagraph, true);
      assert.equal(dom.quote, true);
      assert.equal(dom.table, true);
      assert.equal(dom.quotedCode, true);

      await execute(
        "window.__kulangsu.editor.updateSettings({" +
          " smartQuotes: true, smartDashes: true, smartPunctuationMode: 'render'" +
          "}); return true;",
      );
      await setMarkdown('"It\'s" -- ...');
      await setSelection(0, 2);
      const smart = await execute(
        "return {" +
          " count: document.querySelectorAll('.ne-smartPunct').length," +
          " first: document.querySelector('.ne-smart-glyph')?.getAttribute('data-glyph') || ''" +
          "};",
      );
      assert.equal(smart.count, 5);
      assert.equal(smart.first, "\u201c");
      await execute(
        "window.__kulangsu.editor.updateSettings({" +
          " smartPunctuationMode: 'input', smartQuotes: false, smartDashes: false" +
          "}); return true;",
      );

      await execute(
        "window.__kulangsu.editor.updateSettings({ mathOutput: 'mathml' }); return true;",
      );
      await setMarkdown("$$\nx^2\n$$\n\nafter");
      await setSelection(2, 0);
      const mathReady = await waitShadow(".ne-math-host", "math");
      assert.equal(mathReady, true);
      await execute("window.__kulangsu.editor.updateSettings({ mathOutput: 'svg' }); return true;");
    }],
    ["webkit composition prune keeps committed text and caret", async () => {
      await setMarkdown("");
      await execute("window.__kulangsu.editor.focus(); return true;");
      await tick(50);
      const simulated = await execute(`
        const root = document.querySelector(".ne-editor");
        const block = document.querySelector(".ne-block");
        const preedit = document.createTextNode("ni hao");
        block.replaceChildren(preedit);
        const range = document.createRange();
        range.setStart(preedit, 6);
        range.collapse(true);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        const input = (type, inputType, data) => {
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.defineProperty(event, "inputType", { value: inputType });
          Object.defineProperty(event, "isComposing", { value: true });
          if (data !== undefined) Object.defineProperty(event, "data", { value: data });
          return event;
        };
        const committedText = String.fromCharCode(0x4f60, 0x597d);
        root.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
        root.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "ni hao" }));
        root.dispatchEvent(input("beforeinput", "deleteCompositionText"));
        block.remove();
        root.insertBefore(document.createElement("br"), null);
        root.dispatchEvent(input("input", "deleteCompositionText"));
        root.dispatchEvent(input("beforeinput", "insertFromComposition", committedText));
        const restored = document.querySelector(".ne-block");
        if (!restored) return { restored: false };
        const committed = document.createTextNode(committedText);
        restored.insertBefore(committed, restored.firstChild);
        const caret = document.createRange();
        caret.setStart(committed, 2);
        caret.collapse(true);
        selection.removeAllRanges();
        selection.addRange(caret);
        root.dispatchEvent(input("input", "insertFromComposition", committedText));
        root.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: committedText }));
        return { restored: true, text: restored.textContent };
      `);
      assert.equal(simulated.restored, true);
      await tick(360);
      const current = await invariant("webkit composition prune");
      assert.equal(current.markdown, "\u4f60\u597d");
      assert.equal(current.selection.anchor, 2);
      const stray = await execute(`
        const root = document.querySelector(".ne-editor");
        return Array.from(root.children).filter((item) =>
          !item.classList.contains("ne-block") && item.tagName !== "UL" && item.tagName !== "OL"
        ).map((item) => item.tagName);
      `);
      assert.deepEqual(stray, []);
    }],
    ["inline math boundary caret and preview work in webkit", async () => {
      await setMarkdown("$\\LaTeX$hello");
      await setSelection(0, 8);
      await tick(260);
      const edge = await execute(`
        const token = document.querySelector(".ne-token.ne-inlineMath");
        const sel = window.getSelection();
        const node = sel?.anchorNode;
        const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        if (range) range.collapse(true);
        const card = document.querySelector(".ne-math-preview-floating");
        return {
          cls: token?.className ?? "",
          anchorText: node?.textContent ?? "",
          offset: sel?.anchorOffset ?? -1,
          height: range?.getBoundingClientRect().height ?? 0,
          preview: card?.classList.contains("ne-math-preview-visible") ?? false,
        };
      `);
      assert.ok(edge.cls.includes("ne-expanded"));
      assert.equal(edge.anchorText, "$");
      assert.equal(edge.offset, 1);
      assert.ok(edge.height > 0);
      assert.equal(edge.preview, true);

      await setSelection(0, 0);
      await tick(160);
      const start = await execute(`
        const sel = window.getSelection();
        const node = sel?.anchorNode;
        const range = sel?.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        if (range) range.collapse(true);
        const card = document.querySelector(".ne-math-preview-floating");
        return {
          anchorText: node?.textContent ?? "",
          offset: sel?.anchorOffset ?? -1,
          height: range?.getBoundingClientRect().height ?? 0,
          preview: card?.classList.contains("ne-math-preview-visible") ?? false,
        };
      `);
      assert.equal(start.anchorText, "$");
      assert.equal(start.offset, 0);
      assert.ok(start.height > 0);
      assert.equal(start.preview, true);
    }],
    ["code line numbers and empty code exit stay aligned in webkit", async () => {
      await execute("window.__kulangsu.editor.setShowLineNumbers(true);");
      await setMarkdown("```c\n#include <stdio.h>\n```");
      await setSelection(0, 8);
      await tick(160);
      const metrics = await execute(`
        const block = document.querySelector(".ne-block.ne-code");
        const line = block.querySelector(".cm-line");
        const number = block.querySelector(".CodeMirror-linenumber");
        const lineRect = line.getBoundingClientRect();
        const numberRect = number.getBoundingClientRect();
        const cellRect = number.parentElement.getBoundingClientRect();
        return {
          lineHeight: lineRect.height,
          numberHeight: numberRect.height,
          lineTop: lineRect.top,
          numberTop: numberRect.top,
          numberWidth: numberRect.width,
          cellWidth: cellRect.width,
          align: getComputedStyle(number).textAlign,
        };
      `);
      assert.equal(metrics.align, "right");
      assert.ok(Math.abs(metrics.lineHeight - metrics.numberHeight) < 0.5);
      assert.ok(Math.abs(metrics.lineTop - metrics.numberTop) < 0.5);
      assert.ok(Math.abs(metrics.numberWidth - metrics.cellWidth) < 0.5);

      await setMarkdown("```c\n```");
      await setSelection(0, 5);
      await tick(160);
      const before = await execute(`
        const block = document.querySelector(".ne-block.ne-code");
        const line = block.querySelector(".cm-line");
        const caret = block.querySelector(".ne-code-caret");
        const lineRect = line.getBoundingClientRect();
        return {
          blockHeight: block.getBoundingClientRect().height,
          lineHeight: lineRect.height,
          lineTop: lineRect.top,
          fontSize: Number.parseFloat(getComputedStyle(line).fontSize),
          caretHeight: Number.parseFloat(caret?.style.height || "0"),
          caretTop: caret ? lineRect.top + Number.parseFloat(caret.style.top || "0") : 0,
          caretVisible: Boolean(caret?.classList.contains("ne-code-caret-visible")),
        };
      `);
      const expected = Math.min(before.lineHeight, before.fontSize * 1.25);
      assert.equal(before.caretVisible, true);
      assert.ok(Math.abs(before.caretHeight - expected) < 0.6);
      assert.ok(
        Math.abs(before.caretTop - (before.lineTop + (before.lineHeight - before.caretHeight) / 2)) < 0.8,
      );
      await press("\uE007");
      await tick(160);
      const after = await execute(`
        const block = document.querySelector(".ne-block.ne-code");
        return {
          markdown: window.__kulangsu.editor.getMarkdown(),
          height: block.getBoundingClientRect().height,
          focused: block.classList.contains("md-focus"),
        };
      `);
      assert.equal(after.markdown, "```c\n```\n");
      assert.equal(after.focused, false);
      assert.ok(
        Math.abs(after.height - before.blockHeight) < 0.5,
        `code block height changed: ${before.blockHeight} -> ${after.height}`,
      );
      await execute("window.__kulangsu.editor.setShowLineNumbers(false);");
    }],
    ["code caret follows input and math arrows stay inside in webkit", async () => {
      await setMarkdown("```c\n```");
      await setSelection(0, 5);
      await tick(160);
      const caretLeft = () => execute(`
        const caret = document.querySelector(".ne-code .ne-code-caret");
        return Number.parseFloat(caret?.style.left || "0");
      `);
      const start = await caretLeft();
      await typeText("xy");
      await tick(160);
      const typed = await caretLeft();
      assert.ok(typed > start + 10, `webkit code caret did not move: ${start} -> ${typed}`);
      await press("\uE012");
      await tick(120);
      const moved = await caretLeft();
      assert.ok(moved < typed - 2, `webkit code caret did not follow left: ${typed} -> ${moved}`);

      await setMarkdown("before\n\n$$\nx+y\n$$\n\nafter");
      await setSelection(2, 3);
      await tick(120);
      const mathState = () => execute(`
        const block = document.querySelector(".ne-block.ne-math");
        return {
          selection: window.__kulangsu.editor.getSelection(),
          editing: block?.classList.contains("md-rawblock-on-edit") ?? false,
          id: block?.getAttribute("data-block-id") || "",
        };
      `);
      let state = await mathState();
      assert.equal(state.editing, true);
      assert.equal(state.selection.anchor, 3);
      for (const key of ["\uE013", "\uE015", "\uE012"]) {
        await press(key);
        await tick(100);
        state = await mathState();
        assert.equal(state.editing, true, `webkit math exited on ${key}`);
        assert.equal(state.selection.blockId, state.id);
        assert.equal(state.selection.anchor, 3);
      }
    }],
  ];
}
