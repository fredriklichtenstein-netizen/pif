
import { useState } from "react";
import type { Comment } from "@/types/comment";
import { CommentHeader } from "./CommentHeader";
import { CommentActions } from "./CommentActions";
import { CommentEditor } from "./CommentEditor";
import { CommentInteractions } from "./CommentInteractions";
import { CommentInput } from "./CommentInput";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import { useCommentsReadOnly } from "./CommentsReadOnly";
import { useBlockStore } from "@/stores/blockStore";
import { splitMentions, type CommentMentionPick } from "@/lib/commentMentions";

interface CommentCardProps {
  comment: Comment;
  onLike: (commentId: string, emoji?: string | null) => void;
  onDelete: (commentId: string) => void;
  onEdit: (commentId: string, newText: string) => void;
  onReply: (commentId: string, text: string, mentions?: CommentMentionPick[]) => void;
  onReport: (commentId: string) => void;
  currentUser?: string;
  level?: number;
  /** Top-level comment of this thread; replies to a reply are posted under it. */
  threadRootId?: string;
  highlightedCommentId?: string | null;
}

export function CommentCard({
  comment, onLike, onDelete, onEdit, onReply, onReport, currentUser = "", level = 0,
  threadRootId, highlightedCommentId,
}: CommentCardProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [editedText, setEditedText] = useState(comment.text);
  const [showReplyInput, setShowReplyInput] = useState(false);
  // Two-level threading: a reply to a reply joins the same thread (it's
  // posted under the top-level comment) instead of nesting deeper.
  const rootId = threadRootId ?? comment.id;
  const { toast } = useToast();
  const { t } = useTranslation();
  const readOnly = useCommentsReadOnly();
  
  const isCurrentUserAuthor = currentUser === comment.author.id;
  // Blocked users (either direction) don't see each other's comments.
  const isHiddenAuthor = useBlockStore((s) => s.hiddenIds.has(String(comment.author.id)));

  const handleSaveEdit = () => { onEdit(comment.id, editedText); setIsEditing(false); };

  const handleReply = (text: string, mentions?: CommentMentionPick[]) => {
    onReply(rootId, text, mentions);
    setShowReplyInput(false);
  };

  // Toast is fired by ReportPostDialog after a successful submission —
  // do NOT toast here, otherwise it appears the moment the menu item is
  // clicked (before the dialog has even been submitted).
  const handleReport = () => {
    onReport(comment.id);
  };
  
  const authorName = comment.author.name || 'Anonymous';
  if (isHiddenAuthor) return null;
  const isHighlighted = highlightedCommentId != null && String(comment.id) === String(highlightedCommentId);

  return (
    <div className="space-y-4" data-comment-id={comment.id}>
      <div className={`p-3 rounded-lg transition-colors duration-1000 ${level > 0 ? 'ml-8' : ''} ${isHighlighted ? 'bg-primary/10 ring-2 ring-primary/40' : 'bg-gray-50'}`}>
        <div className="flex items-start gap-2">
          <div className="flex-1">
            <div className="flex items-center justify-between">
              <CommentHeader author={{ ...comment.author, name: authorName }} createdAt={new Date(comment.createdAt)} />
              <CommentActions isCurrentUserAuthor={isCurrentUserAuthor} onEdit={() => setIsEditing(true)} onDelete={() => onDelete(comment.id)} onReport={handleReport} authorId={comment.author.id} authorName={authorName} />
            </div>
            
            {isEditing ? (
              <CommentEditor text={editedText} onTextChange={setEditedText} onSave={handleSaveEdit} onCancel={() => setIsEditing(false)} />
            ) : (
              <p className="text-sm mt-1 text-left whitespace-pre-wrap break-words">
                {splitMentions(comment.text, comment.mentions).map((part, i) =>
                  part.mention ? (
                    <span key={i} className="font-semibold text-primary">{part.text}</span>
                  ) : (
                    <span key={i}>{part.text}</span>
                  ),
                )}
              </p>
            )}

            <CommentInteractions comment={comment} canReact={!isCurrentUserAuthor} onReact={(emoji) => onLike(comment.id, emoji)} onReply={() => setShowReplyInput(!showReplyInput)} readOnly={readOnly} />
          </div>
        </div>
      </div>

      {showReplyInput && !readOnly && (
        <div className="ml-8">
          <CommentInput onSubmit={handleReply} placeholder={level > 0 ? t('interactions.write_reply_to', { name: authorName }) : t('interactions.write_reply')} draftKey={`reply:${comment.id}`} />
        </div>
      )}

      {comment.replies?.length > 0 && (
        <div className="space-y-4">
          {comment.replies.map((reply) => (
            <CommentCard key={reply.id} comment={reply} onLike={onLike} onDelete={onDelete} onEdit={onEdit} onReply={onReply} onReport={onReport} currentUser={currentUser} level={level + 1} threadRootId={rootId} highlightedCommentId={highlightedCommentId} />
          ))}
        </div>
      )}
    </div>
  );
}
