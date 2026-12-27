const IMPORT_PATTERN =
  /@import\s+(?:url\(\s*(['"]?)([^'")]+)\1\s*\)|(['"])([^'"]+)\3)\s*([^;]*);/gi;
const URL_PATTERN = /url\(\s*(['"]?)([^'")]+)\1\s*\)/gi;

function absoluteUrl(value: string, baseUrl?: string): string {
  if (!baseUrl) return value;
  try {
    return new URL(value, baseUrl).href;
  } catch {
    return value;
  }
}

function isExternal(value: string): boolean {
  return (
    /^[a-z][a-z0-9+.-]*:/i.test(value) ||
    value.startsWith("//") ||
    value.startsWith("#")
  );
}

function resolveUrls(css: string, baseUrl?: string): string {
  if (!baseUrl) return css;
  return css.replace(URL_PATTERN, (match, quote: string, raw: string) => {
    const value = raw.trim();
    if (!value || isExternal(value) || value.startsWith("/")) return match;
    const resolved = absoluteUrl(value, baseUrl);
    const wrapper = quote || '"';
    return `url(${wrapper}${resolved}${wrapper})`;
  });
}

export async function bundleCss(
  css: string,
  baseUrl?: string,
  depth = 0,
  seen = new Set<string>(),
): Promise<string> {
  if (depth > 8) return resolveUrls(css, baseUrl);
  const imports: Array<{
    match: string;
    spec: string;
    media: string;
    index: number;
  }> = [];
  let result: RegExpExecArray | null;
  IMPORT_PATTERN.lastIndex = 0;
  while ((result = IMPORT_PATTERN.exec(css)) !== null) {
    const spec = (result[2] ?? result[4] ?? "").trim();
    if (!spec) continue;
    imports.push({
      match: result[0],
      spec,
      media: (result[5] ?? "").trim(),
      index: result.index,
    });
  }
  if (imports.length === 0) return resolveUrls(css, baseUrl);
  let output = "";
  let cursor = 0;
  for (const item of imports) {
    if (item.index < cursor) continue;
    output += css.slice(cursor, item.index);
    cursor = item.index + item.match.length;
    const target = absoluteUrl(item.spec, baseUrl);
    if (isExternal(target) && !/^https?:/i.test(target)) {
      output += item.match;
      continue;
    }
    if (seen.has(target)) {
      output += `/* skipped cyclic import: ${target} */`;
      continue;
    }
    try {
      const response = await fetch(target);
      if (!response.ok) throw new Error(String(response.status));
      const text = await response.text();
      const nextSeen = new Set(seen);
      nextSeen.add(target);
      const bundled = await bundleCss(text, target, depth + 1, nextSeen);
      output += item.media ? `@media ${item.media} {\n${bundled}\n}` : bundled;
    } catch {
      output += item.media
        ? `@import url("${target}") ${item.media};`
        : `@import url("${target}");`;
    }
  }
  output += css.slice(cursor);
  return resolveUrls(output, baseUrl);
}
