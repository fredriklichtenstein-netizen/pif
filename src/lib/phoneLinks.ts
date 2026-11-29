/**
 * Finds phone numbers in chat text so they can be tapped to call (Trello #138).
 * Chats only, not comments: comments are public (decided 2026-11-29). Also the
 * pickup-details system message, which can carry the giver's shared number.
 *
 * Matches Swedish numbers written with a leading 0 (070-123 45 67, 08-12 34 56)
 * and international ones (+46 70 123 45 67, 0046 70 123 45 67). Single spaces
 * or dashes may separate digits. The digit count is capped per prefix so a
 * number can't swallow a following quantity ("0701234567 3 st").
 */
const PHONE_RE = /(?<![\d+])(?:(?:\+|00)[1-9]\d{0,2}(?:[\s-]?\d){6,11}|0[1-9](?:[\s-]?\d){5,8})(?!\d)/g;

export type TextSegment = { type: "text"; text: string } | { type: "phone"; text: string; href: string };

export function phoneHref(raw: string): string {
  const digits = raw.replace(/[^\d+]/g, "");
  return `tel:${digits.startsWith("00") ? `+${digits.slice(2)}` : digits}`;
}

export function splitPhoneNumbers(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(PHONE_RE)) {
    const start = match.index ?? 0;
    if (start > last) segments.push({ type: "text", text: text.slice(last, start) });
    segments.push({ type: "phone", text: match[0], href: phoneHref(match[0]) });
    last = start + match[0].length;
  }
  if (last < text.length) segments.push({ type: "text", text: text.slice(last) });
  return segments;
}
