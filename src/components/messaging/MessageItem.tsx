import { useRef, useState } from "react";
import { ChatImage } from "./ChatImage";
import { CHAT_IMAGE_ONLY_TEXT } from "@/lib/chatImages";
import { formatDistanceToNow } from "date-fns";
import { sv, enUS } from "date-fns/locale";
import { useTranslation } from "react-i18next";
import { MoreVertical, Flag, Trash2, SmilePlus } from "lucide-react";
import type { Message, Profile } from "@/types/messaging";
import { UserAvatar } from "./UserAvatar";
import { Link } from "react-router-dom";
import { splitChatText } from "@/lib/chatLinks";
import { inAppPathFor } from "@/native/deepLinks";
import { useProfileSheetStore } from "@/stores/profileSheetStore";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ReportPostDialog } from "@/components/item/ReportPostDialog";
import { BlockUserMenuItem } from "@/components/blocking/BlockUserMenuItem";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { REACTION_EMOJIS, type MessageReaction, type ReactionEmoji } from "@/hooks/useMessageReactions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface MessageItemProps {
  message: Message;
  isOwnMessage: boolean;
  otherProfile?: Profile | null;
  otherUserId?: string;
  otherDisplayName?: string;
  itemId?: number | string | null;
  onDelete?: (messageId: string) => void | Promise<void>;
  /** Reactions on this message (Trello #96). */
  reactions?: MessageReaction[];
  currentUserId?: string;
  /** Set when the viewer may react (someone else's message, chat open). */
  onReact?: (emoji: ReactionEmoji | null) => void;
  /** In a chat shared by several pifs (Trello #150): which pif a system message is about. */
  contextLabel?: string | null;
}

const LONG_PRESS_MS = 450;

/**
 * Chat text with tappable links (messages and the pickup-details system message):
 * phone numbers as tel: links (Trello #138) and web links (#155). Links to PIF's
 * own sites open inside the app; others open in a new tab / the system browser.
 */
function linkChat(text: string | null | undefined) {
  const cls = "underline underline-offset-2 [overflow-wrap:anywhere]";
  return splitChatText(text ?? "").map((seg, i) => {
    if (seg.type === "text") return seg.text;
    if (seg.type === "phone") {
      return (
        <a key={i} href={seg.href} className="underline underline-offset-2">
          {seg.text}
        </a>
      );
    }
    const inApp = inAppPathFor(seg.href);
    return inApp ? (
      <Link key={i} to={inApp} className={cls}>
        {seg.text}
      </Link>
    ) : (
      <a key={i} href={seg.href} target="_blank" rel="noopener noreferrer nofollow" className={cls}>
        {seg.text}
      </a>
    );
  });
}

export function MessageItem({
  message,
  isOwnMessage,
  otherProfile,
  otherUserId,
  otherDisplayName = "",
  itemId,
  onDelete,
  reactions = [],
  currentUserId,
  onReact,
  contextLabel,
}: MessageItemProps) {
  const { t, i18n } = useTranslation();
  const dateLocale = i18n.language?.startsWith("sv") ? sv : enUS;
  const openProfile = useProfileSheetStore((s) => s.open);
  const [reportOpen, setReportOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const openPickerOnMenuClose = useRef(false);

  const isDeleted = !!message.deleted_at;
  const hasImage = !isDeleted && !!message.image_path;
  // An image-only message carries a placeholder text for older app builds.
  const showText = isDeleted || !hasImage || message.content.trim() !== CHAT_IMAGE_ONLY_TEXT;
  const canReact = !!onReact && !isOwnMessage && !isDeleted;
  const myReaction = reactions.find((r) => r.user_id === currentUserId)?.emoji ?? null;
  const cancelPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  // Touch and hold the bubble opens the picker (the button does too).
  const pressHandlers = canReact
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          if (e.pointerType === "mouse") return;
          cancelPress();
          pressTimer.current = setTimeout(() => setPickerOpen(true), LONG_PRESS_MS);
        },
        onPointerUp: cancelPress,
        onPointerLeave: cancelPress,
        onPointerCancel: cancelPress,
        onContextMenu: (e: React.MouseEvent) => {
          if (pressTimer.current || pickerOpen) e.preventDefault();
        },
      }
    : {};

  if (message.is_system_message) {
    return (
      <div className="flex justify-center my-2">
        <div className="max-w-[85%] rounded-lg bg-muted/60 border border-border px-3 py-2 text-center">
          <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">
            {t("messages.system_message_label", { defaultValue: "Systemmeddelande" })}
          </div>
          {contextLabel && (
            <div className="text-xs font-semibold text-foreground mb-1 break-words">{contextLabel}</div>
          )}
          <p className="whitespace-pre-wrap break-words text-sm text-foreground">
            {linkChat(message.content)}
          </p>
        </div>
      </div>
    );
  }


  const bubble = (
    <div
      {...pressHandlers}
      className={`max-w-full rounded-lg p-3 select-text ${
        isOwnMessage
          ? "bg-primary text-white rounded-br-none"
          : "bg-gray-100 text-gray-800 rounded-bl-none"
      } ${isDeleted ? "italic opacity-70" : ""}`}
    >
      {hasImage && (
        <div className={showText ? "mb-2" : ""}>
          <ChatImage path={message.image_path!} />
        </div>
      )}
      {showText && (
        <p className="whitespace-pre-wrap break-words">
          {isDeleted
            ? t("messages.message_deleted_placeholder", {
                defaultValue: "Meddelandet har tagits bort",
              })
            : linkChat(message.content)}
        </p>
      )}
      <div
        className={`text-xs mt-1 ${
          isOwnMessage ? "text-primary-foreground/70" : "text-gray-500"
        }`}
      >
        {formatDistanceToNow(new Date(message.created_at), {
          addSuffix: true,
          locale: dateLocale,
        })}
      </div>
    </div>
  );

  const groups = (() => {
    if (isDeleted || reactions.length === 0) return [];
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const r of reactions) {
      if (!counts.has(r.emoji)) order.push(r.emoji);
      counts.set(r.emoji, (counts.get(r.emoji) ?? 0) + 1);
    }
    return order.map((emoji) => ({ emoji, count: counts.get(emoji)!, mine: emoji === myReaction }));
  })();

  const chips = groups.length > 0 && (
    <div className={`-mt-2 flex flex-wrap gap-1 px-2 ${isOwnMessage ? "justify-end" : "justify-start"}`}>
      {groups.map((g) => {
        const label = g.mine
          ? t("messages.reaction_by_you", { emoji: g.emoji })
          : t("messages.reaction_by_other", { emoji: g.emoji, name: isOwnMessage ? otherDisplayName : "" });
        const content = (
          <>
            <span aria-hidden>{g.emoji}</span>
            {g.count > 1 && <span className="ml-0.5 text-xs text-muted-foreground">{g.count}</span>}
          </>
        );
        const cls = `relative inline-flex items-center rounded-full border bg-background px-1.5 py-0.5 text-sm leading-none shadow-sm ${
          g.mine ? "border-primary" : "border-border"
        }`;
        return g.mine && onReact ? (
          <button key={g.emoji} type="button" className={cls} aria-label={label} onClick={() => onReact(null)}>
            {content}
          </button>
        ) : (
          <span key={g.emoji} className={cls} aria-label={label} role="img">
            {content}
          </span>
        );
      })}
    </div>
  );

  const picker = canReact && (
    <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("messages.react")}
          title={t("messages.react")}
          // Fully visible (it was easy to miss at half opacity on desktop).
          className="p-1.5 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
        >
          <SmilePlus className="h-5 w-5" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" collisionPadding={12} className="w-auto rounded-full p-1">
        <div className="flex gap-0.5" role="group" aria-label={t("messages.react")}>
          {REACTION_EMOJIS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              aria-pressed={myReaction === emoji}
              aria-label={emoji}
              onClick={() => {
                setPickerOpen(false);
                onReact?.(emoji);
              }}
              className={`h-10 w-10 rounded-full text-2xl leading-none transition-transform hover:scale-110 ${
                myReaction === emoji ? "bg-primary/15" : "hover:bg-muted"
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );

  // Menu hidden once a message is deleted — no further actions possible.
  const menu = !isDeleted && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={t("messages.message_actions", {
            defaultValue: "Meddelandeåtgärder",
          })}
          className="opacity-70 hover:opacity-100 md:opacity-50 md:group-hover:opacity-100 focus:opacity-100 transition-opacity p-1 rounded-full hover:bg-muted text-muted-foreground"
        >
          <MoreVertical className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align={isOwnMessage ? "end" : "start"}
        // "Reagera": open the picker once the menu has closed, and keep the
        // menu from handing focus back to its button (that focus move would
        // count as outside the picker and close it again).
        onCloseAutoFocus={(e) => {
          if (!openPickerOnMenuClose.current) return;
          openPickerOnMenuClose.current = false;
          e.preventDefault();
          setPickerOpen(true);
        }}
      >
        {isOwnMessage ? (
          <DropdownMenuItem
            onClick={() => setConfirmDelete(true)}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            {t("messages.delete_message", { defaultValue: "Ta bort meddelande" })}
          </DropdownMenuItem>
        ) : (
          <>
            {canReact && (
              <DropdownMenuItem onSelect={() => { openPickerOnMenuClose.current = true; }}>
                <SmilePlus className="h-4 w-4 mr-2" />
                {t("messages.react")}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => setReportOpen(true)}>
              <Flag className="h-4 w-4 mr-2" />
              {t("messages.report_message", {
                defaultValue: "Anmäl meddelande",
              })}
            </DropdownMenuItem>
            <BlockUserMenuItem userId={otherUserId} name={otherDisplayName} />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div
      className={`group flex items-end gap-2 ${
        isOwnMessage ? "justify-end" : "justify-start"
      }`}
    >
      {!isOwnMessage && (
        <button
          type="button"
          onClick={() =>
            otherUserId &&
            openProfile({
              id: otherUserId,
              name: otherDisplayName,
              avatar: otherProfile?.avatar_url ?? undefined,
            })
          }
          className="flex-shrink-0 mb-5"
          aria-label={otherDisplayName}
        >
          <UserAvatar
            src={otherProfile?.avatar_url}
            name={otherDisplayName}
            size={32}
            className="h-8 w-8"
          />
        </button>
      )}

      {isOwnMessage && menu}
      <div className={`flex max-w-[75%] flex-col ${isOwnMessage ? "items-end" : "items-start"}`}>
        {bubble}
        {chips}
      </div>
      {!isOwnMessage && picker}
      {!isOwnMessage && menu}

      {!isOwnMessage && itemId != null && (
        <ReportPostDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          itemId={itemId}
          commentId={message.id}
          commentText={message.content}
          reportedUserId={otherUserId ?? null}
          reportedUserName={otherDisplayName || null}
        />
      )}

      {isOwnMessage && (
        <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t("messages.delete_message_confirm_title", {
                  defaultValue: "Ta bort meddelande?",
                })}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t("messages.delete_message_confirm_description", {
                  defaultValue:
                    "Meddelandet tas bort för båda och kan inte återställas.",
                })}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>
                {t("common.cancel", { defaultValue: "Avbryt" })}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={async () => {
                  setConfirmDelete(false);
                  await onDelete?.(message.id);
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {t("messages.delete_message", {
                  defaultValue: "Ta bort meddelande",
                })}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </div>
  );
}
