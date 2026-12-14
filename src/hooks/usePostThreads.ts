import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import type { Conversation } from "@/types/messaging";
import type { Notification } from "@/hooks/useNotifications";
import { describeNotification } from "@/lib/notificationDisplay";
import { linkPifChats, type LinkedChat } from "@/lib/linkedChats";

/** Notifications that aren't about any post share this one thread. */
export const OTHER_THREAD_KEY = "other";

export interface PostThreadItem {
  id: string;
  title: string | null;
  image: string | null;
  itemType: "offer" | "request" | null;
  status: string | null;
  ownerId: string | null;
}

/** Everything in the inbox about one post: its chats and its notifications. */
export interface PostThread {
  key: string;
  item: PostThreadItem | null;
  conversations: Conversation[];
  events: Notification[];
  lastActivityAt: number;
  /** Latest message or notification, for the list preview. */
  lastText: string;
  unreadMessages: number;
  unreadEvents: number;
  unread: number;
  /**
   * Inbox order (decided 2026-11-29). Active threads: 1 = has a message from
   * the other person, 2 = has a comment, 3 = everything else; newest first
   * within each. Past threads: newest completed (else archived/closed) first.
   */
  sortTier: 1 | 2 | 3;
  sortAt: number;
  /** The viewer still has a rating to give on this post. */
  ratingPending: boolean;
  /** Completed or archived post, or every chat about it closed (never while a rating is pending). */
  isHistoric: boolean;
  /**
   * Per chat: the chats with the same person about their other active pifs,
   * shown together as one chat (Trello #150). Empty for unlinked chats.
   */
  linkedByConversation: Record<string, LinkedChat[]>;
}

const isTerminal = (status: string | null | undefined) => {
  const s = (status || "").toLowerCase();
  return s === "completed" || s === "archived";
};

const COMMENT_TYPES = new Set(["post_commented", "comment_reply", "thread_comment", "comment_mention"]);
const time = (v: string | null | undefined) => (v ? new Date(v).getTime() || 0 : 0);

type ItemMeta = {
  id: number;
  completed_at: string | null;
  archived_at: string | null;
  title: string | null;
  images: string[] | null;
  item_type: string | null;
  pif_status: string | null;
  user_id: string | null;
};

/**
 * Groups conversations and notifications into one thread per post. Item
 * details come from one query over every post id involved (public columns
 * only), so notification-only threads get a title and photo too.
 */
export function usePostThreads(
  conversations: Conversation[],
  notifications: Notification[],
  unreadByConversation: Record<string, number>,
  currentUserId?: string | null,
) {
  const { t } = useTranslation();
  const [itemMeta, setItemMeta] = useState<Record<string, ItemMeta>>({});
  const [pendingRatingIds, setPendingRatingIds] = useState<Set<string>>(new Set());

  // Posts the viewer still has to rate (server-side, last 90 days): those
  // threads stay out of Historik so the "Betygsätt" card is easy to reach.
  const conversationsKey = conversations.map((c) => `${c.id}:${c.item?.status ?? ""}`).join(",");
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const { data, error } = await (supabase.rpc as any)("get_pending_ratings", { p_days: 90 });
      if (cancelled || error || !Array.isArray(data)) return;
      setPendingRatingIds(new Set(data.map((r: { item_id: number }) => String(r.item_id))));
    };
    void load();
    window.addEventListener("pif:rating-saved", load);
    return () => {
      cancelled = true;
      window.removeEventListener("pif:rating-saved", load);
    };
  }, [conversationsKey]);

  const itemIds = useMemo(() => {
    const ids = new Set<string>();
    conversations.forEach((c) => c.item_id != null && ids.add(String(c.item_id)));
    notifications.forEach((n) => n.item_id != null && n.item_id !== "" && ids.add(String(n.item_id)));
    return [...ids].filter((id) => /^\d+$/.test(id)).sort();
  }, [conversations, notifications]);
  const itemIdsKey = itemIds.join(",");

  useEffect(() => {
    const missing = itemIds.filter((id) => !itemMeta[id]);
    if (missing.length === 0) return;
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase.from("items") as any)
        .select("id, title, images, item_type, pif_status, user_id, completed_at, archived_at")
        .in("id", missing.map(Number));
      if (cancelled || error || !data) return;
      setItemMeta((prev) => {
        const next = { ...prev };
        (data as ItemMeta[]).forEach((row) => {
          next[String(row.id)] = row;
        });
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
    // itemMeta is read only to skip ids already fetched.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemIdsKey]);

  // Status changes (completed, archived) arrive through the conversations'
  // embedded item; prefer it over the cached row.
  const threads = useMemo<PostThread[]>(() => {
    const byKey = new Map<string, PostThread>();
    const ensure = (key: string): PostThread => {
      let thread = byKey.get(key);
      if (!thread) {
        thread = {
          key,
          item: null,
          conversations: [],
          events: [],
          lastActivityAt: 0,
          lastText: "",
          unreadMessages: 0,
          unreadEvents: 0,
          unread: 0,
          ratingPending: false,
          isHistoric: false,
          linkedByConversation: {},
          sortTier: 3,
          sortAt: 0,
        };
        byKey.set(key, thread);
      }
      return thread;
    };
    const bump = (thread: PostThread, at: number, text: string) => {
      if (at >= thread.lastActivityAt) {
        thread.lastActivityAt = at;
        thread.lastText = text;
      }
    };

    for (const c of conversations) {
      const key = c.item_id != null ? String(c.item_id) : OTHER_THREAD_KEY;
      const thread = ensure(key);
      thread.conversations.push(c);
      const unread = unreadByConversation[String(c.id)] ?? c.unread_count ?? 0;
      thread.unreadMessages += unread;
      bump(thread, new Date(c.updated_at).getTime(), c.last_message_text?.trim() || "");
    }
    for (const n of notifications) {
      const key = n.item_id != null && n.item_id !== "" ? String(n.item_id) : OTHER_THREAD_KEY;
      const thread = ensure(key);
      thread.events.push(n);
      if (!n.is_read) thread.unreadEvents += 1;
      const type = (itemMeta[key]?.item_type ?? "").toLowerCase();
      const itemType = type === "request" || type === "wish" ? "request" : type ? "offer" : null;
      bump(thread, new Date(n.created_at).getTime(), describeNotification(n, t, itemType).title);
    }

    const order = (thread: PostThread) => {
      const meta = itemMeta[thread.key];
      if (thread.isHistoric) {
        const closedAt = Math.max(0, ...thread.conversations.map((c) => time(c.closed_at)));
        thread.sortAt = time(meta?.completed_at) || time(meta?.archived_at) || closedAt || thread.lastActivityAt;
        return;
      }
      const dmAt = Math.max(0, ...thread.conversations.map((c) => time(c.last_received_message_at)));
      const commentAt = Math.max(0, ...thread.events.filter((e) => COMMENT_TYPES.has(e.type)).map((e) => time(e.created_at)));
      if (dmAt) {
        thread.sortTier = 1;
        thread.sortAt = dmAt;
      } else if (commentAt) {
        thread.sortTier = 2;
        thread.sortAt = commentAt;
      } else {
        thread.sortTier = 3;
        thread.sortAt =
          Math.max(
            0,
            ...thread.conversations.map((c) => time(c.last_system_message_at)),
            ...thread.events.map((e) => time(e.created_at)),
          ) || thread.lastActivityAt;
      }
    };

    for (const thread of byKey.values()) {
      thread.unread = thread.unreadMessages + thread.unreadEvents;
      thread.events.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
      thread.conversations.sort(
        (a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime(),
      );
      if (thread.key === OTHER_THREAD_KEY) {
        order(thread);
        continue;
      }
      const meta = itemMeta[thread.key];
      const embedded = thread.conversations.find((c) => c.item)?.item as any;
      const fallbackTitle = thread.events.find((e) => e.item_title)?.item_title ?? null;
      const images: string[] | null = embedded?.images ?? meta?.images ?? null;
      const type = (meta?.item_type ?? "").toLowerCase();
      const status = embedded?.status ?? embedded?.pif_status ?? meta?.pif_status ?? null;
      thread.item = {
        id: thread.key,
        title: embedded?.title ?? meta?.title ?? fallbackTitle,
        image: Array.isArray(images) && images[0] ? images[0] : null,
        itemType: type === "request" || type === "wish" ? "request" : type ? "offer" : null,
        status,
        ownerId: meta?.user_id ?? null,
      };
      const allChatsClosed =
        thread.conversations.length > 0 && thread.conversations.every((c) => !!c.closed_at && !c.reopened_at);
      thread.ratingPending = pendingRatingIds.has(thread.key);
      // A chat reopened after the post was done is active again (Trello #158).
      const anyChatReopened = thread.conversations.some((c) => !!c.reopened_at);
      // A request to reopen a chat waits for an answer, so it stays in view.
      const reopenPending = thread.conversations.some((c) => !!c.reopen_requested_by);
      // Nothing moves to Historik while something in it is unread (Fredrik, 2026-12-14).
      thread.isHistoric =
        !thread.ratingPending &&
        !anyChatReopened &&
        !reopenPending &&
        thread.unread === 0 &&
        (isTerminal(status) || allChatsClosed);
      order(thread);
    }

    // Same two people, several active pifs: one chat (Trello #150).
    const linked = linkPifChats(
      [...byKey.values()].flatMap((thread) =>
        thread.conversations.map((c) => ({
          conversationId: String(c.id),
          itemId: thread.item?.id ?? null,
          title: thread.item?.title ?? null,
          itemType: thread.item?.itemType ?? null,
          itemStatus: thread.item?.status ?? null,
          closedAt: c.closed_at,
          reopenedAt: c.reopened_at,
          otherUserId: c.participants.find((p) => p.user_id !== currentUserId)?.user_id ?? null,
        })),
      ),
    );
    for (const thread of byKey.values()) {
      for (const c of thread.conversations) {
        const l = linked[String(c.id)];
        if (l) thread.linkedByConversation[String(c.id)] = l;
      }
    }

    return [...byKey.values()].sort(
      (a, b) =>
        Number(a.isHistoric) - Number(b.isHistoric) ||
        (a.isHistoric ? 0 : a.sortTier - b.sortTier) ||
        b.sortAt - a.sortAt,
    );
  }, [conversations, notifications, unreadByConversation, itemMeta, pendingRatingIds, t, currentUserId]);

  return threads;
}
