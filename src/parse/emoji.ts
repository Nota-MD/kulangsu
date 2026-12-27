import { EMOJI_DATA } from "./emoji-data.ts";

const LEGACY_EMOJI: Readonly<Record<string, string>> = {
  smile: "\u{1F604}",
  smiley: "\u{1F603}",
  grinning: "\u{1F601}",
  grin: "\u{1F600}",
  laughing: "\u{1F606}",
  joy: "\u{1F602}",
  rofl: "\u{1F923}",
  wink: "\u{1F609}",
  blush: "\u{1F60A}",
  heart_eyes: "\u{1F60D}",
  kissing_heart: "\u{1F618}",
  relaxed: "\u{263A}\u{FE0F}",
  yum: "\u{1F60B}",
  stuck_out_tongue: "\u{1F61B}",
  stuck_out_tongue_winking_eye: "\u{1F61C}",
  thinking: "\u{1F914}",
  neutral_face: "\u{1F610}",
  expressionless: "\u{1F611}",
  sweat_smile: "\u{1F605}",
  cry: "\u{1F622}",
  sob: "\u{1F62D}",
  angry: "\u{1F620}",
  rage: "\u{1F621}",
  sunglasses: "\u{1F60E}",
  nerd_face: "\u{1F913}",
  upside_down_face: "\u{1F643}",
  partying_face: "\u{1F973}",
  hug: "\u{1F917}",
  facepalm: "\u{1F926}",
  shrug: "\u{1F937}",
  tada: "\u{1F389}",
  thumbsup: "\u{1F44D}",
  "+1": "\u{1F44D}",
  thumbsdown: "\u{1F44E}",
  "-1": "\u{1F44E}",
  ok_hand: "\u{1F44C}",
  clap: "\u{1F44F}",
  wave: "\u{1F44B}",
  pray: "\u{1F64F}",
  muscle: "\u{1F4AA}",
  fire: "\u{1F525}",
  star: "\u{2B50}",
  sparkles: "\u{2728}",
  heart: "\u{2764}\u{FE0F}",
  broken_heart: "\u{1F494}",
  blue_heart: "\u{1F499}",
  green_heart: "\u{1F49A}",
  yellow_heart: "\u{1F49B}",
  purple_heart: "\u{1F49C}",
  check: "\u{2714}\u{FE0F}",
  white_check_mark: "\u{2705}",
  heavy_check_mark: "\u{2714}\u{FE0F}",
  x: "\u{274C}",
  warning: "\u{26A0}\u{FE0F}",
  question: "\u{2753}",
  exclamation: "\u{2757}",
  bulb: "\u{1F4A1}",
  rocket: "\u{1F680}",
  bug: "\u{1F41B}",
  book: "\u{1F4D6}",
  memo: "\u{1F4DD}",
  pencil: "\u{1F4DD}",
  pencil2: "\u{270F}\u{FE0F}",
  link: "\u{1F517}",
  lock: "\u{1F512}",
  unlock: "\u{1F513}",
  key: "\u{1F511}",
  mag: "\u{1F50D}",
  bell: "\u{1F514}",
  coffee: "\u{2615}",
  pizza: "\u{1F355}",
  apple: "\u{1F34E}",
  sun: "\u{2600}\u{FE0F}",
  moon: "\u{1F314}",
  cloud: "\u{2601}\u{FE0F}",
  umbrella: "\u{2614}",
  snowflake: "\u{2744}\u{FE0F}",
  zap: "\u{26A1}",
  boom: "\u{1F4A5}",
  "100": "\u{1F4AF}",
  eyes: "\u{1F440}",
  innocent: "\u{1F607}",
  smiling_imp: "\u{1F608}",
  shushing_face: "\u{1F92B}",
  confused: "\u{1F615}",
  worried: "\u{1F61F}",
  disappointed: "\u{1F61E}",
  grimacing: "\u{1F62C}",
  sleeping: "\u{1F634}",
  mask: "\u{1F637}",
  dog: "\u{1F436}",
  cat: "\u{1F431}",
  mouse: "\u{1F42D}",
  octocat: "\u{1F419}",
  tada_alt: "\u{1F38A}",
  gift: "\u{1F381}",
  trophy: "\u{1F3C6}",
  medal: "\u{1F3C5}",
  hourglass: "\u{231B}",
  watch: "\u{231A}",
  phone: "\u{260E}\u{FE0F}",
  email: "\u{1F4E7}",
  inbox_tray: "\u{1F4E5}",
  outbox_tray: "\u{1F4E4}",
  package: "\u{1F4E6}",
  file_folder: "\u{1F4C1}",
  open_file_folder: "\u{1F4C2}",
  page_facing_up: "\u{1F4C4}",
  calendar: "\u{1F4C6}",
  chart_with_upwards_trend: "\u{1F4C8}",
  bar_chart: "\u{1F4CA}",
  pushpin: "\u{1F4CC}",
  paperclip: "\u{1F4CE}",
  scissors: "\u{2702}\u{FE0F}",
};

function buildEmoji(): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of EMOJI_DATA.split(";")) {
    const divider = entry.indexOf("|");
    if (divider <= 0) continue;
    const name = entry.slice(0, divider);
    const codes = entry.slice(divider + 1).split(",");
    let value = "";
    let valid = true;
    for (const code of codes) {
      const point = Number.parseInt(code, 16);
      if (!Number.isFinite(point) || point < 0 || point > 0x10ffff) {
        valid = false;
        break;
      }
      value += String.fromCodePoint(point);
    }
    if (valid && value) map[name] = value;
  }
  for (const [name, value] of Object.entries(LEGACY_EMOJI)) {
    map[name] = value;
  }
  return map;
}

export const EMOJI: Readonly<Record<string, string>> = buildEmoji();
