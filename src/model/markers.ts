import type { BlockAttrs, BlockNode } from "./types.ts";
import { isStrictMode } from "../parse/strict.ts";
import { splitLinePrefix, stripIndent } from "./prefix.ts";
import { expandTabs } from "../parse/commonmark.ts";

export interface HeadingMarker {
  length: number;
  level: number;
}

export function headingMarker(line: string): HeadingMarker | null {
  const match = isStrictMode()
    ? /^( {0,3})(#{1,6})(?:[ \t]+|$)/.exec(line)
    : /^( {0,3})(#{1,6})(?:[ \t]+|(?=[^#\s]|$))/.exec(line);
  if (!match) return null;
  return { length: match[0].length, level: match[2]!.length };
}

export interface QuoteMarker {
  length: number;
  depth: number;
}

export function quoteMarker(line: string): QuoteMarker | null {
  const match = /^( {0,3}> ?)+/.exec(line);
  if (!match) return null;
  const depth = (match[0].match(/>/g) ?? []).length;
  return { length: match[0].length, depth };
}

export interface ListMarkerInfo {
  indent: number;
  marker: string;
  ordered: boolean;
  prefixLength: number;
  contentStart: number;
  task: boolean;
  checked: boolean;
  number: number | null;
}

export function listMarkerInfo(line: string): ListMarkerInfo | null {
  const firstLine = line.split("\n", 1)[0] ?? line;
  const expanded = expandTabs(firstLine);
  const leadingExpanded = /^ */.exec(expanded)?.[0].length ?? 0;
  const restExpanded = expanded.slice(leadingExpanded);
  const markerMatch = /^([-+*]|\d+[.)])(?= |$)/.exec(restExpanded);
  if (!markerMatch) return null;
  const marker = markerMatch[1]!;
  const ordered = /\d/.test(marker);
  if (ordered && marker.replace(/[.)]$/, "").length > 9) return null;
  const number = ordered ? Number.parseInt(marker, 10) : null;
  const afterMarker = restExpanded.slice(marker.length);
  let spaceColumns = 0;
  while (afterMarker[spaceColumns] === " ") spaceColumns += 1;
  const afterSpaces = afterMarker.slice(spaceColumns);
  const atEnd = afterSpaces === "";
  let paddingColumns = 1;
  if (!atEnd && spaceColumns >= 1 && spaceColumns <= 4) {
    paddingColumns = spaceColumns;
  }
  const rawLead = /^[ \t]*/.exec(firstLine)?.[0] ?? "";
  const rawLeadLength = rawLead.length;
  const rawAfterMarker = firstLine.slice(rawLeadLength + marker.length);
  const rawSpace = /^[ \t]*/.exec(rawAfterMarker)?.[0] ?? "";
  const rawHasTab = rawSpace.includes("\t");
  let prefixLength = rawLeadLength + marker.length + rawSpace.length;
  if (!rawHasTab) {
    if (atEnd) {
      prefixLength = rawLeadLength + marker.length + rawSpace.length;
    } else if (spaceColumns > 4) {
      prefixLength = rawLeadLength + marker.length + 1;
    } else {
      prefixLength = rawLeadLength + marker.length + spaceColumns;
    }
  }
  let contentStart = leadingExpanded + marker.length + paddingColumns;
  let task = false;
  let checked = false;
  if (!atEnd && spaceColumns >= 1 && spaceColumns <= 4) {
    const rest = firstLine.slice(prefixLength);
    const taskMatch = /^\[([ xX])\](?:[ \t]+|$)/.exec(rest);
    if (taskMatch) {
      task = true;
      checked = taskMatch[1]!.toLowerCase() === "x";
      prefixLength += taskMatch[0].length;
      contentStart += taskMatch[0].length;
    }
  }
  return {
    indent: leadingExpanded,
    marker,
    ordered,
    prefixLength,
    contentStart,
    task,
    checked,
    number,
  };
}

export function listFirstLineContent(line: string): string | null {
  const firstLine = line.split("\n", 1)[0] ?? line;
  const expanded = expandTabs(firstLine);
  const leading = /^ */.exec(expanded)?.[0].length ?? 0;
  const rest = expanded.slice(leading);
  const markerMatch = /^([-+*]|\d+[.)])(?= |$)/.exec(rest);
  if (!markerMatch) return null;
  const afterMarker = rest.slice(markerMatch[1]!.length);
  let spaces = 0;
  while (afterMarker[spaces] === " ") spaces += 1;
  if (spaces === afterMarker.length) return "";
  if (spaces === 0) return afterMarker.replace(/^ /, "");
  if (spaces <= 4) return afterMarker.slice(spaces);
  return afterMarker.slice(1);
}
export function isHorizontalRule(line: string): boolean {
  return /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/.test(line);
}

export interface FenceInfo {
  char: string;
  length: number;
  info: string;
  line: string;
}

export function fenceStart(line: string): FenceInfo | null {
  const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match) return null;
  const info = match[3] ?? "";
  if (match[2]![0] === "`" && info.includes("`")) return null;
  return {
    char: match[2]![0]!,
    length: match[2]!.length,
    info: info.trim(),
    line,
  };
}

export function fenceEnd(line: string, open: FenceInfo): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (!match) return false;
  return match[1]![0] === open.char && match[1]!.length >= open.length;
}

export interface FenceHeaderParts {
  leading: string;
  marker: string;
  info: string;
}

export function fenceHeaderParts(source: string): FenceHeaderParts | null {
  if (source.includes("\n")) return null;
  const match = /^( {0,3})(`{3,}|~{3,})(.*)$/.exec(source);
  if (!match) return null;
  return { leading: match[1]!, marker: match[2]!, info: match[3]! };
}

export function mathFenceLine(line: string): boolean {
  return /^ {0,3}\$\$[ \t]*$/.test(line);
}

export function htmlBlockStart(line: string): boolean {
  if (/^ {0,3}\t|^ {4}/.test(line)) return false;
  const trimmed = line.trimStart();
  if (!trimmed.startsWith("<")) return false;
  if (/^<!--|^<\?|^<![A-Za-z]|^<!\[CDATA\[/.test(trimmed)) return true;
  const tag =
    /^<\/?(address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h1|h2|h3|h4|h5|h6|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul|script|pre|style|textarea)(?:[\s/>]|$)/i.exec(
      trimmed,
    );
  return Boolean(tag);
}

export interface BlockListInfo extends ListMarkerInfo {
  quoteDepth: number;
}

export function listInfoForBlock(source: string): BlockListInfo | null {
  const quote = quoteMarker(source);
  const shift = quote?.length ?? 0;
  const info = listMarkerInfo(source.slice(shift));
  if (!info) return null;
  return {
    ...info,
    prefixLength: shift + info.prefixLength,
    contentStart: shift + info.contentStart,
    quoteDepth: quote?.depth ?? 0,
  };
}

export function blockContentRange(block: BlockNode): {
  prefixLength: number;
  contentStart: number;
  contentEnd: number;
} {
  const source = block.source;
  if (block.type === "heading") {
    const firstLine = source.split("\n", 1)[0] ?? "";
    const parts = splitLinePrefix(firstLine, block.attrs);
    const marker = headingMarker(parts.content);
    if (marker) {
      const offset = parts.prefix.length;
      const contentStart = offset + marker.length;
      let contentEnd = offset + parts.content.length;
      while (
        contentEnd > contentStart &&
        /[ \t]/.test(source[contentEnd - 1] ?? "")
      ) contentEnd -= 1;
      const body = source.slice(contentStart, contentEnd);
      if (/^#+$/.test(body)) {
        contentEnd = contentStart;
      } else {
        const closing = /[ \t]+#+$/.exec(body);
        if (closing) contentEnd = contentStart + closing.index;
      }
      while (
        contentEnd > contentStart &&
        /[ \t]/.test(source[contentEnd - 1] ?? "")
      ) contentEnd -= 1;
      return {
        prefixLength: contentStart,
        contentStart,
        contentEnd,
      };
    }
    const lastNewline = source.lastIndexOf("\n");
    if (lastNewline >= 0) {
      return { prefixLength: 0, contentStart: 0, contentEnd: lastNewline };
    }
    return { prefixLength: 0, contentStart: 0, contentEnd: source.length };
  }
  if (block.type === "quote") {
    const firstLine = source.split("\n", 1)[0] ?? "";
    const listIndent = Number(block.attrs.listIndent ?? 0);
    let offset = 0;
    let content = source;
    if (listIndent > 0) {
      const stripped = stripIndent(content, listIndent);
      offset = stripped.prefix.length;
      content = stripped.content;
    }
    const marker = quoteMarker(content);
    const prefixLength = offset + (marker?.length ?? 0);
    void firstLine;
    return {
      prefixLength,
      contentStart: prefixLength,
      contentEnd: source.length,
    };
  }
  if (block.type === "listItem") {
    const info = listInfoForBlock(source);
    const prefixLength = info?.prefixLength ?? 0;
    return {
      prefixLength,
      contentStart: prefixLength,
      contentEnd: source.length,
    };
  }
  if (block.type === "footnoteDef") {
    const match = /^ {0,3}\[\^[^\]\s]+\]:[ \t]?/.exec(source);
    const prefixLength = match ? match[0].length : 0;
    return {
      prefixLength,
      contentStart: prefixLength,
      contentEnd: source.length,
    };
  }
  return { prefixLength: 0, contentStart: 0, contentEnd: source.length };
}

export function listAttrsFromLine(line: string): BlockAttrs | null {
  const info = listMarkerInfo(line);
  if (!info) return null;
  return {
    ordered: info.ordered,
    marker: info.marker,
    indent: info.indent,
    task: info.task,
    checked: info.checked,
  };
}
