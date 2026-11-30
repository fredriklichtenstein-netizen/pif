import { useCallback, useEffect, useState } from "react";
import { fetchMyProfile } from "@/services/profile/myProfile";
import { supabase } from "@/integrations/supabase/client";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { DEMO_MODE } from "@/config/demoMode";

export interface Announcement {
  id: number;
  title_sv: string;
  title_en: string;
  body_sv: string;
  body_en: string;
  published_at: string;
  action_url: string | null;
  action_label_sv: string | null;
  action_label_en: string | null;
}

// The popup is a carousel of at most this many features (one per slide): the
// newest unseen ones, shown oldest first. Applies to everyone -- a NULL
// watermark (never seen any; brand-new signups) and someone who has missed
// several batches alike. Older unseen ones are skipped, not queued.
const ANNOUNCEMENT_CAP = 3;

/**
 * Fetches the announcements the user hasn't seen yet: the `ANNOUNCEMENT_CAP`
 * newest, oldest first. A brand-new user (no watermark yet) gets the newest
 * published ones as a welcome catch-up. `dismiss`
 * bumps the watermark (profiles.last_seen_announcement_at) so the same
 * batch never shows again — only newly published announcements will
 * trigger the popup next time.
 */
export function useAnnouncements() {
  const { user } = useGlobalAuth();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);

  useEffect(() => {
    if (DEMO_MODE || !user?.id) return;
    let cancelled = false;

    (async () => {
      try {
        // Own profile via RPC — last_seen_announcement_at is not table-readable.
        const { data: profile, error: profileError } = await fetchMyProfile();
        if (profileError || !profile) return;

        const watermark = (profile as any).last_seen_announcement_at;

        if (!watermark) {
          const { data, error } = await supabase
            .from("feature_announcements")
            .select("id, title_sv, title_en, body_sv, body_en, published_at, action_url, action_label_sv, action_label_en")
            .order("published_at", { ascending: false })
            .order("id", { ascending: false })
            .limit(ANNOUNCEMENT_CAP);

          if (!cancelled && !error && data) {
            setAnnouncements((data as Announcement[]).slice().reverse());
          }
          return;
        }

        const { data, error } = await supabase
          .from("feature_announcements")
          .select("id, title_sv, title_en, body_sv, body_en, published_at, action_url, action_label_sv, action_label_en")
          .gt("published_at", watermark)
          // Newest first to take the cap, then reversed: announcements
          // published together share published_at and keep their id order.
          .order("published_at", { ascending: false })
          .order("id", { ascending: false })
          .limit(ANNOUNCEMENT_CAP);

        if (!cancelled && !error && data) {
          setAnnouncements((data as Announcement[]).slice().reverse());
        }
      } catch {
        /* silent — a missed announcement is not worth surfacing an error for */
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const dismiss = useCallback(() => {
    if (!user?.id) return;
    setAnnouncements([]);
    // .update().eq() builds a lazy query — without .then() (or an await)
    // the request is never actually sent, so this must stay chained.
    void supabase
      .from("profiles")
      .update({ last_seen_announcement_at: new Date().toISOString() } as any)
      .eq("id", user.id)
      .then(({ error }) => {
        if (error) {
          console.error("[useAnnouncements] failed to persist dismiss watermark:", error);
        }
      });
  }, [user?.id]);

  return { announcements, dismiss };
}
