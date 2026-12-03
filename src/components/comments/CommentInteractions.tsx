import { useState } from "react";
import { Reply, SmilePlus } from "lucide-react";
import { useTranslation } from 'react-i18next';
import type { Comment } from "@/types/comment";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { REACTION_EMOJIS } from "@/hooks/useMessageReactions";

interface CommentInteractionsProps {
  comment: Comment;
  /** False on one's own comment: nobody reacts to their own (as in chats). */
  canReact: boolean;
  /** Set, change, or (same emoji / null) remove the viewer's reaction. */
  onReact: (emoji: string | null) => void;
  onReply: () => void;
  /** Closed post: show the reactions only, no buttons. */
  readOnly?: boolean;
}

/**
 * Emoji reactions + reply under a comment (Trello #96; replaced the old
 * thumbs up, whose likes now show as 👍).
 */
export function CommentInteractions({
  comment,
  canReact,
  onReact,
  onReply,
  readOnly = false,
}: CommentInteractionsProps) {
  const { t } = useTranslation();
  const [pickerOpen, setPickerOpen] = useState(false);
  const groups = comment.reactions ?? (comment.likes > 0 ? [{ emoji: "👍", count: comment.likes }] : []);
  const mine = comment.myReaction ?? (comment.isLiked ? "👍" : null);

  const chips = groups.map((g) => {
    const isMine = g.emoji === mine;
    const cls = `inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 text-sm leading-none ${
      isMine ? "border-primary bg-primary/10" : "border-border bg-background"
    }`;
    const content = (
      <>
        <span aria-hidden>{g.emoji}</span>
        <span className="text-xs text-muted-foreground">{g.count}</span>
      </>
    );
    // Tapping your own reaction removes it; tapping another one adds the
    // same (or switches to it).
    return !readOnly && (isMine || canReact) ? (
      <button
        key={g.emoji}
        type="button"
        className={cls}
        aria-pressed={isMine}
        aria-label={isMine ? t("messages.reaction_by_you", { emoji: g.emoji }) : `${g.emoji} ${g.count}`}
        onClick={() => onReact(isMine ? null : g.emoji)}
      >
        {content}
      </button>
    ) : (
      <span key={g.emoji} className={cls} role="img" aria-label={`${g.emoji} ${g.count}`}>
        {content}
      </span>
    );
  });

  if (readOnly) {
    return groups.length > 0 ? <div className="flex flex-wrap items-center gap-1 mt-2">{chips}</div> : null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2 mt-2">
      {chips}
      {canReact && (
        <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t("messages.react")}
              className="text-sm flex items-center gap-1 text-gray-500 hover:text-foreground"
            >
              <SmilePlus size={16} />
              {groups.length === 0 && <span>{t("messages.react")}</span>}
            </button>
          </PopoverTrigger>
          <PopoverContent side="top" align="start" collisionPadding={12} className="w-auto rounded-full p-1">
            <div className="flex gap-0.5" role="group" aria-label={t("messages.react")}>
              {REACTION_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  aria-pressed={mine === emoji}
                  aria-label={emoji}
                  onClick={() => {
                    setPickerOpen(false);
                    onReact(emoji);
                  }}
                  className={`h-10 w-10 rounded-full text-2xl leading-none transition-transform hover:scale-110 ${
                    mine === emoji ? "bg-primary/15" : "hover:bg-muted"
                  }`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      )}
      <button
        onClick={onReply}
        className="text-sm flex items-center gap-1 text-gray-500"
      >
        <Reply size={14} />
        {t('comments.reply')}
      </button>
    </div>
  );
}
