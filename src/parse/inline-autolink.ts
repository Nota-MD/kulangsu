import { encodeHref } from "./commonmark.ts";

export interface AngleAutolink {
  end: number;
  href: string;
  label: string;
}

const URI_SCHEME = /^[A-Za-z][A-Za-z0-9+.-]{1,31}:/;
const EMAIL =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;

export function scanAngleAutolink(
  source: string,
  start: number,
  limit: number,
): AngleAutolink | null {
  if (source[start] !== "<") return null;
  let index = start + 1;
  while (index < limit && source[index] !== ">") {
    const code = source.charCodeAt(index);
    if (code <= 0x20 || code === 0x7f || source[index] === "<") return null;
    index += 1;
  }
  if (index >= limit || source[index] !== ">") return null;
  const content = source.slice(start + 1, index);
  if (!content || content.includes("\n")) return null;
  const end = index + 1;
  if (URI_SCHEME.test(content)) {
    return {
      end,
      href: encodeHref(content),
      label: content,
    };
  }
  if (EMAIL.test(content)) {
    return {
      end,
      href: encodeHref(`mailto:${content}`),
      label: content,
    };
  }
  return null;
}
