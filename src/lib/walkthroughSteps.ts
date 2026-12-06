/**
 * The walkthrough's steps, in order. A step with an `anchor` lights up the
 * element marked `data-tour="<anchor>"` (the bottom nav's items, which are on
 * screen on every main page); without one, or when the anchor isn't on screen
 * (e.g. an open chat covering the nav in landscape), it's a centred card.
 * Texts: `walkthrough.<id>_title` / `walkthrough.<id>_body`.
 */
export interface WalkthroughStep {
  id: string;
  anchor?: string;
  emoji?: string;
}

export const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  { id: "welcome", emoji: "👋" },
  { id: "concepts", emoji: "🎁 ✨" },
  { id: "feed", anchor: "nav-feed" },
  { id: "map", anchor: "nav-map" },
  { id: "post", anchor: "nav-post" },
  { id: "messages", anchor: "nav-messages" },
  { id: "profile", anchor: "nav-profile" },
  { id: "feedback", anchor: "nav-feedback" },
  { id: "done", emoji: "🎉" },
];

/** Where the walkthrough never starts by itself. */
export const WALKTHROUGH_EXEMPT_PATHS = ["/create-profile", "/auth", "/villkor", "/privacy", "/email-confirmation", "/reset-password"];

/** Places the bubble above the lit element, inside the screen. */
export function bubblePosition(
  anchor: { left: number; top: number; width: number },
  viewport: { width: number; height: number },
  bubbleWidth: number,
  margin = 12,
): { left: number; bottom: number; arrowX: number } {
  const center = anchor.left + anchor.width / 2;
  const maxLeft = Math.max(margin, viewport.width - bubbleWidth - margin);
  const left = Math.min(Math.max(center - bubbleWidth / 2, margin), maxLeft);
  const arrowX = Math.min(Math.max(center - left, 18), bubbleWidth - 18);
  return { left, bottom: viewport.height - anchor.top + 14, arrowX };
}
