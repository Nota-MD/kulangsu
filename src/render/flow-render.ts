import { setShadowContent } from "../styles/page-style.ts";
interface FlowNode {
  id: string;
  kind: string;
  text: string;
  width: number;
  height: number;
  x: number;
  y: number;
  rank: number;
  href?: string;
}

interface FlowEdge {
  from: string;
  to: string;
  label: string;
}

interface FlowModel {
  nodes: Map<string, FlowNode>;
  order: string[];
  edges: FlowEdge[];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function normalizeKind(kind: string): string {
  const lower = kind.toLowerCase();
  if (lower === "start" || lower === "end") return lower;
  if (lower === "condition" || lower === "decision") return "condition";
  if (lower === "inputoutput" || lower === "io") return "inputoutput";
  if (lower === "subroutine" || lower === "sub") return "subroutine";
  if (lower === "parallel" || lower === "para") return "parallel";
  return "operation";
}

function addNode(model: FlowModel, id: string, kind: string, text: string): FlowNode {
  const existing = model.nodes.get(id);
  if (existing) {
    if (text) existing.text = text;
    if (kind) existing.kind = normalizeKind(kind);
    return existing;
  }
  const normalizedKind = normalizeKind(kind);
  const label = text || id;
  const lines = wrapLabel(label);
  const longest = Math.max(...lines.map((line) => line.length));
  const width = normalizedKind === "condition"
    ? Math.max(140, longest * 7.4 + 54)
    : Math.max(110, longest * 7.4 + 36) + (normalizedKind === "inputoutput" ? 26 : 0);
  const height = normalizedKind === "condition"
    ? Math.max(76, lines.length * 17 + 46)
    : Math.max(46, lines.length * 17 + 24);
  const node: FlowNode = {
    id,
    kind: normalizedKind,
    text: label,
    width,
    height,
    x: 0,
    y: 0,
    rank: 0,
  };
  model.nodes.set(id, node);
  model.order.push(id);
  return node;
}

function wrapLabel(text: string): string[] {
  const raw = text.split(/\n/);
  const output: string[] = [];
  for (const line of raw) {
    if (line.length <= 24) {
      output.push(line);
      continue;
    }
    const words = line.split(/\s+/);
    let current = "";
    for (const word of words) {
      if (!current) current = word;
      else if (`${current} ${word}`.length <= 24) current += ` ${word}`;
      else {
        output.push(current);
        current = word;
      }
    }
    if (current) output.push(current);
  }
  return output.length > 0 ? output : [""];
}

function parseModel(source: string): FlowModel {
  const model: FlowModel = { nodes: new Map(), order: [], edges: [] };
  const pendingEdges: string[] = [];
  for (const rawLine of source.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#") || line.startsWith("%%")) continue;
    const definition = /^([A-Za-z0-9_-]+)\s*=>\s*([A-Za-z]+)\s*:\s*(.*)$/.exec(line);
    if (definition) {
      const raw = (definition[3] ?? "").trim();
      const linkAt = raw.lastIndexOf(":>");
      const text = linkAt >= 0 ? raw.slice(0, linkAt).trim() : raw;
      const href = linkAt >= 0 ? raw.slice(linkAt + 2).trim() : "";
      const node = addNode(model, definition[1]!, definition[2]!, text);
      if (href && !/^(javascript|vbscript|data):/i.test(href)) node.href = href;
      continue;
    }
    if (line.includes("->")) pendingEdges.push(line);
  }
  const directionWords = new Set(["left", "right", "top", "bottom"]);
  for (const line of pendingEdges) {
    const segments = line.split("->").map((part) => part.trim()).filter(Boolean);
    if (segments.length < 2) continue;
    const parsed = segments.map((segment) => {
      const match = /^([A-Za-z0-9_-]+)(?:\(([^)]*)\))?$/.exec(segment);
      if (!match) return { id: segment, label: "" };
      const label = (match[2] ?? "").trim();
      return { id: match[1]!, label: directionWords.has(label.toLowerCase()) ? "" : label };
    });
    for (let index = 0; index < parsed.length - 1; index += 1) {
      const from = parsed[index]!;
      const to = parsed[index + 1]!;
      if (!model.nodes.has(from.id)) addNode(model, from.id, "operation", from.id);
      if (!model.nodes.has(to.id)) addNode(model, to.id, "operation", to.id);
      model.edges.push({ from: from.id, to: to.id, label: from.label });
    }
  }
  return model;
}

function assignRanks(model: FlowModel): void {
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of model.order) {
    incoming.set(id, 0);
    outgoing.set(id, []);
  }
  for (const edge of model.edges) {
    if (!model.nodes.has(edge.from) || !model.nodes.has(edge.to)) continue;
    outgoing.get(edge.from)!.push(edge.to);
    incoming.set(edge.to, (incoming.get(edge.to) ?? 0) + 1);
  }
  const queue = model.order.filter((id) => (incoming.get(id) ?? 0) === 0);
  const visited = new Set<string>();
  let maxRank = 0;
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = model.nodes.get(id)!;
    maxRank = Math.max(maxRank, node.rank);
    for (const next of outgoing.get(id) ?? []) {
      const target = model.nodes.get(next);
      if (!target) continue;
      target.rank = Math.max(target.rank, node.rank + 1);
      const remaining = (incoming.get(next) ?? 1) - 1;
      incoming.set(next, remaining);
      if (remaining <= 0) queue.push(next);
    }
  }
  for (const id of model.order) {
    if (!visited.has(id)) {
      const node = model.nodes.get(id)!;
      node.rank = Math.max(node.rank, maxRank + 1);
      maxRank = node.rank;
    }
  }
}

function layout(model: FlowModel): { width: number; height: number } {
  assignRanks(model);
  const byRank = new Map<number, FlowNode[]>();
  for (const id of model.order) {
    const node = model.nodes.get(id)!;
    const list = byRank.get(node.rank) ?? [];
    list.push(node);
    byRank.set(node.rank, list);
  }
  const ranks = Array.from(byRank.keys()).sort((a, b) => a - b);
  const gapX = 64;
  const gapY = 74;
  const marginX = 50;
  const marginY = 36;
  let maxWidth = 0;
  for (const rank of ranks) {
    const list = byRank.get(rank)!;
    const total = list.reduce((sum, node) => sum + node.width, 0) + gapX * (list.length - 1);
    maxWidth = Math.max(maxWidth, total);
  }
  const width = maxWidth + marginX * 2;
  let y = marginY;
  for (const rank of ranks) {
    const list = byRank.get(rank)!;
    const total = list.reduce((sum, node) => sum + node.width, 0) + gapX * (list.length - 1);
    let x = (width - total) / 2;
    const rowHeight = Math.max(...list.map((node) => node.height));
    for (const node of list) {
      node.x = x + node.width / 2;
      node.y = y + rowHeight / 2;
      x += node.width + gapX;
    }
    y += rowHeight + gapY;
  }
  return { width, height: y - gapY + marginY };
}

function edgePoint(node: FlowNode, tx: number, ty: number): { x: number; y: number } {
  const dx = tx - node.x;
  const dy = ty - node.y;
  if (dx === 0 && dy === 0) return { x: node.x, y: node.y };
  const hw = node.width / 2;
  const hh = node.height / 2;
  const txScale = dx === 0 ? Number.POSITIVE_INFINITY : hw / Math.abs(dx);
  const tyScale = dy === 0 ? Number.POSITIVE_INFINITY : hh / Math.abs(dy);
  const scale = Math.min(txScale, tyScale, 1);
  return { x: node.x + dx * scale, y: node.y + dy * scale };
}

function shapeMarkup(node: FlowNode): string {
  const x = node.x;
  const y = node.y;
  const w = node.width;
  const h = node.height;
  const left = x - w / 2;
  const top = y - h / 2;
  if (node.kind === "condition") {
    return `<polygon points="${x},${top} ${x + w / 2},${y} ${x},${top + h} ${left},${y}" fill="#fff4d6" stroke="#a07800" stroke-width="1.5"/>`;
  }
  if (node.kind === "start" || node.kind === "end") {
    const rx = Math.min(h / 2, 22);
    const color = node.kind === "start" ? "#e3f4e6" : "#fde8e8";
    const border = node.kind === "start" ? "#2f7a3b" : "#b43c3c";
    return `<rect x="${left}" y="${top}" width="${w}" height="${h}" rx="${rx}" fill="${color}" stroke="${border}" stroke-width="1.5"/>`;
  }
  if (node.kind === "inputoutput") {
    const slant = 14;
    return `<polygon points="${left + slant},${top} ${left + w},${top} ${left + w - slant},${top + h} ${left},${top + h}" fill="#e8f0fe" stroke="#3c6df0" stroke-width="1.5"/>`;
  }
  if (node.kind === "subroutine" || node.kind === "parallel") {
    const inner = node.kind === "subroutine" ? 10 : 0;
    let extra = "";
    if (inner > 0) {
      extra = `<line x1="${left + inner}" y1="${top}" x2="${left + inner}" y2="${top + h}" stroke="#3c6df0" stroke-width="1.2"/><line x1="${left + w - inner}" y1="${top}" x2="${left + w - inner}" y2="${top + h}" stroke="#3c6df0" stroke-width="1.2"/>`;
    } else {
      extra = `<line x1="${left}" y1="${top + 8}" x2="${left + w}" y2="${top + 8}" stroke="#3c6df0" stroke-width="1.2"/><line x1="${left}" y1="${top + h - 8}" x2="${left + w}" y2="${top + h - 8}" stroke="#3c6df0" stroke-width="1.2"/>`;
    }
    return `<rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#e8f0fe" stroke="#3c6df0" stroke-width="1.5"/>${extra}`;
  }
  return `<rect x="${left}" y="${top}" width="${w}" height="${h}" rx="2" fill="#e8f0fe" stroke="#3c6df0" stroke-width="1.5"/>`;
}

function nodeMarkup(node: FlowNode): string {
  const lines = wrapLabel(node.text);
  const lineHeight = 17;
  const startY = node.y - ((lines.length - 1) * lineHeight) / 2 + 4.5;
  const text = lines
    .map(
      (line, index) =>
        `<text x="${node.x}" y="${startY + index * lineHeight}" text-anchor="middle">${escapeXml(line)}</text>`,
    )
    .join("");
  const body = `${shapeMarkup(node)}${text}`;
  const wrapper = node.href
    ? `<a href="${escapeXml(node.href)}" target="_blank" rel="noopener">${body}</a>`
    : body;
  return `<g class="ne-flow-node" data-node="${escapeXml(node.id)}">${wrapper}</g>`;
}

function renderSvg(model: FlowModel): string {
  const size = layout(model);
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(size.width)}" height="${Math.ceil(size.height)}" viewBox="0 0 ${Math.ceil(size.width)} ${Math.ceil(size.height)}" role="img">`);
  parts.push(`<defs><marker id="ne-flow-arrow" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" fill="#4a5568"/></marker></defs>`);
  parts.push(`<g font-family='system-ui, -apple-system, "Segoe UI", sans-serif' font-size="13" fill="#1f2328">`);
  const edgeLabels: string[] = [];
  for (const edge of model.edges) {
    const from = model.nodes.get(edge.from);
    const to = model.nodes.get(edge.to);
    if (!from || !to) continue;
    const start = edgePoint(from, to.x, to.y);
    const end = edgePoint(to, from.x, from.y);
    const midX = (start.x + end.x) / 2;
    const midY = (start.y + end.y) / 2;
    let path: string;
    if (Math.abs(start.x - end.x) < 4 || Math.abs(start.y - end.y) < 4) {
      path = `M ${start.x} ${start.y} L ${end.x} ${end.y}`;
    } else {
      const controlY = end.y > start.y ? start.y + (end.y - start.y) * 0.45 : start.y;
      path = `M ${start.x} ${start.y} L ${start.x} ${controlY} L ${end.x} ${controlY} L ${end.x} ${end.y}`;
      if (end.y > start.y) {
        path = `M ${start.x} ${start.y} C ${start.x} ${midY} ${end.x} ${midY} ${end.x} ${end.y}`;
      }
    }
    parts.push(`<path d="${path}" fill="none" stroke="#4a5568" stroke-width="1.4" marker-end="url(#ne-flow-arrow)"/>`);
    if (edge.label) {
      edgeLabels.push(`<text x="${midX + 6}" y="${midY - 5}" font-size="12" fill="#4a5568">${escapeXml(edge.label)}</text>`);
    }
  }
  for (const id of model.order) {
    const node = model.nodes.get(id)!;
    parts.push(nodeMarkup(node));
  }
  parts.push(...edgeLabels);
  parts.push("</g></svg>");
  return parts.join("");
}

const flowCache = new Map<string, string>();
const flowHosts = new Map<HTMLElement, string>();
const pendingFlow = new WeakMap<HTMLElement, number>();
const flowShadowStyle = `:host { display: block; width: 100%; overflow-x: auto; padding: 6px 0; }
svg { display: block; max-width: 100%; height: auto; margin: 0 auto; }
:host(.ne-in-text-selection) svg { background: var(--select-text-bg-color, #b5d6fc); }`;
export const FLOW_RENDER_DELAY_MS = 200;

export function renderFlowSvg(source: string): { html: string; error: boolean } {
  const model = parseModel(source);
  if (model.nodes.size === 0) {
    return {
      html: '<pre class="ne-mermaid-error">Empty flowchart</pre>',
      error: true,
    };
  }
  return { html: renderSvg(model), error: false };
}

function flowHtml(source: string): string {
  const cached = flowCache.get(source);
  if (cached !== undefined) return cached;
  const html = renderFlowSvg(source).html;
  flowCache.set(source, html);
  if (flowCache.size > 120) {
    const oldest = flowCache.keys().next().value;
    if (oldest !== undefined) flowCache.delete(oldest);
  }
  return html;
}

function paintFlow(host: HTMLElement, source: string): void {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  setShadowContent(shadow, flowShadowStyle, flowHtml(source));
}

export function refreshFlowHosts(): void {
  flowCache.clear();
  for (const [host, source] of Array.from(flowHosts.entries())) {
    if (!host.isConnected) {
      flowHosts.delete(host);
      continue;
    }
    const timer = pendingFlow.get(host);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      pendingFlow.delete(host);
    }
    paintFlow(host, source);
  }
}

export function attachFlowHost(host: HTMLElement, source: string): void {
  host.classList.add("ne-flow-host", "ne-diagram-host");
  host.setAttribute("contenteditable", "false");
  host.setAttribute("data-flow-source", source);
  flowHosts.set(host, source);
  const timer = pendingFlow.get(host);
  if (timer !== undefined) window.clearTimeout(timer);
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  setShadowContent(shadow, flowShadowStyle);
  const handle = window.setTimeout(() => {
    pendingFlow.delete(host);
    if (host.isConnected) paintFlow(host, source);
  }, FLOW_RENDER_DELAY_MS);
  pendingFlow.set(host, handle);
}
