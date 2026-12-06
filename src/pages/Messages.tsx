
import { useCallback, useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { useConversations } from "@/hooks/useConversations";
import { PostThreadList } from "@/components/messaging/PostThreadList";
import { PostThreadView } from "@/components/messaging/PostThreadView";
import { MessageSquare, AlertCircle } from "lucide-react";
import { Toaster } from "@/components/ui/toaster";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { Skeleton } from "@/components/ui/skeleton";
import { useNotifications } from "@/hooks/useNotifications";
import { useUnreadMessagesCount } from "@/hooks/useUnreadMessagesCount";
import { usePostThreads } from "@/hooks/usePostThreads";
import { MainNav } from "@/components/MainNav";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { DEMO_MODE } from "@/config/demoMode";
import { readInboxMemory, writeInboxMemory } from "@/lib/inboxMemory";

/**
 * The inbox (#100, 2026-11-28): one thread per post, holding both its chats and
 * its notifications. No more Meddelanden/Aviseringar tabs. Old links still work:
 * ?conversation=<id> and ?item=<id> open that post's thread, ?tab=… shows the list.
 * Plain /messages reopens the thread that was open when the user left (C17).
 */
const Messages = () => {
  const { user, isLoading: authLoading } = useGlobalAuth();
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [deepLinkConversationId, setDeepLinkConversationId] = useState<string | null>(null);
  const { conversations, isLoading: conversationsLoading, error, refreshConversations, markAllConversationsAsRead } = useConversations();
  const { notifications, isLoading: notificationsLoading, markAsRead, markAllAsRead } = useNotifications();
  const { unreadByConversation } = useUnreadMessagesCount();
  const threads = usePostThreads(conversations, notifications, unreadByConversation, user?.id);
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const markedAsRead = useRef(new Set<string>());
  const refetchedFor = useRef(new Set<string>());

  // Realtime doesn't tell us about a chat created for us (being chosen as a
  // receiver or helper), so a notification naming a chat we haven't loaded
  // triggers a refetch, once per chat.
  const missingConversationKey = notifications
    .map((n) => n.conversation_id)
    .filter((id): id is string => !!id && !conversations.some((c) => String(c.id) === String(id)))
    .join(",");
  useEffect(() => {
    if (!missingConversationKey || conversationsLoading) return;
    const fresh = missingConversationKey.split(",").filter((id) => !refetchedFor.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => refetchedFor.current.add(id));
    refreshConversations();
  }, [missingConversationKey, conversationsLoading, refreshConversations]);
  // Safety net: if auth or the lists never resolve on cold load, flip to a
  // rendered empty state after 5s rather than spinning forever.
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);
  const anyLoading = authLoading || conversationsLoading || notificationsLoading;
  useEffect(() => {
    if (!anyLoading) {
      setLoadingTimedOut(false);
      return;
    }
    const timer = setTimeout(() => setLoadingTimedOut(true), 5000);
    return () => clearTimeout(timer);
  }, [anyLoading]);

  const isLoading = anyLoading && !loadingTimedOut;

  // Deep links. ?conversation=<id> opens the thread of that chat's post with
  // the chat selected; ?item=<id> opens the post's thread; ?tab=… (the bottom
  // nav, old links) goes back to the list.
  useEffect(() => {
    const cid = searchParams.get("conversation");
    const itemId = searchParams.get("item");
    const tab = searchParams.get("tab");
    const clear = (...keys: string[]) => {
      const next = new URLSearchParams(searchParams);
      keys.forEach((k) => next.delete(k));
      setSearchParams(next, { replace: true });
    };

    if (cid) {
      const conv = conversations.find((c) => String(c.id) === cid);
      if (!conv) {
        // Refetch once for this chat; refetching on every render would loop
        // if the chat never comes back (left, or not ours).
        if (!conversationsLoading && !refetchedFor.current.has(cid)) {
          refetchedFor.current.add(cid);
          refreshConversations();
        }
        return;
      }
      setActiveKey(conv.item_id != null ? String(conv.item_id) : "other");
      setDeepLinkConversationId(cid);
      clear("conversation");
      return;
    }
    if (itemId) {
      setActiveKey(itemId);
      setDeepLinkConversationId(null);
      clear("item");
      return;
    }
    if (tab) {
      setActiveKey(null);
      clear("tab");
    }
  }, [searchParams, conversations, conversationsLoading, setSearchParams, refreshConversations]);

  // Coming back to the inbox reopens the thread (and chat) that was open, unless
  // the link says otherwise (C17).
  const restoredFor = useRef<string | null>(null);
  const restoredKey = useRef<string | null>(null);
  useEffect(() => {
    const uid = user?.id;
    if (!uid || restoredFor.current === uid) return;
    restoredFor.current = uid;
    if (searchParams.get("conversation") || searchParams.get("item") || searchParams.get("tab")) return;
    const mem = readInboxMemory(uid);
    if (!mem) return;
    restoredKey.current = mem.threadKey;
    setActiveKey(mem.threadKey);
    setDeepLinkConversationId(mem.conversationId);
  }, [user?.id, searchParams]);

  const markConversationReadOnce = useCallback(async (conversationId: string) => {
    if (DEMO_MODE || !conversationId) return;

    // Dedupe only against concurrent in-flight calls for the SAME
    // conversation, not for the entire session. The previous persistent
    // Set guard meant that once a conversation was opened it could never
    // be re-marked as read again, so new messages arriving while the
    // user was on another tab would leave last_read_at stuck at the
    // first-open timestamp even after re-opening the conversation.
    if (markedAsRead.current.has(conversationId)) {
      console.debug('[messages] mark_conversation_read skipped (in-flight)', conversationId);
      return;
    }
    markedAsRead.current.add(conversationId);

    try {
      console.debug('[messages] mark_conversation_read →', conversationId);
      const { data: rpcData, error: rpcError } = await (supabase.rpc as any)(
        'mark_conversation_read',
        { p_conversation_id: conversationId },
      );

      if (rpcError) {
        console.error(
          '[messages] mark_conversation_read RPC failed, falling back:',
          { conversationId, error: rpcError },
        );
        const { data: sessionData } = await supabase.auth.getSession();
        const userId = sessionData.session?.user.id;
        if (!userId) {
          console.error('[messages] mark_conversation_read fallback aborted: no session');
          return;
        }

        const { error: updErr } = await supabase
          .from('conversation_participants')
          .update({ last_read_at: new Date().toISOString() })
          .eq('conversation_id', conversationId)
          .eq('user_id', userId);
        if (updErr) {
          console.error('[messages] fallback participant update failed:', updErr);
        } else {
          console.debug('[messages] fallback participant update OK', { conversationId });
        }

        const { error: msgErr } = await supabase
          .from('messages')
          .update({ read_at: new Date().toISOString() })
          .eq('conversation_id', conversationId)
          .neq('sender_id', userId)
          .is('read_at', null);
        if (msgErr) console.error('[messages] fallback messages update failed:', msgErr);
      } else {
        console.debug('[messages] mark_conversation_read OK', { conversationId, rpcData });
      }

      window.dispatchEvent(
        new CustomEvent('pif:conversation-read', { detail: { conversationId } }),
      );
    } catch (err) {
      console.error('[messages] Error marking conversation as read:', { conversationId, err });
    } finally {
      // Release the in-flight lock so future opens (after new messages
      // arrive on the same conversation) can re-mark it as read.
      markedAsRead.current.delete(conversationId);
    }
  }, []);

  // The chat on screen inside the open thread.
  const [shownConversationId, setShownConversationId] = useState<string | null>(null);
  useEffect(() => {
    if (!activeKey) setShownConversationId(null);
  }, [activeKey]);
  // The chat on screen plus the chats shown with it (same person, other
  // active pifs; Trello #150) all count as read.
  const activeThreadForRead = activeKey ? threads.find((th) => th.key === activeKey) ?? null : null;
  const shownIdsKey = shownConversationId
    ? [
        shownConversationId,
        ...(activeThreadForRead?.linkedByConversation[shownConversationId] ?? []).map((l) => l.conversationId),
      ].join(",")
    : "";
  useEffect(() => {
    if (!shownIdsKey) return;
    shownIdsKey.split(",").forEach((id) => void markConversationReadOnce(id));
  }, [shownIdsKey, markConversationReadOnce]);

  // When new messages arrive while a conversation is open, re-mark it as
  // read so last_read_at advances past those messages too.
  useEffect(() => {
    if (DEMO_MODE || !shownIdsKey) return;
    const ids = shownIdsKey.split(",");
    const channel = supabase
      .channel(`messages-read-tracker:${shownIdsKey}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter: ids.length > 1 ? `conversation_id=in.(${shownIdsKey})` : `conversation_id=eq.${ids[0]}`,
        },
        (payload: any) => {
          const cid = String(payload?.new?.conversation_id ?? ids[0]);
          void markConversationReadOnce(ids.includes(cid) ? cid : ids[0]);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [shownIdsKey, markConversationReadOnce]);

  const activeThread = activeKey ? threads.find((th) => th.key === activeKey) ?? null : null;

  // Remember what is open; the back arrow or the list clears it.
  useEffect(() => {
    if (!user?.id || restoredFor.current !== user.id) return;
    writeInboxMemory(activeKey ? { userId: user.id, threadKey: activeKey, conversationId: shownConversationId } : null);
  }, [user?.id, activeKey, shownConversationId]);

  // A remembered thread that no longer exists (post deleted, chat left): show the list.
  useEffect(() => {
    if (anyLoading || !activeKey || activeThread || activeKey !== restoredKey.current) return;
    restoredKey.current = null;
    setActiveKey(null);
  }, [anyLoading, activeKey, activeThread]);

  const handleMarkAllRead = () => {
    const ids = Object.entries(unreadByConversation)
      .filter(([, n]) => (n ?? 0) > 0)
      .map(([cid]) => cid);
    if (ids.length > 0) void markAllConversationsAsRead(ids);
    void markAllAsRead();
  };

  const handleMarkEventsRead = useCallback(
    (ids: string[]) => {
      ids.forEach((id) => void markAsRead(id));
    },
    [markAsRead],
  );

  const isEmpty = threads.length === 0;

  return (
    <>
      <div className="max-w-3xl mx-auto px-4 pb-20 pt-4">
        <h1 className="text-xl font-semibold mb-3">{t("nav.messages")}</h1>
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-1 border rounded-lg overflow-hidden">
              <Skeleton className="h-96 w-full" />
            </div>
            <div className="md:col-span-2 border rounded-lg overflow-hidden hidden md:block">
              <Skeleton className="h-96 w-full" />
            </div>
          </div>
        ) : error ? (
          <div className="text-center my-8 p-6 border border-destructive/30 rounded-lg bg-destructive/5">
            <AlertCircle className="w-12 h-12 mx-auto text-destructive mb-2" />
            <p className="text-destructive font-medium">{t("messages.failed_load_conversations")}</p>
            <p className="text-sm text-destructive/70 mt-2">{error.message}</p>
            <p className="text-sm text-muted-foreground mt-4">{t("messages.try_refreshing")}</p>
          </div>
        ) : isEmpty ? (
          <div className="flex flex-col items-center justify-center p-8 text-center bg-muted/30 border rounded-lg">
            <MessageSquare className="h-12 w-12 mb-4 text-muted-foreground opacity-50" />
            <h2 className="text-lg font-semibold text-foreground mb-2">{t("messages.no_conversations_title")}</h2>
            <p className="text-sm text-muted-foreground">{t("messages.no_conversations_description")}</p>
          </div>
        ) : (
          <div className={`inbox-grid grid grid-cols-1 md:grid-cols-3 gap-4 ${activeThread ? "inbox-grid-open" : ""}`}>
            <div
              className={`inbox-list-pane md:col-span-1 border rounded-lg overflow-hidden md:max-h-70dvh ${
                activeThread ? "hidden md:block" : ""
              }`}
            >
              <PostThreadList
                threads={threads}
                activeKey={activeKey}
                onSelect={(key) => {
                  setDeepLinkConversationId(null);
                  setActiveKey(key);
                }}
                onMarkAllRead={handleMarkAllRead}
              />
            </div>
            <div
              className={`md:col-span-2 border rounded-lg overflow-hidden flex flex-col h-70dvh max-h-70dvh min-h-0 ${
                activeThread ? "inbox-thread-pane" : "inbox-thread-pane hidden md:flex"
              }`}
            >
              {activeThread ? (
                <PostThreadView
                  key={activeThread.key}
                  thread={activeThread}
                  initialConversationId={deepLinkConversationId}
                  unreadByConversation={unreadByConversation}
                  onBack={() => setActiveKey(null)}
                  onMarkEventsRead={handleMarkEventsRead}
                  onConversationShown={setShownConversationId}
                />
              ) : (
                <div className="flex items-center justify-center flex-1 text-muted-foreground">
                  <p>{t("messages.select_thread", { defaultValue: "Välj ett inlägg för att se vad som hänt" })}</p>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
      <MainNav />
      <Toaster />
    </>
  );
};

export default Messages;
