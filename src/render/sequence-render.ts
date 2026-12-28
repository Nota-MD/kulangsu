import { setShadowContent } from "../styles/page-style.ts";
interface SeqMessage {
  kind: "message";
  from: string;
  to: string;
  text: string;
  dashed: boolean;
  number?: number;
}

interface SeqActivation {
  kind: "activate" | "deactivate";
  actor: string;
}

interface SeqNote {
  kind: "note";
  position: "left" | "right" | "over";
  actors: string[];
  text: string;
}

interface SeqFrameStart {
  kind: "frameStart";
  label: string;
}

interface SeqFrameMid {
  kind: "frameMid";
  label: string;
}

interface SeqFrameEnd {
  kind: "frameEnd";
}

type SeqItem =
  | SeqMessage
  | SeqNote
  | SeqFrameStart
  | SeqFrameMid
  | SeqFrameEnd
  | SeqActivation;

interface SeqModel {
  title: string;
  participants: string[];
  labels: Map<string, string>;
  items: SeqItem[];
  autonumber: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseModel(source: string): SeqModel {
  const model: SeqModel = {
    title: "",
    participants: [],
    labels: new Map(),
    items: [],
    autonumber: false,
  };
  const addParticipant = (raw: string): string => {
    const id = raw.trim();
    if (!id) return "";
    if (!model.participants.includes(id)) model.participants.push(id);
    return id;
  };
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const title = /^(?:title\s*:|title\s+(.*))/i.exec(line);
    if (title) {
      const rawTitle = ((title[1] ?? "").trim() || line.replace(/^title\s*:\s*/i, "")).trim();
      model.title = rawTitle.replace(/^["']|["']$/g, "");
      continue;
    }
    if (/^autonumber\b/i.test(line)) {
      model.autonumber = !/\boff\b/i.test(line);
      continue;
    }
    const activation = /^(activate|deactivate)\s+(.+)$/i.exec(line);
    if (activation) {
      const actor = addParticipant(activation[2] ?? "");
      if (actor) {
        model.items.push({
          kind: activation[1]!.toLowerCase() === "activate" ? "activate" : "deactivate",
          actor,
        });
      }
      continue;
    }
    const participant = /^participant\s+(.+?)(?:\s+as\s+(.+))?$/i.exec(line);
    if (participant) {
      const id = addParticipant(participant[1] ?? "");
      if (id && participant[2]) {
        model.labels.set(id, participant[2].trim().replace(/^["']|["']$/g, ""));
      }
      continue;
    }
    const frameStart = /^(loop|alt|opt|par|critical|break)\b\s*(.*)$/i.exec(line);
    if (frameStart) {
      model.items.push({
        kind: "frameStart",
        label: `${frameStart[1]!.toLowerCase()} ${frameStart[2] ?? ""}`.trim(),
      });
      continue;
    }
    if (/^end\s*$/i.test(line)) {
      model.items.push({ kind: "frameEnd" });
      continue;
    }
    const frameMid = /^else\b\s*(.*)$/i.exec(line);
    if (frameMid) {
      model.items.push({
        kind: "frameMid",
        label: (frameMid[1] ?? "").trim() ? `else ${frameMid[1]!.trim()}` : "else",
      });
      continue;
    }
    const note = /^note\s+(left of|right of|over)\s+([^:]+):\s*(.*)$/i.exec(line);
    if (note) {
      const position = note[1]!.toLowerCase().startsWith("left")
        ? "left"
        : note[1]!.toLowerCase().startsWith("right")
          ? "right"
          : "over";
      const actors = (note[2] ?? "")
        .split(",")
        .map((item) => addParticipant(item))
        .filter(Boolean);
      if (actors.length > 0) {
        model.items.push({ kind: "note", position, actors, text: note[3] ?? "" });
      }
      continue;
    }
    const message =
      /^(.+?)\s*(-->>|->>|-->|->|-x|--x|-\)|--\))\s*([^:]+?)\s*:\s*(.*)$/.exec(line);
    if (message) {
      const from = addParticipant(message[1] ?? "");
      const to = addParticipant(message[3] ?? "");
      if (from && to) {
        model.items.push({
          kind: "message",
          from,
          to,
          text: message[4] ?? "",
          dashed: (message[2] ?? "").startsWith("--"),
        });
      }
    }
  }
  return model;
}

function sequenceTheme(): string {
  if (typeof getComputedStyle !== "function") return "simple";
  const target = document.body ?? document.documentElement;
  if (!target) return "simple";
  const value = getComputedStyle(target)
    .getPropertyValue("--sequence-theme")
    .trim()
    .replace(/^['"]|['"]$/g, "")
    .toLowerCase();
  return value === "hand" ? "hand" : "simple";
}

export function renderSequenceSvg(source: string): { html: string; error: boolean } {
  const model = parseModel(source);
  if (model.autonumber) {
    let counter = 1;
    for (const item of model.items) {
      if (item.kind === "message") item.number = counter++;
    }
  }
  if (model.participants.length === 0 && model.items.length === 0) {
    return {
      html: '<pre class="ne-mermaid-error">Empty sequence diagram</pre>',
      error: true,
    };
  }
  const theme = sequenceTheme();
  const font = theme === "hand"
    ? '"Comic Sans MS", "Chalkboard SE", cursive'
    : 'system-ui, -apple-system, "Segoe UI", sans-serif';
  const stroke = theme === "hand" ? "#6b4f3a" : "#333";
  const fill = theme === "hand" ? "#fffdf5" : "#ffffff";
  const columnWidth = 190;
  const left = 170;
  const top = 24;
  const boxWidth = 140;
  const boxHeight = 34;
  const positions = new Map<string, number>();
  model.participants.forEach((id, index) => {
    positions.set(id, left + index * columnWidth);
  });
  let y = top + (model.title ? 34 : 0) + 58;
  const rows: Array<{ item: SeqItem; y: number }> = [];
  for (const item of model.items) {
    if (item.kind === "frameStart") {
      rows.push({ item, y });
      y += 34;
      continue;
    }
    if (item.kind === "frameMid") {
      rows.push({ item, y });
      y += 26;
      continue;
    }
    if (item.kind === "frameEnd") {
      rows.push({ item, y });
      y += 18;
      continue;
    }
    if (item.kind === "activate" || item.kind === "deactivate") {
      rows.push({ item, y });
      continue;
    }
    rows.push({ item, y });
    const displayText = item.kind === "message" && item.number
      ? `${item.number}. ${item.text}` : (item.kind === "message" ? item.text : "");
    const textWidth = Math.max(60, displayText.length * 7.2);
    const lines = Math.max(1, Math.ceil(textWidth / 280));
    y += item.kind === "note" ? 34 + lines * 8 : 42 + (lines - 1) * 14;
  }
  const bottomY = y + 18;
  const height = bottomY + boxHeight + 20;
  let width = left + Math.max(0, model.participants.length - 1) * columnWidth + boxWidth + 70;
  for (const row of rows) {
    if (row.item.kind !== "message") continue;
    if (row.item.kind === "message") {
      const tx = ((positions.get(row.item.from) ?? left) + (positions.get(row.item.to) ?? left)) / 2;
      const label = row.item.number ? `${row.item.number}. ${row.item.text}` : row.item.text;
      width = Math.max(width, tx + label.length * 3.6 + 30);
    }
  }
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(height)}" viewBox="0 0 ${Math.ceil(width)} ${Math.ceil(height)}" role="img">`);
  parts.push(`<defs><marker id="ne-seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="${stroke}"/></marker></defs>`);
  parts.push(`<g font-family='${font}' font-size="13" fill="${stroke}">`);
  const frameParts: string[] = [];
  const frameStack: Array<{ label: string; startY: number; mids: Array<{ label: string; y: number }> }> = [];
  const frameLeft = Math.max(8, left - boxWidth / 2 - 8);
  const frameRight = Math.max(
    frameLeft + 80,
    left + Math.max(0, model.participants.length - 1) * columnWidth + boxWidth / 2 + 16,
  );
  const drawFrame = (
    frame: { label: string; startY: number; mids: Array<{ label: string; y: number }> },
    endY: number,
  ): void => {
    frameParts.push(`<rect x="${frameLeft}" y="${frame.startY}" width="${frameRight - frameLeft}" height="${Math.max(20, endY - frame.startY)}" fill="none" stroke="${stroke}" stroke-width="1"/>`);
    frameParts.push(`<rect x="${frameLeft}" y="${frame.startY}" width="${Math.max(40, frame.label.length * 7.4 + 16)}" height="20" fill="${fill}" stroke="${stroke}"/>`);
    frameParts.push(`<text x="${frameLeft + 8}" y="${frame.startY + 14}" font-size="12">${escapeXml(frame.label)}</text>`);
    for (const mid of frame.mids) {
      frameParts.push(`<line x1="${frameLeft}" y1="${mid.y}" x2="${frameRight}" y2="${mid.y}" stroke="${stroke}" stroke-dasharray="4 3"/>`);
      frameParts.push(`<text x="${frameLeft + 8}" y="${mid.y + 15}" font-size="12">${escapeXml(mid.label)}</text>`);
    }
  };
  for (const row of rows) {
    if (row.item.kind === "frameStart") {
      frameStack.push({ label: row.item.label, startY: row.y, mids: [] });
    } else if (row.item.kind === "frameMid") {
      frameStack[frameStack.length - 1]?.mids.push({ label: row.item.label, y: row.y });
    } else if (row.item.kind === "frameEnd") {
      const frame = frameStack.pop();
      if (frame) drawFrame(frame, row.y + 4);
    }
  }
  while (frameStack.length > 0) {
    const frame = frameStack.pop()!;
    drawFrame(frame, bottomY);
  }
  parts.push(...frameParts);
  if (model.title) {
    parts.push(`<text x="${Math.ceil(width / 2)}" y="${top + 10}" text-anchor="middle" font-size="16" font-weight="600">${escapeXml(model.title)}</text>`);
  }
  for (const id of model.participants) {
    const x = positions.get(id)!;
    parts.push(`<rect x="${x - boxWidth / 2}" y="${top + (model.title ? 34 : 0)}" width="${boxWidth}" height="${boxHeight}" rx="4" fill="${fill}" stroke="${stroke}"/>`);
    parts.push(`<text x="${x}" y="${top + (model.title ? 34 : 0) + 22}" text-anchor="middle">${escapeXml(model.labels.get(id) ?? id)}</text>`);
    parts.push(`<line x1="${x}" y1="${top + (model.title ? 34 : 0) + boxHeight}" x2="${x}" y2="${bottomY}" stroke="${stroke}" stroke-dasharray="4 3" opacity="0.7"/>`);
  }
  const activationStarts = new Map<string, number[]>();
  const activationRanges: Array<{ actor: string; start: number; end: number }> = [];
  for (const row of rows) {
    const item = row.item;
    if (item.kind === "activate") {
      const list = activationStarts.get(item.actor) ?? [];
      list.push(row.y);
      activationStarts.set(item.actor, list);
      continue;
    }
    if (item.kind === "deactivate") {
      const list = activationStarts.get(item.actor) ?? [];
      const start = list.pop();
      if (start !== undefined) {
        activationRanges.push({ actor: item.actor, start, end: Math.max(start + 12, row.y) });
      }
      continue;
    }
    if (item.kind === "frameStart" || item.kind === "frameMid" || item.kind === "frameEnd") {
      continue;
    }
    if (item.kind === "message") {
      const x1 = positions.get(item.from)!;
      const x2 = positions.get(item.to)!;
      if (x1 === x2) {
        const text = escapeXml(item.number ? `${item.number}. ${item.text}` : item.text);
        parts.push(`<path d="M ${x1} ${row.y} h 42 v 18 h -42" fill="none" stroke="${stroke}" marker-end="url(#ne-seq-arrow)" ${item.dashed ? 'stroke-dasharray="5 4"' : ""}/>`);
        parts.push(`<text x="${x1 + 48}" y="${row.y + 4}">${text}</text>`);
      } else {
        const direction = x2 > x1 ? 1 : -1;
        const startX = x1 + direction * 4;
        const endX = x2 - direction * 6;
        parts.push(`<line x1="${startX}" y1="${row.y}" x2="${endX}" y2="${row.y}" stroke="${stroke}" marker-end="url(#ne-seq-arrow)" ${item.dashed ? 'stroke-dasharray="5 4"' : ""}/>`);
        const mid = (x1 + x2) / 2;
        parts.push(`<text x="${mid}" y="${row.y - 7}" text-anchor="middle">${escapeXml(item.number ? `${item.number}. ${item.text}` : item.text)}</text>`);
      }
    } else if (item.kind === "note") {
      const actorX = item.actors.map((id) => positions.get(id) ?? left);
      const minX = Math.min(...actorX);
      const maxX = Math.max(...actorX);
      const noteWidth = Math.max(120, Math.min(300, item.text.length * 7.2 + 24));
      let nx: number;
      if (item.position === "left") nx = minX - noteWidth - 18;
      else if (item.position === "right") nx = maxX + 18;
      else nx = (minX + maxX) / 2 - noteWidth / 2;
      const clampedX = Math.max(8, nx);
      const noteHeight = 30;
      parts.push(`<rect x="${clampedX}" y="${row.y - 15}" width="${noteWidth}" height="${noteHeight}" rx="3" fill="#fff8d6" stroke="${stroke}"/>`);
      parts.push(`<text x="${clampedX + 10}" y="${row.y + 5}">${escapeXml(item.text)}</text>`);
    }
  }
  for (const range of activationRanges) {
    const x = positions.get(range.actor);
    if (x === undefined) continue;
    const end = Math.min(range.end, bottomY);
    parts.push(`<rect x="${x - 5}" y="${range.start}" width="10" height="${Math.max(10, end - range.start)}" fill="${fill}" stroke="${stroke}" stroke-width="1"/>`);
  }
  for (const id of model.participants) {
    const x = positions.get(id)!;
    parts.push(`<rect x="${x - boxWidth / 2}" y="${bottomY}" width="${boxWidth}" height="${boxHeight}" rx="4" fill="${fill}" stroke="${stroke}"/>`);
    parts.push(`<text x="${x}" y="${bottomY + 22}" text-anchor="middle">${escapeXml(model.labels.get(id) ?? id)}</text>`);
  }
  parts.push("</g></svg>");
  return { html: parts.join(""), error: false };
}

let sequenceCacheKey = "";
const sequenceCache = new Map<string, string>();
const sequenceHosts = new Map<HTMLElement, string>();
const pending = new WeakMap<HTMLElement, number>();
const shadowStyle = `:host { display: block; width: 100%; overflow-x: auto; padding: 6px 0; }
svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
:host(.ne-in-text-selection) svg { background: var(--select-text-bg-color, #b5d6fc); }`;
export const SEQUENCE_RENDER_DELAY_MS = 200;

function paint(host: HTMLElement, source: string): void {
  const theme = sequenceTheme();
  const key = `${theme}\n${source}`;
  let html = sequenceCache.get(key);
  if (html === undefined) {
    html = renderSequenceSvg(source).html;
    sequenceCache.set(key, html);
  }
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  setShadowContent(shadow, shadowStyle, html);
}

export function refreshSequenceHosts(): void {
  sequenceCache.clear();
  sequenceCacheKey = "";
  for (const [host, source] of Array.from(sequenceHosts.entries())) {
    if (!host.isConnected) {
      sequenceHosts.delete(host);
      continue;
    }
    const timer = pending.get(host);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      pending.delete(host);
    }
    paint(host, source);
  }
  void sequenceCacheKey;
}

export function attachSequenceHost(host: HTMLElement, source: string): void {
  host.classList.add("ne-sequence-host", "ne-diagram-host");
  host.setAttribute("contenteditable", "false");
  host.setAttribute("data-sequence-source", source);
  sequenceHosts.set(host, source);
  const timer = pending.get(host);
  if (timer !== undefined) window.clearTimeout(timer);
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  setShadowContent(shadow, shadowStyle);
  const handle = window.setTimeout(() => {
    pending.delete(host);
    if (host.isConnected) paint(host, source);
  }, SEQUENCE_RENDER_DELAY_MS);
  pending.set(host, handle);
}
