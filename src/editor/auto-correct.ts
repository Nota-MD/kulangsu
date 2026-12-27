import { isRawBlockType } from "../model/block-types.ts";
import { lexInline } from "../parse/inline-lexer.ts";
import { replaceBlockSource, type CommandOutcome } from "./block-commands.ts";

const WORDS: Readonly<Record<string, string>> = {
  teh: "the",
  adn: "and",
  taht: "that",
  thier: "their",
  wich: "which",
  freind: "friend",
  recieve: "receive",
  recieved: "received",
  beleive: "believe",
  acheive: "achieve",
  foriegn: "foreign",
  occured: "occurred",
  occuring: "occurring",
  untill: "until",
  immediatly: "immediately",
  seperate: "separate",
  seperated: "separated",
  definately: "definitely",
  enviroment: "environment",
  goverment: "government",
  knowlege: "knowledge",
  langauge: "language",
  happend: "happened",
  experiance: "experience",
  diffrent: "different",
  calender: "calendar",
  truely: "truly",
  usefull: "useful",
  accomodate: "accommodate",
  neccessary: "necessary",
  necesary: "necessary",
  succesful: "successful",
  tommorow: "tomorrow",
  tommorrow: "tomorrow",
  whereever: "wherever",
  maintainance: "maintenance",
  persistant: "persistent",
  priviledge: "privilege",
  recommand: "recommend",
  relevent: "relevant",
  strenght: "strength",
  because: "because",
  becuase: "because",
  realy: "really",
  dont: "don't",
  doesnt: "doesn't",
  didnt: "didn't",
  isnt: "isn't",
  wasnt: "wasn't",
  werent: "weren't",
  arent: "aren't",
  havent: "haven't",
  hasnt: "hasn't",
  hadnt: "hadn't",
  couldnt: "couldn't",
  wouldnt: "wouldn't",
  shouldnt: "shouldn't",
  youre: "you're",
  theyre: "they're",
  weve: "we've",
  thats: "that's",
  whats: "what's",
  theres: "there's",
  heres: "here's",
  wheres: "where's",
};

export function replaceAutoCorrectWord(word: string): string | null {
  const corrected = WORDS[word.toLowerCase()];
  if (!corrected) return null;
  if (word === word.toLowerCase()) return corrected;
  if (word === word.toUpperCase()) return corrected.toUpperCase();
  const first = word[0]!;
  const tail = word.slice(1);
  if (first === first.toUpperCase() && tail === tail.toLowerCase()) {
    return first + corrected.slice(1);
  }
  return null;
}

export function autoCorrectOutcome(
  doc: import("../model/types.ts").DocumentModel,
  blockId: string,
  offset: number,
  key: string,
): CommandOutcome | null {
  if (key !== " ") return null;
  const block = doc.blocks.find((item) => item.id === blockId);
  if (!block || isRawBlockType(block.type)) return null;
  const at = Math.max(0, Math.min(block.source.length, offset));
  const before = block.source.slice(0, at);
  const match = /([A-Za-z][A-Za-z']*)$/.exec(before);
  if (!match) return null;
  const word = match[1]!;
  const corrected = replaceAutoCorrectWord(word);
  if (!corrected || corrected === word) return null;
  const start = at - word.length;
  const tokens = lexInline(block.source);
  const blocked = tokens.some((token) =>
    (token.type === "code" || token.type === "inlineMath" ||
      token.type === "html" || token.type === "autolink") &&
    token.start < at && start < token.end,
  );
  if (blocked) return null;
  if (block.type === "table") {
    const model = lexInline(block.source).find((token) =>
      token.type === "code" && token.start < at && start < token.end,
    );
    if (model) return null;
  }
  const inserted = `${corrected}${key}`;
  const nextSource =
    `${block.source.slice(0, start)}${inserted}${block.source.slice(at)}`;
  return replaceBlockSource(
    doc,
    blockId,
    nextSource,
    start + inserted.length,
  );
}
