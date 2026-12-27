export interface AutolinkMatch {
  end: number;
  href: string;
}

function isValidDomain(host: string): boolean {
  const parts = host.split(".");
  if (parts.length < 2) return false;
  for (const part of parts) {
    if (!part || !/^[A-Za-z0-9_-]+$/.test(part)) return false;
  }
  const last = parts[parts.length - 1]!;
  const beforeLast = parts[parts.length - 2]!;
  return !last.includes("_") && !beforeLast.includes("_");
}

function trimAutolinkEnd(value: string): string {
  let end = value.length;
  const trailing =
    "?!.,:*_~\uFF01\uFF1F\u3002\uFF0C\uFF1A\uFF1B\u3001\uFF09\u3011\u300B\u300D\u300F\u2026";
  while (end > 0) {
    const last = value[end - 1]!;
    if (trailing.includes(last)) {
      end -= 1;
      continue;
    }
    if (last === ")") {
      let opens = 0;
      let closes = 0;
      for (let index = 0; index < end; index += 1) {
        if (value[index] === "(") opens += 1;
        if (value[index] === ")") closes += 1;
      }
      if (closes > opens) {
        end -= 1;
        continue;
      }
    }
    if (last === ";") {
      const entity = /&[A-Za-z0-9]+;$/.exec(value.slice(0, end));
      if (entity) {
        end -= entity[0].length;
        continue;
      }
    }
    break;
  }
  return value.slice(0, end);
}

function scanCandidate(source: string, start: number, limit: number): number {
  let cursor = start;
  while (cursor < limit) {
    const char = source[cursor]!;
    if (/\s/.test(char) || char === "<") break;
    cursor += 1;
  }
  return cursor;
}

function previousAllowsUrl(source: string, index: number, from: number): boolean {
  if (index <= from) return true;
  const previous = source[index - 1]!;
  return /\s/.test(previous) || "*_~(".includes(previous);
}

function hostOfUrl(candidate: string, schemeLength: number): string {
  let cursor = schemeLength;
  while (cursor < candidate.length) {
    const char = candidate[cursor]!;
    if (char === "/" || char === "?" || char === "#") break;
    cursor += 1;
  }
  return candidate.slice(schemeLength, cursor);
}

function urlAutolinkAt(
  source: string,
  index: number,
  from: number,
  to: number,
): AutolinkMatch | null {
  if (!previousAllowsUrl(source, index, from)) return null;
  const rest = source.slice(index, to);
  const scheme = /^(?:https?:\/\/|ftp:\/\/)/i.exec(rest);
  if (scheme) {
    const candidate = trimAutolinkEnd(
      source.slice(index, scanCandidate(source, index, to)),
    );
    if (candidate.length <= scheme[0].length) return null;
    const host = hostOfUrl(candidate, scheme[0].length);
    if (!isValidDomain(host)) return null;
    return { end: index + candidate.length, href: candidate };
  }
  if (!/^www\./i.test(rest)) return null;
  const candidate = trimAutolinkEnd(
    source.slice(index, scanCandidate(source, index, to)),
  );
  if (candidate.length <= 4) return null;
  const remainder = candidate.slice(4);
  const hostPart = remainder.split(/[/?#]/, 1)[0] ?? "";
  if (!hostPart.includes(".") || !isValidDomain(hostPart)) return null;
  return { end: index + candidate.length, href: `http://${candidate}` };
}

function emailAutolinkAt(
  source: string,
  index: number,
  to: number,
): AutolinkMatch | null {
  const previous = index > 0 ? source[index - 1]! : "";
  if (previous && /[A-Za-z0-9._+-]/.test(previous)) return null;
  const rest = source.slice(index, to);
  const match =
    /^[A-Za-z0-9._+-]+@[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+/.exec(rest);
  if (!match) return null;
  let raw = match[0];
  if (raw.endsWith("-") || raw.endsWith("_")) return null;
  const next = source[index + raw.length] ?? "";
  if (next === "-" || next === "_") return null;
  if (raw.endsWith(".")) raw = raw.slice(0, -1);
  if (!raw.includes("@")) return null;
  const at = raw.indexOf("@");
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  if (!local || !isValidDomain(domain)) return null;
  return { end: index + raw.length, href: `mailto:${raw}` };
}

export function autolinkAt(
  source: string,
  index: number,
  from: number,
  to: number,
): AutolinkMatch | null {
  const char = source[index];
  if (!char) return null;
  const url = urlAutolinkAt(source, index, from, to);
  if (url) return url;
  if (/[A-Za-z0-9._+-]/.test(char)) {
    return emailAutolinkAt(source, index, to);
  }
  return null;
}
