import { useEffect, useRef } from "react";
import { Comment } from "@/types/comment";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { subscribeCommentLikes } from "@/services/realtime/commentLikesManager";
import { fetchCommentReactions, withReactionSummaries } from "@/lib/commentReactions";

/**
 * Keep comment reactions (comment_likes rows with an emoji) live for the
 * comments in view. Any insert/update for one of them, or any delete (deletes
 * arrive with the row id only), triggers one debounced re-read of their
 * reactions, so counts are always the database's, also after our own
 * optimistic update.
 *
 * Uses the shared global comment_likes channel.
 */
export const useCommentLikesRealtime = (
  itemId: string,
  comments: Comment[],
  setComments: (comments: Comment[]) => void
) => {
  const { user } = useGlobalAuth();
  const commentsRef = useRef(comments);
  commentsRef.current = comments;
  const setRef = useRef(setComments);
  setRef.current = setComments;

  useEffect(() => {
    if (!itemId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const ids = () => {
      const out: string[] = [];
      for (const c of commentsRef.current) {
        out.push(c.id);
        for (const r of c.replies ?? []) out.push(r.id);
      }
      return out.filter((id) => /^\d+$/.test(String(id)));
    };

    const refresh = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(async () => {
        timer = null;
        const list = ids();
        if (list.length === 0) return;
        try {
          const map = await fetchCommentReactions(list, user?.id);
          if (!cancelled) setRef.current(withReactionSummaries(commentsRef.current, map));
        } catch {
          /* best-effort; the next event or load corrects it */
        }
      }, 400);
    };

    const unsubscribe = subscribeCommentLikes((payload: any) => {
      if (payload.eventType === "DELETE") {
        refresh();
        return;
      }
      const commentId = payload.new?.comment_id;
      if (commentId != null && ids().includes(String(commentId))) refresh();
    });

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
    };
  }, [itemId, user?.id]);
};
