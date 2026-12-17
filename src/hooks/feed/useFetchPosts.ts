
import { useState, useCallback, useRef, useEffect } from "react";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { extractUserFromProfile } from "@/hooks/item/utils/userUtils";
import { DEMO_MODE } from "@/config/demoMode";
import { MOCK_POSTS } from "@/data/mockPosts";
import { useTranslation } from "react-i18next";
import { extractCoordinates } from "@/utils/coordinates/coordinateExtractor";
import { fetchPublicPlaces } from "@/services/items/places";
import { getItemPublicSelect } from "@/services/items/publicColumns";
import { useInitialCountsStore } from "@/stores/initialCountsStore";
import { useAuthStore } from "@/hooks/auth/authStore";
import {
  isAuthInvalidError,
  maybeRecoverFromAuthError,
} from "@/hooks/auth/sessionRecovery";
import { setCache, readCache, FEED_CACHE_KEYS } from "@/services/posts/cache";

const FULL_LIST_TTL = 60 * 1000; // 60s
const FULL_LIST_STALE_TTL = 5 * 60 * 1000; // serve stale up to 5min

// Normalize item_type to match map marker expectations
const normalizeItemType = (itemType: string): 'offer' | 'request' => {
  if (itemType === 'request' || itemType === 'wish') {
    return 'request';
  }
  return 'offer';
};

// Treat both `archived` and `completed` as "off the active feed". Completed
// items live in the Archived/Completed tab; they should never appear in the
// main neighborhood feed once the handoff is confirmed.
const isArchivedOrCompletedStatus = (s: any) => s === 'archived' || s === 'completed';
const isArchivedRow = (post: any) =>
  isArchivedOrCompletedStatus(post?.status) ||
  isArchivedOrCompletedStatus(post?.pif_status) ||
  !!post?.archived_at;

const applyArchiveBoundary = (posts: any[], includeArchived: boolean) =>
  includeArchived ? posts.filter(isArchivedRow) : posts.filter((post) => !isArchivedRow(post));

// Transform mock posts to the expected format
const transformMockPosts = () => {
  return MOCK_POSTS.map(post => ({
    id: post.id,
    title: post.title,
    description: post.description,
    images: post.images,
    location: post.location,
    coordinates: post.coordinates,
    category: post.category,
    condition: post.condition,
    item_type: normalizeItemType(post.item_type),
    user_id: post.postedBy.id,
    user_name: post.postedBy.name,
    user_avatar: post.postedBy.avatar,
    created_at: post.created_at,
    __isMock: true
  }));
};

export function useFetchPosts(options = { includeArchived: false }) {
  const cacheKey = FEED_CACHE_KEYS.fullList(options.includeArchived);
  // Seed from the persistent cache so switching feed↔map or refreshing
  // shows content immediately without waiting on the network.
  const seeded = !DEMO_MODE ? readCache<any[]>(cacheKey) : null;
  const seededPosts = seeded?.data ? applyArchiveBoundary(seeded.data, options.includeArchived) : [];
  const [posts, setPosts] = useState<any[]>(seededPosts);
  const [isLoading, setIsLoading] = useState(!seeded);
  const [error, setError] = useState<Error | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const fetchSeqRef = useRef(0);
  const countsFetchKeyRef = useRef<string | null>(null);
  const authInitialized = useAuthStore((s) => s.initialized);
  const authUser = useAuthStore((s) => s.user);
  const { toast } = useToast();
  const { t } = useTranslation();

  useEffect(() => {
    if (DEMO_MODE) {
      const mockData = transformMockPosts();
      setPosts(mockData);
      setIsLoading(false);
    }
  }, []);

  const fetchPosts = useCallback(async () => {
    if (DEMO_MODE) {
      const mockData = transformMockPosts();
      setPosts(mockData);
      setIsLoading(false);
      return;
    }

    if (isFetching) {
      return;
    }

    // Persistent cache short-circuit. If we have a fresh cached payload,
    // just hand it back without touching the network. If it's stale we
    // serve it immediately and refresh in the background.
    const cached = readCache<any[]>(cacheKey);
    if (cached && !cached.isStale) {
      setPosts(applyArchiveBoundary(cached.data, options.includeArchived));
      setIsLoading(false);
      return;
    }

    const fetchSeq = ++fetchSeqRef.current;

    setIsFetching(true);
    // If we have stale data, keep showing it instead of flipping to a loader.
    if (cached?.data?.length) {
      setPosts(applyArchiveBoundary(cached.data, options.includeArchived));
      setIsLoading(false);
    } else {
      setIsLoading(true);
    }
    setError(null);


    try {
      // Explicit column list, never select('*') — see getItemPublicSelect.
      // The feed is public, so it must not request columns the owner alone
      // may read, and last_name only when this viewer is authenticated.
      let query = supabase
        .from('items')
        .select(getItemPublicSelect(!!authUser));
      
      if (options.includeArchived) {
        query = query
          .in('pif_status', ['archived', 'completed'])
          .order('archived_at', { ascending: false, nullsFirst: false });
      } else {
        query = query
          .or('pif_status.is.null,and(pif_status.neq.archived,pif_status.neq.completed)')
          .is('archived_at', null)
          .order('created_at', { ascending: false });
      }

      // Extra places (Trello #148) load alongside: the map shows a pin at each.
      const [{ data: rawData, error }, placesById] = await Promise.all([query, fetchPublicPlaces()]);
      // types.ts is a stub (Database = any); rows arrive untyped.
      const data = rawData as any[] | null;

      if (fetchSeq !== fetchSeqRef.current) {
        return;
      }

      if (error) throw error;

      const transformedData = applyArchiveBoundary(data?.map(item => {
        const user = extractUserFromProfile(item.profiles, item.user_id);
        return {
          // String(): items.id is numeric in Postgres: PostgREST returns it
          // as a JS number at runtime despite Post.id being typed string.
          // Left un-stringified, posts.find(post => post.id === targetItemId)
          // (targetItemId always a string, from a URL search param) never
          // matches -- reported live as a feed card's distance-link
          // navigation to /map?item=<id> never actually flying to the
          // item, silently leaving the map at its last-saved position.
          id: String(item.id),
          title: item.title,
          description: item.description,
          images: item.images,
          location: (item as any).location_public,
          coordinates: extractCoordinates((item as any).coordinates_public),
          places: placesById.get(String(item.id)) || [],
          visibilityRadiusKm: typeof (item as any).visibility_radius_km === 'number'
            ? (item as any).visibility_radius_km
            : null,
          category: item.category,
          condition: item.condition,
          measurements: item.measurements,
          item_type: normalizeItemType(item.item_type),
          user_id: item.user_id,
          status: item.pif_status, 
          archived_at: item.archived_at,
          archived_reason: item.archived_reason,
          can_meet_elsewhere: !!item.can_meet_elsewhere,
          user_name: user.name,
          user_avatar: user.avatar || '',
          // The map opens these rows in the full feed card (MapPostCard ->
          // FeedItemCard), which reads the feed's shape: without postedBy the
          // poster showed as "Anonymous" (Trello #118), without createdAt no
          // age, without imageCrops the photo uncropped. Same derivation as
          // services/posts/transform.ts.
          postedBy: {
            ...user,
            avatar: user.avatar || 'https://api.dicebear.com/7.x/initials/svg?seed=Unknown',
          },
          created_at: (item as any).created_at,
          createdAt: (item as any).created_at || '',
          imageCrops: Array.isArray((item as any).image_crops) ? (item as any).image_crops : undefined,
        };
      }) || [], options.includeArchived);

      setPosts(transformedData);
      setCache(cacheKey, transformedData, FULL_LIST_TTL);
      void FULL_LIST_STALE_TTL;
    } catch (err: any) {
      if (fetchSeq === fetchSeqRef.current) {
        console.error('Error fetching posts:', err);

        // Stale JWT? Clear it silently — the auth-recovery flow will
        // either redirect (private routes) or wipe the bad token so the
        // next fetch goes through as anon. Skip the destructive toast.
        if (isAuthInvalidError(err)) {
          maybeRecoverFromAuthError(err, "useFetchPosts");
          setError(err);
          setIsLoading(false);
          setIsFetching(false);
          return;
        }

        setError(err);
        setIsLoading(false);
        setIsFetching(false);

        if (err.code !== 'ABORT_ERR') {
          toast({
            variant: "destructive",
            title: t('interactions.failed_load_posts'),
            description: t('interactions.failed_load_posts_description'),
          });
        }
      }
    } finally {
      setIsLoading(false);
      setIsFetching(false);
    }
  }, [toast, t, options.includeArchived, cacheKey, authUser]);

  useEffect(() => {
    if (DEMO_MODE) return;
    if (!authInitialized) return;

    const itemIds = posts
      .map((p: any) => Number(p.id))
      .filter((n: number) => Number.isFinite(n));
    if (itemIds.length === 0) return;

    const countsFetchKey = `${cacheKey}:${itemIds.join(",")}`;
    if (countsFetchKeyRef.current === countsFetchKey) return;
    countsFetchKeyRef.current = countsFetchKey;

    let cancelled = false;

    const fetchInteractionCounts = async () => {
      try {
        const { data: countsData, error: countsError } = await (supabase.rpc as any)(
          'get_bulk_interaction_counts',
          { p_item_ids: itemIds }
        );

        if (cancelled || countsError || !Array.isArray(countsData)) return;

        useInitialCountsStore.getState().setBulkCounts(
          countsData.map((row: any) => ({
            itemId: row.item_id,
            likesCount: Number(row.likes_count) || 0,
            commentsCount: Number(row.comments_count) || 0,
            interestsCount: Number(row.interests_count) || 0,
            bookmarksCount: Number(row.bookmarks_count) || 0,
          }))
        );
      } catch (e) {
        // Silent fallback — individual hooks will still load counts lazily.
      }
    };

    const timer = window.setTimeout(fetchInteractionCounts, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [posts, authInitialized, cacheKey]);

  const cleanup = useCallback(() => {
    fetchSeqRef.current += 1;
  }, []);

  // Auto-abort any in-flight fetch on unmount so nothing lingers across
  // login/reload cycles.
  useEffect(() => {
    return () => {
      fetchSeqRef.current += 1;
      countsFetchKeyRef.current = null;
    };
  }, []);

  return {
    posts,
    isLoading,
    error,
    fetchPosts,
    setPosts,
    cleanup
  };
}
