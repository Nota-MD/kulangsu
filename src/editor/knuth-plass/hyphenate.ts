import { syllables } from "@react-pdf/hyphenate/en-us";

const WORD = /[A-Za-z]+/gu;
const cache = new Map<string, number[]>();

function cutsForWord(word: string): number[] {
  const cached = cache.get(word);
  if (cached) return cached;
  const cuts: number[] = [];
  const pieces = syllables(word);
  let offset = 0;
  for (let index = 0; index < pieces.length - 1; index += 1) {
    offset += pieces[index]?.length ?? 0;
    if (offset > 0 && offset < word.length) cuts.push(offset);
  }
  cache.set(word, cuts);
  if (cache.size > 4096) {
    const first = cache.keys().next().value;
    if (first !== undefined) cache.delete(first);
  }
  return cuts;
}

export function hyphenationCuts(text: string): number[] {
  const result: number[] = [];
  for (const match of text.matchAll(WORD)) {
    const word = match[0];
    const start = match.index;
    for (const cut of cutsForWord(word)) result.push(start + cut);
  }
  return result;
}
