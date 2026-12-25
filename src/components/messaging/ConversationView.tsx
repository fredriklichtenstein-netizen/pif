import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMessages } from "@/hooks/useMessages";
import { MessageItem } from "./MessageItem";
import { useAuth } from "@/hooks/useAuth";
import { useConversationDetails } from "@/hooks/useConversationDetails";
import { Skeleton } from "@/components/ui/skeleton";
import { EnhancedMessageInput } from "./EnhancedMessageInput";
import { useTranslation } from "react-i18next";
import { resolveDisplayName } from "@/utils/displayName";
import { UserAvatar } from "./UserAvatar";
import { useProfileSheetStore } from "@/stores/profileSheetStore";
import { Button } from "@/components/ui/button";
import { ArrowLeft, MoreVertical, Flag, RotateCcw, Archive, UserMinus, Star } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { PifCompletionBanner } from "./PifCompletionBanner";
import { PickupChoiceCard } from "./PickupChoiceCard";
import { PifRatingModal } from "./PifRatingModal";
import { rememberRatingSkipped, ratingSkipped } from "@/lib/ratingSkip";
import { ReportPostDialog } from "@/components/item/ReportPostDialog";
import { BlockUserMenuItem } from "@/components/blocking/BlockUserMenuItem";
import { useBlockStore } from "@/stores/blockStore";
import type { WithdrawCopy } from "@/hooks/item/useWithdrawInterestConfirm";
import { withdrawPreSelectionInterest } from "@/hooks/item/interest/withdrawPreSelection";
import { usePifCompletion } from "@/hooks/usePifCompletion";
import { useToast } from "@/hooks/use-toast";
import { useMessageReactions } from "@/hooks/useMessageReactions";
import { supabase } from "@/integrations/supabase/client";
import { safeGetItem, safeSetItem, safeRemoveItem } from "@/utils/safeStorage";
import { feedPostPath } from "@/lib/feedLinks";
import type { Notification } from "@/hooks/useNotifications";
import { ThreadEventRow } from "./ThreadEventRow";
import type { LinkedChat } from "@/lib/linkedChats";

const SELECTION_EVENT_TYPES = new Set(["receiver_selected", "helper_selected", "selection", "selection_made"]);

const messageDraftKey = (conversationId: string) => `pif:message-draft:${conversationId}`;

interface ConversationViewProps {
  conversationId: string;
  onBack?: () => void;
  /** Notifications about this post, shown as event lines between the messages. */
  events?: Notification[];
  /** Inside a post's thread: the thread shows the post, so the header shows only the person. */
  embedded?: boolean;
  /**
   * Chats with the same person about their other active pifs, shown in this
   * timeline as one chat (Trello #150). Actions and banners stay this post's.
   */
  linked?: LinkedChat[];
}

const NO_LINKED: LinkedChat[] = [];

export function ConversationView({
  conversationId,
  onBack,
  events = [],
  embedded = false,
  linked = NO_LINKED,
}: ConversationViewProps) {
  const linkedKey = linked.map((l) => l.conversationId).join(",");
  // Stable across renders while the linked chats stay the same.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const linkedIds = useMemo(() => (linkedKey ? linkedKey.split(",") : []), [linkedKey]);
  const { session } = useAuth();
  const currentUserId = session?.user?.id;
  const navigate = useNavigate();
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const messagesContainerRef = useRef<HTMLDivElement>(null);
  const hasInitiallyScrolledRef = useRef(false);
  const [newMessage, setNewMessage] = useState(() => safeGetItem(messageDraftKey(conversationId)) ?? "");
  const openProfile = useProfileSheetStore((s) => s.open);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [hasRated, setHasRated] = useState(false);
  // Known once the hasRated lookup has answered (the helper's prompt waits for it).
  const [hasRatedLoaded, setHasRatedLoaded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawReceiverOpen, setWithdrawReceiverOpen] = useState(false);
  const [withdrawReceiverComment, setWithdrawReceiverComment] = useState("");
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);
  const [reopenComment, setReopenComment] = useState("");
  const [reopenBusy, setReopenBusy] = useState(false);
  const [closeAgainOpen, setCloseAgainOpen] = useState(false);
  const [closeAgainBusy, setCloseAgainBusy] = useState(false);
  const [respondBusy, setRespondBusy] = useState(false);
  const { t } = useTranslation();
  const { toast } = useToast();
  const {
    messages,
    isLoading: messagesLoading,
    sendMessage,
    deleteMessage,
  } = useMessages(conversationId, linkedIds);
  const {
    conversation,
    otherParticipant,
    item,
    isLoading: detailsLoading,
  } = useConversationDetails(conversationId);
  

  const fallbackName = t("messages.unknown_user");
  const otherName = resolveDisplayName(otherParticipant?.profile, fallbackName);
  // Either of us blocked the other: the chat stays readable, nobody can write.
  const isBlockedConversation = useBlockStore((s) =>
    !!otherParticipant?.user_id && s.hiddenIds.has(String(otherParticipant.user_id)),
  );

  const itemOwnerId = item?.postedBy?.id;
  const isCurrentUserPiffer = !!itemOwnerId && itemOwnerId === currentUserId;
  const role: "piffer" | "receiver" = isCurrentUserPiffer ? "piffer" : "receiver";

  const completion = usePifCompletion(
    conversationId,
    item?.id ?? null,
    currentUserId,
    otherParticipant?.user_id,
  );
  // Drive every wish-vs-pif copy switch from the hook's authoritative
  // item_type read. Temporary sanity log so silent "always false"
  // derivations are caught early instead of surfacing as a copy bug.
  const isRequest = !!completion.isRequest;
  useEffect(() => {
    if (item?.id != null && !completion.loading) {
      console.log("[copy-audit] ConversationView isRequest", {
        itemId: item.id,
        itemTitle: item.title,
        isRequest,
        role,
      });
    }
  }, [item?.id, item?.title, completion.loading, isRequest, role]);

  // reopened_at overrides closure permanently once the other party approves
  // a reopen request -- the underlying pif_status/closed_at are untouched
  // (per design, reopening the conversation never changes the transaction's
  // own state), only this flag lets the thread accept messages again.
  const reopenedAt = conversation?.reopened_at ?? null;
  const reopenRequestedBy = conversation?.reopen_requested_by ?? null;
  const reopenRequestComment = conversation?.reopen_request_comment ?? null;

  const isClosed =
    (!!conversation?.closed_at ||
      completion.pifStatus === "completed" ||
      completion.pifStatus === "archived") &&
    !reopenedAt;

  // Emoji reactions (Trello #96): also in a finished chat (a thank-you after
  // the hand-over is the typical case), never in a blocked one.
  const { byMessage: reactionsByMessage, react } = useMessageReactions(conversationId, currentUserId, linkedIds);
  const canReact = !isBlockedConversation;
  const handleReact = async (messageId: string, emoji: Parameters<typeof react>[1], messageConversationId?: string) => {
    const ok = await react(messageId, emoji, messageConversationId);
    if (!ok) {
      toast({ variant: "destructive", title: t("messages.react_failed") });
    }
  };

  // The reopen-request option is offered for a *completed* exchange (not
  // archived), at any time after completion (Trello A3).
  const reopenWindowOpen = completion.pifStatus === "completed";
  const isMyPendingReopenRequest = !!reopenRequestedBy && reopenRequestedBy === currentUserId;
  const isOtherPendingReopenRequest =
    !!reopenRequestedBy && reopenRequestedBy !== currentUserId;
  const canRequestReopen =
    isClosed && reopenWindowOpen && !reopenedAt && !reopenRequestedBy;
  // A reopened chat can be closed again by either person (Trello #159).
  const canCloseAgain =
    !!reopenedAt &&
    (!!conversation?.closed_at ||
      completion.pifStatus === "completed" ||
      completion.pifStatus === "archived");

  const roleLabel = item
    ? isCurrentUserPiffer
      ? t(isRequest ? "messages.role_you_wish" : "messages.role_you_pif", {
          defaultValue: isRequest ? "Du önskar: {{title}}" : "Du piffar: {{title}}",
          title: item.title,
        })
      : t(isRequest ? "messages.role_you_fulfill_wish" : "messages.role_you_receive", {
          defaultValue: isRequest ? "Du uppfyller: {{title}}" : "Du tar emot: {{title}}",
          title: item.title,
        })
    : null;

  // Reset initial-scroll flag when switching conversations
  useEffect(() => {
    hasInitiallyScrolledRef.current = false;
  }, [conversationId]);

  // This component stays mounted across conversation switches (no `key`
  // prop from the parent), so the lazy useState initializer above only
  // loads the right draft on first mount -- reload it here whenever the
  // conversation actually changes.
  useEffect(() => {
    setNewMessage(safeGetItem(messageDraftKey(conversationId)) ?? "");
  }, [conversationId]);

  useEffect(() => {
    const key = messageDraftKey(conversationId);
    if (newMessage) {
      safeSetItem(key, newMessage);
    } else {
      safeRemoveItem(key);
    }
  }, [newMessage, conversationId]);

  // Deliberately NOT using scrollIntoView -- it targets whichever
  // scrollable ancestor it decides on and can be interrupted mid-animation,
  // both of which were suspected in earlier live testing that still
  // didn't reliably land at the bottom. Setting scrollTop directly is the
  // one thing guaranteed to work regardless of ancestor/animation quirks.
  const doScroll = useCallback(() => {
    const container = messagesContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, []);

  useEffect(() => {
    if (messagesLoading) return;
    if (messages.length === 0) return;

    // Run after paint, then a few more times over the next ~500ms to
    // catch layout still settling (avatars/images loading late, or on
    // mobile the on-screen keyboard closing after tapping Send, which
    // resizes this dvh-based container -- see Messages.tsx -- without
    // `messages` changing).
    const raf = requestAnimationFrame(() => {
      doScroll();
      hasInitiallyScrolledRef.current = true;
    });
    const delays = [50, 150, 300, 500];
    const timeouts = delays.map((ms) => window.setTimeout(doScroll, ms));

    return () => {
      cancelAnimationFrame(raf);
      timeouts.forEach((id) => window.clearTimeout(id));
    };
  }, [messages, messagesLoading, conversationId, doScroll]);

  // If piffer just completed both sides via confirm, surface rating modal once.
  // We intentionally do NOT gate on pifStatus !== "completed" here because the
  // confirm_pif_handoff RPC may auto-flip pif_status to "completed" the same
  // moment both flags become true (one realtime UPDATE). Instead, if the pif
  // was ALREADY completed when this view first loaded, we suppress the prompt
  // (the piffer presumably already rated). Otherwise we prompt the first time
  // we observe both sides confirmed in this session.
  const ratedPromptedRef = useRef(false);
  const initialStatusSeenRef = useRef(false);
  const initialStatusCapturedRef = useRef(false);

  useEffect(() => {
    ratedPromptedRef.current = false;
    initialStatusSeenRef.current = false;
    initialStatusCapturedRef.current = false;
    setRatingOpen(false);
  }, [conversationId, item?.id]);

  useEffect(() => {
    let cancelled = false;
    const loadHasRated = async () => {
      const otherUserId = otherParticipant?.user_id;
      // Who rates whom (2026-11-26): on a pif the piffer rates the receiver
      // (the receiver's receiver_rating); on a wish the helper rates the
      // wisher (owner_rating on the helper's own interest row). Wishers
      // don't rate helpers and receivers don't rate piffers.
      const rater = role === "piffer" ? !isRequest : isRequest;
      if (!cancelled) setHasRatedLoaded(false);
      if (!rater || !item?.id || !otherUserId || !currentUserId) {
        if (!cancelled) setHasRated(false);
        return;
      }
      const numericItemId = parseInt(String(item.id), 10);
      if (!Number.isFinite(numericItemId)) return;
      // Ratings aren't readable from the table (privacy, 2026-11-27).
      const { data, error } = await (supabase.rpc as any)("has_rated_handover", {
        p_item_id: numericItemId,
        p_other_user_id: otherUserId,
      });
      if (cancelled) return;
      if (error) {
        console.warn("[PifRatingModal] hasRated lookup failed", error);
        return;
      }
      setHasRated(data === true);
      setHasRatedLoaded(true);
    };
    loadHasRated();
    return () => {
      cancelled = true;
    };
  }, [role, isRequest, item?.id, otherParticipant?.user_id, currentUserId]);

  useEffect(() => {
    if (!item?.id) return;
    if (completion.loading) return;
    if (!initialStatusCapturedRef.current && completion.pifStatus === null) return;
    if (!initialStatusCapturedRef.current) {
      initialStatusSeenRef.current =
        completion.pifStatus === "completed" || completion.pifStatus === "archived";
      initialStatusCapturedRef.current = true;
    }
    const isPiffer = role === "piffer";
    const isRater = isPiffer ? !isRequest : isRequest;
    // The rater (a pif's piffer, a wish's helper) is asked whenever they open
    // the chat of a post completed in the last 30 days that they haven't
    // rated -- the other side often completes it while they're elsewhere.
    // "Hoppa över" is remembered on this device (shared with RatingPrompt).
    const completedRecently =
      !!completion.completedAt &&
      Date.now() - new Date(completion.completedAt).getTime() < 30 * 24 * 60 * 60 * 1000;
    // A wish helper's part is done when both have confirmed their handover,
    // even while the wish stays open for other helpers (2026-11-27).
    const helperPartDone =
      isRequest && !isPiffer && completion.pifferConfirmed && completion.receiverConfirmed;
    if (
      isRater &&
      ((completion.pifStatus === "completed" && completedRecently) || helperPartDone) &&
      hasRatedLoaded &&
      !hasRated &&
      !ratedPromptedRef.current &&
      !ratingSkipped(item.id)
    ) {
      ratedPromptedRef.current = true;
      setRatingOpen(true);
    }
  }, [
    role,
    isRequest,
    item?.id,
    completion.loading,
    completion.pifStatus,
    completion.completedAt,
    completion.pifferConfirmed,
    completion.receiverConfirmed,
    hasRated,
    hasRatedLoaded,
  ]);

  // The rater keeps a "rate" card at the bottom of the chat from when the post
  // (or a wish helper's part) is done until the rating is given (#134).
  const isRater = role === "piffer" ? !isRequest : isRequest;
  const ratingDue =
    isRater &&
    !completion.loading &&
    (completion.pifStatus === "completed" ||
      (isRequest && role !== "piffer" && completion.pifferConfirmed && completion.receiverConfirmed)) &&
    hasRatedLoaded &&
    !hasRated;

  // Which pif each chat is about, for the system messages of a shared chat.
  const titleByConversation = new Map<string, string>([
    [String(conversationId), item?.title ?? ""],
    ...linked.map((l) => [l.conversationId, l.title ?? ""] as [string, string]),
  ]);

  const visibleMessages = messages.filter(
    (m) => !m.is_system_message || !m.target_user_id || m.target_user_id === currentUserId,
  );
  const timeline: Array<
    { kind: "message"; at: number; message: (typeof messages)[number] } | { kind: "event"; at: number; event: Notification }
  > = [
    ...visibleMessages.map((message) => ({ kind: "message" as const, at: new Date(message.created_at).getTime(), message })),
    // The chat's own system message already says who was chosen.
    ...events
      .filter((event) => !SELECTION_EVENT_TYPES.has(event.type))
      .map((event) => ({ kind: "event" as const, at: new Date(event.created_at).getTime(), event })),
  ].sort((a, b) => a.at - b.at);

  const handleSendMessage = async (image: File | null = null) => {
    if (!newMessage.trim() && !image) return;
    try {
      await sendMessage(newMessage.trim(), image);
      setNewMessage("");
    } catch (error) {
      console.error("Failed to send message:", error);
      // Rethrow so the input keeps the photo for another try.
      throw error;
    }
  };

  const handleWithdraw = (action: "reopen" | "archive") => {
    // Close the dialog FIRST so Radix runs its unmount + body-style
    // cleanup against a stable tree. Running the RPC (and the
    // subsequent isClosed flip + footer/input swap) before close
    // leaves `pointer-events: none` stuck on <body>, deadening the
    // whole page until manual refresh.
    //
    // setTimeout, not requestAnimationFrame: rAF callbacks are suspended
    // for as long as the tab/window is hidden (backgrounded app, switched
    // tabs mid-tap), which would leave this callback -- and any busy-state
    // flag gating a disabled button -- stuck pending indefinitely. A
    // macrotask timeout still runs on the very next tick either way, but
    // isn't tied to the rendering pipeline.
    setWithdrawOpen(false);
    setTimeout(async () => {
      const res = await completion.withdraw(action);
      if (!res.ok) return;
      if (isRequest) {
        // Wish: the item itself stays active, only this single
        // conversation closes. Stay on the thread; refetch flips UI.
        return;
      }
      // Pif: thread is over — leave it.
      if (onBack) onBack();
      else navigate("/messages");
    }, 0);
  };

  // Same copy pattern as InterestSelectionList's self-withdraw dialog
  // (selfWithdrawCopy) — reused so both entry points to a receiver's own
  // withdrawal stay in sync.
  const withdrawReceiverCopy: WithdrawCopy = isRequest
    ? {
        title: t("interactions.withdraw_offer_title"),
        description: t("interactions.withdraw_offer_description"),
        cancel: t("interactions.withdraw_offer_cancel"),
        confirm: t("interactions.withdraw_offer_confirm"),
      }
    : {
        title: t("interactions.withdraw_interest_title"),
        description: t("interactions.withdraw_interest_description"),
        cancel: t("interactions.withdraw_interest_cancel"),
        confirm: t("interactions.withdraw_interest_confirm"),
      };

  // Receiver's own "withdraw my interest" action, mirroring
  // InterestSelectionList.handleWithdrawOwnOffer: always try
  // withdraw_receiver first (closes the conversation, resets item state,
  // notifies the owner); only fall back to the shared pre-selection
  // delete helper if Postgres rejects with 42501 ("Not the selected
  // receiver"), which withdrawPreSelectionInterest itself now also
  // guards against deleting a still-selected row.
  const handleWithdrawReceiverInterest = () => {
    setWithdrawReceiverOpen(false);
    const comment = withdrawReceiverComment;
    setWithdrawReceiverComment("");
    // setTimeout, not requestAnimationFrame -- see handleWithdraw above.
    setTimeout(async () => {
      if (!item?.id || !currentUserId) return;
      const numericItemId = parseInt(String(item.id), 10);
      if (!Number.isFinite(numericItemId)) return;
      try {
        const { error } = await (supabase.rpc as any)("withdraw_receiver", {
          p_item_id: numericItemId,
          p_comment: comment || null,
        });
        if (error) {
          const code = (error as any)?.code;
          const msg = String((error as any)?.message || "");
          const isNotSelected =
            code === "42501" || /not the selected receiver/i.test(msg);
          if (isNotSelected) {
            await withdrawPreSelectionInterest(numericItemId, currentUserId, comment);
          } else {
            throw error;
          }
        }
        window.dispatchEvent(new CustomEvent("pif:conversation-refetch"));
        window.dispatchEvent(new CustomEvent("pif:conversations-refresh"));
        if (isRequest) {
          // Wish: the item itself stays active, only this single
          // conversation closes. Stay on the thread; refetch flips UI.
          return;
        }
        // Pif: thread is over — leave it.
        if (onBack) onBack();
        else navigate("/messages");
      } catch (e) {
        console.error("[ConversationView] withdraw receiver interest failed", e);
        toast({
          variant: "destructive",
          title: t("interactions.error_title"),
          description: t("interactions.error_withdraw_selection"),
        });
      }
    }, 0);
  };

  const handleRequestReopen = async () => {
    setReopenBusy(true);
    try {
      const res = await completion.requestReopen(reopenComment);
      if (res.ok) {
        setReopenDialogOpen(false);
        setReopenComment("");
      }
    } finally {
      setReopenBusy(false);
    }
  };

  const handleCloseAgain = async () => {
    setCloseAgainBusy(true);
    try {
      const res = await completion.closeReopened();
      if (res.ok) {
        setCloseAgainOpen(false);
      } else {
        toast({ variant: "destructive", title: t("messages.close_reopened_failed") });
      }
    } finally {
      setCloseAgainBusy(false);
    }
  };

  const handleRespondReopen = (approve: boolean) => {
    setRespondBusy(true);
    // setTimeout, not requestAnimationFrame -- see handleWithdraw above.
    // Caught live: with the tab backgrounded, the rAF callback never fired,
    // leaving respondBusy (and the Approve/Decline buttons) stuck disabled
    // forever since the deferred RPC call itself never ran.
    setTimeout(async () => {
      try {
        await completion.respondToReopen(approve);
      } finally {
        setRespondBusy(false);
      }
    }, 0);
  };

  if (detailsLoading) {
    return (
      <div className="h-full p-4">
        <div className="border-b pb-3 mb-4">
          <Skeleton className="h-6 w-48 mb-2" />
          <Skeleton className="h-4 w-24" />
        </div>
        <div className="space-y-4">
          <Skeleton className="h-16 w-2/3" />
          <Skeleton className="h-16 w-2/3 ml-auto" />
          <Skeleton className="h-16 w-2/3" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Conversation header */}
      <div className="thread-person-header border-b p-3 bg-background flex-shrink-0">
        <div className="flex items-center gap-3">
          {onBack && !embedded && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="md:hidden h-9 w-9 -ml-1"
              onClick={onBack}
              aria-label={t("common.back", { defaultValue: "Tillbaka" })}
            >
              <ArrowLeft className="h-5 w-5" />
            </Button>
          )}
          <button
            type="button"
            onClick={() =>
              otherParticipant?.user_id &&
              openProfile({
                id: otherParticipant.user_id,
                name: otherName,
                avatar: otherParticipant.profile?.avatar_url ?? undefined,
              })
            }
            className="flex-shrink-0"
            aria-label={otherName}
          >
            <UserAvatar
              src={otherParticipant?.profile?.avatar_url}
              name={otherName}
              size={40}
              className="h-10 w-10"
            />
          </button>
          <div className="min-w-0 flex-1">
            <h3 className="font-medium truncate">{otherName}</h3>
            {/* "Du tar emot: <titel>" links to the post in the feed. */}
            {embedded ? null : roleLabel && item?.id != null ? (
              <Link
                to={feedPostPath(item.id)}
                className="block text-xs text-primary hover:underline truncate"
              >
                {roleLabel}
              </Link>
            ) : roleLabel ? (
              <p className="text-xs text-muted-foreground truncate">{roleLabel}</p>
            ) : null}
          </div>
          {!embedded && item?.id != null && Array.isArray((item as any).images) && (item as any).images[0] && (
            <Link
              to={feedPostPath(item.id)}
              className="flex-shrink-0"
              aria-label={t("messages.open_post", { defaultValue: "Visa inlägget" })}
            >
              <img
                src={(item as any).images[0]}
                alt=""
                className="h-10 w-10 rounded-md object-cover border"
                loading="lazy"
              />
            </Link>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-9 w-9"
                aria-label="Mer"
              >
                <MoreVertical className="h-5 w-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {role === "piffer" && !isClosed && (
                <>
                  <DropdownMenuItem onClick={() => setWithdrawOpen(true)}>
                    <RotateCcw className="h-4 w-4 mr-2" />
                    {isRequest ? "Ångra val av uppfyllare" : "Ångra val av mottagare"}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              {role === "receiver" && !isClosed && (
                <>
                  <DropdownMenuItem
                    onClick={() => {
                      setWithdrawReceiverComment("");
                      setWithdrawReceiverOpen(true);
                    }}
                    className="text-destructive focus:text-destructive"
                  >
                    <UserMinus className="h-4 w-4 mr-2" />
                    {isRequest
                      ? t("interactions.withdraw_offer_confirm")
                      : t("interactions.withdraw_interest_confirm")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              )}
              <DropdownMenuItem onClick={() => setReportOpen(true)}>
                <Flag className="h-4 w-4 mr-2" />
                Anmäl ett problem med det här utbytet
              </DropdownMenuItem>
              {!isBlockedConversation && (
                <BlockUserMenuItem userId={otherParticipant?.user_id} name={otherName} />
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Several pifs with the same person: one chat (Trello #150). */}
      {linked.length > 0 && (
        <div className="border-b bg-muted/40 px-3 py-2 text-xs text-muted-foreground flex-shrink-0">
          <span>
            {t("messages.linked_chat_intro", {
              defaultValue: "Ni har flera piffar ihop, så ni har en gemensam chatt för:",
            })}{" "}
          </span>
          <span className="font-medium text-foreground">{item?.title}</span>
          {linked.map((l) => (
            <span key={l.conversationId}>
              {", "}
              <Link to={`/messages?item=${l.itemId}`} className="font-medium text-primary hover:underline">
                {l.title || t("messages.thread_untitled", { defaultValue: "Inlägg" })}
              </Link>
            </span>
          ))}
        </div>
      )}

      {/* Scrollable message list */}
      <div ref={messagesContainerRef} className="thread-messages flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {messagesLoading ? (
          <div className="flex justify-center items-center h-32">
            <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin"></div>
          </div>
        ) : (
          <>
            {timeline.map((entry) =>
              entry.kind === "event" ? (
                <ThreadEventRow key={`event-${entry.event.id}`} event={entry.event} itemType={isRequest ? "request" : "offer"} />
              ) : (
                <MessageItem
                  key={entry.message.id}
                  message={entry.message}
                  isOwnMessage={
                    !entry.message.is_system_message && entry.message.sender_id === currentUserId
                  }
                  otherProfile={otherParticipant?.profile}
                  otherUserId={otherParticipant?.user_id}
                  otherDisplayName={otherName}
                  itemId={item?.id}
                  onDelete={deleteMessage}
                  reactions={reactionsByMessage.get(Number(entry.message.id))}
                  currentUserId={currentUserId}
                  contextLabel={
                    linked.length > 0 && entry.message.is_system_message
                      ? titleByConversation.get(String(entry.message.conversation_id)) ?? null
                      : null
                  }
                  onReact={
                    canReact && !entry.message.is_system_message
                      ? (emoji) => handleReact(entry.message.id, emoji, String(entry.message.conversation_id))
                      : undefined
                  }
                />
              ),
            )}
            {visibleMessages.length === 0 && (
              <div className="text-center text-muted-foreground py-6">
                <p>{t("interactions.no_messages")}</p>
                <p className="text-sm mt-2">{t("interactions.send_to_start")}</p>
              </div>
            )}
            {/* The receiver picks the pickup address (Trello #148). */}
            {item && !isRequest && !completion.loading && !isClosed &&
              completion.pifStatus !== "completed" && completion.pifStatus !== "archived" && (
              <PickupChoiceCard
                itemId={parseInt(String(item.id), 10)}
                role={role}
                otherName={otherName}
                refreshKey={messages.length}
              />
            )}
            {ratingDue && (
              <div className="rounded-lg border bg-background p-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">
                    {t("messages.rating_card_title", { defaultValue: "Betygsätt {{name}}", name: otherName })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t("messages.rating_card_hint", { defaultValue: "Visas här tills du har lämnat ett betyg." })}
                  </p>
                </div>
                <Button type="button" size="sm" onClick={() => setRatingOpen(true)}>
                  <Star className="h-4 w-4 mr-1" aria-hidden="true" />
                  {t("messages.rating_card_cta", { defaultValue: "Betygsätt" })}
                </Button>
              </div>
            )}
            <div ref={messagesEndRef} />
          </>
        )}
      </div>

      {/* Completion banner — only while the pif/wish itself is still
          unresolved AND this conversation is open. pifStatus keeps a
          REOPENED conversation (pif already completed, only the thread was
          reopened) to just the message input; isClosed hides it after the
          piffer deselects the receiver (withdraw_pif closes the chat but
          leaves the pif 'active'), where "mark as handed over" made no sense. */}
      {completion.pifStatus !== "completed" &&
        completion.pifStatus !== "archived" &&
        !isClosed &&
        !completion.loading &&
        item && (
        <PifCompletionBanner
          role={role}
          pifferConfirmed={completion.pifferConfirmed}
          receiverConfirmed={completion.receiverConfirmed}
          onConfirm={async (thanks?: string) => {
            // The confirmation's system note comes first, then the thank-you
            // (Fredrik 2026-12-16). A closed chat still accepts it: nothing in
            // the database refuses messages to a closed conversation.
            const res = await completion.confirmHandoff(role);
            if (thanks && (res as { ok?: boolean })?.ok !== false) {
              try { await sendMessage(thanks, null); } catch (e) { console.error("Thank-you message failed:", e); }
            }
            return res;
          }}
          askThanks={isRequest ? role === "piffer" : role === "receiver"}
          onHardComplete={() => setRatingOpen(true)}
          onUndo={() => completion.undoConfirmation(role)}
          onCloseWish={isRequest && role === "piffer" ? () => setRatingOpen(true) : undefined}
          isRequest={isRequest}
        />
      )}

      {/* Message input OR read-only status */}
      <div className="thread-input flex-shrink-0">
        {isBlockedConversation ? (
          <div className="border-t bg-muted/40 px-4 py-3 text-center text-sm text-muted-foreground">
            {t("blocking.chat_blocked")}
          </div>
        ) : isClosed ? (
          <div className="border-t bg-muted/40 px-4 py-3 text-center text-sm text-muted-foreground space-y-2">
            <p>
              {completion.pifStatus === "archived"
                ? (isRequest ? "Önskan har arkiverats — konversationen är avslutad." : "Piffen har arkiverats — konversationen är avslutad.")
                : completion.pifStatus === "completed"
                  ? (isRequest ? "Önskan är uppfylld — konversationen är avslutad." : "Piffen är genomförd — konversationen är avslutad.")
                  : "Den här konversationen är avslutad."}
            </p>

            {isOtherPendingReopenRequest ? (
              <div className="rounded-md border bg-background p-3 text-left space-y-2">
                <p className="text-sm text-foreground">
                  {otherName} vill öppna konversationen igen.
                  {reopenRequestComment ? ` "${reopenRequestComment}"` : ""}
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1"
                    disabled={respondBusy}
                    onClick={() => handleRespondReopen(true)}
                  >
                    Öppna igen
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    disabled={respondBusy}
                    onClick={() => handleRespondReopen(false)}
                  >
                    Avböj
                  </Button>
                </div>
              </div>
            ) : isMyPendingReopenRequest ? (
              <p className="text-xs">
                Du har bett om att öppna konversationen igen. Väntar på svar…
              </p>
            ) : canRequestReopen ? (
              <button
                type="button"
                onClick={() => setReopenDialogOpen(true)}
                className="text-xs text-primary underline hover:text-primary/80"
              >
                Öppna konversationen igen
              </button>
            ) : null}
          </div>
        ) : (
          <>
            {canCloseAgain && (
              <div className="border-t px-4 pt-2 text-center">
                <button
                  type="button"
                  onClick={() => setCloseAgainOpen(true)}
                  className="text-xs text-primary underline hover:text-primary/80"
                >
                  {t("messages.close_reopened")}
                </button>
              </div>
            )}
            <EnhancedMessageInput
              value={newMessage}
              onChange={setNewMessage}
              onSend={handleSendMessage}
              allowImage
              placeholder={t("messages.type_message")}
            />
          </>
        )}
      </div>

      {/* Close a reopened chat again */}
      <Dialog open={closeAgainOpen} onOpenChange={setCloseAgainOpen}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (typeof document !== "undefined") {
              document.body.style.pointerEvents = "";
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>{t("messages.close_reopened_title")}</DialogTitle>
            <DialogDescription>{t("messages.close_reopened_body")}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setCloseAgainOpen(false)}
              disabled={closeAgainBusy}
            >
              {t("common.cancel", "Avbryt")}
            </Button>
            <Button type="button" onClick={handleCloseAgain} disabled={closeAgainBusy}>
              {t("messages.close_reopened_confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reopen-request dialog */}
      <Dialog open={reopenDialogOpen} onOpenChange={setReopenDialogOpen}>
        <DialogContent
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            if (typeof document !== "undefined") {
              document.body.style.pointerEvents = "";
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>Öppna konversationen igen?</DialogTitle>
            <DialogDescription>
              {`${otherName} måste godkänna innan ni kan skriva igen. Detta ändrar inte statusen på ${isRequest ? "önskan" : "piffen"} — bara konversationen öppnas.`}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="Valfri kommentar…"
            value={reopenComment}
            onChange={(e) => setReopenComment(e.target.value)}
            maxLength={500}
            rows={3}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReopenDialogOpen(false)}
              disabled={reopenBusy}
            >
              Avbryt
            </Button>
            <Button type="button" onClick={handleRequestReopen} disabled={reopenBusy}>
              Skicka förfrågan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rating after the handover: the piffer rates a pif's receiver, a
          wish's helper rates the wisher. A wisher's "Markera som klar ändå"
          completes the wish without stars. "complete" = the rating also
          completes the post (receiver hadn't confirmed); "rate" = it's done. */}
      {(role === "piffer" || isRequest) && (
        <PifRatingModal
          open={ratingOpen}
          onOpenChange={(open) => {
            setRatingOpen(open);
            if (!open && (completion.pifStatus === "completed" || (isRequest && role !== "piffer")) && (role === "piffer" ? !isRequest : isRequest) && item?.id != null) rememberRatingSkipped(item.id);
          }}
          mode={
            completion.pifStatus === "completed" || (isRequest && role !== "piffer")
              ? "rate"
              : role === "piffer" && isRequest
                ? "complete_no_rating"
                : "complete"
          }
          ratee={isRequest ? "wisher" : "receiver"}
          allowSkip={completion.pifStatus === "completed" || (isRequest && role !== "piffer")}
          onSubmit={async (rating, comment) => {
            const res =
              completion.pifStatus === "completed" || (isRequest && role !== "piffer")
                ? await completion.rateAfterHandover(rating, comment)
                : await completion.completeWithRating(role === "piffer" && isRequest ? null : rating, comment);
            if (res.ok) {
              setHasRated(true);
              window.dispatchEvent(new CustomEvent("pif:rating-saved"));
            }
            return res;
          }}
          onLowRatingReport={() => setReportOpen(true)}
          isRequest={isRequest}
        />
      )}

      {/* Withdraw choice dialog (piffer only) */}
      <AlertDialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            // Defensive cleanup for the Radix body `pointer-events: none`
            // leak that occasionally survives when the parent tree
            // re-renders (isClosed flip, footer/input swap) during close.
            e.preventDefault();
            if (typeof document !== "undefined") {
              document.body.style.pointerEvents = "";
            }
          }}
        >
          {isRequest ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{`Ångra val av ${otherName} som uppfyllare`}</AlertDialogTitle>
                <AlertDialogDescription>
                  {`${otherName} är inte längre vald att uppfylla din önskan. Andra valda uppfyllare påverkas inte, och din önskan ligger kvar som den är.`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
                <AlertDialogAction
                  onClick={() => handleWithdraw("reopen")}
                  className="w-full"
                >
                  Ångra valet
                </AlertDialogAction>
                <AlertDialogCancel className="w-full mt-0">
                  Avbryt
                </AlertDialogCancel>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>Ångra val av mottagare</AlertDialogTitle>
                <AlertDialogDescription>
                  Vill du återöppna piffen så att andra kan visa intresse, eller arkivera den helt?
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter className="flex-col gap-2 sm:flex-col sm:space-x-0">
                <AlertDialogAction
                  onClick={() => handleWithdraw("reopen")}
                  className="w-full"
                >
                  <RotateCcw className="h-4 w-4 mr-2" />
                  Återöppna piffen
                </AlertDialogAction>
                <AlertDialogAction
                  onClick={() => handleWithdraw("archive")}
                  className="w-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
                >
                  <Archive className="h-4 w-4 mr-2" />
                  Arkivera piffen
                </AlertDialogAction>
                <AlertDialogCancel className="w-full mt-0">
                  Avbryt
                </AlertDialogCancel>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      {/* Withdraw-my-interest dialog (receiver only) */}
      <AlertDialog open={withdrawReceiverOpen} onOpenChange={setWithdrawReceiverOpen}>
        <AlertDialogContent
          onCloseAutoFocus={(e) => {
            // Same Radix body `pointer-events: none` leak as the piffer
            // withdraw dialog above -- this one also flips isClosed +
            // swaps the footer on confirm, so it needs the same cleanup.
            // Confirmed live: without this, the app froze after a
            // successful withdrawal until a manual page refresh.
            e.preventDefault();
            if (typeof document !== "undefined") {
              document.body.style.pointerEvents = "";
            }
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>{withdrawReceiverCopy.title}</AlertDialogTitle>
            <AlertDialogDescription>{withdrawReceiverCopy.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea
            value={withdrawReceiverComment}
            onChange={(e) => setWithdrawReceiverComment(e.target.value)}
            placeholder={t("interactions.withdraw_comment_placeholder")}
            maxLength={500}
            rows={3}
          />
          <AlertDialogFooter>
            <AlertDialogCancel>{withdrawReceiverCopy.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={handleWithdrawReceiverInterest}>
              {withdrawReceiverCopy.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Report dialog (both parties) */}
      {item && (
        <ReportPostDialog
          open={reportOpen}
          onOpenChange={setReportOpen}
          itemId={item.id}
          reportedUserId={otherParticipant?.user_id ?? null}
          reportedUserName={otherName}
        />
      )}
    </div>
  );
}
