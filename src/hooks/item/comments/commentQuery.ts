import { supabase } from "@/integrations/supabase/client";
import { formatCommentFromDB } from "../utils/commentFormatters";
import { Comment } from "@/types/comment";
import { getProfileEmbedColumns } from "@/services/profile/publicColumns";
import { fetchCommentReactions, reactionSummaryFor, type CommentReactionSummary } from "@/lib/commentReactions";

export async function runCommentQuery(
  numericItemId: number,
  userId?: string,
  _controller?: AbortController
): Promise<Comment[]> {
  // Comments are public (item detail has no auth gate); userId is only
  // passed when the caller has a session, so it doubles as the auth signal
  // for which columns this query may request.
  const { data, error } = await supabase
    .from('comments')
    .select(`*, profiles:user_id(${getProfileEmbedColumns(!!userId)}), comment_mentions(profiles(first_name))`)
    .eq('item_id', numericItemId)
    .order('created_at', { ascending: true });

  if (error) {
    console.error("Error in comment query:", error);
    throw error;
  }
  if (!data) return [];

  // Reactions (comment_likes rows with an emoji) + the viewer's own.
  const commentIds = data.map((c: any) => c.id);
  let reactionMap = new Map<number, CommentReactionSummary>();
  try {
    reactionMap = await fetchCommentReactions(commentIds, userId);
  } catch {
    // Counts are best-effort; the comments still show.
  }

  // Build flat list with likes/isLiked filled in.
  const flat: Array<Comment & { _parentId: number | null; _id: number }> = data.map((c: any) => {
    const base = formatCommentFromDB(c, c.user_id === userId);
    return {
      ...base,
      ...reactionSummaryFor(reactionMap, c.id),
      mentions: Array.isArray(c.comment_mentions)
        ? c.comment_mentions.map((m: any) => m?.profiles?.first_name).filter(Boolean)
        : undefined,
      _parentId: c.parent_id ?? null,
      _id: c.id,
    };
  });

  // Nest: top-level (parent_id null) keep replies populated.
  const byId = new Map<number, Comment>();
  flat.forEach((c) => {
    const { _parentId, _id, ...rest } = c;
    byId.set(_id, { ...rest, replies: [] });
  });
  const roots: Comment[] = [];
  flat.forEach((c) => {
    const node = byId.get(c._id)!;
    if (c._parentId && byId.has(c._parentId)) {
      byId.get(c._parentId)!.replies.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}
