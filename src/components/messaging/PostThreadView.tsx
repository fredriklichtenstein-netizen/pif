import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Bell, Gift, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import type { PostThread } from "@/hooks/usePostThreads";
import { OTHER_THREAD_KEY } from "@/hooks/usePostThreads";
import type { Notification } from "@/hooks/useNotifications";
import { resolveDisplayName } from "@/utils/displayName";
import { feedPostPath } from "@/lib/feedLinks";
import { ConversationView } from "./ConversationView";
import { ThreadEventRow } from "./ThreadEventRow";

const EVENTS_TAB = "events";

interface PostThreadViewProps {
  thread: PostThread;
  /** A conversation to open first (deep link). */
  initialConversationId?: string | null;
  unreadByConversation: Record<string, number>;
  onBack: () => void;
  onMarkEventsRead: (ids: string[]) => void;
  onConversationShown: (conversationId: string) => void;
}

/**
 * Everything about one post in one place. With one chat (the usual case) its
 * messages and the post's events share one timeline. With several (a wish
 * with several helpers, a pif whose giver talked to several people) each
 * person gets a chip, their own events go in their chat, and "Händelser"
 * holds the rest (comments, reminders).
 */
export function PostThreadView({
  thread,
  initialConversationId,
  unreadByConversation,
  onBack,
  onMarkEventsRead,
  onConversationShown,
}: PostThreadViewProps) {
  const { t } = useTranslation();
  const { user } = useGlobalAuth();
  const currentUserId = user?.id;
  const conversations = thread.conversations;
  const several = conversations.length > 1;

  // Events that belong to one person's chat (their interest, their comment).
  const { eventsByConversation, sharedEvents } = useMemo(() => {
    const byConv: Record<string, Notification[]> = {};
    const shared: Notification[] = [];
    if (!several) {
      if (conversations[0]) byConv[String(conversations[0].id)] = thread.events;
      else shared.push(...thread.events);
      return { eventsByConversation: byConv, sharedEvents: shared };
    }
    const convByUser = new Map<string, string>();
    conversations.forEach((c) => {
      const other = c.participants.find((p) => p.user_id !== currentUserId);
      if (other?.user_id) convByUser.set(other.user_id, String(c.id));
    });
    for (const e of thread.events) {
      const cid = e.conversation_id && conversations.some((c) => String(c.id) === String(e.conversation_id))
        ? String(e.conversation_id)
        : e.actor_id
          ? convByUser.get(e.actor_id)
          : undefined;
      if (cid) (byConv[cid] ??= []).push(e);
      else shared.push(e);
    }
    return { eventsByConversation: byConv, sharedEvents: shared };
  }, [several, conversations, thread.events, currentUserId]);

  const pickInitial = () => {
    if (initialConversationId && conversations.some((c) => String(c.id) === String(initialConversationId))) {
      return String(initialConversationId);
    }
    // Several chats: open the one with something unread, else the latest.
    const unreadConv = conversations.find((c) => (unreadByConversation[String(c.id)] ?? 0) > 0);
    if (unreadConv) return String(unreadConv.id);
    if (several && sharedEvents.some((e) => !e.is_read)) return EVENTS_TAB;
    return conversations[0] ? String(conversations[0].id) : EVENTS_TAB;
  };
  const [selected, setSelected] = useState<string>(pickInitial);

  // A new deep link into this thread picks that chat.
  useEffect(() => {
    if (initialConversationId) setSelected(pickInitial());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialConversationId, thread.key]);

  // A chat that shows up after the thread opened (the list loaded just before
  // someone was chosen) replaces the events-only view.
  useEffect(() => {
    if (selected === EVENTS_TAB && conversations.length > 0 && !(several && sharedEvents.some((e) => !e.is_read))) {
      setSelected(pickInitial());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversations.length]);

  const showingEvents = selected === EVENTS_TAB || conversations.length === 0;
  const visibleEvents = showingEvents ? sharedEvents : eventsByConversation[selected] ?? [];

  // What is on screen counts as read.
  const unreadVisibleIds = visibleEvents.filter((e) => !e.is_read).map((e) => e.id).join(",");
  useEffect(() => {
    if (unreadVisibleIds) onMarkEventsRead(unreadVisibleIds.split(","));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unreadVisibleIds]);
  useEffect(() => {
    if (!showingEvents && selected) onConversationShown(selected);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, showingEvents]);

  const item = thread.item;
  const isOwn = !!item?.ownerId && item.ownerId === currentUserId;
  const isWish = item?.itemType === "request";
  const roleLine = !item
    ? null
    : isOwn
      ? t(isWish ? "messages.thread_your_wish" : "messages.thread_your_pif", {
          defaultValue: isWish ? "Din önskan" : "Din pif",
        })
      : t(isWish ? "messages.thread_their_wish" : "messages.thread_their_pif", {
          defaultValue: isWish ? "Önskan" : "Pif",
        });

  const chip = (active: boolean) =>
    `flex items-center gap-1.5 whitespace-nowrap px-3 py-1 rounded-full text-xs font-medium transition-colors ${
      active ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:bg-muted/70"
    }`;

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* The post */}
      <div className="thread-post-header border-b p-3 bg-background flex-shrink-0 flex items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="inbox-thread-back md:hidden h-9 w-9 -ml-1"
          onClick={onBack}
          aria-label={t("common.back", { defaultValue: "Tillbaka" })}
        >
          <ArrowLeft className="inbox-back-icon h-5 w-5" />
          {/* Landscape split view: closes the chat (the list stays beside it). */}
          <X className="inbox-close-icon h-5 w-5" />
        </Button>
        {thread.key === OTHER_THREAD_KEY ? (
          <>
            <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center flex-shrink-0">
              <Bell className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            </div>
            <h3 className="font-medium truncate flex-1">{t("messages.thread_other", { defaultValue: "Övrigt" })}</h3>
          </>
        ) : (
          <>
            {item?.image ? (
              <Link to={feedPostPath(thread.key)} className="flex-shrink-0">
                <img src={item.image} alt="" className="h-10 w-10 rounded-md object-cover border" loading="lazy" />
              </Link>
            ) : (
              <div className="h-10 w-10 rounded-md bg-muted flex items-center justify-center flex-shrink-0">
                {isWish ? (
                  <Sparkles className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <Gift className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
                )}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <h3 className="font-medium truncate">
                {item?.title || t("messages.thread_untitled", { defaultValue: "Inlägg" })}
              </h3>
              <p className="text-xs text-muted-foreground truncate">
                {roleLine}
                {roleLine ? " · " : ""}
                <Link to={feedPostPath(thread.key)} className="text-primary hover:underline">
                  {t("messages.thread_show_in_feed", { defaultValue: "Visa i flödet" })}
                </Link>
              </p>
            </div>
          </>
        )}
      </div>

      {/* People (only when there are several chats about this post) */}
      {several && (
        <div className="flex gap-2 overflow-x-auto px-3 py-2 border-b flex-shrink-0" role="tablist">
          {conversations.map((c) => {
            const other = c.participants.find((p) => p.user_id !== currentUserId);
            const name = resolveDisplayName(other?.profile, t("messages.unknown_user"));
            const unread =
              (unreadByConversation[String(c.id)] ?? 0) +
              (eventsByConversation[String(c.id)] ?? []).filter((e) => !e.is_read).length;
            return (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={selected === String(c.id)}
                onClick={() => setSelected(String(c.id))}
                className={chip(selected === String(c.id))}
              >
                {name}
                {unread > 0 && <span className="h-2 w-2 rounded-full bg-current" aria-label={t("messages.unread_aria", { defaultValue: "{{count}} olästa", count: unread })} />}
              </button>
            );
          })}
          {sharedEvents.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={selected === EVENTS_TAB}
              onClick={() => setSelected(EVENTS_TAB)}
              className={chip(selected === EVENTS_TAB)}
            >
              {t("messages.thread_events", { defaultValue: "Händelser" })}
              {sharedEvents.some((e) => !e.is_read) && <span className="h-2 w-2 rounded-full bg-current" />}
            </button>
          )}
        </div>
      )}

      {showingEvents ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-1">
          {visibleEvents.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground py-8">
              {t("messages.thread_no_events", { defaultValue: "Inget har hänt här än." })}
            </p>
          ) : (
            visibleEvents.map((e) => <ThreadEventRow key={e.id} event={e} itemType={item?.itemType} />)
          )}
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col">
          <ConversationView
            key={selected}
            conversationId={selected}
            onBack={onBack}
            events={eventsByConversation[selected] ?? []}
            embedded
            linked={thread.linkedByConversation[selected]}
          />
        </div>
      )}
    </div>
  );
}
