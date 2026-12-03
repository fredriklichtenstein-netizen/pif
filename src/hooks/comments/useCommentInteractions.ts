
import { Comment } from "@/types/comment";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { DEMO_MODE } from "@/config/demoMode";
import { applyMyReaction } from "@/lib/commentReactions";

export const useCommentInteractions = (
  comments: Comment[],
  setComments: (comments: Comment[]) => void,
  currentUser?: { id?: string; name?: string; avatar?: string; }
) => {
  const { toast } = useToast();
  const { t } = useTranslation();
  const { user } = useGlobalAuth();

  // Find a comment by id, walking into replies (two levels max).
  const findComment = (id: string): { parentId: string | null; comment: Comment } | null => {
    for (const c of comments) {
      if (c.id === id) return { parentId: null, comment: c };
      const r = c.replies?.find(r => r.id === id);
      if (r) return { parentId: c.id, comment: r };
    }
    return null;
  };

  const updateCommentInTree = (id: string, updater: (c: Comment) => Comment) => {
    setComments(comments.map(c => {
      if (c.id === id) return updater(c);
      if (c.replies?.some(r => r.id === id)) {
        return { ...c, replies: c.replies.map(r => r.id === id ? updater(r) : r) };
      }
      return c;
    }));
  };

  /**
   * React to a comment (Trello #96). `emoji` sets or changes the viewer's
   * reaction; the same emoji again, or null, removes it. Without an emoji it
   * toggles 👍 (the old like).
   */
  const handleLikeComment = async (commentId: string, emoji?: string | null) => {
    const found = findComment(commentId);
    if (!found) return;
    const mine = found.comment.myReaction ?? (found.comment.isLiked ? "👍" : null);
    const target: string | null =
      emoji === undefined ? (mine ? null : "👍") : emoji === null || emoji === mine ? null : emoji;

    if (DEMO_MODE) {
      updateCommentInTree(commentId, (c) => applyMyReaction(c, target));
      return;
    }

    if (!user?.id) {
      toast({ title: t('comments.login_to_comment'), variant: "default" });
      return;
    }

    updateCommentInTree(commentId, (c) => applyMyReaction(c, target));

    try {
      const numericId = parseInt(commentId, 10);
      if (isNaN(numericId)) throw new Error("Invalid comment id");
      const db = supabase as any;

      if (target === null) {
        const { error } = await db
          .from('comment_likes')
          .delete()
          .eq('comment_id', numericId)
          .eq('user_id', user.id);
        if (error) throw error;
      } else if (mine) {
        const { error } = await db
          .from('comment_likes')
          .update({ emoji: target })
          .eq('comment_id', numericId)
          .eq('user_id', user.id);
        if (error) throw error;
      } else {
        const { error } = await db
          .from('comment_likes')
          .insert({ comment_id: numericId, user_id: user.id, emoji: target });
        // Ignore unique-violation duplicates.
        if (error && (error as any).code !== '23505') throw error;
      }
    } catch (err) {
      console.error("comment reaction failed, reverting:", err);
      updateCommentInTree(commentId, (c) => applyMyReaction(c, mine));
      toast({ title: t('messages.react_failed'), variant: "destructive" });
    }
  };

  // Reply handler is intentionally a no-op here; the panel routes replies
  // through useCommentCreate (DB-backed) so they persist + go realtime.
  const handleReplyToComment = (_commentId: string, _text: string) => {
    /* handled at the panel level */
  };

  // No-op: the actual report flow runs through ReportPostDialog, which
  // shows its own success toast only after a successful submission.
  const handleReportComment = (_commentId: string) => {};

  return { handleLikeComment, handleReplyToComment, handleReportComment };
};
