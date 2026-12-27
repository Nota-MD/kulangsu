import { makeBlock } from "../model/document.ts";
import {
  fenceEnd,
  fenceStart,
  headingMarker,
  listAttrsFromLine,
  listFirstLineContent,
  listInfoForBlock,
  listMarkerInfo,
  mathFenceLine,
  quoteMarker,
} from "../model/markers.ts";
import type { BlockNode, BlockType, DocumentModel } from "../model/types.ts";
import { markdownFeatures } from "./features.ts";
import {
  collectFirstListFence, fenceKind, listFenceSource, listMathSource,
  quotedFenceAt, quotedHtmlAt,
} from "./nested-blocks.ts";
import { isStrictMode } from "./strict.ts";
import {
  consumeIndentColumns, decodeInfoString, firstInfoWord, isBlankLine,
  leadingIndentColumns, stripIndentColumns,
} from "./commonmark.ts";
import { scanLinkDefinitionLines } from "./link-definition.ts";
import { htmlBlockEnd as scanHtmlBlockEnd } from "./html-block.ts";
import { parseTableBlock } from "./table.ts";
import {
  footnoteLabel, isHtmlLine, isSetextUnderline, lineBlock, rawLineAt,
  startsBlock, tableEnd,
} from "./block-line.ts";
import { frontMatterEnd } from "./block-utils.ts";
import {
  attachIndentedParagraph, listFirstNestedQuote, quotedLazyContent,
  quotedListItemContinuation,
} from "./list-continuation.ts";
export function parseDocument(markdown: string): DocumentModel {
  if (markdown === "") {
    return { blocks: [makeBlock("paragraph", "")] };
  }
  const lines = markdown.split("\n");
  if (lines.length === 1 && /^ {0,3}(?:[-+*]|\d{1,9}[.)])$/.test(lines[0]!)) {
    return { blocks: [makeBlock("paragraph", lines[0]!)] };
  }
  const blocks: BlockNode[] = [];
  const quoteListHosts = new Map<number, { id: string; contentStart: number }>();
  const listStack: Array<{ indent: number; contentStart: number }> = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    if (index === 0 && line.trim() === "---") {
      const end = frontMatterEnd(lines);
      if (end > 0) {
        blocks.push(
          makeBlock("frontMatter", lines.slice(0, end + 1).join("\n")),
        );
        index = end + 1;
        continue;
      }
    }
    let listAligned = false;
    let previousBlock = blocks[blocks.length - 1];
    for (let back = blocks.length - 1; back >= 0; back -= 1) {
      if (blocks[back]!.type !== "blank") {
        previousBlock = blocks[back]!;
        break;
      }
    }
    if (previousBlock?.type === "listItem") {
      const previousInfo = listInfoForBlock(previousBlock.source);
      const start = previousInfo?.contentStart ?? 0;
      if (
        start > 0 && leadingIndentColumns(line) >= start &&
        listAttrsFromLine(stripIndentColumns(line, start))
      ) listAligned = true;
    }
    if (
      line.trim() !== "" && leadingIndentColumns(line) >= 4 &&
      !listAligned
    ) {
      let end = index + 1;
      while (
        end < lines.length &&
        (isBlankLine(lines[end]!) || leadingIndentColumns(lines[end]!) >= 4)
      ) end += 1;
      let last = end;
      while (last > index + 1 && isBlankLine(lines[last - 1]!)) last -= 1;
      blocks.push(makeBlock("code", lines.slice(index, last).join("\n"), {
        lang: "",
        info: "",
      }));
      index = last;
      continue;
    }
    const fence = fenceStart(line);
    if (fence) {
      let end = index + 1;
      while (end < lines.length && !fenceEnd(lines[end]!, fence)) end += 1;
      const hasEnd = end < lines.length;
      const close = hasEnd ? end : lines.length - 1;
      const source = lines.slice(index, close + 1).join("\n");
      const type = fenceKind(fence.info);
      blocks.push(
        makeBlock(type, source, {
          lang: firstInfoWord(fence.info),
          info: decodeInfoString(fence.info),
        }),
      );
      index = close + 1;
      continue;
    }
    if (mathFenceLine(line)) {
      let end = index + 1;
      while (end < lines.length && !mathFenceLine(lines[end]!)) end += 1;
      if (end < lines.length) {
        blocks.push(makeBlock("math", lines.slice(index, end + 1).join("\n")));
        index = end + 1;
        continue;
      }
    }
    if (markdownFeatures().latexDelimiters && /^ {0,3}\\\[/.test(line)) {
      let end = index;
      let closed = line.includes("\\]");
      while (!closed && end + 1 < lines.length) {
        end += 1;
        if (lines[end]!.includes("\\]")) closed = true;
      }
      if (closed) {
        blocks.push(makeBlock("math", lines.slice(index, end + 1).join("\n")));
        index = end + 1;
        continue;
      }
    }
    const quotedFence = quotedFenceAt(lines, index);
    if (quotedFence) {
      const quoteDepth = Number(quotedFence.block.attrs.quoteDepth ?? 0);
      const firstLine = quotedFence.block.source.split("\n", 1)[0] ?? "";
      const qm = quoteMarker(firstLine);
      const rest = firstLine.slice(qm?.length ?? 0);
      const leading = /^[ \t]*/.exec(rest)?.[0]?.length ?? 0;
      const host = quoteListHosts.get(quoteDepth);
      if (host && leading >= host.contentStart) {
        quotedFence.block.attrs = {
          ...quotedFence.block.attrs,
          listHostId: host.id,
          listIndent: host.contentStart,
        };
      } else if (host) {
        quoteListHosts.delete(quoteDepth);
      }
      blocks.push(quotedFence.block);
      index = quotedFence.end;
      continue;
    }
    const quotedHtml = quotedHtmlAt(lines, index);
    if (quotedHtml) {
      blocks.push(quotedHtml.block);
      index = quotedHtml.end;
      continue;
    }
    if (previousBlock?.type === "listItem") {
      const cont = quotedListItemContinuation(previousBlock, line);
      if (cont?.kind === "blank") {
        let probe = index + 1;
        while (probe < lines.length && lines[probe]!.trim() === "") probe += 1;
        const next = probe < lines.length
          ? quotedListItemContinuation(previousBlock, lines[probe]!) : null;
        const attach = next?.kind === "paragraph" && !startsBlock(next.logical);
        blocks.push(makeBlock("blank", line, attach
          ? cont.attrs : { quoteDepth: cont.attrs.quoteDepth }));
        index += 1;
        continue;
      }
      if (cont && !startsBlock(cont.logical)) {
        blocks.push(makeBlock("paragraph", line, cont.attrs));
        index += 1;
        continue;
      }
    }
    if (isHtmlLine(line)) {
      const end = scanHtmlBlockEnd(lines, index);
      blocks.push(makeBlock("html", lines.slice(index, end).join("\n")));
      index = end;
      continue;
    }
    const headingFootnote = footnoteLabel(line);
    if (headingFootnote) {
      let end = index + 1;
      while (end < lines.length) {
        const next = lines[end]!;
        if (/^( {4}|\t)/.test(next)) {
          end += 1;
          continue;
        }
        if (next.trim() === "") {
          let probe = end + 1;
          while (probe < lines.length && lines[probe]!.trim() === "") probe += 1;
          if (probe < lines.length && /^( {4}|\t)/.test(lines[probe]!)) {
            end = probe;
            continue;
          }
        }
        break;
      }
      blocks.push(
        makeBlock("footnoteDef", lines.slice(index, end).join("\n"), {
          label: headingFootnote,
        }),
      );
      index = end;
      continue;
    }
    const definition = scanLinkDefinitionLines(lines, index);
    if (definition) {
      blocks.push(makeBlock("linkDef", definition.source));
      index = definition.end;
      continue;
    }
    if (!startsBlock(line)) {
      if (line.trim().toLowerCase() === "[toc]") {
        blocks.push(makeBlock("toc", line));
        index += 1;
        continue;
      }
      const end = tableEnd(lines, index);
      if (end !== null) {
        blocks.push(makeBlock("table", lines.slice(index, end).join("\n")));
        index = end;
        continue;
      }
    }
    let strictReject = false;
    if (isStrictMode()) {
      const info = listMarkerInfo(line);
      if (info) {
        while (
          listStack.length > 0 &&
          listStack[listStack.length - 1]!.indent >= info.indent
        ) {
          listStack.pop();
        }
        const parent = listStack[listStack.length - 1];
        const previousLineBlank = index > 0 && lines[index - 1]!.trim() === "";
        if (
          parent &&
          info.ordered && !previousLineBlank &&
          info.indent > parent.indent &&
          info.indent < parent.contentStart
        ) {
          strictReject = true;
          listStack.length = 0;
        } else {
          listStack.push({ indent: info.indent, contentStart: info.contentStart });
        }
      } else if (line.trim() !== "") {
        listStack.length = 0;
      }
    }
    const single = strictReject ? null : lineBlock(line);
    if (single) {
      if (single.type === "listItem" && quoteMarker(single.source)) {
        const qm = quoteMarker(single.source)!;
        const rest = single.source.slice(qm.length);
        const marker = listMarkerInfo(rest);
        if (marker) {
          quoteListHosts.set(qm.depth, {
            id: single.id,
            contentStart: marker.contentStart,
          });
        }
      } else if (single.type !== "listItem") {
        quoteListHosts.clear();
      }
      if (single.type === "listItem") {
        const info = listInfoForBlock(single.source);
        const contentStart = info?.contentStart ?? 0;
        const emptyFirstLine = !single.source.includes("\n") && !info?.task &&
          single.source.slice(info?.prefixLength ?? 0).trim() === "";
        const children: BlockNode[] = [];
        let end = index + 1;
        let sawBlank = false;
        let fenceStopped = false;
        const collected = collectFirstListFence(single.source, lines, end, contentStart);
        if (collected) {
          single.source = collected.source;
          end = collected.end;
          fenceStopped = collected.stopped;
        }
        const quoteDepthAttr = Number(single.attrs.quoteDepth ?? 0);
        const nestedQuote = listFirstNestedQuote(single.source, quoteDepthAttr);
        while (end < lines.length) {
          if (fenceStopped) break;
          const next = lines[end]!;
          if (!sawBlank && nestedQuote > 0) {
            const lazy = quotedLazyContent(next, quoteDepthAttr);
            if (lazy !== null && lazy.trim() !== "" && !startsBlock(lazy)) {
              single.source = `${single.source}\n${next}`;
              end += 1;
              continue;
            }
          }
          if (next.trim() === "") {
            if (emptyFirstLine) break;
            let probe = end + 1;
            while (probe < lines.length && lines[probe]!.trim() === "") probe += 1;
            if (probe < lines.length) {
              const candidate = lines[probe]!;
              const parts = consumeIndentColumns(candidate, contentStart);
              if (parts.consumed >= contentStart) {
                const logical = parts.content;
                const plainChild = !startsBlock(candidate) &&
                  !listAttrsFromLine(logical);
                if (
                  fenceStart(logical) || mathFenceLine(logical) ||
                  headingMarker(logical) || quoteMarker(logical) || plainChild
                ) {
                  for (let blank = end; blank < probe; blank += 1) {
                    children.push(makeBlock("blank", "", { listHostId: single.id }));
                  }
                  end = probe;
                  sawBlank = true;
                  continue;
                }
              }
            }
            break;
          }
          const parts = consumeIndentColumns(next, contentStart);
          if (parts.consumed >= contentStart) {
            const logical = parts.content;
            const nestedFence = fenceStart(logical);
            if (nestedFence) {
              const collected = listFenceSource(
                lines, end, contentStart, nestedFence,
              );
              if (collected) {
                children.push(
                  makeBlock(fenceKind(nestedFence.info), collected.source, {
                    lang: nestedFence.info.split(/\s+/, 1)[0] ?? "",
                    info: nestedFence.info,
                    listIndent: contentStart,
                    listHostId: single.id,
                  }),
                );
                end = collected.end;
                sawBlank = false;
                continue;
              }
            }
            if (logical.includes("|")) {
              const candidate = [logical];
              let tableEnd = end;
              let cursor = end + 1;
              while (cursor < lines.length) {
                const raw = lines[cursor]!;
                if (raw.trim() === "") break;
                const lineParts = consumeIndentColumns(raw, contentStart);
                if (lineParts.consumed < contentStart) break;
                if (!lineParts.content.includes("|")) break;
                candidate.push(lineParts.content);
                tableEnd = cursor;
                cursor += 1;
              }
              if (tableEnd > end && parseTableBlock(candidate.join("\n"))) {
                children.push(
                  makeBlock("table", lines.slice(end, tableEnd + 1).join("\n"), {
                    listIndent: contentStart,
                    listHostId: single.id,
                  }),
                );
                end = tableEnd + 1;
                sawBlank = false;
                continue;
              }
            }
            const nestedQuote = quoteMarker(logical);
            if (nestedQuote) {
              children.push(
                makeBlock("quote", next, {
                  depth: nestedQuote.depth,
                  listIndent: contentStart,
                  listHostId: single.id,
                }),
              );
              end += 1;
              sawBlank = false;
              continue;
            }
            const nestedHeading = headingMarker(logical);
            if (nestedHeading) {
              children.push(
                makeBlock("heading", next, {
                  level: nestedHeading.level,
                  listIndent: contentStart,
                  listHostId: single.id,
                }),
              );
              end += 1;
              sawBlank = false;
              continue;
            }
            if (mathFenceLine(logical)) {
              const collected = listMathSource(lines, end, contentStart);
              if (collected) {
                children.push(
                  makeBlock("math", collected.source, {
                    listIndent: contentStart,
                    listHostId: single.id,
                  }),
                );
                end = collected.end;
                sawBlank = false;
                continue;
              }
            }
            if (leadingIndentColumns(logical) >= 4) {
              let cursor = end;
              let last = end;
              while (cursor < lines.length) {
                const raw = lines[cursor]!;
                if (isBlankLine(raw)) {
                  cursor += 1;
                  continue;
                }
                const lineParts = consumeIndentColumns(raw, contentStart);
                if (lineParts.consumed < contentStart) break;
                if (leadingIndentColumns(lineParts.content) < 4) break;
                cursor += 1;
                last = cursor;
              }
              if (last > end) {
                children.push(makeBlock("code", lines.slice(end, last).join("\n"), {
                  lang: "", info: "",
                  listIndent: contentStart,
                  listHostId: single.id,
                }));
                end = last;
                sawBlank = false;
                continue;
              }
            }
            if (scanLinkDefinitionLines([logical], 0)) {
              children.push(makeBlock("linkDef", next, {
                listIndent: contentStart,
                listHostId: single.id,
              }));
              end += 1;
              sawBlank = false;
              continue;
            }
            if (
              !sawBlank && !single.source.includes("\n") &&
              isSetextUnderline(logical) > 0 &&
              !headingMarker(listFirstLineContent(single.source) ?? "")
            ) {
              single.source = `${single.source}\n${next}`;
              single.attrs = {
                ...single.attrs, setextLevel: isSetextUnderline(logical),
              };
              end += 1;
              continue;
            }
            if (
              startsBlock(next) || startsBlock(logical) ||
              footnoteLabel(next) !== null
            ) break;
            if (!sawBlank) {
              single.source = `${single.source}\n${next}`;
              end += 1;
              continue;
            }
            if (
              !startsBlock(rawLineAt(lines, end)) && !startsBlock(logical) &&
              sawBlank
            ) {
              let cursor = end;
              while (cursor < lines.length) {
                const raw = lines[cursor]!;
                if (raw.trim() === "") break;
                const lineParts = consumeIndentColumns(raw, contentStart);
                if (lineParts.consumed < contentStart) break;
                const lineLogical = lineParts.content;
                if (
                  cursor > end && (
                    fenceStart(lineLogical) || mathFenceLine(lineLogical) ||
                    headingMarker(lineLogical) || quoteMarker(lineLogical) ||
                    startsBlock(raw) || startsBlock(lineLogical) ||
                    footnoteLabel(raw) !== null
                  )
                ) break;
                cursor += 1;
              }
              children.push(
                makeBlock("paragraph", lines.slice(end, cursor).join("\n"), {
                  listIndent: contentStart,
                  listHostId: single.id,
                }),
              );
              end = cursor;
              sawBlank = false;
              continue;
            }
            break;
          }
          if (!sawBlank && !startsBlock(next) && footnoteLabel(next) === null) {
            single.source = `${single.source}\n${next}`;
            end += 1;
            continue;
          }
          break;
        }
        index = end;
        blocks.push(single, ...children);
        continue;
      }
      if (single.type === "quote") {
        const qm = quoteMarker(single.source);
        if (qm && previousBlock?.type === "quote") {
          const previousDepth = Number(previousBlock.attrs.depth ?? 1);
          if (previousDepth > qm.depth) {
            single.attrs = { ...single.attrs, depth: previousDepth };
          }
        }
        const rest = single.source.slice(qm?.length ?? 0);
        const isDefinition = scanLinkDefinitionLines([rest], 0) !== null;
        if (isDefinition) {
          single.attrs = { ...single.attrs, definition: true };
        }
        const plainQuote = Boolean(qm) && !isDefinition &&
          rest.trim() !== "" && !startsBlock(rest);
        if (plainQuote) {
          let lazyEnd = index + 1;
          while (lazyEnd < lines.length) {
            const next = lines[lazyEnd]!;
            if (next.trim() === "" || quoteMarker(next)) break;
            if (startsBlock(next) || footnoteLabel(next) !== null) break;
            single.source = `${single.source}\n${next}`;
            lazyEnd += 1;
          }
          index = lazyEnd;
        } else {
          index += 1;
        }
      } else {
        index += 1;
      }
      blocks.push(single);
      continue;
    }
    if (!single) {
      const attached = attachIndentedParagraph(blocks, line);
      if (attached) {
        blocks.push(attached);
        index += 1;
        continue;
      }
    }
    let end = index + 1;
    let setextLevel = 0;
    while (end < lines.length) {
      const next = lines[end]!;
      const level = isSetextUnderline(next);
      if (level > 0) {
        setextLevel = level;
        end += 1;
        break;
      }
      if (startsBlock(next, true) || footnoteLabel(next) !== null) break;
      end += 1;
    }
    if (setextLevel > 0) {
      blocks.push(makeBlock("heading", lines.slice(index, end).join("\n"), {
        level: setextLevel,
      }));
      index = end;
      continue;
    }
    blocks.push(makeBlock("paragraph", lines.slice(index, end).join("\n")));
    index = end;
  }
  return { blocks };
}
export function parseBlockSource(source: string): DocumentModel {
  return parseDocument(source);
}
export function blockTypeLabel(type: BlockType): string {
  return type;
}
