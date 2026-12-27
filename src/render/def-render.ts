interface DefParts {
  leading: string;
  name: string;
  afterColon: string;
  destOpen: string;
  dest: string;
  destClose: string;
  gap: string;
  titleOpen: string;
  title: string;
  titleClose: string;
  trailing: string;
}

function splitParts(source: string): DefParts | null {
  const match = /^( {0,3})\[([^\]^][^\]]*)\]:(.*)$/.exec(source);
  if (!match) return null;
  const leading = match[1] ?? "";
  const name = match[2] ?? "";
  let rest = match[3] ?? "";
  const ws = /^[ \t]*/.exec(rest)?.[0] ?? "";
  const afterColon = ws;
  rest = rest.slice(ws.length);
  let destOpen = "";
  let dest = "";
  let destClose = "";
  if (rest.startsWith("<")) {
    const close = rest.indexOf(">");
    if (close < 0) return null;
    destOpen = "<";
    dest = rest.slice(1, close);
    destClose = ">";
    rest = rest.slice(close + 1);
  } else {
    const dm = /^[^\s]+/.exec(rest);
    if (!dm) return null;
    dest = dm[0];
    rest = rest.slice(dest.length);
  }
  const gap = /^[ \t]*/.exec(rest)?.[0] ?? "";
  rest = rest.slice(gap.length);
  let titleOpen = "";
  let title = "";
  let titleClose = "";
  if (rest.length > 0 && "\"'(".includes(rest[0]!)) {
    const open = rest[0]!;
    const close = open === "(" ? ")" : open;
    const end = rest.indexOf(close, 1);
    if (end < 0) return null;
    titleOpen = open;
    title = rest.slice(1, end);
    titleClose = close;
    rest = rest.slice(end + 1);
  }
  if (rest.trim() !== "") return null;
  return {
    leading,
    name,
    afterColon,
    destOpen,
    dest,
    destClose,
    gap,
    titleOpen,
    title,
    titleClose,
    trailing: rest,
  };
}

function metaSpan(doc: Document, text: string): HTMLSpanElement {
  const span = doc.createElement("span");
  span.className = "ne-meta md-meta ne-def-syntax";
  span.textContent = text;
  return span;
}

function visibleSpan(
  doc: Document,
  className: string,
  text: string,
): HTMLSpanElement {
  const span = doc.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

export function renderLinkDefinition(
  doc: Document,
  element: HTMLElement,
  source: string,
): void {
  element.replaceChildren();
  const parts = splitParts(source);
  if (!parts) {
    element.append(metaSpan(doc, source));
    return;
  }
  if (parts.leading) element.append(metaSpan(doc, parts.leading));
  element.append(metaSpan(doc, "["));
  element.append(visibleSpan(doc, "md-def-name", parts.name));
  element.append(metaSpan(doc, "]:"));
  if (parts.afterColon) element.append(doc.createTextNode(parts.afterColon));
  if (parts.destOpen) element.append(metaSpan(doc, parts.destOpen));
  const url = visibleSpan(
    doc,
    "md-def-content md-def-url md-auto-disp",
    parts.dest,
  );
  url.setAttribute("href", "#");
  element.append(url);
  if (parts.destClose) element.append(metaSpan(doc, parts.destClose));
  if (parts.gap) element.append(doc.createTextNode(parts.gap));
  if (parts.titleOpen) {
    element.append(metaSpan(doc, parts.titleOpen));
    element.append(
      visibleSpan(
        doc,
        "md-def-title md-auto-disp md-auto-hide",
        parts.title,
      ),
    );
    element.append(metaSpan(doc, parts.titleClose));
  }
  if (parts.trailing) element.append(doc.createTextNode(parts.trailing));
}
