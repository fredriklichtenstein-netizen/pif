
import { useState } from "react";
import { ensureTermsAccepted } from "@/stores/termsStore";
import { Comment } from "@/types/comment";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import { formatCommentFromDB } from "@/hooks/item/utils/commentFormatters";
import { v4 as uuidv4 } from "uuid";
import { DEMO_MODE } from "@/config/demoMode";
import { useDemoInteractionsStore } from "@/stores/demoInteractionsStore";
import { safeParseJSON, safeStringify } from "@/utils/safeStorage";

import { useInitialCountsStore } from "@/stores/initialCountsStore";
import { mentionsStillInText, type CommentMentionPick } from "@/lib/commentMentions";

export const useCommentCreate = (
  itemId: string,
  comments: Comment[],
  setComments: (comments: Comment[]) => void,
  currentUser?: {
    id?: string;
    name?: string;
    avatar?: string;
  },
  useFallbackMode = false
) => {
  const { toast } = useToast();
  const { t } = useTranslation();
  const [isLoading, setIsLoading] = useState(false);
  const addDemoComment = useDemoInteractionsStore(state => state.addComment);

  // Format user name helper
  const formatUserName = (fullName: string): string => fullName || 'User';

  // Add a new comment (or reply when parentId is provided)
  const handleAddComment = async (
    text: string,
    parentId?: string,
    mentions?: CommentMentionPick[],
  ) => {
    if (!text.trim()) return;
    if (!currentUser || !currentUser.id) return;
    if (!DEMO_MODE && !ensureTermsAccepted()) return;

    setIsLoading(true);

    try {
      // Demo mode: add to local store (no parent threading in demo).
      if (DEMO_MODE) {
        const displayName = formatUserName(currentUser.name || 'Demo User');
        const newComment = addDemoComment(itemId, text.trim(), {
          id: currentUser.id,
          name: displayName,
          avatar: currentUser.avatar || undefined
        });

        if (parentId) {
          setComments(comments.map(c =>
            c.id === parentId ? { ...c, replies: [...c.replies, newComment] } : c
          ));
        } else {
          setComments([...comments, newComment]);
        }

        setIsLoading(false);
        return newComment;
      }

      // Fallback (offline) mode: only top-level allowed; replies require server.
      if (useFallbackMode && !parentId) {
        const displayName = formatUserName(currentUser.name || '');

        const tempComment: Comment = {
          id: `local-${uuidv4()}`,
          text: text.trim(),
          author: {
            id: currentUser.id,
            name: displayName,
            avatar: currentUser.avatar || undefined
          },
          createdAt: new Date(),
          likes: 0,
          isLiked: false,
          replies: [],
          isOwn: true,
          isPending: true
        };

        setComments([...comments, tempComment]);

        try {
          const pendingComments = safeParseJSON<any[]>(
            `pending_comments_${itemId}`,
            [],
            (v): v is any[] => Array.isArray(v),
          );
          pendingComments.push({
            id: tempComment.id,
            itemId,
            content: text.trim(),
            userId: currentUser.id,
            createdAt: new Date().toISOString()
          });
          safeStringify(`pending_comments_${itemId}`, pendingComments);
        } catch (err) {
          console.error("Failed to store pending comment in localStorage:", err);
        }


        setIsLoading(false);
        return tempComment;
      }

      const numericItemId = parseInt(itemId, 10);
      if (isNaN(numericItemId)) throw new Error(`Invalid item ID: ${itemId}`);

      let numericParentId: number | null = null;
      if (parentId) {
        const n = parseInt(parentId, 10);
        if (!isNaN(n)) numericParentId = n;
      }
      const content = text.trim();
      const tagged = mentionsStillInText(content, mentions);

      const selectCols = `
          id,
          content,
          created_at,
          user_id,
          profiles:user_id (
            id,
            first_name,
            last_name,
            avatar_url
          )
        `;

      let data: any = null;
      let error: any = null;
      if (tagged.length > 0) {
        // Tags go through add_comment, which checks each one and notifies
        // the tagged people (Trello #87). Untagged comments keep the plain
        // insert.
        const { data: newId, error: rpcError } = await (supabase.rpc as any)("add_comment", {
          p_item_id: numericItemId,
          p_content: content,
          p_parent_id: numericParentId,
          p_mentions: tagged.map((m) => m.id),
        });
        if (rpcError) throw rpcError;
        ({ data, error } = await supabase.from('comments').select(selectCols).eq('id', newId).single());
      } else {
        const insertPayload: any = {
          item_id: numericItemId,
          user_id: currentUser.id,
          content,
        };
        if (numericParentId != null) insertPayload.parent_id = numericParentId;
        ({ data, error } = await supabase.from('comments').insert(insertPayload).select(selectCols).single());
      }

      if (error) throw error;

      if (data) {
        const newComment = formatCommentFromDB(data as any, true);
        if (tagged.length > 0) newComment.mentions = tagged.map((m) => m.name);
        let added = false;

        if (parentId) {
          setComments(comments.map(c => {
            if (c.id !== parentId) return c;
            if (c.replies.some(r => r.id === newComment.id)) return c;
            added = true;
            return { ...c, replies: [...c.replies, newComment] };
          }));
        } else if (!comments.some(c => c.id === newComment.id)) {
          added = true;
          setComments([...comments, newComment]);
        }

        // Bump the shared counter for both top-level comments and replies —
        // the feed counter counts the whole thread, not just top-level
        // entries (see countAllComments in useItemComments.tsx).
        if (added) {
          const store = useInitialCountsStore.getState();
          const prev = store.counts[String(itemId)]?.commentsCount ?? comments.length;
          store.setBulkCounts([{ itemId, commentsCount: prev + 1 }]);
        }
        return newComment;
      }
    } catch (error) {
      console.error("Error adding comment:", error);
      toast({
        title: t('post.error'),
        description: t('interactions.comment_add_error'),
        variant: "destructive"
      });
    } finally {
      setIsLoading(false);
    }
  };

  return {
    handleAddComment,
    isCreating: isLoading
  };
};
