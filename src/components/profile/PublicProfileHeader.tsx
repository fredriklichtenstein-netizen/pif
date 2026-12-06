import { lazy, Suspense, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { format } from "date-fns";
import { sv, enUS } from "date-fns/locale";
import { MapPin } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AvatarImage } from "@/components/ui/optimized-image";
import { ProfileRatingDisplay } from "@/components/rating/ProfileRatingDisplay";
import { supabase } from "@/integrations/supabase/client";
import { getProfilePublicColumns } from "@/services/profile/publicColumns";
import { fetchUserPublicStats, type UserPublicStats } from "@/services/profile/publicStats";
import { parseCoordinates } from "@/utils/post/parseCoordinates";

// Mapbox only loads if someone opens the map.
const ProfileLocationMap = lazy(() =>
  import("@/components/profile/map/ProfileLocationMap").then((m) => ({ default: m.ProfileLocationMap })),
);

export interface PublicProfile {
  name: string;
  avatar?: string;
  city?: string;
  bio?: string;
  memberSince?: Date;
  coordinates?: { lng: number; lat: number };
}

/**
 * What anyone signed in may see of a profile: public columns + bio and the
 * server-computed stats. Area + offset point only -- never an address
 * (CLAUDE.md's address rule): `city` and `coordinates_public`.
 */
export function usePublicProfile(userId: string | null) {
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [stats, setStats] = useState<UserPublicStats | null>(null);

  useEffect(() => {
    setProfile(null);
    setStats(null);
    if (!userId) return;
    let cancelled = false;

    (async () => {
      try {
        const { data, error } = await supabase
          .from("profiles")
          .select(`${getProfilePublicColumns(true)}, bio`)
          .eq("id", userId)
          .single();
        const row = data as any;
        if (error || !row || cancelled) return;
        const created = row.created_at ? new Date(row.created_at) : undefined;
        setProfile({
          name: [row.first_name, row.last_name].filter(Boolean).join(" "),
          avatar: row.avatar_url ?? undefined,
          city: row.city?.trim() || undefined,
          bio: row.bio?.trim() || undefined,
          memberSince: created && !isNaN(created.getTime()) ? created : undefined,
          coordinates: parseCoordinates(row.coordinates_public) ?? undefined,
        });
      } catch (e) {
        console.error("[usePublicProfile] profile load failed", e);
      }
    })();

    fetchUserPublicStats(userId)
      .then((s) => { if (!cancelled) setStats(s); })
      .catch((e) => console.error("[usePublicProfile] stats load failed", e));

    return () => {
      cancelled = true;
    };
  }, [userId]);

  return { profile, stats };
}

interface PublicProfileHeaderProps {
  userId: string;
  name: string;
  avatar?: string | null;
  profile: PublicProfile | null;
  stats: UserPublicStats | null;
}

/**
 * The top of a profile as others see it: photo, name, area · member since
 * (the area opens an approximate map), rating, bio and three numbers. Used by
 * the profile popup and, so they always match, by your own profile page.
 */
export function PublicProfileHeader({ userId, name, avatar, profile, stats }: PublicProfileHeaderProps) {
  const { t, i18n } = useTranslation();
  const [mapOpen, setMapOpen] = useState(false);
  const locale = i18n.language?.startsWith("en") ? enUS : sv;

  useEffect(() => setMapOpen(false), [userId]);

  const statBox = (value: number | undefined, label: string) => (
    <div className="flex-1 rounded-lg bg-muted/60 px-2 py-3 text-center">
      <div className="text-xl font-semibold">{value ?? "–"}</div>
      <div className="text-xs text-muted-foreground leading-tight">{label}</div>
    </div>
  );

  return (
    <>
      <div className="flex w-full flex-col items-center gap-2">
        <div className="h-20 w-20 rounded-full overflow-hidden">
          <AvatarImage src={avatar ?? undefined} alt={name} size={80} className="w-full h-full object-cover" />
        </div>
        <h3 className="text-lg font-semibold text-center">{name}</h3>

        <div className="flex flex-wrap items-center justify-center gap-x-1 text-sm text-muted-foreground">
          {profile?.city && (
            profile.coordinates ? (
              <button
                type="button"
                onClick={() => setMapOpen(true)}
                className="inline-flex items-center gap-1 underline-offset-2 hover:underline hover:text-foreground"
              >
                <MapPin className="h-3.5 w-3.5" />
                {profile.city}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {profile.city}
              </span>
            )
          )}
          {profile?.city && profile?.memberSince && <span aria-hidden="true">·</span>}
          {profile?.memberSince && (
            <span>
              {t("profile.member_since", "Medlem sedan {{date}}", {
                date: format(profile.memberSince, "LLLL yyyy", { locale }),
              })}
            </span>
          )}
        </div>

        <ProfileRatingDisplay
          userId={userId}
          summary={stats ? { avg: stats.ratingAvg ?? 0, count: stats.ratingCount } : null}
        />

        {profile?.bio && (
          <p className="mt-1 w-full text-sm text-center whitespace-pre-wrap">{profile.bio}</p>
        )}

        <div className="mt-2 flex w-full gap-2">
          {statBox(stats?.pifsGiven, t("profile.stat_pifs_given", "piffar givna"))}
          {statBox(stats?.wishesFulfilled, t("profile.stat_wishes_fulfilled", "önskningar uppfyllda"))}
          {statBox(stats?.activePosts, t("profile.stat_active_posts", "aktiva inlägg"))}
        </div>
      </div>

      <Dialog open={mapOpen} onOpenChange={setMapOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{profile?.city ?? t("common.location", "Plats")}</DialogTitle>
          </DialogHeader>
          {profile?.coordinates && (
            <Suspense fallback={<div className="h-64 rounded-md bg-muted animate-pulse" />}>
              <ProfileLocationMap coordinates={profile.coordinates} />
            </Suspense>
          )}
          <p className="text-xs text-muted-foreground text-center">
            {t("profile.approximate_location_note", "Ungefärlig plats – exakt adress visas aldrig.")}
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
