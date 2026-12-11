
import { useState, useEffect, useCallback, useRef } from "react";
import { ensureTermsAccepted } from "@/stores/termsStore";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import type { Message } from "@/types/messaging";
import { DEMO_MODE } from "@/config/demoMode";
import { MOCK_MESSAGES } from "@/data/mockConversations";
import { DEMO_USER } from "@/data/mockUser";
import {
  CHAT_IMAGE_ONLY_TEXT,
  prepareChatImage,
  removeChatImage,
  uploadChatImage,
} from "@/lib/chatImages";

/**
 * Messages of one chat. `linkedIds`: other chats shown in the same timeline
 * (same two people, other active pifs; Trello #150). Sending always goes to
 * `conversationId`.
 */
export function useMessages(conversationId: string, linkedIds: string[] = []) {
  const linkedKey = linkedIds.join(",");
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const { toast } = useToast();
  const { t } = useTranslation();

  useEffect(() => {
    if (!conversationId) {
      setMessages([]);
      setIsLoading(false);
      return;
    }

    // Demo mode: return mock messages
    if (DEMO_MODE) {
      const timer = setTimeout(() => {
        const mockMessages = MOCK_MESSAGES[conversationId] || [];
        setMessages(mockMessages as Message[]);
        setIsLoading(false);
      }, 200);

      return () => clearTimeout(timer);
    }

    const fetchMessages = async () => {
      try {
        setIsLoading(true);
        setError(null);

        // Using a database function to safely check permissions
        const { data: isParticipant, error: accessError } = await supabase
          .rpc('is_conversation_participant', { p_conversation_id: conversationId });

        if (accessError) throw accessError;

        if (!isParticipant) {
          throw new Error("You don't have access to this conversation");
        }

        // Fetch messages once access is confirmed
        const ids = [conversationId, ...(linkedKey ? linkedKey.split(",") : [])];
        const { data, error: messagesError } = await supabase
          .from('messages')
          .select('*')
          .in('conversation_id', ids)
          .order('created_at', { ascending: true });

        if (messagesError) throw messagesError;

        setMessages((data || []).map((m: any) => ({ ...m, id: String(m.id) })));
      } catch (err) {
        console.error('Error fetching messages:', err);
        setError(err as Error);
        toast({
          variant: "destructive",
          title: t('interactions.messages_load_failed'),
          description: (err as Error).message,
        });
      } finally {
        setIsLoading(false);
      }
    };

    fetchMessages();

    // Realtime: handle inserts AND updates (soft-deletes, read receipts).
    const filter = linkedKey
      ? `conversation_id=in.(${[conversationId, linkedKey].join(",")})`
      : `conversation_id=eq.${conversationId}`;
    const channel = supabase
      .channel(`public:messages:${conversationId}:${linkedKey}`)
      .on('postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'messages',
          filter
        },
        (payload) => {
          const newMessage = { ...(payload.new as any), id: String((payload.new as any).id) } as Message;
          setMessages(currentMessages => {
            if (currentMessages.some(m => m.id === newMessage.id)) return currentMessages;
            return [...currentMessages, newMessage];
          });
          // Do NOT mark the conversation as read here — it would loop via the
          // realtime UPDATE on messages.read_at and re-trigger fetches in
          // useConversations. Marking happens once on open.
        })
      .on('postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'messages',
          filter
        },
        (payload) => {
          const updated = { ...(payload.new as any), id: String((payload.new as any).id) } as Message;
          setMessages(curr => curr.map(m => (m.id === updated.id ? { ...m, ...updated } : m)));
        })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, linkedKey, toast]);

  /** Send text, a photo, or both. A photo is re-encoded (metadata stripped)
   *  and uploaded first; the message then points at it. */
  const sendMessage = async (content: string, image?: File | null) => {
    if (!conversationId || (!content.trim() && !image)) {
      return;
    }
    if (!DEMO_MODE && !ensureTermsAccepted()) return;

    if (DEMO_MODE) {
      const newMessage: Message = {
        id: `demo-msg-${Date.now()}`,
        conversation_id: conversationId,
        sender_id: DEMO_USER.id,
        content: content.trim(),
        created_at: new Date().toISOString(),
        read_at: null,
      };

      setMessages(currentMessages => [...currentMessages, newMessage]);
      return newMessage;
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const userId = sessionData.session?.user.id;

      if (!userId) {
        throw new Error("You must be signed in to send messages");
      }

      let imagePath: string | null = null;
      if (image) {
        try {
          const prepared = await prepareChatImage(image);
          imagePath = await uploadChatImage(conversationId, userId, prepared);
        } catch (err) {
          console.error('Error uploading chat photo:', err);
          toast({
            variant: "destructive",
            title: t('messages.photo_failed'),
            description: (err as Error).message,
          });
          throw Object.assign(err as object, { __toasted: true });
        }
      }

      const { data, error } = await supabase
        .from('messages')
        .insert({
          conversation_id: conversationId,
          sender_id: userId,
          content: content.trim() || CHAT_IMAGE_ONLY_TEXT,
          ...(imagePath ? { image_path: imagePath } : {}),
        } as any)
        .select()
        .single();

      if (error) {
        // Don't leave an orphaned file behind.
        if (imagePath) await removeChatImage(imagePath);
        throw error;
      }

      return data;
    } catch (err) {
      console.error('Error sending message:', err);
      if (!(err as any)?.__toasted) {
        toast({
          variant: "destructive",
          title: t('interactions.message_send_failed'),
          description: (err as Error).message,
        });
      }
      throw err;
    }
  };

  const deleteMessage = useCallback(async (messageId: string) => {
    if (DEMO_MODE) {
      setMessages(curr =>
        curr.map(m =>
          m.id === messageId
            ? { ...m, deleted_at: new Date().toISOString(), content: "" }
            : m,
        ),
      );
      return;
    }
    try {
      // Optimistic local update so the placeholder shows immediately.
      setMessages(curr =>
        curr.map(m =>
          m.id === messageId
            ? { ...m, deleted_at: new Date().toISOString(), content: "" }
            : m,
        ),
      );
      const { error: rpcError } = await (supabase.rpc as any)('delete_own_message', {
        p_message_id: Number(messageId),
      });
      if (rpcError) throw rpcError;
      // The photo is unreadable from now on (the database only serves photos
      // of live messages); remove the file too.
      const imagePath = messagesRef.current.find(m => m.id === messageId)?.image_path;
      if (imagePath) await removeChatImage(imagePath);
    } catch (err) {
      console.error('Error deleting message:', err);
      toast({
        variant: "destructive",
        title: t('messages.delete_message_failed', { defaultValue: 'Kunde inte ta bort meddelandet' }),
        description: (err as Error).message,
      });
    }
  }, [toast, t]);

  return { messages, isLoading, error, sendMessage, deleteMessage };
}
