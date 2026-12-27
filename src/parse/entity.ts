import { decodeHTML } from "entities";

export interface EntityScan {
  end: number;
  decoded: string;
}

const ENTITY_PATTERN = /^&(?:#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/;

export function scanEntity(
  source: string,
  start: number,
  limit: number,
): EntityScan | null {
  if (source[start] !== "&") return null;
  const slice = source.slice(start, limit);
  const match = ENTITY_PATTERN.exec(slice);
  if (!match) return null;
  const raw = match[0];
  if (raw.length < 3) return null;
  const decoded = decodeHTML(raw);
  if (decoded === raw || decoded.length === 0) return null;
  return { end: start + raw.length, decoded };
}
