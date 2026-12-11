import { splitPhoneNumbers } from "@/lib/phoneLinks";

/**
 * Finds web links and phone numbers in chat text so they can be tapped
 * (Trello #155: "skrivna länkar i meddelanden blev klickbara").
 * Chats only, not comments: comments are public, and clickable links there
 * invite spam (same reasoning as phone numbers, decided 2026-11-29).
 *
 * A link starts with http://, https:// or www. Bare domains ("pif.today")
 * are left as text: too many false hits on ordinary words with a dot.
 * Trailing punctuation that ends a sentence (".", ",", "!", "?", ":", ";",
 * quotes) is not part of the link, and neither is a closing bracket that has
 * no opening one inside the link ("(se https://x.se/a)").
 */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"]+/gi;
const TRAILING = /[.,!?:;'"’”»]+$/;

export type ChatSegment =
  | { type: "text"; text: string }
  | { type: "phone"; text: string; href: string }
  | { type: "url"; text: string; href: string };

function trimUrl(raw: string): string {
  let url = raw;
  for (;;) {
    const before = url;
    url = url.replace(TRAILING, "");
    for (const [open, close] of [["(", ")"], ["[", "]"], ["{", "}"]]) {
      while (url.endsWith(close) && url.split(close).length > url.split(open).length) {
        url = url.slice(0, -1);
      }
    }
    if (url === before) return url;
  }
}

/** The href for a matched link, or null if it isn't a safe http(s) URL. */
export function webHref(text: string): string | null {
  const candidate = /^www\./i.test(text) ? `https://${text}` : text;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function splitWebLinks(text: string): ChatSegment[] {
  const segments: ChatSegment[] = [];
  let last = 0;
  for (const match of text.matchAll(URL_RE)) {
    const start = match.index ?? 0;
    const linkText = trimUrl(match[0]);
    const href = linkText.length > 4 ? webHref(linkText) : null;
    if (!href) continue;
    if (start > last) segments.push({ type: "text", text: text.slice(last, start) });
    segments.push({ type: "url", text: linkText, href });
    last = start + linkText.length;
  }
  if (last < text.length) segments.push({ type: "text", text: text.slice(last) });
  return segments;
}

/** Links first, then phone numbers in the remaining text (digits inside a link stay part of it). */
export function splitChatText(text: string): ChatSegment[] {
  return splitWebLinks(text).flatMap((seg): ChatSegment[] => (seg.type === "text" ? splitPhoneNumbers(seg.text) : [seg]));
}
