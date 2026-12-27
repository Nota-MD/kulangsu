import { markdownFeatures } from "./features.ts";

export function findBacktickRun(
  source: string,
  length: number,
  from: number,
  limit: number,
): number {
  let index = from;
  while (index < limit) {
    if (source[index] !== "`") {
      index += 1;
      continue;
    }
    let run = 0;
    while (index + run < limit && source[index + run] === "`") run += 1;
    if (run === length) return index;
    index += run;
  }
  return -1;
}

export function isWordChar(value: string | undefined): boolean {
  return !!value && /[A-Za-z0-9]/.test(value);
}

export function findDelimiter(
  source: string,
  delimiter: string,
  from: number,
  limit: number,
  single: boolean,
): number {
  for (let index = from; index < limit; index += 1) {
    if (source[index] === "\\") {
      index += 1;
      continue;
    }
    if (source[index] === "`") {
      let run = 0;
      while (index + run < limit && source[index + run] === "`") run += 1;
      const close = findBacktickRun(source, run, index + run, limit);
      if (close >= 0) index = close + run - 1;
      else index += run - 1;
      continue;
    }
    if (!source.startsWith(delimiter, index)) continue;
    if (single) {
      if (index > 0 && source[index - 1] === delimiter[0]) continue;
      if (source[index + 1] === delimiter[0]) continue;
      if (delimiter === "_") {
        if (isWordChar(source[index + 1])) continue;
        const previous = source[index - 1];
        if (!previous || /\s/.test(previous)) continue;
      }
    }
    if (delimiter[0] === "~" || delimiter[0] === "^") {
      const previous = source[index - 1];
      if (!previous || /\s/.test(previous)) continue;
    }
    return index;
  }
  return -1;
}

export function mathAt(
  source: string,
  start: number,
  limit: number,
): { end: number; contentStart: number; contentEnd: number } | null {
  if (source[start] !== "$") return null;
  if (source[start + 1] === "$") return null;
  const legacy = markdownFeatures().legacyInlineMath;
  const next = source[start + 1];
  if (!next || (!legacy && /\s/.test(next))) return null;
  let index = start + 1;
  while (index < limit && source[index] !== "\n") {
    if (source[index] === "\\") {
      index += 2;
      continue;
    }
    if (source[index] === "$") {
      if (
        index > start + 1 &&
        (legacy || !/\s/.test(source[index - 1] ?? "")) &&
        (legacy || !/[0-9]/.test(source[index + 1] ?? ""))
      ) {
        return {
          end: index + 1,
          contentStart: start + 1,
          contentEnd: index,
        };
      }
    }
    index += 1;
  }
  return null;
}

