import type { TFunction } from "i18next";
import type { Notification } from "@/hooks/useNotifications";
import { toFeedLink } from "@/lib/feedLinks";

export interface NotificationDisplay {
  title: string;
  content: string | null;
  /** Where tapping the notification goes (already rewritten to a feed link). */
  ctaUrl: string | null;
}

/**
 * The words and the target of one notification, as plain text. Used by the
 * inbox (thread list previews and the event lines inside a post's thread).
 */
export function describeNotification(
  notif: Notification,
  t: TFunction,
  itemType?: "offer" | "request" | null,
): NotificationDisplay {
  const isInterestReceived = notif.type === "interest_received" || notif.type === "interest";
  const isReceiverSelected =
    notif.type === "receiver_selected" || notif.type === "selection" || notif.type === "helper_selected";
  const isSelectionMade = notif.type === "selection_made";

  // Guard against the transform layer falling back to the raw type when
  // payload.title is missing.
  const safeTitle = notif.title && notif.title !== notif.type ? notif.title : null;

  let title: string = safeTitle ?? t("interactions.notification_generic", "Ny avisering");
  let content: string | null = notif.content ?? null;
  let ctaUrl: string | null = notif.action_url ?? null;

  if (isInterestReceived) {
    const name = notif.actor_name || t("someone");
    const wish = itemType === "request";
    title = `${name} ${t(wish ? "notifications.wants_to_help_your_wish" : "notifications.is_interested_in_your_pif")}${notif.item_title ? ` "${notif.item_title}"` : ""}`;
    content = t(wish ? "notifications.review_help_to_select" : "notifications.review_interest_to_select");
    // Land on the post with the receiver-selection popup open.
    ctaUrl = notif.item_id ? `/item/${notif.item_id}?selectReceiver=true` : ctaUrl;
  } else if (isReceiverSelected) {
    if (notif.type === "helper_selected") {
      title =
        safeTitle ??
        (notif.item_title
          ? `Önskaren vill gärna att du uppfyller önskan "${notif.item_title}".`
          : t("interactions.notification_generic", "Ny avisering"));
    } else {
      title = safeTitle ?? t("interactions.receiver_selected_notif_title");
      content =
        notif.content ??
        (notif.item_title
          ? t("notifications.selected_for_item", { title: notif.item_title })
          : t("interactions.receiver_selected_notif_body"));
    }
    // Inside the inbox these are already in the right thread.
    ctaUrl = null;
  } else if (isSelectionMade) {
    const receiver = notif.actor_name || t("someone");
    title =
      safeTitle ??
      (notif.item_title
        ? `Du har valt ${receiver} som mottagare för "${notif.item_title}".`
        : `Du har valt ${receiver} som mottagare.`);
    content = null;
    ctaUrl = null;
  }

  // Links into the inbox itself are pointless from inside it.
  if (ctaUrl && ctaUrl.startsWith("/messages")) ctaUrl = null;
  if (ctaUrl) ctaUrl = toFeedLink(ctaUrl);

  return { title, content, ctaUrl };
}
