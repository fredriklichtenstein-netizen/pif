import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Emoji reactions on chat messages (Trello #96). One per person per message,
 * from a fixed set (the database checks the same list). Only the chat's
 * participants can read them; nobody reacts to their own message.
 */
export const REACTION_EMOJIS = ["❤️", "👍", "😂", "😮", "😢", "🙏"] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface MessageReaction {
  id: number;
  message_id: number;
  user_id: string;
  emoji: string;
}

const db = supabase as any;

export function useMessageReactions(
  conversationId: string | null | undefined,
  currentUserId?: string,
  /** Chats shown in the same timeline (Trello #150). */
  linkedIds: string[] = [],
) {
  const linkedKey = linkedIds.join(",");
  const [byId, setById] = useState<Map<number, MessageReaction>>(new Map());
  const byIdRef = useRef(byId);
  byIdRef.current = byId;

  const upsertLocal = useCallback((r: MessageReaction) => {
    setById((prev) => {
      const next = new Map(prev);
      // One per person per message: drop any other row of theirs on it.
      for (const [id, x] of next) {
        if (id !== r.id && x.message_id === r.message_id && x.user_id === r.user_id) next.delete(id);
      }
      next.set(r.id, r);
      return next;
    });
  }, []);

  const removeLocal = useCallback((id: number) => {
    setById((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!conversationId) return;
    let cancelled = false;
    setById(new Map());

    const load = async () => {
      const { data, error } = await db
        .from("message_reactions")
        .select("id, message_id, user_id, emoji")
        .in("conversation_id", [conversationId, ...(linkedKey ? linkedKey.split(",") : [])]);
      if (cancelled || error || !Array.isArray(data)) return;
      setById(new Map(data.map((r: MessageReaction) => [Number(r.id), { ...r, id: Number(r.id), message_id: Number(r.message_id) }])));
    };
    void load();

    const toReaction = (row: any): MessageReaction | null =>
      row && row.id != null && row.message_id != null
        ? { id: Number(row.id), message_id: Number(row.message_id), user_id: row.user_id, emoji: row.emoji }
        : null;

    const filter = linkedKey
      ? `conversation_id=in.(${[conversationId, linkedKey].join(",")})`
      : `conversation_id=eq.${conversationId}`;
    const channel = supabase
      .channel(`message-reactions-${conversationId}-${linkedKey}`)
      .on(
        "postgres_changes" as any,
        { event: "INSERT", schema: "public", table: "message_reactions", filter },
        (payload: any) => {
          const r = toReaction(payload.new);
          if (r) upsertLocal(r);
        },
      )
      .on(
        "postgres_changes" as any,
        { event: "UPDATE", schema: "public", table: "message_reactions", filter },
        (payload: any) => {
          const r = toReaction(payload.new);
          if (r) upsertLocal(r);
        },
      )
      // Deletes can't be filtered and carry only the id (RLS table).
      .on(
        "postgres_changes" as any,
        { event: "DELETE", schema: "public", table: "message_reactions" },
        (payload: any) => {
          const id = payload.old?.id;
          if (id != null) removeLocal(Number(id));
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      try {
        supabase.removeChannel(channel);
      } catch {
        /* noop */
      }
    };
  }, [conversationId, linkedKey, upsertLocal, removeLocal]);

  const byMessage = useMemo(() => {
    const map = new Map<number, MessageReaction[]>();
    for (const r of byId.values()) {
      const list = map.get(r.message_id);
      if (list) list.push(r);
      else map.set(r.message_id, [r]);
    }
    return map;
  }, [byId]);

  /** Set, change or (same emoji again / null) remove the viewer's reaction. */
  const react = useCallback(
    async (
      messageId: string | number,
      emoji: ReactionEmoji | null,
      /** The message's own chat, when it isn't `conversationId` (linked chats). */
      messageConversationId?: string,
    ): Promise<boolean> => {
      if (!currentUserId) return false;
      const mid = Number(messageId);
      const mine = [...byIdRef.current.values()].find((r) => r.message_id === mid && r.user_id === currentUserId);
      const before = byIdRef.current;

      if (mine && (emoji === null || mine.emoji === emoji)) {
        removeLocal(mine.id);
        const { error } = await db.from("message_reactions").delete().eq("id", mine.id);
        if (error) setById(before);
        return !error;
      }
      if (!emoji) return true;

      if (mine) {
        upsertLocal({ ...mine, emoji });
        const { error } = await db.from("message_reactions").update({ emoji }).eq("id", mine.id);
        if (error) setById(before);
        return !error;
      }

      const { data, error } = await db
        .from("message_reactions")
        .insert({ message_id: mid, conversation_id: messageConversationId ?? conversationId, user_id: currentUserId, emoji })
        .select("id, message_id, user_id, emoji")
        .single();
      if (error || !data) return false;
      upsertLocal({ id: Number(data.id), message_id: Number(data.message_id), user_id: data.user_id, emoji: data.emoji });
      return true;
    },
    [conversationId, currentUserId, upsertLocal, removeLocal],
  );

  return { byMessage, react };
}
