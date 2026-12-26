import { useState, useEffect } from "react";
import { useLocation } from "react-router-dom";
import { useToast } from "@/hooks/use-toast";
import { ensureTermsAccepted } from "@/stores/termsStore";
import { useTranslation } from 'react-i18next';
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { InteractionIcon } from "./button/InteractionIcon";
import { UserPopoverContent } from "./button/UserPopoverContent";
import { PaginatedUserList } from "./button/PaginatedUserList";
import { InterestSelectionList } from "./interest/InterestSelectionList";
import { GrantWishDialog } from "./GrantWishDialog";
import { ShowInterestDialog } from "./ShowInterestDialog";
import { useItemSelectedReceiver } from "@/hooks/item/useItemSelectedReceiver";
import { useIgnoreToastOutsideClicks } from "@/hooks/useIgnoreToastOutsideClicks";
import type { User } from "@/hooks/item/useItemInteractions";
import type { FetchPage } from "@/services/interactions/fetchPaginatedUsers";

type Type = "like" | "comment" | "interest";
type Icon = "heart" | "bookmark" | "message-square" | "star" | "sparkles";

interface InteractionButtonWithPopupProps {
  type: Type;
  isActive: boolean;
  count: number;
  users?: User[];
  /** Receives the optional helper note when the wish-grant flow is used. */
  onClick: (note?: string) => void | Promise<void>;
  onCounterClick?: () => Promise<User[]>;
  isOwner: boolean;
  labelPassive: string;
  labelActive: string;
  iconPassive: Icon;
  iconActive: Icon;
  itemId: string;
  fetchPage?: FetchPage;
  itemOwnerId?: string;
  currentUserId?: string;
  /** When 'request', activating opens a Grant Wish dialog that captures a required note. */
  itemType?: 'offer' | 'request';
  /** Post is completed/archived: non-owners can no longer show interest. */
  interestClosed?: boolean;
  /** Surfaced inside the Grant Wish dialog as context. */
  itemTitle?: string;
}

// One shared empty list: a fresh `[]` default on every render made the
// "sync popup users" effect below set state on every render, an endless
// re-render loop on every bookmark button (it has no users). Harmless-looking
// until React Router v7 renders navigations in a transition, which that loop
// starved, so links from the feed never switched page (Trello #165).
const NO_USERS: User[] = [];

export function InteractionButtonWithPopup({
  type,
  isActive,
  count,
  users = NO_USERS,
  onClick,
  onCounterClick,
  isOwner,
  labelPassive,
  labelActive,
  iconPassive,
  iconActive,
  itemId,
  fetchPage,
  itemOwnerId,
  currentUserId,
  itemType,
  itemTitle,
  interestClosed = false,
}: InteractionButtonWithPopupProps) {
  const [showPopup, setShowPopup] = useState(false);
  const [loading, setLoading] = useState(false);
  const [popupUsers, setPopupUsers] = useState<User[]>(users);
  const { toast } = useToast();
  const { t } = useTranslation();
  const ignoreToastOutsideClicks = useIgnoreToastOutsideClicks();

  // Keep popup users in sync with the latest authoritative list from
  // realtime so a stale fetch doesn't show "no one yet" while the
  // counter says otherwise.
  useEffect(() => {
    setPopupUsers(users);
  }, [users]);

  // Auto-open the receiver-selection popup when the piffer lands on the
  // item-detail URL (or the feed, targeting this item) with ?selectReceiver=true (set by the "Review interest"
  // CTA in the notifications inbox). Only fires for the interest button on
  // the matching item, and only when the current user owns the item.
  const location = useLocation();
  const shouldAutoOpenSelection = (() => {
    if (type !== "interest") return false;
    if (!isOwner) return false;
    if (!itemId) return false;
    const params = new URLSearchParams(location.search);
    if (params.get("selectReceiver") !== "true") return false;
    // Feed deep link (/feed?post=<id>&selectReceiver=true): only the
    // targeted card opens its popup.
    if (location.pathname === "/feed") return params.get("post") === String(itemId);
    const escapedItemId = String(itemId).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`/(item|post|pif)/${escapedItemId}(?:/|$)`).test(location.pathname);
  })();
  useEffect(() => {
    if (!shouldAutoOpenSelection) return;
    console.log("[InteractionButtonWithPopup] auto-opening receiver selection", {
      itemId,
      path: location.pathname,
      search: location.search,
    });
    setShowPopup(true);
  }, [itemId, location.pathname, location.search, shouldAutoOpenSelection]);

  const ACTIVE_COLOR = type === "interest" && itemType === "request" ? "#F59E0B" : "#00DAB0";
  const PASSIVE_COLOR = "#333333";

  // Look up the current selection state for this item so we can render
  // the correct receiver/fulfiller perspective on the interest button.
  const { hasSelection, isCurrentSelected, refetch: refetchSelection } = useItemSelectedReceiver(
    type === "interest" ? itemId : undefined,
    currentUserId,
  );
  // Withdrawn from the list (InterestSelectionList): drop "Du är vald" /
  // "Uppfyller önskan" without waiting for a reload.
  useEffect(() => {
    if (type !== "interest") return;
    const onWithdrawn = (e: Event) => {
      if ((e as CustomEvent).detail?.itemId === String(itemId)) void refetchSelection();
    };
    window.addEventListener("pif:own-interest-withdrawn", onWithdrawn);
    return () => window.removeEventListener("pif:own-interest-withdrawn", onWithdrawn);
  }, [type, itemId, refetchSelection]);

  const isWishType = itemType === "request";
  const isInterestType = type === "interest";

  // Perspective-based overrides for the interest button.
  // - Pif (offer): exactly one receiver. If current user is selected -> "Du är vald".
  //   If someone else is selected -> greyed out for everyone else.
  // - Wish (request): multiple fulfillers. If current user is selected -> short
  //   "Uppfyller önskan" label. Other non-selected users still see the normal CTA.
  let perspectiveLabel: string | null = null;
  let perspectiveDisabled = false;
  let perspectiveDim = false;
  let perspectiveActiveColor: string | null = null;
  if (isInterestType && !isOwner) {
    if (isWishType) {
      if (isCurrentSelected) {
        perspectiveLabel = t("interactions.fulfilling_wish", "Uppfyller önskan");
        perspectiveDisabled = true;
        perspectiveActiveColor = "#F59E0B";
      }
    } else {
      if (isCurrentSelected) {
        perspectiveLabel = t("interactions.you_are_selected", "Du är vald");
        perspectiveDisabled = true;
        perspectiveActiveColor = "#00DAB0";
      }
      // Non-selected users may freely toggle interest until the pif is
      // completed/archived. Single-selection is enforced server-side in
      // select_receiver.
    }
    // A completed/archived post takes no new interest (RLS enforces it too).
    if (interestClosed && !perspectiveDisabled) {
      perspectiveDisabled = true;
      perspectiveDim = true;
    }
  }
  // ...nor new likes (interestClosed means "the post is closed").
  if (type === "like" && interestClosed && !isOwner) {
    perspectiveDisabled = true;
    perspectiveDim = true;
  }

  // Owner-view mode: on the owner's own item card (pif or wish), the
  // like/interest CTAs become entry points to the corresponding user list
  // popover (who liked / who's interested) instead of inert disabled
  // toggles. Trello E4: this used to exclude "like" on wishes -- an owner's
  // own wish left its like button fully disabled rather than opening the
  // "who liked" list, unlike every other case here. No reason for that
  // asymmetry, so wishes now get the same like-button treatment as pifs.
  // Saves ("Spara", type "like") are private since 2026-11-15: the owner
  // sees how many saved the post but never who, so there is no list to
  // open -- the owner's save button is a plain, inert counter.
  const ownerViewMode = isOwner && type === "interest";
  // Someone who has already shown interest (or been chosen) opens the same
  // list: it shows their own entry and wish note, and withdrawing happens
  // there, with its own confirmation (Trello #143, 2026-11-29). Before,
  // the tap withdrew their interest and they could never see their note.
  const ownInterestViewMode =
    type === "interest" && !isOwner && !!currentUserId && (isActive || isCurrentSelected);
  const listViewMode = ownerViewMode || ownInterestViewMode;

  const isToggleDisabled =
    !listViewMode &&
    ((isOwner && (type === "like" || type === "interest")) ||
      perspectiveDisabled);

  // The Grant Wish flow only kicks in when a non-owner is *activating*
  // interest on a wish. Withdrawing (or any pif interaction) keeps the
  // existing one-tap behaviour.
  const useWishGrantFlow =
    type === "interest" &&
    itemType === "request" &&
    !isOwner &&
    !isActive &&
    !perspectiveDisabled;
  const [grantOpen, setGrantOpen] = useState(false);
  const [granting, setGranting] = useState(false);

  // Pifs get a confirmation step too (distance, handover, "the piffer
  // chooses"). Signed-in only: a visitor's tap goes straight to onClick,
  // whose auth check sends them to sign in.
  const usePifInterestFlow =
    type === "interest" &&
    itemType !== "request" &&
    !isOwner &&
    !isActive &&
    !perspectiveDisabled &&
    !!currentUserId;
  const [interestConfirmOpen, setInterestConfirmOpen] = useState(false);
  const [confirmingInterest, setConfirmingInterest] = useState(false);

  const handleToggleClick = async (e: React.MouseEvent | React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (listViewMode) {
      setShowPopup(true);
      // The interest popover (InterestSelectionList) loads its own data.
      return;
    }
    if (isToggleDisabled) return;
    // Before the wish/pif dialog opens, so nobody writes a note only to be
    // stopped by the terms check when sending it.
    if (type === "interest" && !isActive && !ensureTermsAccepted()) return;
    if (useWishGrantFlow) {
      setGrantOpen(true);
      return;
    }
    if (usePifInterestFlow) {
      setInterestConfirmOpen(true);
      return;
    }
    try {
      await onClick();
    } catch (error) {
      console.error(`${type} action failed:`, error);
      toast({
        title: t('common.action_failed'),
        description: error instanceof Error ? error.message : t('common.unable_to_action'),
        variant: "destructive",
      });
    }
  };

  const handleGrantConfirm = async (note: string) => {
    setGranting(true);
    try {
      await onClick(note);
      setGrantOpen(false);
    } catch (error) {
      console.error('grant wish failed:', error);
      toast({
        title: t('common.action_failed'),
        description: error instanceof Error ? error.message : t('common.unable_to_action'),
        variant: "destructive",
      });
    } finally {
      setGranting(false);
    }
  };

  const handleInterestConfirm = async () => {
    setConfirmingInterest(true);
    try {
      await onClick();
      setInterestConfirmOpen(false);
    } catch (error) {
      console.error('show interest failed:', error);
      toast({
        title: t('common.action_failed'),
        description: error instanceof Error ? error.message : t('common.unable_to_action'),
        variant: "destructive",
      });
    } finally {
      setConfirmingInterest(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      handleToggleClick(e);
    }
  };

  const handleCounterClick = async () => {
    if (!onCounterClick) return [];
    setLoading(true);
    try {
      const data = await onCounterClick();
      setPopupUsers(data || []);
      return data || [];
    } catch (error) {
      console.error(`Error fetching ${type} users:`, error);
      toast({
        title: t('common.failed_to_load_users'),
        description: t('common.unable_to_load_list'),
        variant: "destructive",
      });
      return [];
    } finally {
      setLoading(false);
    }
  };

  const displayCount = count;
  const useInterestList = type === "interest" && !!itemId;

  const visualActive =
    isActive || (isInterestType && isCurrentSelected);
  const effectiveActiveColor = perspectiveActiveColor ?? ACTIVE_COLOR;

  // Trello E4: on your OWN item, "Visa intresse"/"Gilla" are invitations to
  // interact with your own post -- doesn't make sense, and was reported
  // twice. ownerViewMode already made the button OPEN the right popover;
  // the label text just never followed. Interest gets its own short noun
  // ("Intresserade") since the visitor-facing strings are either an
  // imperative ("Visa intresse") or, on wishes, "Uppfyll"/"Grant wish" --
  // neither makes sense read back to the owner. Saves (formerly "Gilla")
  // show the owner a plain noun, "Sparningar (n)": how many saved it, never
  // who (saves are private since 2026-11-15).
  const ownerLabel = ownerViewMode
    ? t("interactions.owner_view_interested", "Intresserade")
    : isOwner && type === "like"
      ? t("interactions.owner_view_saves", "Sparningar")
      : null;
  const labelText = ownerLabel ?? perspectiveLabel ?? (isActive ? labelActive : labelPassive);
  const dimClass = perspectiveDim ? "opacity-40" : "";
  // The owner's save counter is read-only, not "unavailable": no dimming.
  const ownerSaveCounter = isOwner && type === "like";
  const disabledClass = ownerSaveCounter
    ? "cursor-default"
    : isToggleDisabled
      ? "opacity-60 cursor-not-allowed"
      : "cursor-pointer";

  // Trello B2, round 4: shown for everyone, owner included (2026-09-08
  // follow-up) -- the visual counter display should be consistent
  // regardless of who's looking; only the LABEL text (Gillar/Intresserade
  // vs Gilla/Visa intresse) and the INTERACTION it triggers (popup vs
  // toggle) differ by ownership, both already handled above/below. No
  // extra logic needed here: the badge calls the same handleToggleClick
  // as the label, which already branches on ownerViewMode correctly no
  // matter which element was actually tapped.
  const showCountBadge = displayCount > 0;

  return (
    <div className="relative flex flex-col items-center flex-1 min-w-[60px]">
      <Popover open={showPopup} onOpenChange={setShowPopup}>
        {/* PopoverAnchor, not PopoverTrigger -- positions the popup without
            attaching its own click-to-toggle handler, which would race with
            handleToggleClick's own setShowPopup(true) below. Only owners and
            people who have shown interest ever flip showPopup true (see
            listViewMode / shouldAutoOpenSelection). */}
        <PopoverAnchor asChild>
          <div className="flex flex-col items-center">
            {/* Icon toggle */}
            <div
              role="button"
              aria-disabled={isToggleDisabled}
              aria-label={labelText}
              tabIndex={isToggleDisabled ? -1 : 0}
              onClick={handleToggleClick}
              onKeyDown={handleKeyDown}
              className={`flex items-center justify-center h-7 rounded group select-none ${disabledClass} ${dimClass}`}
            >
              <InteractionIcon
                type={visualActive ? iconActive : iconPassive}
                isActive={visualActive}
              />
            </div>

            {/* Label + count badge on the same row. Both call
                handleToggleClick -- identical behavior, so no need to keep
                them apart the way B2 originally had to. */}
            <div className="flex flex-row items-center justify-center mt-1 gap-1">
              <span
                role="button"
                aria-disabled={isToggleDisabled}
                tabIndex={isToggleDisabled ? -1 : 0}
                onClick={handleToggleClick}
                onKeyDown={handleKeyDown}
                style={{ color: visualActive ? effectiveActiveColor : PASSIVE_COLOR }}
                className={`text-xs font-medium select-none whitespace-nowrap ${disabledClass} ${dimClass}`}
              >
                {labelText}
              </span>
              {showCountBadge && (
                <span
                  role="button"
                  aria-disabled={isToggleDisabled}
                  aria-label={`${displayCount} ${labelText}`}
                  tabIndex={isToggleDisabled ? -1 : 0}
                  onClick={handleToggleClick}
                  onKeyDown={handleKeyDown}
                  style={{ color: visualActive ? effectiveActiveColor : PASSIVE_COLOR }}
                  className={`text-xs font-medium select-none whitespace-nowrap ${disabledClass} ${dimClass}`}
                >
                  ({displayCount})
                </span>
              )}
            </div>
          </div>
        </PopoverAnchor>

        <PopoverContent
          className={useInterestList ? "w-80 sm:w-96 p-2" : "w-64 p-2"}
          onClick={(e) => e.stopPropagation()}
          onPointerDownOutside={ignoreToastOutsideClicks}
          onInteractOutside={ignoreToastOutsideClicks}
        >
          {useInterestList ? (
            <InterestSelectionList
              key={showPopup ? "open" : "closed"}
              itemId={itemId}
              itemOwnerId={itemOwnerId}
              currentUserId={currentUserId}
              itemType={itemType}
              setShowPopup={setShowPopup}
            />
          ) : fetchPage ? (
            <PaginatedUserList
              type={type}
              fetchPage={fetchPage}
              setShowPopup={setShowPopup}
              itemId={itemId}
            />
          ) : (
            <UserPopoverContent
              type={type}
              users={popupUsers}
              loading={loading}
              setShowPopup={setShowPopup}
            />
          )}
        </PopoverContent>
      </Popover>

      {/* Kept mounted while open, like the pif dialog below: the optimistic
          flip to "interested" during submit turns useWishGrantFlow false, and
          unmounting an open Radix dialog leaves the page locked (body
          pointer-events) -- Trello #124/#125. */}
      {(useWishGrantFlow || grantOpen) && (
        <GrantWishDialog
          open={grantOpen}
          onOpenChange={(o) => !granting && setGrantOpen(o)}
          onConfirm={handleGrantConfirm}
          wishTitle={itemTitle}
          submitting={granting}
        />
      )}

      {(usePifInterestFlow || interestConfirmOpen) && (
        <ShowInterestDialog
          open={interestConfirmOpen}
          onOpenChange={(o) => !confirmingInterest && setInterestConfirmOpen(o)}
          onConfirm={handleInterestConfirm}
          itemId={itemId}
          itemTitle={itemTitle}
          submitting={confirmingInterest}
        />
      )}
    </div>
  );
}
