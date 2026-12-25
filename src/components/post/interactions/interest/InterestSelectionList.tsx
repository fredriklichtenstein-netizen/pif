import { useCallback, useEffect, useRef, useState } from "react";
import { ProfileLink } from "@/components/profile/ProfileLink";
import { useNavigate } from "react-router-dom";
import { format } from "date-fns";
import { sv, enUS } from "date-fns/locale";
import { UserMinus, MessageCircle, Sparkles, CheckCircle2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useMyInterestStore } from "@/stores/myInterestStore";
import { Button } from "@/components/ui/button";
import { AvatarImage } from "@/components/ui/optimized-image";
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
import { useToast } from "@/hooks/use-toast";
import { TrustIndicator } from "@/components/profile/interest/TrustIndicator";
import { subscribeItemTable } from "@/services/realtime/itemRealtimeManager";
import { DEMO_MODE } from "@/config/demoMode";
import { MOCK_INTERESTED_USERS } from "@/data/mockProfiles";
import {
  useDemoSelectionsStore,
} from "@/stores/demoSelectionsStore";
import { PifRatingModal } from "@/components/messaging/PifRatingModal";
import { usePifCompletion, postPifSystemMessage } from "@/hooks/usePifCompletion";
import { AwaitingConfirmationPopover } from "@/components/post/completion/AwaitingConfirmationPopover";
import { withdrawPreSelectionInterest } from "@/hooks/item/interest/withdrawPreSelection";
import { WithdrawInterestDialog } from "@/components/item/WithdrawInterestDialog";
import type { WithdrawCopy } from "@/hooks/item/useWithdrawInterestConfirm";
import { getProfileEmbedColumns } from "@/services/profile/publicColumns";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Label } from "@/components/ui/label";
import {
  buildPickupPrefill,
  loadPickupContext,
  selectReceiverLetChoose,
  selectReceiverWithPickup,
  type PickupContext,
  type PickupDraft,
} from "@/services/items/pickupSelection";
import { PickupDetailsStep } from "./PickupDetailsStep";
import { Checkbox } from "@/components/ui/checkbox";

/** RadioGroup value for "let the receiver choose" (2026-12-26). */
const LET_CHOOSE = "choose";

interface InterestSelectionListProps {
  itemId: string | number;
  itemOwnerId?: string;
  currentUserId?: string;
  /** When 'request', enables multi-helper selection and the wish-flow copy. */
  itemType?: 'offer' | 'request';
  /** Told whether a handover is confirmed (pif: by the giver; wish: any helper's, either side). MarkGivenAwayDialog hides "outside the app" then. */
  onHandoverStateChange?: (state: { loading: boolean; pifferConfirmed: boolean }) => void;
  setShowPopup: (show: boolean) => void;
}

interface InterestRow {
  id: number;
  user_id: string;
  status: "pending" | "selected" | "not_selected" | string;
  created_at: string;
  /** Helper note left when granting a wish. */
  note?: string | null;
  /** Wish: this helper's handover (per helper since 2026-11-27). */
  owner_confirmed_at?: string | null;
  helper_confirmed_at?: string | null;
  profile?: {
    id: string;
    first_name?: string | null;
    last_name?: string | null;
    avatar_url?: string | null;
    reliability_score?: number | null;
    completed_pifs?: number | null;
    no_shows?: number | null;
  } | null;
}

const PAGE_SIZE = 20;

/**
 * Unified interested-users list rendered inside the interest counter
 * popover on every page (feed, expanded post, profile).
 *
 *  - Anyone can open user profiles via the avatar/name link.
 *  - The piffer (item owner) sees Select / Withdraw controls inline.
 *  - Subscribes to the shared per-item realtime channel so the list
 *    refreshes across sessions when interest is added/removed/selected.
 */
export function InterestSelectionList({
  itemId,
  itemOwnerId,
  currentUserId,
  itemType,
  setShowPopup,
  onHandoverStateChange,
}: InterestSelectionListProps) {
  const { t, i18n } = useTranslation();
  const dateLocale = i18n.language?.startsWith("sv") ? sv : enUS;
  const navigate = useNavigate();
  const { toast } = useToast();
  const isOwner = !!currentUserId && currentUserId === itemOwnerId;
  const isWish = itemType === 'request';

  const [rows, setRows] = useState<InterestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  // Choosing a pif's receiver (Trello #148): step 1 picks the address (when
  // the pif is at several places), step 2 reviews the pickup details sent
  // with it. pickupCtx: undefined = loading, null = couldn't load (then the
  // older select_receiver runs, using the post's own details).
  const [pickupCtx, setPickupCtx] = useState<PickupContext | null | undefined>(undefined);
  const [chosenPlace, setChosenPlace] = useState<string>("0");
  const [confirmStep, setConfirmStep] = useState<"confirm" | "pickup">("confirm");
  const [pickupDraft, setPickupDraft] = useState<PickupDraft | null>(null);
  // "Låt mottagaren välja" (2026-12-26): every place starts offered, each
  // with its own reviewed details; at least two must stay offered.
  const [offered, setOffered] = useState<Record<number, { on: boolean; draft: PickupDraft }> | null>(null);
  const [withdrawId, setWithdrawId] = useState<number | null>(null);
  const [confirmSelfWithdrawOpen, setConfirmSelfWithdrawOpen] = useState(false);
  /** Pif receiver to rate once the pif is completed (stars, rate_after_handover). */
  const [ratingHelper, setRatingHelper] = useState<{
    helperName: string;
    conversationId: string | null;
  } | null>(null);
  /** Helper being force-completed via the "Markera som klar ändå" override. */
  const [forceHelperRating, setForceHelperRating] = useState<{
    helperId: string;
    helperName: string;
  } | null>(null);
  const [wishGrantingHelperId, setWishGrantingHelperId] = useState<string | null>(null);


  const offsetRef = useRef(0);
  const inFlightRef = useRef(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  const demoSelections = useDemoSelectionsStore();

  const numericItemId =
    typeof itemId === "number" ? itemId : parseInt(itemId as string, 10);

  const completion = usePifCompletion(
    null,
    itemId,
    currentUserId ?? null,
    undefined,
  );

  // A completed/archived post's list is read-only: who got it stays visible,
  // but no Välj / Avmarkera (staging test 2026-11-26).
  const postClosed = completion.pifStatus === "completed" || completion.pifStatus === "archived";

  // A wish has no post-level flag: its handovers are per helper, so any
  // confirmation (by the wisher or a helper) counts (decided 2026-11-29).
  // The list is paged, so also ask the server (a confirmed helper may not be
  // on the loaded page). Re-checked whenever the loaded rows change.
  const [serverWishHandover, setServerWishHandover] = useState<boolean | null>(isWish ? null : false);
  const rowsConfirmKey = rows.map((r) => `${r.id}:${r.owner_confirmed_at ?? ""}:${r.helper_confirmed_at ?? ""}`).join(",");
  useEffect(() => {
    if (!isWish || !Number.isFinite(numericItemId)) return;
    let cancelled = false;
    (async () => {
      const { data, error: err } = await (supabase.from("interests") as any)
        .select("id")
        .eq("item_id", numericItemId)
        .or("owner_confirmed_at.not.is.null,helper_confirmed_at.not.is.null")
        .limit(1);
      if (!cancelled) setServerWishHandover(err ? false : (data?.length ?? 0) > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, [isWish, numericItemId, rowsConfirmKey]);
  const wishHandoverConfirmed =
    isWish && (!!serverWishHandover || rows.some((r) => !!r.owner_confirmed_at || !!r.helper_confirmed_at));
  const handoverLoading = completion.loading || (isWish && (loading || serverWishHandover === null));
  const handoverConfirmed = completion.pifferConfirmed || wishHandoverConfirmed;
  useEffect(() => {
    onHandoverStateChange?.({ loading: handoverLoading, pifferConfirmed: handoverConfirmed });
  }, [handoverLoading, handoverConfirmed, onHandoverStateChange]);

  useEffect(() => {
    console.log("[InterestSelectionList] mounted; fetching fresh interest rows", {
      itemId,
      numericItemId,
      isOwner,
      currentUserId,
    });
    // This effect intentionally logs only the mount created by the popover key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDemo = useCallback(() => {
    const selectedUserId = demoSelections.getSelectedUser(itemId);
    const mockRows: InterestRow[] = MOCK_INTERESTED_USERS.map((u: any, idx: number) => ({
      id: idx + 1,
      user_id: u.user_id,
      status:
        selectedUserId === u.user_id
          ? "selected"
          : selectedUserId
          ? "not_selected"
          : "pending",
      created_at: u.created_at || new Date().toISOString(),
      profile: u.users
        ? {
            id: u.user_id,
            first_name: u.users.first_name,
            last_name: u.users.last_name,
            avatar_url: u.users.avatar_url,
            reliability_score: u.users.reliability_score,
            completed_pifs: u.users.completed_pifs,
            no_shows: u.users.no_shows,
          }
        : null,
    }));
    setRows(mockRows);
    setHasMore(false);
    setLoading(false);
  }, [demoSelections, itemId]);

  const loadPage = useCallback(
    async (initial: boolean) => {
      if (DEMO_MODE) {
        if (initial) loadDemo();
        return;
      }
      if (inFlightRef.current) return;
      if (!initial && !hasMore) return;
      if (isNaN(numericItemId)) {
        setLoading(false);
        return;
      }
      inFlightRef.current = true;
      if (initial) setLoading(true);
      else setLoadingMore(true);
      console.log("[InterestSelectionList] fetch start", {
        itemId,
        numericItemId,
        initial,
        offset: initial ? 0 : offsetRef.current,
      });
      try {
        const offset = initial ? 0 : offsetRef.current;
        // Hard timeout so the popup never hangs forever on a stalled request.
        const timeoutPromise = new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error("timeout")), 8000),
        );
        const queryPromise = (supabase
          .from("interests") as any)
          .select(
            `id, user_id, status, created_at, owner_confirmed_at, helper_confirmed_at, profiles:user_id(${getProfileEmbedColumns(!!currentUserId, ["reliability_score", "completed_pifs", "no_shows"])})`
          )
          .eq("item_id", numericItemId)
          .order("created_at", { ascending: false })
          .range(offset, offset + PAGE_SIZE);
        const { data, error: err } = (await Promise.race([
          queryPromise,
          timeoutPromise,
        ])) as { data: any[] | null; error: any };
        if (err) throw err;
        const fetched = (data || []) as any[];
        // Wish notes aren't readable from the table (privacy, 2026-11-27):
        // get_interest_notes returns them to the post's owner (all) and to a
        // person for their own row.
        const notesById = new Map<number, string>();
        if (isWish && currentUserId && fetched.length > 0) {
          const { data: notes } = await (supabase.rpc as any)("get_interest_notes", {
            p_item_id: numericItemId,
          });
          for (const n of (Array.isArray(notes) ? notes : []) as Array<{ interest_id: number; note: string }>) {
            notesById.set(Number(n.interest_id), n.note);
          }
        }
        const more = fetched.length > PAGE_SIZE;
        const slice = fetched.slice(0, PAGE_SIZE).map((r) => ({
          id: r.id,
          user_id: r.user_id,
          status: r.status,
          created_at: r.created_at,
          note: notesById.get(Number(r.id)) ?? null,
          owner_confirmed_at: r.owner_confirmed_at ?? null,
          helper_confirmed_at: r.helper_confirmed_at ?? null,
          profile: r.profiles,
        })) as InterestRow[];
        offsetRef.current = offset + slice.length;
        setHasMore(more);
        setRows((prev) => (initial ? slice : [...prev, ...slice]));
        console.log("[InterestSelectionList] fetch success", {
          itemId,
          numericItemId,
          initial,
          rowCount: slice.length,
          statuses: slice.map((r) => ({ id: r.id, user_id: r.user_id, status: r.status })),
        });
        setError(null);
      } catch (e) {
        console.error("[InterestSelectionList] load failed", e);
        setError(e instanceof Error ? e : new Error("load failed"));
      } finally {
        if (initial) setLoading(false);
        else setLoadingMore(false);
        inFlightRef.current = false;
      }
    },
    [hasMore, itemId, loadDemo, numericItemId]
  );

  const reload = useCallback(() => {
    inFlightRef.current = false;
    offsetRef.current = 0;
    setHasMore(true);
    loadPage(true);
  }, [loadPage]);

  useEffect(() => {
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Realtime: refresh on any change to interests for this item. DELETE
  // events (e.g. when withdraw_pif removes the selected interest row)
  // are also applied optimistically so the chosen-receiver row
  // disappears immediately — the debounced reload then reconciles
  // statuses for the remaining interested users.
  useEffect(() => {
    if (DEMO_MODE) return;
    if (!itemId) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = subscribeItemTable(itemId, "interests", (payload) => {
      if (payload?.eventType === "DELETE" && payload?.old?.id != null) {
        const deletedId = payload.old.id;
        setRows((prev) =>
          prev
            .filter((r) => r.id !== deletedId)
            .map((r) =>
              r.status === "not_selected" ? { ...r, status: "pending" } : r,
            ),
        );
      }
      if (timer) clearTimeout(timer);
      timer = setTimeout(reload, 350);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
    };
  }, [itemId, reload]);

  // Auto-load next page on scroll.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries[0]?.isIntersecting &&
          hasMore &&
          !loading &&
          !loadingMore
        ) {
          loadPage(false);
        }
      },
      { root: node.parentElement, rootMargin: "40px", threshold: 0 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, loading, loadingMore, loadPage]);



  const confirmRow = rows.find((x) => x.id === confirmId);
  const displayName = (r: InterestRow) => {
    const p = r.profile;
    if (!p) return t("interactions.interested");
    return `${p.first_name || ""} ${p.last_name || ""}`.trim() ||
      t("interactions.interested");
  };

  const confirmName = confirmRow ? displayName(confirmRow) : "";

  useEffect(() => {
    if (confirmId === null || isWish || DEMO_MODE) return;
    let cancelled = false;
    setPickupCtx(undefined);
    setChosenPlace("0");
    setConfirmStep("confirm");
    setPickupDraft(null);
    setOffered(null);
    loadPickupContext(numericItemId)
      .then((ctx) => {
        if (cancelled) return;
        setPickupCtx(ctx);
        if (ctx?.places[0]) setChosenPlace(String(ctx.places[0].position));
      })
      .catch((e) => {
        console.warn("[InterestSelectionList] pickup lookup failed", e);
        if (!cancelled) setPickupCtx(null);
      });
    return () => {
      cancelled = true;
    };
  }, [confirmId, isWish, numericItemId]);

  const letChoose = chosenPlace === LET_CHOOSE && !!pickupCtx && pickupCtx.places.length > 1;
  const chosenPosition = pickupCtx && pickupCtx.places.length > 0 && !letChoose ? Number(chosenPlace) : null;
  const offeredCount = offered ? Object.values(offered).filter((o) => o.on).length : 0;
  const goToPickupStep = () => {
    if (!pickupCtx) return;
    if (letChoose) {
      setOffered(
        Object.fromEntries(
          pickupCtx.places.map((p) => [p.position, { on: true, draft: buildPickupPrefill(pickupCtx, p.position) }]),
        ),
      );
      setPickupDraft(null);
    } else {
      setPickupDraft(buildPickupPrefill(pickupCtx, chosenPosition ?? -1));
      setOffered(null);
    }
    setConfirmStep("pickup");
  };

  const handleSelect = async (interestId: number) => {
    const row = rows.find((r) => r.id === interestId);
    if (!row) return;
    setConfirmId(null);
    if (busyId !== null) return;
    setBusyId(interestId);

    if (DEMO_MODE) {
      demoSelections.selectUser(itemId, row.user_id);
      reload();
      setBusyId(null);
      return;
    }

    try {
      const withPickup = !isWish && !!pickupCtx && !!pickupDraft;
      const withChoice = !isWish && !!pickupCtx && letChoose && !!offered;
      const { data: rpcData, error: rpcError } = withChoice
        ? await selectReceiverLetChoose(
            numericItemId,
            row.user_id,
            Object.entries(offered!)
              .filter(([, o]) => o.on)
              .map(([place, o]) => ({ place: Number(place), draft: o.draft })),
          )
        : withPickup
        ? await selectReceiverWithPickup(numericItemId, row.user_id, chosenPosition, pickupDraft!)
        : await (supabase.rpc as any)(
            isWish ? "select_wish_helper" : "select_receiver",
            isWish
              ? {
                  p_item_id: numericItemId,
                  p_helper_id: row.user_id,
                  // Pass the note so the RPC can idempotently seed the first
                  // message inside a single transaction. The RPC guards
                  // against duplicate seeds, so re-selecting the same helper
                  // never inserts the note twice.
                  p_note: row.note ?? null,
                }
              : { p_item_id: numericItemId, p_receiver_id: row.user_id },
          );
      if (rpcError) throw rpcError;

      // Both select_wish_helper and select_receiver return
      // jsonb { conversation_id, was_reselection }.
      let conversationId: string | null = null;
      let wasReselection = false;
      if (rpcData && typeof rpcData === "object") {
        conversationId = (rpcData as any).conversation_id ?? null;
        wasReselection = !!(rpcData as any).was_reselection;
      } else if (typeof rpcData === "string") {
        // Defensive: pre-migration shape.
        conversationId = rpcData;
      }

      // Fan-out notifications to interested users. For pifs this is now
      // handled server-side inside select_receiver (fires before the
      // not_selected flip). For wishes select_wish_helper does not yet
      // fan out, so the client still triggers helper_selected here.
      if (isWish) {
        try {
          const { error: notifyErr } = await (supabase.rpc as any)(
            "notify_item_interest_event",
            {
              p_item_id: numericItemId,
              p_event: "helper_selected",
              p_selected_user_id: row.user_id,
              p_is_reselection: wasReselection,
            },
          );
          if (notifyErr) console.warn("notify_item_interest_event failed", notifyErr);
        } catch (notifyErr) {
          console.warn("notify_item_interest_event threw", notifyErr);
        }
      }
      // Optimistically update UI: pifs are single-receiver, wishes can
      // have many helpers, so for wishes we only flip the picked row.
      setRows((prev) =>
        prev.map((r) => {
          if (isWish) {
            return r.id === interestId ? { ...r, status: "selected" } : r;
          }
          return {
            ...r,
            status: r.id === interestId ? "selected" : "not_selected",
          };
        })
      );
      // Note: the wish-helper RPC seeds the helper's note as the first
      // message inside the same transaction, guarded so repeated calls
      // never insert duplicates. We intentionally do NOT insert from
      // the client here anymore — that path created a duplicate seed
      // every time the wisher re-clicked "Select".
      // Pifs are single-receiver: close + jump to the unlocked thread.
      // Wishes can have many helpers, so we keep the popup open so the
      // wisher can keep selecting. They can open the conversation from
      // the inline "Message" button next to each chosen helper.
      if (!isWish) {
        setShowPopup(false);
        if (conversationId) {
          navigate(`/messages?conversation=${conversationId}`);
        } else {
          navigate(`/messages`);
        }
      }
    } catch (e: any) {
      console.error("[InterestSelectionList] select_receiver failed", e);
      const code = e?.code || e?.details?.code;
      let description = t("interactions.error_select_receiver");
      if (code === "23505" || /already been selected|already selected/i.test(e?.message || "")) {
        description = t("interactions.error_already_selected");
        // Refresh so the UI reflects the winner picked by the other session.
        reload();
      } else if (code === "42501") {
        description = t("interactions.error_not_authorized_select");
      } else if (code === "P0002") {
        description = t("interactions.error_interest_missing");
      }
      toast({
        variant: "destructive",
        title: t("interactions.error_title"),
        description,
      });
    } finally {
      setBusyId(null);
    }
  };

  /**
   * Resolve the conversation linked to (this item, this helper). The
   * `conversations` table has no user1_id/user2_id columns — participants
   * live in `conversation_participants` — so we list conversations on the
   * item (RLS scopes to the caller) and disambiguate via the
   * get_conversation_participants RPC when more than one exists.
   */
  const resolveConversationId = useCallback(
    async (helperUserId: string): Promise<string | null> => {
      if (DEMO_MODE) return null;
      try {
        const { data: convs } = await (supabase
          .from("conversations") as any)
          .select("id")
          .eq("item_id", numericItemId);
        const convIds: string[] = (convs || []).map((c: any) => c.id);
        if (convIds.length === 0) return null;
        if (convIds.length === 1) return convIds[0];
        const { data: parts } = await (supabase.rpc as any)(
          "get_conversation_participants",
          { p_conversation_ids: convIds },
        );
        const match = (parts || []).find(
          (p: any) => p.user_id === helperUserId,
        );
        return match?.conversation_id ?? convIds[0];
      } catch (e) {
        console.warn("[InterestSelectionList] resolveConversationId failed", e);
        return null;
      }
    },
    [numericItemId],
  );

  const openConversationWith = useCallback(
    async (helperUserId: string) => {
      if (DEMO_MODE) {
        setShowPopup(false);
        navigate(`/messages`);
        return;
      }
      const convId = await resolveConversationId(helperUserId);
      setShowPopup(false);
      if (convId) navigate(`/messages?conversation=${convId}`);
      else navigate(`/messages`);
    },
    [navigate, resolveConversationId, setShowPopup]
  );

  const handleMarkWishGranted = useCallback(
    async (row: InterestRow) => {
      if (DEMO_MODE) return;
      setWishGrantingHelperId(row.user_id);
      try {
        // Resolve the per-helper conversation BEFORE the RPC so the
        // system-message fan-out lands in the right thread (the shared
        // hook was instantiated with conversationId=null because the
        // wish flow targets one of many possible helpers).
        const convId = await resolveConversationId(row.user_id);
        console.log("[InterestSelectionList] Markera som uppfylld clicked; calling confirm_pif_handoff", {
          itemId,
          numericItemId,
          currentUserId: currentUserId ?? null,
          itemOwnerId: itemOwnerId ?? null,
          helperId: row.user_id,
          conversationId: convId,
          pifferConfirmed: completion.pifferConfirmed,
          receiverConfirmed: completion.receiverConfirmed,
          pifStatus: completion.pifStatus,
        });
        // Wish: this helper's handover only (never closes the wish).
        // Pif: the post's handover, as in the chat.
        const { data: rpcData, error: rpcError } = isWish
          ? await (supabase.rpc as any)("confirm_wish_handoff", {
              p_item_id: numericItemId,
              p_helper_id: row.user_id,
              p_role: "owner",
            })
          : await (supabase.rpc as any)("confirm_pif_handoff", {
              p_item_id: numericItemId,
              p_role: "piffer",
            });
        if (rpcError) {
          console.error("[InterestSelectionList] confirm_pif_handoff failed", rpcError);
          toast({
            variant: "destructive",
            title: t("interactions.error_title"),
            description: t("ui.failed_mark_piffed"),
          });
          return;
        }
        // Re-read item state to decide which system messages to post.
        const { data: latestRow } = await (supabase
          .from("items") as any)
          .select("receiver_confirmed_receipt")
          .eq("id", numericItemId)
          .maybeSingle();
        const receiverAlreadyConfirmed = isWish
          ? !!(rpcData as any)?.helper_confirmed
          : !!latestRow?.receiver_confirmed_receipt;
        if (isWish) {
          setRows((prev) =>
            prev.map((r) =>
              r.id === row.id
                ? { ...r, owner_confirmed_at: new Date().toISOString(), helper_confirmed_at: receiverAlreadyConfirmed ? (r.helper_confirmed_at ?? new Date().toISOString()) : null }
                : r,
            ),
          );
        }
        if (convId) {
          if (!receiverAlreadyConfirmed) {
            await postPifSystemMessage(
              convId,
              (isWish ? "Du har bekräftat att önskan är uppfylld. Väntar på att den som uppfyllde önskan också bekräftar." : "Du har bekräftat överlämning. Väntar på att mottagaren bekräftar mottagning."),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              convId,
              (isWish ? "Önskaren har bekräftat att önskan är uppfylld. Väntar på att du också bekräftar." : "Piffaren har bekräftat överlämning. Väntar på att du bekräftar mottagning."),
              { targetUserId: row.user_id },
            );
          } else {
            await postPifSystemMessage(
              convId,
              (isWish ? "Du har bekräftat att önskan är uppfylld." : "Du har bekräftat överlämning."),
              { targetUserId: currentUserId ?? null },
            );
            await postPifSystemMessage(
              convId,
              (isWish ? "Önskaren har bekräftat att önskan är uppfylld." : "Piffaren har bekräftat överlämning."),
              { targetUserId: row.user_id },
            );
            // A wish stays open until the wisher closes it (complete_wish
            // posts its own message then).
            if (!isWish) {
              await postPifSystemMessage(convId, "Piffen är genomförd! Tack för att ni använde PIF. 🎉");
            } else {
              await postPifSystemMessage(convId, "Ni har båda bekräftat att önskan är uppfylld.");
            }
          }
        }
        // Ratings (2026-11-26): wishers don't rate helpers (the helper rates
        // the wisher in their chat). A pif's receiver is rated once the pif
        // is completed, as in the chat.
        if (!isWish && receiverAlreadyConfirmed) {
          setRatingHelper({ helperName: displayName(row), conversationId: convId ?? null });
        }
      } finally {
        setWishGrantingHelperId(null);
      }
    },
    [
      isWish,
      completion.pifferConfirmed,
      completion.receiverConfirmed,
      completion.pifStatus,
      currentUserId,
      itemId,
      itemOwnerId,
      numericItemId,
      resolveConversationId,
      t,
      toast,
    ],
  );

  const handleWithdraw = async () => {
    const targetId = withdrawId;
    setWithdrawId(null);
    if (DEMO_MODE) {
      demoSelections.unselectUser(itemId);
      reload();
      return;
    }
    try {
      // Resolve the fulfiller (helper) user_id for the row being withdrawn.
      // The wish branch of withdraw_pif requires p_fulfiller_id so that
      // only this specific fulfiller's interest + conversation are
      // affected. Pifs (offers) ignore p_fulfiller_id server-side.
      const targetRow = rows.find((r) => r.id === targetId);
      const fulfillerId = targetRow?.user_id ?? null;
      // withdraw_pif puts the person back in the queue (and on a pif
      // reopens it for everyone). Use the RPC (instead of a direct
      // update) so the server-side rules + notifications run.
      const { error } = await (supabase.rpc as any)("withdraw_pif", {
        p_item_id: numericItemId,
        p_action: "reopen",
        p_fulfiller_id: isWish ? fulfillerId : null,
      });
      if (error) throw error;
      // Optimistic update until reload() lands. The deselected person goes
      // back to the queue (pifs and wishes alike since 2026-11-27): on a
      // pif everyone is pending again; on a wish only that helper is, the
      // other chosen helpers stay chosen.
      setRows((prev) =>
        prev.map((r) =>
          !isWish || r.id === targetId ? { ...r, status: "pending" } : r,
        ),
      );
      reload();
      window.dispatchEvent(new CustomEvent('pif:conversation-refetch'));
      window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
    } catch (e) {
      console.error("[InterestSelectionList] withdraw failed", e);
      toast({
        variant: "destructive",
        title: t("interactions.error_title"),
        description: t("interactions.error_withdraw_selection"),
      });
    }
  };

  // Same confirm-before-withdraw copy pattern as the main interest-toggle
  // button's WithdrawInterestDialog (useWithdrawInterestConfirm) — reused
  // here rather than duplicated so the two entry points stay in sync.
  const selfWithdrawCopy: WithdrawCopy = isWish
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

  // Full transparency by design: every candidate (owner or not, for both
  // pifs and wishes) sees the same full list of who's interested/selected
  // — see handleWithdrawOwnOffer below for the self-service withdraw path
  // available to a non-owner on their own row, whatever its status.
  //
  // The popup must differentiate the viewer's actual selection state:
  //   - selected → real fulfiller. Route through withdraw_receiver
  //     (closes the conversation, owner notification, system messages).
  //   - not selected (pending/null) → mere candidate. Route through the
  //     shared pre-selection helper instead — withdraw_receiver would
  //     reject these with 403 "Not the selected receiver".
  const handleWithdrawOwnOffer = async (comment?: string) => {
    if (!currentUserId) return;
    try {
      if (DEMO_MODE) {
        setRows((prev) => prev.filter((r) => r.user_id !== currentUserId));
      } else {
        // Server-authoritative routing. We do NOT trust the cached
        // `ownRow.status` here — it can lag the DB (realtime hasn't
        // arrived yet, popup opened before selection, etc.) and a
        // stale 'pending' would otherwise silently downgrade a real
        // selected fulfiller into a plain row delete, skipping system
        // messages + owner notification + conversation close.
        //
        // Always try withdraw_receiver first; if Postgres rejects with
        // ERRCODE 42501 ("Not the selected receiver"), the caller is
        // genuinely a non-selected candidate and we fall back to the
        // shared pre-selection helper. The message-text regex is a
        // belt-and-suspenders backup in case a future migration drops
        // the explicit ERRCODE; the code is the primary signal.
        const { error } = await (supabase.rpc as any)("withdraw_receiver", {
          p_item_id: numericItemId,
          p_comment: comment ?? null,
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
      }
      window.dispatchEvent(new CustomEvent('pif:conversation-refetch'));
      window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
      // The interest button can't learn this from realtime: a DELETE event
      // carries only the row id, not user_id. Tell it directly.
      useMyInterestStore.getState().set(String(itemId), false);
      window.dispatchEvent(new CustomEvent('pif:own-interest-withdrawn', { detail: { itemId: String(itemId) } }));
      setShowPopup(false);
    } catch (e) {
      console.error("[InterestSelectionList] withdraw own offer failed", e);
      toast({
        variant: "destructive",
        title: t("interactions.error_title"),
        description: t("interactions.error_withdraw_selection"),
      });
    }
  };


  return (
    <div className="max-h-[340px] overflow-y-auto">
      <div className="flex justify-between items-center mb-2 sticky top-0 bg-white z-10">
        <h3 className="font-semibold text-sm">
          {isOwner
            ? isWish
              ? t("interactions.choose_helpers", "Choose helpers")
              : t("interactions.choose_receiver")
            : isWish
              ? t("interactions.helpers_offering", "Neighbors offering to help")
              : t("common.interested_users")}
        </h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowPopup(false)}
          className="h-6 w-6 p-0"
        >
          ×
        </Button>
      </div>


      {loading ? (
        <div className="p-4 text-center">
          <div className="animate-spin h-4 w-4 border-2 border-primary border-t-transparent rounded-full mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">{t("status.loading")}</p>
        </div>
      ) : error && rows.length === 0 ? (
        <div className="text-center py-4 space-y-2">
          <p className="text-sm text-muted-foreground">
            {t("common.unable_to_load_list", "Could not load list")}
          </p>
          <Button size="sm" variant="outline" onClick={reload}>
            {t("interactions.retry", "Retry")}
          </Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="text-center py-4 text-muted-foreground text-sm">
          {t("profile.no_interest_yet")}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {rows.map((r) => (
            <div
              key={r.id}
              className="flex flex-col gap-1 p-2 rounded hover:bg-muted/50"
            >
              <div className="flex flex-wrap items-center gap-2">
                <ProfileLink
                  userId={r.user_id}
                  name={displayName(r)}
                  avatar={r.profile?.avatar_url || undefined}
                  className="flex items-center gap-2 min-w-[10rem] flex-1 text-left hover:underline"
                >
                  <AvatarImage
                    src={r.profile?.avatar_url || ""}
                    size={28}
                    alt={displayName(r)}
                  />
                  <div className="flex flex-col min-w-0">
                    <span className="text-sm font-medium truncate">
                      {displayName(r)}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(r.created_at), "d MMM HH:mm", {
                        locale: dateLocale,
                      })}
                    </span>
                  </div>
                </ProfileLink>

                {isOwner && r.status === "pending" && (
                  <TrustIndicator
                    reliabilityScore={r.profile?.reliability_score ?? undefined}
                    completedPifs={r.profile?.completed_pifs ?? undefined}
                    noShows={r.profile?.no_shows ?? undefined}
                    compact
                  />
                )}

                <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
                  {r.status === "selected" && (
                    <>
                      {isWish && (completion.pifStatus === "completed" || (r.owner_confirmed_at && r.helper_confirmed_at)) && (r.owner_confirmed_at || completion.pifStatus === "completed") ? (
                        <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded text-xs whitespace-nowrap inline-flex items-center gap-1">
                          <CheckCircle2 className="h-3 w-3" />
                          {t("interactions.helper_granted_badge", "Granted")}
                        </span>
                      ) : (
                        <span className="bg-green-100 text-green-700 px-2 py-0.5 rounded text-xs whitespace-nowrap">
                          {isWish
                            ? t("interactions.helper_chosen_badge", "Chosen")
                            : t("interactions.selected_badge")}
                        </span>
                      )}
                      {isOwner && isWish && completion.pifStatus !== "completed" && completion.pifStatus !== "archived" && !(r.owner_confirmed_at && r.helper_confirmed_at) && (
                        r.owner_confirmed_at ? (
                          // This helper's handover, waiting for the helper
                          // (per helper since 2026-11-27). Closing the wish
                          // is separate ("Stäng önskan").
                          <AwaitingConfirmationPopover
                            itemType="request"
                            receiverConfirmed={!!r.helper_confirmed_at}
                            onUndo={async () => {
                              const { error: undoErr } = await (supabase.rpc as any)("undo_wish_handoff", {
                                p_item_id: numericItemId,
                                p_helper_id: r.user_id,
                                p_role: "owner",
                              });
                              const res = { ok: !undoErr };
                              if (res.ok) {
                                setRows((prev) => prev.map((x) => (x.id === r.id ? { ...x, owner_confirmed_at: null, helper_confirmed_at: null } : x)));
                              }
                              if (!res.ok) {
                                toast({
                                  variant: "destructive",
                                  title: t("interactions.error_title"),
                                  description: t("ui.failed_mark_piffed"),
                                });
                              }
                            }}
                          />
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={wishGrantingHelperId !== null}
                            className="text-xs py-1 px-2 h-auto whitespace-nowrap text-amber-700 border-amber-200 hover:bg-amber-50"
                            onClick={() => handleMarkWishGranted(r)}
                            aria-label={t(
                              "interactions.mark_wish_granted_btn",
                              "Mark as granted"
                            )}
                          >
                            <Sparkles className="h-3 w-3 mr-1" />
                            {wishGrantingHelperId === r.user_id
                              ? t("interactions.loading")
                              : t("interactions.mark_wish_granted_btn", "Mark as granted")}
                          </Button>
                        )
                      )}
                      {/* Pif: the chosen receiver gets the same "Markera som
                          piffad" as the chat (confirm_pif_handoff via the
                          handler above), so marking it on the post and in the
                          chat is one and the same (Trello #132). */}
                      {isOwner && !isWish && (
                        completion.pifferConfirmed &&
                        completion.pifStatus !== "completed" &&
                        completion.pifStatus !== "archived" ? (
                          <AwaitingConfirmationPopover
                            itemType="offer"
                            receiverConfirmed={completion.receiverConfirmed}
                            onHardComplete={() =>
                              setForceHelperRating({ helperId: r.user_id, helperName: displayName(r) })
                            }
                            onUndo={async () => {
                              const res = await completion.undoConfirmation("piffer");
                              if (!res.ok) {
                                toast({
                                  variant: "destructive",
                                  title: t("interactions.error_title"),
                                  description: t("ui.failed_mark_piffed"),
                                });
                              }
                            }}
                          />
                        ) : completion.pifStatus !== "completed" && completion.pifStatus !== "archived" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={wishGrantingHelperId !== null}
                            className="text-xs py-1 px-2 h-auto whitespace-nowrap text-primary"
                            onClick={() => handleMarkWishGranted(r)}
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            {wishGrantingHelperId === r.user_id
                              ? t("interactions.loading")
                              : t("ui.mark_given_away_pif")}
                          </Button>
                        ) : null
                      )}
                      {isOwner && isWish && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs py-1 px-2 h-auto whitespace-nowrap"
                          onClick={() => openConversationWith(r.user_id)}
                          aria-label={t("interactions.message_btn")}
                        >
                          <MessageCircle className="h-3 w-3 mr-1" />
                          {t("interactions.message_btn")}
                        </Button>
                      )}
                      {/* No "Avmarkera" for a helper who has fulfilled the wish
                          (both confirmed their handover), 2026-11-27. */}
                      {isOwner && !postClosed && !(isWish && r.owner_confirmed_at && r.helper_confirmed_at) && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="text-xs py-1 px-2 h-auto whitespace-nowrap text-destructive hover:text-destructive"
                          onClick={() => setWithdrawId(r.id)}
                          aria-label={t("interactions.withdraw_selection_aria")}
                        >
                          <UserMinus className="h-3 w-3 mr-1" />
                          {t("interactions.withdraw_selection_btn")}
                        </Button>
                      )}
                      {!isOwner && currentUserId === r.user_id && (
                        <>
                          <Button
                            size="icon"
                            variant="outline"
                            className="h-7 w-7 text-destructive hover:text-destructive"
                            onClick={() => setConfirmSelfWithdrawOpen(true)}
                            aria-label={t("interactions.withdraw_offer_btn", "Ångra")}
                            title={t("interactions.withdraw_offer_btn", "Ångra")}
                          >
                            <UserMinus className="h-3 w-3" />
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-xs py-1 px-2 h-auto whitespace-nowrap"
                            onClick={() => openConversationWith(r.user_id)}
                          >
                            <MessageCircle className="h-3 w-3 mr-1" />
                            {t("interactions.message_btn")}
                          </Button>
                        </>
                      )}
                    </>
                  )}
                  {r.status === "pending" && isOwner && !postClosed && (
                    <Button
                      size="sm"
                      disabled={busyId !== null}
                      onClick={() => setConfirmId(r.id)}
                      className="text-xs py-1 px-2 h-auto whitespace-nowrap"
                    >
                      {busyId === r.id
                        ? t("interactions.loading")
                        : isWish
                          ? t("interactions.choose_helper_btn", "Choose")
                          : t("interactions.select_btn")}
                    </Button>
                  )}
                  {r.status === "pending" && !isOwner && currentUserId === r.user_id && (
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-7 w-7 text-destructive hover:text-destructive"
                      onClick={() => setConfirmSelfWithdrawOpen(true)}
                      aria-label={t("interactions.withdraw_offer_btn", "Ångra")}
                      title={t("interactions.withdraw_offer_btn", "Ångra")}
                    >
                      <UserMinus className="h-3 w-3" />
                    </Button>
                  )}
                  {r.status === "not_selected" && !isWish && (
                    <span className="bg-muted text-muted-foreground px-2 py-0.5 rounded text-xs whitespace-nowrap">
                      {t("interactions.not_selected_badge")}
                    </span>
                  )}
                </div>
              </div>

              {/* Helper note for wishes — visible to the wish owner and to
                  the helper who wrote it, but not to other candidates (the
                  identity/status list is fully transparent by design, but a
                  note's free-text content is more sensitive). */}
              {isWish && r.note && (isOwner || currentUserId === r.user_id) && (
                <div className="ml-9 text-xs text-muted-foreground bg-amber-50 border border-amber-100 rounded px-2 py-1 italic">
                  “{r.note}”
                </div>
              )}
            </div>
          ))}

          <div ref={sentinelRef} className="h-3" />

          {loadingMore && (
            <div className="py-2 text-center">
              <div className="animate-spin inline-block h-3 w-3 border-2 border-primary border-t-transparent rounded-full" />
            </div>
          )}

          {error && (
            <div className="text-center text-xs text-destructive py-2">
              {t("common.unable_to_load_list", "Could not load list")}
            </div>
          )}
        </div>
      )}

      {isOwner && !postClosed && rows.some((r) => r.status === "pending") &&
        (isWish || !rows.some((r) => r.status === "selected")) && (
          <p className="text-xs text-muted-foreground mt-3 border-t pt-2">
            {isWish
              ? t(
                  "interactions.unlock_messaging_wish",
                  "Choose one or more helpers to start a conversation. You can add more anytime."
                )
              : t("interactions.unlock_messaging")}
          </p>
        )}

      <AlertDialog
        open={confirmId !== null}
        onOpenChange={(o) => !o && setConfirmId(null)}
      >
        <AlertDialogContent>
          {!isWish && confirmStep === "pickup" && offered && pickupCtx ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("interactions.pickup_choose_title", { name: confirmName })}</AlertDialogTitle>
                <AlertDialogDescription>{t("interactions.pickup_choose_hint", { name: confirmName })}</AlertDialogDescription>
              </AlertDialogHeader>
              <div className="space-y-3 max-h-[55dvh] overflow-y-auto pr-1">
                {pickupCtx.places.map((p) => {
                  const o = offered[p.position];
                  if (!o) return null;
                  const id = `offer-place-${p.position}`;
                  return (
                    <div key={p.position} className="rounded-lg border p-3 space-y-3">
                      <div className="flex items-start gap-2">
                        <Checkbox
                          id={id}
                          checked={o.on}
                          onCheckedChange={(v) =>
                            setOffered((prev) => prev && { ...prev, [p.position]: { ...o, on: v === true } })
                          }
                          className="mt-0.5"
                        />
                        <Label htmlFor={id} className="font-medium cursor-pointer break-words">{p.address}</Label>
                      </div>
                      {o.on && (
                        <PickupDetailsStep
                          address={p.address}
                          value={o.draft}
                          onChange={(draft) => setOffered((prev) => prev && { ...prev, [p.position]: { ...o, draft } })}
                          fixedAddress
                          embedded
                          idPrefix={`offer-${p.position}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
              {offeredCount < 2 && (
                <p className="text-xs text-destructive">{t("interactions.pickup_choose_min")}</p>
              )}
              <AlertDialogFooter>
                <Button type="button" variant="outline" onClick={() => setConfirmStep("confirm")}>
                  {t("interactions.pickup_back")}
                </Button>
                <AlertDialogAction
                  disabled={offeredCount < 2}
                  onClick={(e) => {
                    if (offeredCount < 2) { e.preventDefault(); return; }
                    if (confirmId !== null) handleSelect(confirmId);
                  }}
                >
                  {t("interactions.confirm_selection_btn")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : !isWish && confirmStep === "pickup" && pickupDraft && pickupCtx ? (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {t("interactions.pickup_step_title", { name: confirmName })}
                </AlertDialogTitle>
                <AlertDialogDescription>{t("interactions.pickup_step_hint")}</AlertDialogDescription>
              </AlertDialogHeader>
              <PickupDetailsStep
                address={pickupCtx.places.find((p) => p.position === chosenPosition)?.address ?? null}
                value={pickupDraft}
                onChange={setPickupDraft}
              />
              <AlertDialogFooter>
                <Button type="button" variant="outline" onClick={() => setConfirmStep("confirm")}>
                  {t("interactions.pickup_back")}
                </Button>
                <AlertDialogAction onClick={() => confirmId !== null && handleSelect(confirmId)}>
                  {t("interactions.confirm_selection_btn")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </>
          ) : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {isWish
                    ? t("interactions.confirm_helper", "Choose this helper?")
                    : t("interactions.confirm_selection")}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {isWish
                    ? t(
                        "interactions.confirm_helper_description",
                        "We'll open a private conversation and share their note with you to get things started."
                      )
                    : t("interactions.confirm_selection_description")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              {!isWish && pickupCtx && pickupCtx.places.length > 1 && (
                <div className="space-y-2">
                  <p className="text-sm font-medium">{t("interactions.select_place_title")}</p>
                  <RadioGroup value={chosenPlace} onValueChange={setChosenPlace} className="gap-2">
                    {pickupCtx.places.map((o) => (
                      <div key={o.position} className="flex items-start gap-2">
                        <RadioGroupItem value={String(o.position)} id={`select-place-${o.position}`} className="mt-0.5" />
                        <Label htmlFor={`select-place-${o.position}`} className="font-normal cursor-pointer break-words">
                          {o.address}
                        </Label>
                      </div>
                    ))}
                    <div className="flex items-start gap-2">
                      <RadioGroupItem value={LET_CHOOSE} id="select-place-choose" className="mt-0.5" />
                      <Label htmlFor="select-place-choose" className="font-normal cursor-pointer break-words">
                        {t("interactions.select_place_let_choose", { name: confirmName })}
                      </Label>
                    </div>
                  </RadioGroup>
                </div>
              )}
              <AlertDialogFooter>
                <AlertDialogCancel>{t("interactions.cancel")}</AlertDialogCancel>
                {!isWish && !DEMO_MODE && pickupCtx !== null ? (
                  <Button type="button" disabled={pickupCtx === undefined} onClick={goToPickupStep}>
                    {t("interactions.pickup_next")}
                  </Button>
                ) : (
                  <AlertDialogAction onClick={() => confirmId !== null && handleSelect(confirmId)}>
                    {t("interactions.confirm_selection_btn")}
                  </AlertDialogAction>
                )}
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={withdrawId !== null}
        onOpenChange={(o) => !o && setWithdrawId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("interactions.withdraw_selection_title")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("interactions.withdraw_selection_description")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>
              {t("interactions.withdraw_selection_cancel")}
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleWithdraw}>
              {t("interactions.withdraw_selection_confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <WithdrawInterestDialog
        open={confirmSelfWithdrawOpen}
        onOpenChange={setConfirmSelfWithdrawOpen}
        onConfirm={(comment) => {
          setConfirmSelfWithdrawOpen(false);
          handleWithdrawOwnOffer(comment);
        }}
        copy={selfWithdrawCopy}
      />

      {ratingHelper && !DEMO_MODE && (
        <PifRatingModal
          open={!!ratingHelper}
          onOpenChange={(o) => !o && setRatingHelper(null)}
          mode="rate"
          ratee="receiver"
          onSubmit={async (rating, comment) => {
            const res = await completion.rateAfterHandover(rating, comment);
            if (res.ok && comment && comment.trim() && ratingHelper.conversationId) {
              await postPifSystemMessage(
                ratingHelper.conversationId,
                `Kommentar från piffaren: ${comment.trim()}`,
              );
            }
            if (res.ok) setRatingHelper(null);
            return { ok: res.ok };
          }}
        />
      )}

      {forceHelperRating && !DEMO_MODE && (
        <PifRatingModal
          open={!!forceHelperRating}
          onOpenChange={(o) => !o && setForceHelperRating(null)}
          allowSkip={false}
          isRequest={isWish}
          mode={isWish ? "complete_no_rating" : "complete"}
          ratee="receiver"
          onSubmit={async (rating, comment) => {
            // Wishes complete without rating the helper (2026-11-26). The
            // helper's chat gets the completion messages (this list has no
            // conversation of its own) -- that's where they're told, and
            // where they're asked to rate the wisher.
            const convId = await resolveConversationId(forceHelperRating.helperId).catch(() => null);
            const res = await completion.completeWithRating(isWish ? null : rating, comment, {
              conversationId: convId ?? null,
              otherUserId: forceHelperRating.helperId,
            });
            if (res.ok) {
              setForceHelperRating(null);
            } else {
              toast({
                variant: "destructive",
                title: t("interactions.error_title"),
                description: t("ui.failed_mark_piffed"),
              });
            }
            return { ok: res.ok };
          }}
        />
      )}
    </div>
  );
}
