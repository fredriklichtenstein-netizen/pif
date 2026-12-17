import { Capacitor } from "@capacitor/core";

export type ShareLinkResult = "shared" | "cancelled" | "unavailable";

/**
 * Opens the system share sheet for a link.
 *
 * In the native apps this uses @capacitor/share, because Android's WebView has
 * no navigator.share (the app could only copy the link). On the web it uses
 * the Web Share API. "unavailable" means no share sheet could be shown, so the
 * caller should fall back to copying the link.
 */
export async function shareLink(opts: { title: string; text?: string; url: string }): Promise<ShareLinkResult> {
  const { title, text, url } = opts;

  if (Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Share")) {
    try {
      const { Share } = await import("@capacitor/share");
      await Share.share({ title, text, url, dialogTitle: title });
      return "shared";
    } catch (error) {
      const message = String((error as Error)?.message ?? error);
      if (/cancel/i.test(message)) return "cancelled";
      console.warn("[shareLink] native share failed", message);
      // Fall through to the Web Share API / copy fallback.
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share(text ? { title, text, url } : { title, url });
      return "shared";
    } catch (error) {
      if ((error as Error)?.name === "AbortError") return "cancelled";
      console.warn("[shareLink] web share failed", (error as Error)?.message);
    }
  }

  return "unavailable";
}
