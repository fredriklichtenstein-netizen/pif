import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { debugLog } from "@/utils/authDebug";
import { toast } from "@/hooks/use-toast";
import { clearPostsCache } from "@/services/posts/optimized";
import { invalidateOptimizedFeedQueries } from "@/hooks/feed/useOptimizedFeed";

/**
 * Tells the feed a pif/wish just left the active pool, regardless of
 * whether the feed happens to be mounted right now. Completion always
 * happens from the conversation view, never from the feed itself, so
 * useOptimizedFeed's own 'item-operation-success' listener (registered
 * only while it's mounted) is frequently NOT listening at the moment
 * this fires -- confirmed live as the actual bug behind "completed pifs
 * don't disappear from the feed": realtime delivery, RLS, grants, the
 * server query and the client-side terminal-status filter all check out
 * correctly (verified directly against production), but two separate
 * caches sit in front of that correct query, and neither was ever
 * invalidated by completion:
 *  - getOptimizedPosts' OWN in-memory cache (services/posts/optimized.ts,
 *    DatabaseCache, 5-minute TTL) -- module-level, survives the feed
 *    unmounting. clearPostsCache() is a plain function, not tied to any
 *    mounted listener, so calling it here works regardless of mount state.
 *  - React Query's own cache (staleTime 30s) -- a fresh mount within that
 *    30s window would serve its cached (pre-completion) data WITHOUT even
 *    calling getOptimizedPosts again, so clearing the cache above alone
 *    isn't enough. invalidateOptimizedFeedQueries marks the cached query
 *    stale directly on the shared QueryClient singleton, which (like
 *    clearPostsCache) needs no mounted observer to take effect -- it's
 *    the same call useOptimizedFeed's own listeners already make when
 *    the feed IS mounted, just reachable here too.
 * The event dispatch alongside both is a bonus for when the feed IS
 * mounted (immediate fade-out + surgical cache removal, via
 * useOptimizedFeed's existing 'item-operation-success' handler).
 */
function notifyFeedItemLeftActivePool(itemId: number, queryClient: QueryClient) {
  try {
    clearPostsCache();
    invalidateOptimizedFeedQueries(queryClient);
    document.dispatchEvent(
      new CustomEvent("item-operation-success", {
        detail: { itemId, operationType: "archive" },
      }),
    );
  } catch (e) {
    console.error("Failed to notify feed of item leaving the active pool:", e);
  }
}

/**
 * Verify a hydrated Supabase session exists before invoking auth-sensitive
 * RPCs. Returns the session if valid; otherwise logs + toasts and returns null.
 */
async function ensureSession(label: string) {
  try {
    const [{ data: sessData }, { data: userData }] = await Promise.all([
      supabase.auth.getSession(),
      supabase.auth.getUser(),
    ]);
    const session = sessData?.session ?? null;
    debugLog("rpc", `pre-RPC auth probe: ${label}`, {
      hasSession: !!session,
      hasAccessToken: !!session?.access_token,
      sessionUserId: session?.user?.id ?? null,
      getUserId: userData?.user?.id ?? null,
    });
    if (!session?.access_token) {
      console.error(`[rpc] ${label}: no session/access_token; aborting RPC`);
      toast({
        title: "Du måste vara inloggad",
        description: "Sessionen kunde inte verifieras. Logga in igen och försök på nytt.",
        variant: "destructive",
      });
      return null;
    }
    return session;
  } catch (err) {
    console.error(`[rpc] ${label}: ensureSession threw`, err);
    return null;
  }
}

export type PifRole = "piffer" | "receiver";

export interface PifCompletionState {
  pifferConfirmed: boolean;
  receiverConfirmed: boolean;
  pifStatus: string | null;
  /** When both sides confirmed (pif_status flips to 'completed'). Anchors
   *  the 7-day conversation-reopen request window. */
  completedAt: string | null;
  loading: boolean;
}

const numericItemId = (id: string | number | null | undefined): number | null => {
  if (id === null || id === undefined) return null;
  const n = typeof id === "number" ? id : parseInt(String(id), 10);
  return Number.isFinite(n) ? n : null;
};

interface SystemMessageOptions {
  /** When set, only this user sees the message (filtered in ConversationView). */
  targetUserId?: string | null;
}

/**
 * Posts a Swedish system message into the conversation thread. Marked as
 * is_system_message so it is rendered as a neutral note. When
 * `targetUserId` is provided the message is only shown to that user — used
 * to deliver second-person ("du/dig") variants of completion-flow updates.
 */
export async function postPifSystemMessage(
  conversationId: string,
  content: string,
  options: SystemMessageOptions = {},
): Promise<void> {
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const userId = sessionData.session?.user.id;
    if (!userId || !conversationId) return;
    const payload: Record<string, unknown> = {
      conversation_id: conversationId,
      sender_id: userId,
      content,
      is_system_message: true,
    };
    if (options.targetUserId) payload.target_user_id = options.targetUserId;
    await (supabase.from("messages") as any).insert(payload);
  } catch (err) {
    console.error("Failed to post pif system message:", err);
  }
}

export function usePifCompletion(
  conversationId: string | null,
  itemId: string | number | null | undefined,
  /** Current viewer's user id (the piffer or receiver acting on the UI). */
  currentUserId?: string | null,
  /** The other participant's user id; used to target second-person messages. */
  otherUserId?: string | null,
) {
  const id = numericItemId(itemId);
  const conversationIdArg = conversationId;
  const otherUserIdArg = otherUserId;
  const queryClient = useQueryClient();
  const [state, setState] = useState<PifCompletionState>({
    pifferConfirmed: false,
    receiverConfirmed: false,
    pifStatus: null,
    completedAt: null,
    loading: true,
  });
  // Whether the underlying item is a wish (item_type='request'). Drives
  // wish-vs-pif copy in every system message posted from this hook. Fetched
  // once with the initial items row; item_type does not change after creation.
  const [isRequest, setIsRequest] = useState(false);
  // Wishes (since 2026-11-27): the handover is confirmed per chosen helper,
  // on that helper's interest row (owner_confirmed_at / helper_confirmed_at),
  // and confirming never completes the wish -- the wisher closes it
  // (complete_wish). The helper in this conversation is the other participant
  // when the viewer owns the wish, otherwise the viewer. Without a helper
  // (the post's interest list) the hook has no per-helper state.
  const isRequestRef = useRef(false);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const helperId = !isRequest || !ownerId
    ? null
    : currentUserId && currentUserId === ownerId
      ? (otherUserId ?? null)
      : (currentUserId ?? null);
  const helperIdRef = useRef<string | null>(null);
  helperIdRef.current = helperId;

  const loadHelperRow = useCallback(async (): Promise<{ owner: boolean; helper: boolean } | null> => {
    const hid = helperIdRef.current;
    if (id === null || !hid) return null;
    const { data } = await (supabase.from("interests") as any)
      .select("owner_confirmed_at, helper_confirmed_at")
      .eq("item_id", id)
      .eq("user_id", hid)
      .eq("status", "selected")
      .maybeSingle();
    const next = { owner: !!data?.owner_confirmed_at, helper: !!data?.helper_confirmed_at };
    setState((s) => ({ ...s, pifferConfirmed: next.owner, receiverConfirmed: next.helper }));
    return next;
  }, [id]);

  const applyRow = useCallback((row: any) => {
    if (!row) return;
    const nextStatus = (row.pif_status as string) || null;
    console.log("[usePifCompletion] completion row applied", {
      itemId: id,
      pifStatus: nextStatus,
      pifferConfirmed: !!row.piffer_confirmed_handoff,
      receiverConfirmed: !!row.receiver_confirmed_receipt,
    });
    setState((prev) => {
      // Notify listeners (e.g. conversation list) the first time we
      // observe a terminal pif_status so Aktiva → Historik moves happen
      // immediately without a refetch or page refresh.
      if (
        (nextStatus === "completed" || nextStatus === "archived") &&
        prev.pifStatus !== nextStatus &&
        id !== null &&
        typeof window !== "undefined"
      ) {
        try {
          window.dispatchEvent(
            new CustomEvent("pif:status-changed", {
              detail: { itemId: id, pifStatus: nextStatus },
            }),
          );
        } catch {
          /* noop */
        }
      }
      const wish = isRequestRef.current;
      return {
        pifferConfirmed: wish ? prev.pifferConfirmed : !!row.piffer_confirmed_handoff,
        receiverConfirmed: wish ? prev.receiverConfirmed : !!row.receiver_confirmed_receipt,
        pifStatus: nextStatus,
        completedAt: (row.completed_at as string) ?? null,
        loading: false,
      };
    });
  }, [id]);

  useEffect(() => {
    if (id === null) {
      setState((s) => ({ ...s, loading: false }));
      return;
    }
    let cancelled = false;

    (async () => {
      const { data, error } = await (supabase
        .from("items") as any)
        .select("piffer_confirmed_handoff, receiver_confirmed_receipt, pif_status, completed_at, item_type, user_id")
        .eq("id", id)
        .maybeSingle();
      if (cancelled) return;
      if (error) {
        console.error("Failed to load pif completion state:", error);
        setState((s) => ({ ...s, loading: false }));
        return;
      }
      const nextIsRequest =
        String((data as any)?.item_type || "offer").toLowerCase() === "request";
      setIsRequest(nextIsRequest);
      isRequestRef.current = nextIsRequest;
      setOwnerId(((data as any)?.user_id as string) ?? null);
      console.log("[copy-audit] usePifCompletion isRequest derived", {
        itemId: id,
        rawItemType: (data as any)?.item_type ?? null,
        isRequest: nextIsRequest,
      });
      applyRow(data);
    })();

    const channel = supabase
      .channel(`pif-completion:${id}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "items",
          filter: `id=eq.${id}`,
        },
        (payload) => applyRow(payload.new),
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "interests",
          filter: `item_id=eq.${id}`,
        },
        () => {
          if (isRequestRef.current) void loadHelperRow();
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      supabase.removeChannel(channel);
    };
  }, [id, applyRow, loadHelperRow]);

  // Wish: load this conversation's helper handover once the helper is known.
  useEffect(() => {
    if (isRequest && helperId) void loadHelperRow();
  }, [isRequest, helperId, loadHelperRow]);

  const confirmHandoff = useCallback(
    async (role: PifRole) => {
      if (id === null) {
        console.log("[usePifCompletion] confirmHandoff aborted before RPC: missing item id", {
          role,
          conversationId,
          currentUserId: currentUserId ?? null,
          otherUserId: otherUserId ?? null,
        });
        return { ok: false } as const;
      }
      if (!(await ensureSession("confirm_pif_handoff"))) return { ok: false } as const;
      if (isRequestRef.current) {
        const hid = helperIdRef.current;
        if (!hid) return { ok: false } as const;
        const { data: res, error: wErr } = await (supabase.rpc as any)("confirm_wish_handoff", {
          p_item_id: id,
          p_helper_id: hid,
          p_role: role === "piffer" ? "owner" : "helper",
        });
        if (wErr) {
          console.error("confirm_wish_handoff failed:", wErr);
          return { ok: false, error: wErr } as const;
        }
        const ownerOk = !!(res as any)?.owner_confirmed;
        const helperOk = !!(res as any)?.helper_confirmed;
        setState((s) => ({ ...s, pifferConfirmed: ownerOk, receiverConfirmed: helperOk }));
        if (conversationId) {
          const otherDone = role === "piffer" ? helperOk : ownerOk;
          if (role === "piffer") {
            await postPifSystemMessage(conversationId,
              otherDone ? "Du har bekräftat att önskan är uppfylld. Ni har båda bekräftat." : "Du har bekräftat att önskan är uppfylld. Väntar på att den som hjälpte dig också bekräftar.",
              { targetUserId: currentUserId ?? null });
            await postPifSystemMessage(conversationId,
              otherDone ? "Önskaren har bekräftat att önskan är uppfylld. Ni har båda bekräftat." : "Önskaren har bekräftat att önskan är uppfylld. Väntar på att du också bekräftar.",
              { targetUserId: otherUserId ?? null });
          } else {
            await postPifSystemMessage(conversationId,
              otherDone ? "Du har bekräftat att önskan är uppfylld. Ni har båda bekräftat." : "Du har bekräftat att önskan är uppfylld. Väntar på att önskaren också bekräftar.",
              { targetUserId: currentUserId ?? null });
            await postPifSystemMessage(conversationId,
              otherDone ? "Den som hjälpte dig har bekräftat. Ni har båda bekräftat." : "Den som hjälpte dig har bekräftat att önskan är uppfylld. Väntar på att du också bekräftar.",
              { targetUserId: otherUserId ?? null });
          }
        }
        return { ok: true } as const;
      }
      console.log("[usePifCompletion] calling confirm_pif_handoff RPC", {
        p_item_id: id,
        p_role: role,
        conversationId,
        currentUserId: currentUserId ?? null,
        otherUserId: otherUserId ?? null,
      });
      let { error } = await (supabase.rpc as any)("confirm_pif_handoff", {
        p_item_id: id,
        p_role: role,
      });
      if (error && (error.code === "42501" || /not authorized/i.test(error.message || ""))) {
        console.warn("[rpc] confirm_pif_handoff 42501; refreshing session and retrying once");
        await new Promise((r) => setTimeout(r, 500));
        const { data: refreshed } = await supabase.auth.getSession();
        debugLog("rpc", "confirm_pif_handoff retry session probe", {
          hasSession: !!refreshed?.session,
          hasAccessToken: !!refreshed?.session?.access_token,
        });
        if (!refreshed?.session?.access_token) {
          toast({
            title: "Du måste vara inloggad",
            description: "Sessionen kunde inte verifieras. Logga in igen och försök på nytt.",
            variant: "destructive",
          });
          return { ok: false, error } as const;
        }
        ({ error } = await (supabase.rpc as any)("confirm_pif_handoff", {
          p_item_id: id,
          p_role: role,
        }));
      }
      if (error) {
        console.error("confirm_pif_handoff failed:", error);
        return { ok: false, error } as const;
      }
      const { data: latestRow, error: latestErr } = await (supabase.from("items") as any)
        .select("piffer_confirmed_handoff, receiver_confirmed_receipt, pif_status, completed_at")
        .eq("id", id)
        .maybeSingle();
      if (latestErr) {
        console.warn("[usePifCompletion] post-confirm item refetch failed", latestErr);
      }
      const nextPifferConfirmed = latestRow
        ? !!latestRow.piffer_confirmed_handoff
        : role === "piffer" || state.pifferConfirmed;
      const nextReceiverConfirmed = latestRow
        ? !!latestRow.receiver_confirmed_receipt
        : role === "receiver" || state.receiverConfirmed;
      const nextStatus = (latestRow?.pif_status as string | undefined) || null;
      const both =
        nextPifferConfirmed && nextReceiverConfirmed;
      if (both && id !== null) notifyFeedItemLeftActivePool(id, queryClient);
      setState((s) => ({
        ...s,
        pifferConfirmed: nextPifferConfirmed,
        receiverConfirmed: nextReceiverConfirmed,
        pifStatus: both ? "completed" : nextStatus ?? s.pifStatus,
        completedAt: (latestRow?.completed_at as string | undefined) ?? s.completedAt,
      }));
      if (conversationId) {
        const pick = (pif: string, wish: string) => (isRequest ? wish : pif);
        if (role === "piffer") {
          const receiverAlreadyConfirmed = nextReceiverConfirmed;
          if (!receiverAlreadyConfirmed) {
            // Piffer confirms first.
            await postPifSystemMessage(
              conversationId,
              pick(
                "Du har bekräftat överlämning. Väntar på att mottagaren bekräftar mottagning.",
                "Du har bekräftat att önskan är uppfylld. Väntar på att den som uppfyllde önskan också bekräftar.",
              ),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              conversationId,
              pick(
                "Piffaren har bekräftat överlämning. Väntar på att du bekräftar mottagning.",
                "Önskaren har bekräftat att önskan är uppfylld. Väntar på att du också bekräftar.",
              ),
              { targetUserId: otherUserId ?? null },
            );
          } else {
            // Piffer confirms second.
            await postPifSystemMessage(
              conversationId,
              pick(
                "Du har bekräftat överlämning.",
                "Du har bekräftat att önskan är uppfylld.",
              ),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              conversationId,
              pick(
                "Piffaren har bekräftat överlämning.",
                "Önskaren har bekräftat att önskan är uppfylld.",
              ),
              { targetUserId: otherUserId ?? null },
            );
          }
        } else {
          const pifferAlreadyConfirmed = nextPifferConfirmed;
          if (!pifferAlreadyConfirmed) {
            // Receiver confirms first.
            await postPifSystemMessage(
              conversationId,
              pick(
                "Du har bekräftat mottagning. Väntar på att piffaren bekräftar överlämning.",
                "Du har bekräftat att önskan är uppfylld. Väntar på att önskaren också bekräftar.",
              ),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              conversationId,
              pick(
                "Mottagaren har bekräftat mottagning. Väntar på att du bekräftar överlämning.",
                "Den som uppfyllde önskan har bekräftat. Väntar på att du också bekräftar.",
              ),
              { targetUserId: otherUserId ?? null },
            );
          } else {
            // Receiver confirms second.
            await postPifSystemMessage(
              conversationId,
              pick(
                "Du har bekräftat mottagning.",
                "Du har bekräftat att önskan är uppfylld.",
              ),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              conversationId,
              pick(
                "Mottagaren har bekräftat mottagning.",
                "Den som uppfyllde önskan har bekräftat.",
              ),
              { targetUserId: otherUserId ?? null },
            );
          }
        }

        // If both sides have now confirmed, post the celebration message
        // visible to both parties. The piffer-side rating modal that
        // opens next must NOT post this again (handled in
        // completeWithRating below).
        if (both) {
          await postPifSystemMessage(
            conversationId,
            pick(
              "Piffen är genomförd! Tack för att ni använde PIF. 🎉",
              "Önskan är uppfylld! Tack för att ni använde PIF. 🎉",
            ),
          );
        }
      }
      return { ok: true } as const;
    },
    [id, conversationId, currentUserId, otherUserId, isRequest, state.pifferConfirmed, state.receiverConfirmed, queryClient],
  );

  const completeWithRating = useCallback(
    async (
      rating: number | null,
      comment?: string,
      /** For callers without a conversation (the post's interest list): whose chat gets the messages. */
      target?: { conversationId: string | null; otherUserId: string | null },
    ) => {
      if (id === null) return { ok: false } as const;
      // Wish closed by the wisher ("Stäng önskan ändå"): no helper rating.
      if (isRequestRef.current && rating === null) return closeWish();
      if (!(await ensureSession("complete_pif_with_rating"))) return { ok: false } as const;
      const conversationId = target?.conversationId ?? conversationIdArg;
      const otherUserId = target?.otherUserId ?? otherUserIdArg;
      // rating null: a wish completed by the wisher ("Markera som klar ändå")
      // -- helpers are not rated (2026-11-26).
      const args: Record<string, unknown> = {
        p_item_id: id,
        p_rating: rating,
      };
      if (comment && comment.trim()) args.p_comment = comment.trim();
      debugLog("rpc", "complete_pif_with_rating args", {
        p_item_id: id,
        p_rating: rating,
        hasComment: !!(comment && comment.trim()),
      });
      const { error } = await (supabase.rpc as any)(
        "complete_pif_with_rating",
        args,
      );
      if (error) {
        console.error("complete_pif_with_rating failed:", error);
        return { ok: false, error } as const;
      }
      notifyFeedItemLeftActivePool(id, queryClient);
      if (conversationId) {
        const pick = (pif: string, wish: string) => (isRequest ? wish : pif);
        // Hard-complete path: receiver hadn't confirmed yet. Only this
        // path posts the "Du markerade..." messages AND the celebration
        // message — when both sides already confirmed, the celebration
        // was already posted by confirmHandoff and must not be repeated.
        if (!state.receiverConfirmed) {
          await postPifSystemMessage(
            conversationId,
            pick(
              "Du markerade piffen som genomförd.",
              "Du markerade önskan som uppfylld.",
            ),
            { targetUserId: currentUserId ?? null },
          );
          await postPifSystemMessage(
            conversationId,
            pick(
              "Piffaren har markerat piffen som genomförd.",
              "Önskaren har markerat önskan som uppfylld.",
            ),
            { targetUserId: otherUserId ?? null },
          );
          await postPifSystemMessage(
            conversationId,
            pick(
              "Piffen är genomförd! Tack för att ni använde PIF. 🎉",
              "Önskan är uppfylld! Tack för att ni använde PIF. 🎉",
            ),
          );
        }
        // The star rating itself stays private. Only post a system message
        // if the piffer left a written comment — visible to both parties.
        if (comment && comment.trim()) {
          await postPifSystemMessage(
            conversationId,
            pick(
              `Kommentar från piffaren: ${comment.trim()}`,
              `Kommentar från önskaren: ${comment.trim()}`,
            ),
          );
        }
      }
      // Fan-out completion notifications to the receiver + piffer.
      try {
        const event = isRequest ? "wish_completed" : "pif_completed";
        await (supabase.rpc as any)("notify_item_interest_event", {
          p_item_id: id,
          p_event: event,
          p_selected_user_id: otherUserId ?? null,
        });
      } catch (e) {
        console.warn("notify_item_interest_event (complete) failed", e);
      }
      setState((s) => ({ ...s, pifStatus: "completed" }));
      return { ok: true } as const;
    },
    [id, conversationId, currentUserId, otherUserId, isRequest, state.receiverConfirmed, queryClient],
  );

  const withdraw = useCallback(
    async (action: "reopen" | "archive") => {
      if (id === null) return { ok: false } as const;
      if (!(await ensureSession("withdraw_pif"))) return { ok: false } as const;
      const { error } = await (supabase.rpc as any)("withdraw_pif", {
        p_item_id: id,
        p_action: action,
        // Wishes (item_type='request') must scope withdrawal to the specific
        // fulfiller in this conversation; otherwise the RPC raises 22023.
        // Pifs (offers) ignore this argument server-side.
        p_fulfiller_id: isRequest ? (otherUserId ?? null) : null,
      });
      if (error) {
        console.error("withdraw_pif failed:", error);
        return { ok: false, error } as const;
      }
      if (action === "archive") notifyFeedItemLeftActivePool(id, queryClient);
      // System messages + notifications are emitted server-side by
      // withdraw_pif. Avoid duplicate client-side inserts here.
      try {
        window.dispatchEvent(new CustomEvent('pif:conversation-refetch'));
        window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
      } catch {}
      setState((s) => ({
        ...s,
        pifStatus: action === "archive" ? "archived" : s.pifStatus,
      }));
      // Ask consumers (useConversationDetails, useConversations) to refetch
      // so freshly-set conversations.closed_at is reflected without reload.
      try {
        window.dispatchEvent(
          new CustomEvent('pif:conversation-refetch', {
            detail: { conversationId },
          }),
        );
        window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
      } catch {
        /* no-op in non-DOM environments */
      }
      return { ok: true } as const;
    },
    [id, conversationId, currentUserId, otherUserId, isRequest, queryClient],
  );

  /**
   * Star rating once the post is done (rate_after_handover): the piffer rates
   * the receiver of a completed pif; a wish's helper rates the wisher. A
   * written comment is posted to the conversation, like completeWithRating's.
   */
  const rateAfterHandover = useCallback(
    async (rating: number, comment?: string) => {
      if (id === null) return { ok: false } as const;
      const { error } = await (supabase.rpc as any)("rate_after_handover", {
        p_item_id: id,
        p_rating: rating,
        p_comment: comment?.trim() || null,
      });
      if (error) {
        console.error("rate_after_handover failed:", error);
        toast({
          title: "Kunde inte spara betyget",
          description: "Försök igen om en stund.",
          variant: "destructive",
        });
        return { ok: false, error } as const;
      }
      if (conversationId && comment && comment.trim()) {
        await postPifSystemMessage(
          conversationId,
          isRequest
            ? `Kommentar från den som uppfyllde önskan: ${comment.trim()}`
            : `Kommentar från piffaren: ${comment.trim()}`,
        );
      }
      return { ok: true } as const;
    },
    [id, conversationId, isRequest],
  );

  const undoConfirmation = useCallback(
    async (role: PifRole) => {
      if (id === null) return { ok: false } as const;
      if (!(await ensureSession("undo_pif_handoff_confirmation"))) {
        return { ok: false } as const;
      }
      if (isRequestRef.current) {
        const hid = helperIdRef.current;
        if (!hid) return { ok: false } as const;
        const { error: wErr } = await (supabase.rpc as any)("undo_wish_handoff", {
          p_item_id: id,
          p_helper_id: hid,
          p_role: role === "piffer" ? "owner" : "helper",
        });
        if (wErr) {
          console.error("undo_wish_handoff failed:", wErr);
          toast({ title: "Det gick inte att ångra", description: wErr.message || "Försök igen.", variant: "destructive" });
          return { ok: false, error: wErr } as const;
        }
        await loadHelperRow();
        if (conversationId) {
          await postPifSystemMessage(conversationId,
            role === "piffer" ? "Önskaren har ångrat sin bekräftelse." : "Den som hjälpte till har ångrat sin bekräftelse.");
        }
        return { ok: true } as const;
      }
      const { data, error } = await (supabase.rpc as any)(
        "undo_pif_handoff_confirmation",
        { p_item_id: id, p_role: role },
      );
      if (error) {
        console.error("undo_pif_handoff_confirmation failed:", error);
        toast({
          title: "Det gick inte att ångra",
          description: error.message || "Försök igen.",
          variant: "destructive",
        });
        return { ok: false, error } as const;
      }
      // Refetch fresh row so local UI reflects the cleared flags.
      const { data: latestRow } = await (supabase.from("items") as any)
        .select("piffer_confirmed_handoff, receiver_confirmed_receipt, pif_status, completed_at")
        .eq("id", id)
        .maybeSingle();
      if (latestRow) applyRow(latestRow);

      if (conversationId) {
        const pick = (pif: string, wish: string) => (isRequest ? wish : pif);
        if (role === "piffer") {
          const bothCleared = !!(data && (data as any).receiver_was_confirmed);
          if (bothCleared) {
            await postPifSystemMessage(
              conversationId,
              pick(
                "Piffaren har ångrat sin bekräftelse av överlämning. Utbytet är inte slutfört.",
                "Önskaren har ångrat sin bekräftelse. Utbytet är inte slutfört.",
              ),
            );
          } else {
            await postPifSystemMessage(
              conversationId,
              pick(
                "Du har ångrat din bekräftelse av överlämning.",
                "Du har ångrat din bekräftelse.",
              ),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              conversationId,
              pick(
                "Piffaren har ångrat sin bekräftelse av överlämning.",
                "Önskaren har ångrat sin bekräftelse.",
              ),
              { targetUserId: otherUserId ?? null },
            );
          }
        } else {
          await postPifSystemMessage(
            conversationId,
            pick(
              "Mottagaren har ångrat sin bekräftelse. Utbytet är inte slutfört.",
              "Den som uppfyller önskan har ångrat sin bekräftelse. Utbytet är inte slutfört.",
            ),
          );
        }
      }
      return { ok: true } as const;
    },
    [id, conversationId, currentUserId, otherUserId, isRequest, applyRow, loadHelperRow],
  );

  /** Wish: the wisher closes the whole wish. complete_wish posts to every chosen
   *  helper's chat and notifies them. */
  const closeWish = useCallback(async () => {
    if (id === null) return { ok: false } as const;
    if (!(await ensureSession("complete_wish"))) return { ok: false } as const;
    const { error } = await (supabase.rpc as any)("complete_wish", { p_item_id: id });
    if (error) {
      console.error("complete_wish failed:", error);
      toast({ title: "Det gick inte att stänga önskan", description: error.message || "Försök igen.", variant: "destructive" });
      return { ok: false, error } as const;
    }
    notifyFeedItemLeftActivePool(id, queryClient);
    setState((s) => ({ ...s, pifStatus: "completed" }));
    return { ok: true } as const;
  }, [id, queryClient]);

  const requestReopen = useCallback(
    async (comment?: string) => {
      if (!conversationId) return { ok: false } as const;
      if (!(await ensureSession("request_conversation_reopen"))) return { ok: false } as const;
      const { error } = await (supabase.rpc as any)("request_conversation_reopen", {
        p_conversation_id: conversationId,
        p_comment: comment && comment.trim() ? comment.trim() : null,
      });
      if (error) {
        console.error("request_conversation_reopen failed:", error);
        return { ok: false, error } as const;
      }
      const pick = (pif: string, wish: string) => (isRequest ? wish : pif);
      // The requester sees their own comment too, so a reply has its
      // context on both sides (Trello #158).
      await postPifSystemMessage(
        conversationId,
        "Du har bett om att öppna konversationen igen. Väntar på svar." +
          (comment && comment.trim() ? ` Din kommentar: "${comment.trim()}"` : ""),
        { targetUserId: currentUserId ?? null },
      );
      await postPifSystemMessage(
        conversationId,
        pick(
          "Den andra parten vill öppna konversationen igen." +
            (comment && comment.trim() ? ` Kommentar: "${comment.trim()}"` : ""),
          "Den andra parten vill öppna konversationen igen." +
            (comment && comment.trim() ? ` Kommentar: "${comment.trim()}"` : ""),
        ),
        { targetUserId: otherUserId ?? null },
      );
      try {
        window.dispatchEvent(new CustomEvent('pif:conversation-refetch', { detail: { conversationId } }));
        window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
      } catch {
        /* no-op in non-DOM environments */
      }
      return { ok: true } as const;
    },
    [conversationId, currentUserId, otherUserId, isRequest],
  );

  const respondToReopen = useCallback(
    async (approve: boolean) => {
      if (!conversationId) return { ok: false } as const;
      if (!(await ensureSession("respond_conversation_reopen"))) return { ok: false } as const;
      const { error } = await (supabase.rpc as any)("respond_conversation_reopen", {
        p_conversation_id: conversationId,
        p_approve: approve,
      });
      if (error) {
        console.error("respond_conversation_reopen failed:", error);
        return { ok: false, error } as const;
      }
      const pick = (pif: string, wish: string) => (isRequest ? wish : pif);
      await postPifSystemMessage(
        conversationId,
        approve
          ? pick("Konversationen är öppen igen.", "Konversationen är öppen igen.")
          : pick(
              "Förfrågan om att öppna konversationen igen avböjdes.",
              "Förfrågan om att öppna konversationen igen avböjdes.",
            ),
      );
      try {
        window.dispatchEvent(new CustomEvent('pif:conversation-refetch', { detail: { conversationId } }));
        window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
      } catch {
        /* no-op in non-DOM environments */
      }
      return { ok: true } as const;
    },
    [conversationId, isRequest],
  );

  /** Close a reopened chat again (Trello #159). The post itself is untouched. */
  const closeReopened = useCallback(async () => {
    if (!conversationId) return { ok: false } as const;
    if (!(await ensureSession("close_reopened_conversation"))) return { ok: false } as const;
    const { data, error } = await (supabase.rpc as any)("close_reopened_conversation", {
      p_conversation_id: conversationId,
    });
    if (error) {
      console.error("close_reopened_conversation failed:", error);
      return { ok: false, error } as const;
    }
    if (data) {
      await postPifSystemMessage(conversationId, "Konversationen är stängd igen.");
    }
    try {
      window.dispatchEvent(new CustomEvent('pif:conversation-refetch', { detail: { conversationId } }));
      window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
    } catch {
      /* no-op in non-DOM environments */
    }
    return { ok: true } as const;
  }, [conversationId]);

  return {
    ...state,
    isRequest,
    confirmHandoff,
    rateAfterHandover,
    closeWish,
    completeWithRating,
    withdraw,
    undoConfirmation,
    requestReopen,
    respondToReopen,
    closeReopened,
  };
}
