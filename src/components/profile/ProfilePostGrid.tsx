import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { optimizeImageUrl } from "@/utils/image";
import { getCropPreviewStyle } from "@/utils/image/cropPreview";
import { feedPostPath } from "@/lib/feedLinks";
import { useFeedFiltersStore } from "@/stores/feedFiltersStore";
import type { ImageCrop } from "@/types/post";

/** How many posts the grid shows; "Visa alla i flödet" covers the rest. */
const GRID_LIMIT = 12;

interface GridPost {
  id: number;
  title: string;
  item_type: string | null;
  pif_status: string | null;
  images: string[] | null;
  image_crops: (ImageCrop | null)[] | null;
  is_inactive: boolean | null;
}

type GridTab = "posts" | "saved";

interface ProfilePostGridProps {
  userId: string;
  /**
   * Own profile only: adds a "Sparade" tab with the posts the viewer saved.
   * Saves are private (likes RLS: own rows), so never pass this for
   * someone else's profile.
   */
  showSaved?: boolean;
  /** Called before navigating, e.g. to close the profile sheet. */
  onNavigate?: () => void;
  /** Opens the feed filtered to this user's posts. */
  onShowAll?: () => void;
  /** Total post count, if already known (the sheet's stats). */
  totalCount?: number;
}

/**
 * A user's posts as square photos, newest active first (Trello: "Gallerivy av
 * piffar under användarprofilen"). Tapping one opens it in the feed. Public
 * columns only (`items` is read column by column; see publicColumns.ts).
 */
export function ProfilePostGrid({
  userId,
  onNavigate,
  onShowAll,
  totalCount,
  showSaved = false,
}: ProfilePostGridProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [tab, setTab] = useState<GridTab>("posts");
  const [posts, setPosts] = useState<GridPost[] | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const activeTab: GridTab = showSaved ? tab : "posts";

  useEffect(() => {
    setPosts(null);
    setCount(null);
    let cancelled = false;
    (async () => {
      if (activeTab === "saved") {
        // Newest save first; posts deleted since are dropped by the join.
        const { data, error, count: total } = await (supabase as any)
          .from("likes")
          .select("created_at, items(id, title, item_type, pif_status, images, image_crops, is_inactive)", { count: "exact" })
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(GRID_LIMIT);
        if (cancelled) return;
        if (error) {
          console.error("[ProfilePostGrid] saved load failed", error);
          setPosts([]);
          return;
        }
        setPosts(((data ?? []) as any[]).map((r) => r.items).filter(Boolean) as GridPost[]);
        setCount(total ?? null);
        return;
      }
      const { data, error, count: total } = await supabase
        .from("items")
        .select("id, title, item_type, pif_status, images, image_crops, is_inactive", { count: "exact" })
        .eq("user_id", userId)
        .order("is_inactive", { ascending: true })
        .order("created_at", { ascending: false })
        .limit(GRID_LIMIT);
      if (cancelled) return;
      if (error) {
        console.error("[ProfilePostGrid] load failed", error);
        setPosts([]);
        return;
      }
      setPosts((data ?? []) as unknown as GridPost[]);
      setCount(total ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, activeTab]);

  const open = (id: number) => {
    onNavigate?.();
    navigate(feedPostPath(id));
  };

  const total = activeTab === "saved" ? count ?? posts?.length ?? 0 : totalCount ?? count ?? posts?.length ?? 0;
  // Saved: the feed with "Inlägg: Sparade" chosen (the other scopes off).
  const showAllSaved = () => {
    const f = useFeedFiltersStore.getState();
    f.setOnlyOwnPosts(false);
    f.setOnlyInterested(false);
    f.setOnlyCommented(false);
    f.setOnlySaved(true);
    onNavigate?.();
    navigate("/feed");
  };
  const showAll = activeTab === "saved" ? showAllSaved : onShowAll;

  const tabButton = (value: GridTab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={activeTab === value}
      onClick={() => setTab(value)}
      className={`flex-1 rounded-md px-3 py-1.5 text-sm font-semibold transition-colors ${
        activeTab === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
      }`}
    >
      {label}
    </button>
  );

  return (
    <section className="w-full">
      {showSaved ? (
        <div role="tablist" className="mb-2 flex gap-1 rounded-lg bg-muted p-1">
          {tabButton("posts", t("profile.posts_heading", "Inlägg"))}
          {tabButton("saved", t("profile.saved_heading", "Sparade"))}
        </div>
      ) : (
        <h4 className="mb-2 text-sm font-semibold">{t("profile.posts_heading", "Inlägg")}</h4>
      )}

      {posts === null ? (
        <div className="grid grid-cols-3 gap-1">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="aspect-square rounded-md bg-muted animate-pulse" />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {activeTab === "saved"
            ? t("profile.saved_empty", "Du har inte sparat några inlägg än. Tryck på Spara på ett inlägg för att hitta det här.")
            : t("profile.posts_empty", "Inga inlägg ännu.")}
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-1">
          {posts.map((post) => {
            const image = post.images?.[0];
            const crop = Array.isArray(post.image_crops) ? post.image_crops[0] ?? null : null;
            const isWish = post.item_type === "request";
            const done = post.pif_status === "completed";
            const archived = !!post.is_inactive && !done;
            const badge = done
              ? isWish
                ? t("feed.completed_wish", "Uppfylld")
                : t("feed.completed_pif", "Piffad")
              : archived
                ? t("feed.archived_badge", "Arkiverad")
                : isWish
                  ? t("profile.posts_wish", "Önskan")
                  : null;
            return (
              <button
                key={post.id}
                type="button"
                onClick={() => open(post.id)}
                className="relative aspect-square overflow-hidden rounded-md bg-muted text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={post.title}
              >
                {image ? (
                  <img
                    src={optimizeImageUrl(image, 240)}
                    alt=""
                    loading="lazy"
                    style={getCropPreviewStyle(crop)}
                    className={post.is_inactive ? "opacity-50 grayscale" : undefined}
                  />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center p-2 text-center text-xs font-medium leading-tight line-clamp-4">
                    {post.title}
                  </span>
                )}
                {badge && (
                  <span className="absolute left-1 top-1 rounded-full bg-background/90 px-1.5 py-0.5 text-[10px] font-medium leading-none">
                    {badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {showAll && posts && total > posts.length && (
        <button
          type="button"
          onClick={showAll}
          className="mt-2 w-full text-center text-sm font-medium text-primary underline-offset-2 hover:underline"
        >
          {t("profile.posts_show_all", "Visa alla i flödet ({{count}})", { count: total })}
        </button>
      )}
    </section>
  );
}
