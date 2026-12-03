import { supabase } from "@/integrations/supabase/client";
import type { Comment } from "@/types/comment";

/**
 * Emoji reactions on comments (Trello #96). A reaction is a `comment_likes`
 * row with an `emoji` (default 👍, so old likes and installed app builds that
 * still send a plain like show as 👍). One per person per comment.
 */
export interface CommentReactionSummary {
  likes: number;
  isLiked: boolean;
  reactions: { emoji: string; count: number }[];
  myReaction: string | null;
}

const EMPTY: CommentReactionSummary = { likes: 0, isLiked: false, reactions: [], myReaction: null };

export function summarizeCommentReactions(
  rows: Array<{ comment_id: number | string; user_id: string; emoji?: string | null; created_at?: string }>,
  userId?: string,
): Map<number, CommentReactionSummary> {
  const sorted = [...rows].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
  const map = new Map<number, CommentReactionSummary>();
  for (const r of sorted) {
    const id = Number(r.comment_id);
    const emoji = r.emoji || "👍";
    const s = map.get(id) ?? { likes: 0, isLiked: false, reactions: [], myReaction: null };
    s.likes += 1;
    const g = s.reactions.find((x) => x.emoji === emoji);
    if (g) g.count += 1;
    else s.reactions.push({ emoji, count: 1 });
    if (userId && r.user_id === userId) {
      s.isLiked = true;
      s.myReaction = emoji;
    }
    map.set(id, s);
  }
  return map;
}

export function reactionSummaryFor(map: Map<number, CommentReactionSummary>, commentId: string | number) {
  return map.get(Number(commentId)) ?? EMPTY;
}

export async function fetchCommentReactions(commentIds: Array<string | number>, userId?: string) {
  const ids = commentIds.map(Number).filter((n) => !Number.isNaN(n));
  if (ids.length === 0) return new Map<number, CommentReactionSummary>();
  const { data, error } = await (supabase as any)
    .from("comment_likes")
    .select("comment_id, user_id, emoji, created_at")
    .in("comment_id", ids);
  if (error) throw error;
  return summarizeCommentReactions(Array.isArray(data) ? data : [], userId);
}

/** The viewer's reaction changes from `from` to `to` (null = none). */
export function applyMyReaction(c: Comment, to: string | null): Comment {
  const from = c.myReaction ?? (c.isLiked ? "👍" : null);
  if (from === to) return c;
  let reactions = (c.reactions ?? (c.likes > 0 ? [{ emoji: "👍", count: c.likes }] : [])).map((g) => ({ ...g }));
  if (from) {
    reactions = reactions
      .map((g) => (g.emoji === from ? { ...g, count: g.count - 1 } : g))
      .filter((g) => g.count > 0);
  }
  if (to) {
    const g = reactions.find((x) => x.emoji === to);
    if (g) g.count += 1;
    else reactions.push({ emoji: to, count: 1 });
  }
  const likes = Math.max(0, c.likes + (to ? 1 : 0) - (from ? 1 : 0));
  return { ...c, reactions, likes, isLiked: !!to, myReaction: to };
}

/** Write fresh summaries into a comment tree (two levels). */
export function withReactionSummaries(list: Comment[], map: Map<number, CommentReactionSummary>): Comment[] {
  const apply = (c: Comment): Comment => ({ ...c, ...reactionSummaryFor(map, c.id) });
  return list.map((c) => ({ ...apply(c), replies: (c.replies ?? []).map(apply) }));
}
