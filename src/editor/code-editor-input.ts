import { EditorSelection, EditorState, Prec, type Extension } from "@codemirror/state";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { indentUnit } from "@codemirror/language";
import {
  EditorView, keymap, type Command,
} from "@codemirror/view";

export interface LineEnterStep {
  remove: number;
  insert: string;
  cursor: number;
}

const OPEN_BRACKETS = "([{";
const CLOSE_BRACKETS = ")]}";

/**
 * Compute the edit for Enter inside a fenced code block. The current line
 * keeps its leading whitespace, opening brackets add one indent level, and a
 * closing bracket right after the caret is pushed onto its own line.
 */
export function continueLineAfterEnter(
  prefixText: string,
  afterText: string,
  indentText: string,
): LineEnterStep {
  const blankOnly = /^[ \t]*$/.test(prefixText);
  const leading = /^[ \t]*/.exec(prefixText)?.[0] ?? "";
  const trimmed = prefixText.replace(/[ \t]+$/, "");
  const tail = trimmed.slice(-1);
  const bracketIndex = tail === "" ? -1 : OPEN_BRACKETS.indexOf(tail);
  const expectedClose = bracketIndex >= 0 ? CLOSE_BRACKETS.charAt(bracketIndex) : "";
  const afterLeading = /^[ \t]*/.exec(afterText)?.[0] ?? "";
  const afterFirst = afterText.charAt(afterLeading.length);
  const beforeClosing = expectedClose !== "" && afterFirst === expectedClose;
  const remove = blankOnly ? prefixText.length : 0;

  if (beforeClosing) {
    const inner = leading + indentText;
    return {
      remove,
      insert: `\n${inner}\n${leading}`,
      cursor: 1 + inner.length,
    };
  }
  const nextIndent = expectedClose !== "" ? leading + indentText : leading;
  return {
    remove,
    insert: `\n${nextIndent}`,
    cursor: 1 + nextIndent.length,
  };
}

function enterCommand(
  indentText: string,
  exitTail: (() => boolean) | null,
): Command {
  return (view) => {
    if (view.composing) return false;
    const selection = view.state.selection.main;
    const line = view.state.doc.lineAt(selection.from);
    if (exitTail && selection.empty) {
      const last = view.state.doc.line(view.state.doc.lines);
      const emptyLast = line.number === last.number &&
        selection.from === line.to && line.text.trim() === "";
      if (emptyLast) return exitTail();
    }
    const end = Math.min(selection.to, line.to);
    const prefix = view.state.sliceDoc(line.from, selection.from);
    const after = view.state.sliceDoc(end, line.to);
    const step = continueLineAfterEnter(prefix, after, indentText);
    const from = selection.from - step.remove;
    view.dispatch({
      changes: { from, to: selection.to, insert: step.insert },
      selection: EditorSelection.cursor(from + step.cursor),
      scrollIntoView: true,
      userEvent: "input",
    });
    return true;
  };
}

const BRACKET_LANGUAGE_DATA = EditorState.languageData.of(() => [
  {
    closeBrackets: {
      brackets: ["(", "[", "{", "'", '"'],
      before: ")]}:;>",
    },
  },
]);

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "command", "embed", "hr", "img",
  "input", "keygen", "link", "meta", "param", "source", "track", "wbr",
]);

const BLOCK_TAGS = new Set([
  "applet", "blockquote", "body", "button", "div", "dl", "fieldset",
  "form", "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "head",
  "html", "iframe", "layer", "legend", "object", "ol", "p", "select",
  "table", "ul",
]);

const HTML_LANGUAGES = new Set(["html", "htmlmixed", "svg", "vue", "xml"]);

export function isHtmlTagLanguage(language: string): boolean {
  return HTML_LANGUAGES.has(language.trim().toLowerCase());
}

export interface HtmlTagCompletion {
  from: number;
  to: number;
  insert: string;
  selection: number;
}

function lineIndentAt(source: string, position: number): string {
  const lineStart = source.lastIndexOf("\n", position - 1) + 1;
  return /^[ \t]*/.exec(source.slice(lineStart, position))?.[0] ?? "";
}

function openingTagBefore(
  source: string,
  position: number,
): { start: number; name: string } | null {
  const start = source.lastIndexOf("<", position - 1);
  if (start < 0) return null;
  const before = source.slice(start, position);
  if (before.includes(">") || /^<\s*[!/?]/.test(before)) return null;
  const match = /^<([a-z][a-z0-9:-]*)\b/i.exec(before);
  if (!match) return null;
  if (/\/\s*$/.test(before)) return null;
  return { start, name: (match[1] ?? "").toLowerCase() };
}

function closingTagExists(source: string, name: string, position: number): boolean {
  return new RegExp(`</${name}\\s*>`, "i").test(source.slice(position));
}

/**
 * Complete HTML tags the way Typora does inside fenced HTML/SVG/XML code:
 * typing `>` closes the matching tag (and adds an indented body for block
 * containers), typing `/` turns `<div/` into `<div/>`, and a closing tag
 * already present after the caret stays untouched.
 */
export function completeHtmlTagInput(
  source: string,
  from: number,
  typed: string,
  indentText = "\t",
): HtmlTagCompletion | null {
  if (typed === ">") {
    const closing = /<\/([a-z][a-z0-9:-]*)\s*$/i.exec(source.slice(0, from));
    if (closing) {
      const closer = `</${closing[1]}>`;
      const following = source.slice(from, from + closer.length);
      if (following.toLowerCase() === closer.toLowerCase()) {
        return {
          from,
          to: from + closer.length,
          insert: ">",
          selection: from + 1,
        };
      }
    }
  }
  const opening = openingTagBefore(source, from);
  if (!opening) return null;
  if (typed === "/") {
    const head = source.slice(opening.start, from);
    if (/\s/.test(head.slice(opening.name.length + 1))) return null;
    return {
      from,
      to: from,
      insert: "/>",
      selection: from + 2,
    };
  }
  if (typed !== ">" || VOID_TAGS.has(opening.name)) return null;
  if (closingTagExists(source, opening.name, from)) return null;
  const baseIndent = lineIndentAt(source, opening.start);
  if (BLOCK_TAGS.has(opening.name)) {
    const innerIndent = `${baseIndent}${indentText}`;
    const insert = `>\n${innerIndent}\n${baseIndent}</${opening.name}>`;
    return {
      from,
      to: from,
      insert,
      selection: from + 1 + 1 + innerIndent.length,
    };
  }
  const insert = `></${opening.name}>`;
  return {
    from,
    to: from,
    insert,
    selection: from + 1,
  };
}

function htmlTagInputExtension(language: string, indentText: string): Extension {
  if (!isHtmlTagLanguage(language)) return [];
  return EditorView.inputHandler.of((view, from, to, text) => {
    if (view.composing || from !== to || (text !== ">" && text !== "/")) {
      return false;
    }
    const completion = completeHtmlTagInput(
      view.state.doc.toString(), from, text, indentText,
    );
    if (!completion) return false;
    view.dispatch({
      changes: {
        from: completion.from,
        to: completion.to,
        insert: completion.insert,
      },
      selection: EditorSelection.cursor(completion.selection),
      scrollIntoView: true,
      userEvent: "input.complete",
    });
    return true;
  });
}

export interface CodeInputOptions {
  language: string;
  indentText: string;
  tabSize: number;
  exitTail: (() => boolean) | null;
}

export function codeInputExtensions(options: CodeInputOptions): Extension[] {
  const indentText = options.indentText || "\t";
  return [
    BRACKET_LANGUAGE_DATA,
    closeBrackets(),
    indentUnit.of(indentText),
    EditorState.tabSize.of(options.tabSize > 0 ? options.tabSize : 4),
    Prec.high(keymap.of([
      ...closeBracketsKeymap,
      { key: "Enter", run: enterCommand(indentText, options.exitTail) },
      { key: "Shift-Enter", run: enterCommand(indentText, null) },
      {
        key: "Mod-Enter",
        run: () => (options.exitTail ? options.exitTail() : false),
      },
    ])),
    htmlTagInputExtension(options.language, indentText),
  ];
}
