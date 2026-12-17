import { Capacitor } from "@capacitor/core";

// App icon badge (Trello #162): the number on the app icon is the Inbox badge
// from the bottom nav (unread notifications + unread chat messages). Pushes
// set it while the app is closed (send-push, from build iOS 9 / Android 40);
// the app corrects it whenever the count changes, so reading clears it.
//
// Native apps: @capawesome/capacitor-badge. Installed web app: the Badging
// API, where the browser has it (a no-op in an ordinary browser tab).

let last: number | null = null;

export async function setAppBadge(count: number): Promise<void> {
  const n = Math.max(0, Math.floor(count));
  if (n === last) return;
  last = n;
  try {
    if (Capacitor.isNativePlatform()) {
      if (!Capacitor.isPluginAvailable("Badge")) return;
      const { Badge } = await import("@capawesome/capacitor-badge");
      if (n > 0) await Badge.set({ count: n });
      else await Badge.clear();
      return;
    }
    const nav = navigator as Navigator & {
      setAppBadge?: (n?: number) => Promise<void>;
      clearAppBadge?: () => Promise<void>;
    };
    if (n > 0) await nav.setAppBadge?.(n);
    else await nav.clearAppBadge?.();
  } catch (error) {
    // Permission not granted, unsupported launcher etc. The badge is a nicety.
    last = null;
    console.warn("[appBadge] could not set the badge", (error as Error)?.message ?? error);
  }
}
