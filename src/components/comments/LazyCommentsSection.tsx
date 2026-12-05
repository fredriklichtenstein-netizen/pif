
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { useLazyComments } from "@/hooks/comments/useLazyComments";
import { useCommentActions } from "@/hooks/comments/useCommentActions";
import { useCommentRealtime } from "@/hooks/comments/useCommentRealtime";
import { useCommentLikesRealtime } from "@/hooks/comments/useCommentLikesRealtime";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { useCachedProfile } from "@/hooks/profile/useCachedProfile";
import { resolveDisplayName } from "@/utils/displayName";
import { CommentsPanel } from "./CommentsPanel";
import { CommentsBannerSection } from "./CommentsBannerSection";
import { ReportPostDialog } from "@/components/item/ReportPostDialog";
import type { Comment } from "@/types/comment";
import type { CommentMentionPick } from "@/lib/commentMentions";
import { CommentMentionProvider } from "./CommentMentionContext";

interface LazyCommentsSectionProps {
  itemId: string;
  isVisible: boolean;
  onClose?: () => void;
}

export function LazyCommentsSection({ 
  itemId,
  isVisible,
  onClose
}: LazyCommentsSectionProps) {
  const { user } = useGlobalAuth();
  const {
    comments,
    setComments,
    isLoading,
    error,
    refreshComments,
    isInitialized,
    useFallbackMode
  } = useLazyComments(itemId);

  // Tracks the most recently added comment id so we can smoothly scroll to
  // it -- also seeded from ?comment=<id> so a notification link lands
  // directly on (and highlights) the comment/reply it refers to.
  const [searchParams] = useSearchParams();
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(
    searchParams.get("comment"),
  );
  const [reportTarget, setReportTarget] = useState<
    { id: string; text: string; authorId?: string; authorName?: string } | null
  >(null);

  const findComment = (id: string): Comment | undefined => {
    for (const c of comments as Comment[]) {
      if (c.id === id) return c;
      const r = c.replies?.find((r) => r.id === id);
      if (r) return r;
    }
    return undefined;
  };

  const handleReportCommentOpen = (commentId: string) => {
    const c = findComment(String(commentId));
    setReportTarget({
      id: String(commentId),
      text: c?.text ?? "",
      authorId: c?.author?.id,
      authorName: c?.author?.name,
    });
  };

  useEffect(() => {
    if (!isVisible) return;
    refreshComments();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isVisible, itemId]);

  const { profile: cachedProfile } = useCachedProfile(user?.id);
  const emailPrefix = user?.email ? user.email.split('@')[0] : 'User';
  const displayName = user ? resolveDisplayName(cachedProfile, emailPrefix) : 'User';
  const currentUser = user ? {
    id: user.id,
    name: displayName,
    avatar: cachedProfile?.avatar_url || undefined,
  } : undefined;

  const { isSubscribed, error: realtimeError } = useCommentRealtime(itemId, comments, setComments, refreshComments);
  useCommentLikesRealtime(itemId, comments, setComments);

  const {
    handleAddComment,
    handleLikeComment,
    handleEditComment,
    handleDeleteComment,
    handleReplyToComment,
  } = useCommentActions(itemId, comments, setComments, currentUser, useFallbackMode);

  // Optimistic add — no flicker, no full refetch. Realtime fills in for others.
  const handleAddCommentSmooth = async (text: string, mentions?: CommentMentionPick[]) => {
    const result: any = await handleAddComment(text, undefined, mentions);
    if (result?.id) setHighlightedCommentId(String(result.id));
    return result;
  };

  const handleReplySmooth = async (commentId: string, text: string, mentions?: CommentMentionPick[]) => {
    const result: any = await handleReplyToComment(commentId, text, mentions);
    if (result?.id) setHighlightedCommentId(String(result.id));
    return result;
  };

  if (!isVisible) return null;

  return (
    <Card className="mt-4 p-4 shadow-sm border-gray-100 transition-all duration-300">
      <CommentsBannerSection
        error={error}
        realtimeError={realtimeError}
        refreshComments={refreshComments}
        isSubscribed={isSubscribed}
        onClose={onClose}
        useFallbackMode={useFallbackMode}
        isInitialized={isInitialized}
      />
      <div className="mt-4">
        <CommentMentionProvider itemId={itemId}>
          <CommentsPanel
            user={user}
            isLoading={isLoading}
            error={error}
            comments={comments}
            useFallbackMode={useFallbackMode}
            isInitialized={isInitialized}
            currentUser={currentUser}
            onAddComment={handleAddCommentSmooth}
            onLike={handleLikeComment}
            onDelete={handleDeleteComment}
            onEdit={handleEditComment}
            onReply={handleReplySmooth}
            onReport={handleReportCommentOpen}
            refreshComments={refreshComments}
            newCommentId={highlightedCommentId}
          />
        </CommentMentionProvider>
      </div>
      <ReportPostDialog
        open={!!reportTarget}
        onOpenChange={(o) => { if (!o) setReportTarget(null); }}
        itemId={itemId}
        commentId={reportTarget?.id ?? null}
        commentText={reportTarget?.text ?? null}
        reportedUserId={reportTarget?.authorId ?? null}
        reportedUserName={reportTarget?.authorName ?? null}
      />
    </Card>
  );
}
