import { supabase } from "@/integrations/supabase/client";

/**
 * Tagging people in comments (Trello #87). A tag is "@" + the person's first
 * name in the text (first name only: last names are hidden from signed-out
 * viewers, and comments are public), plus the person's id sent to
 * add_comment, which checks it. Only the post's owner, people who commented
 * and people who showed interest can be tagged — never people who only
 * saved the post (saves are private).
 */

export interface CommentMentionPick {
  id: string;
  /** The first name as inserted after "@". */
  name: string;
}

export interface MentionCandidate {
  id: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  isOwner: boolean;
}

export async function fetchMentionCandidates(itemId: number): Promise<MentionCandidate[]> {
  const { data, error } = await (supabase.rpc as any)("get_mention_candidates", { p_item_id: itemId });
  if (error || !Array.isArray(data)) return [];
  return data
    .filter((r: any) => r?.user_id && (r.first_name || "").trim())
    .map((r: any) => ({
      id: String(r.user_id),
      firstName: String(r.first_name).trim(),
      lastName: String(r.last_name ?? "").trim(),
      avatarUrl: r.avatar_url ?? null,
      isOwner: !!r.is_owner,
    }));
}

/** The tags whose "@name" is still in the text, one per person. */
export function mentionsStillInText(text: string, picks?: CommentMentionPick[]): CommentMentionPick[] {
  if (!picks?.length) return [];
  const seen = new Set<string>();
  const out: CommentMentionPick[] = [];
  for (const p of picks) {
    if (seen.has(p.id)) continue;
    if (!text.includes(`@${p.name}`)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

/**
 * The "@query" being typed right before the caret, if any: "@" at the start
 * or after whitespace, then up to 30 characters without a line break or a
 * second "@".
 */
export function activeMentionQuery(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > 30 || /[\n@]/.test(query)) return null;
  // A finished tag followed by a space and more words isn't a query any more.
  if (/\s\S*\s/.test(query)) return null;
  return { start: at, query };
}

export function filterCandidates(all: MentionCandidate[], query: string): MentionCandidate[] {
  const q = query.trim().toLowerCase();
  if (!q) return all.slice(0, 8);
  return all
    .filter((c) => `${c.firstName} ${c.lastName}`.toLowerCase().includes(q))
    .slice(0, 8);
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Splits comment text into plain parts and "@name" tags of the given names. */
export function splitMentions(text: string, names?: string[]): Array<{ text: string; mention: boolean }> {
  const list = [...new Set((names ?? []).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!list.length) return [{ text, mention: false }];
  const re = new RegExp(`@(?:${list.map(escapeRegExp).join("|")})(?![\\p{L}\\p{N}])`, "gu");
  const parts: Array<{ text: string; mention: boolean }> = [];
  let last = 0;
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0;
    if (i > last) parts.push({ text: text.slice(last, i), mention: false });
    parts.push({ text: m[0], mention: true });
    last = i + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), mention: false });
  return parts;
}
