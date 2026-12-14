
import { useMemo, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FeedProfileHeader } from './FeedProfileHeader';
import { useOptimizedFeed } from '@/hooks/feed/useOptimizedFeed';
import { FeedItemList } from './FeedItemList';
import { FeedErrorState } from './FeedErrorState';
import { FeedEmptyState } from './FeedEmptyState';
import { DemoModeBanner } from './DemoModeBanner';
import { PostFiltersSheet, type FilterSection } from '@/components/filters/PostFiltersSheet';
import { QuickFilterRow } from '@/components/filters/QuickFilterRow';
import { FEED_MY_LISTS, MyListChips, type MyListChoice } from '@/components/filters/MyListChips';
import { useMyPostsWithInterestIds } from '@/hooks/useMyPostsWithInterestIds';
import { FeedActiveFilterChips, type ActiveFilterChip } from './FeedActiveFilterChips';
import { FeedSearchField } from './FeedSearchField';
import { FeedUserResults } from './FeedUserResults';
import { useFeedSearch } from '@/hooks/feed/useFeedSearch';


import { usePerformanceMonitor } from '@/hooks/feed/usePerformanceMonitor';
import { useAnnouncement } from '@/hooks/accessibility/useAnnouncement';
import { EnhancedLoading } from '@/components/ui/enhanced-loading';
import { RefreshOverlay } from '@/components/common/RefreshOverlay';
import { FeedSkeleton } from './FeedSkeleton';
import { InfiniteScrollSentinel } from './InfiniteScrollSentinel';
import { DEMO_MODE } from '@/config/demoMode';
import { useTranslation } from 'react-i18next';
import { useDistanceFiltering } from '@/hooks/useDistanceFiltering';
import { useLocationStorage } from '@/components/map/location/useLocationStorage';
import { useLocationProvider } from '@/components/map/location/useLocationProvider';
import { useToast } from '@/hooks/use-toast';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { useFeedFiltersStore } from '@/stores/feedFiltersStore';
import { applyPostFilters } from '@/utils/postFilters';
import { sortPosts, type FeedSortMode } from '@/utils/postSort';
import { useMyInterestedIds } from '@/hooks/useMyInterestedIds';
import { useMyLikedIds } from '@/hooks/useMyLikedIds';
import { useMyCommentedIds } from '@/hooks/useMyCommentedIds';
import { useFeedTypeCounts } from '@/hooks/feed/useFeedTypeCounts';
import { useMyInterestStore } from '@/stores/myInterestStore';
import { useMyLikedStore } from '@/stores/myLikedStore';
import { useMyCommentedStore } from '@/stores/myCommentedStore';
import { useGlobalAuth } from '@/hooks/useGlobalAuth';

import { useSharedRefresh } from '@/hooks/useSharedRefresh';
import { DraftsList } from '@/components/drafts/DraftsList';
import { DeepLinkedPost } from './DeepLinkedPost';
import { supabase } from '@/integrations/supabase/client';
import { keepItemOpen } from '@/lib/keepItemOpen';
import type { Post } from '@/types/post';

const FEED_SORT_STORAGE_KEY = 'feed_sort_mode';
const FEED_HIDE_INACTIVE_STORAGE_KEY = 'feed_hide_inactive';
/** How many extra pages a /feed?post=<id> link may load looking for its post. */
const MAX_DEEP_LINK_PAGES = 10;

export function OptimizedFeedContainer() {
  const { user } = useGlobalAuth();
  const isLoggedIn = !!user;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const filteredUserId = isLoggedIn ? searchParams.get('user') : null;
  const isOwnFilter = !!filteredUserId && filteredUserId === user?.id;
  const viewingOtherUser = !!filteredUserId && !isOwnFilter;

  // Unauthenticated visitors cannot view per-user filtered feeds.
  useEffect(() => {
    if (!isLoggedIn && searchParams.get('user')) {
      const next = new URLSearchParams(searchParams);
      next.delete('user');
      setSearchParams(next, { replace: true });
      navigate('/auth', { state: { from: '/feed' } });
    }
  }, [isLoggedIn, searchParams, setSearchParams, navigate]);

  // "Dölj ej aktiva": the feed shows active and non-active (archived/
  // completed) posts side by side unless the user hides the non-active
  // ones -- this replaced the old "Visa endast arkiverade" view. Non-active
  // posts are only shown to logged-in users. Session-persisted like sort.
  const [hideInactive, setHideInactiveState] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem(FEED_HIDE_INACTIVE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const setHideInactive = useCallback((value: boolean) => {
    setHideInactiveState(value);
    try {
      sessionStorage.setItem(FEED_HIDE_INACTIVE_STORAGE_KEY, value ? '1' : '0');
    } catch { /* best-effort */ }
  }, []);
  const includeInactive = isLoggedIn && !hideInactive;

  // Drafts view (?view=drafts) -- in the URL so emails, notifications and
  // the old /drafts route can link straight to it.
  const showDrafts = isLoggedIn && !viewingOtherUser && searchParams.get('view') === 'drafts';
  const setShowDrafts = useCallback((value: boolean) => {
    const next = new URLSearchParams(searchParams);
    if (value) {
      next.set('view', 'drafts');
      next.delete('post');
    } else {
      next.delete('view');
    }
    setSearchParams(next, { replace: false });
  }, [searchParams, setSearchParams]);

  // /feed?post=<id> (notification/email/share links, after publishing):
  // look up the post's status first -- a non-active post needs the
  // include-inactive scope, so "Dölj ej aktiva" is switched off for it.
  // A post that can't be shown in place is pinned above the feed instead
  // (DeepLinkedPost), which also says so when it no longer exists.
  const targetPostId = DEMO_MODE ? null : searchParams.get('post');
  const [deepLinkTarget, setDeepLinkTarget] = useState<{ id: string; inactive: boolean } | null>(null);
  const [pinnedPostId, setPinnedPostId] = useState<string | null>(null);
  const pinPost = useCallback((id: string) => setPinnedPostId(id), []);
  const dismissPinnedPost = useCallback(() => {
    setPinnedPostId(null);
    const next = new URLSearchParams(searchParams);
    ['post', 'comment', 'selectReceiver', 'keepOpen'].forEach((k) => next.delete(k));
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    setPinnedPostId(null);
    if (!targetPostId) {
      setDeepLinkTarget(null);
      return;
    }
    if (!/^\d+$/.test(targetPostId)) {
      pinPost(targetPostId);
      return;
    }
    let cancelled = false;
    supabase
      .from('items')
      .select('pif_status, archived_at')
      .eq('id', Number(targetPostId))
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error || !data) {
          pinPost(targetPostId);
          return;
        }
        const status = String(data.pif_status ?? '');
        const inactive = status === 'archived' || status === 'completed' || !!data.archived_at;
        if (inactive && !isLoggedIn) {
          // Non-active posts aren't in a logged-out visitor's feed.
          pinPost(targetPostId);
          return;
        }
        if (inactive) setHideInactive(false);
        setDeepLinkTarget({ id: targetPostId, inactive });
      });
    return () => {
      cancelled = true;
    };
  }, [targetPostId, isLoggedIn, pinPost, setHideInactive]);

  // /feed?post=<id>&keepOpen=1 -- the "Behåll aktiv i 30 dagar till" link in a
  // stale-post reminder email (Trello #147): restart the post's 30-day clock
  // once signed in (owner only; keep_item_open refuses anyone else), say so,
  // and drop the flag so a reload doesn't repeat it.
  const { t } = useTranslation();
  const { toast } = useToast();
  const keepOpenRequested = searchParams.get('keepOpen') === '1';
  const keepOpenHandled = useRef<string | null>(null);
  useEffect(() => {
    if (!keepOpenRequested || !isLoggedIn || !targetPostId || !/^\d+$/.test(targetPostId)) return;
    if (keepOpenHandled.current === targetPostId) return;
    keepOpenHandled.current = targetPostId;
    const next = new URLSearchParams(searchParams);
    next.delete('keepOpen');
    setSearchParams(next, { replace: true });
    keepItemOpen(targetPostId).then((result) => {
      if (result === 'kept') toast({ title: t('ui.kept_open') });
      else if (result === 'inactive') toast({ title: t('ui.keep_open_inactive') });
      else toast({ title: t('ui.keep_open_failed'), variant: 'destructive' });
    });
  }, [keepOpenRequested, isLoggedIn, targetPostId, searchParams, setSearchParams, toast, t]);

  const bodyTargetPostId =
    deepLinkTarget && deepLinkTarget.id === targetPostId && (!deepLinkTarget.inactive || includeInactive)
      ? targetPostId
      : null;

  const clearUserFilter = useCallback(() => {
    const next = new URLSearchParams(searchParams);
    next.delete('user');
    setSearchParams(next, { replace: false });
  }, [searchParams, setSearchParams]);

  const pinned = pinnedPostId && pinnedPostId === targetPostId ? (
    <DeepLinkedPost postId={pinnedPostId} isLoggedIn={isLoggedIn} onDismiss={dismissPinnedPost} />
  ) : null;

  // Not keyed on the scope: remounting the body on "Dölj ej aktiva" also
  // remounted the open Filtrera sheet. useOptimizedFeed handles the switch
  // itself (scope in the query key, old scope's cache purged, page reset).
  return (
    <>
    {pinned && <div className="mb-4">{pinned}</div>}
    <OptimizedFeedBody
      isLoggedIn={isLoggedIn}
      viewingOtherUser={viewingOtherUser}
      filteredUserId={filteredUserId}
      includeInactive={includeInactive}
      hideInactive={hideInactive}
      onHideInactiveChange={setHideInactive}
      onClearUserFilter={clearUserFilter}
      showDrafts={showDrafts}
      onShowDraftsChange={setShowDrafts}
      targetPostId={pinned ? null : bodyTargetPostId}
      onTargetPostMissing={pinPost}
    />
    </>
  );
}

interface OptimizedFeedBodyProps {
  isLoggedIn: boolean;
  viewingOtherUser: boolean;
  filteredUserId: string | null;
  /** Non-active posts are fetched and shown alongside active ones. */
  includeInactive: boolean;
  hideInactive: boolean;
  onHideInactiveChange: (value: boolean) => void;
  onClearUserFilter: () => void;
  showDrafts: boolean;
  onShowDraftsChange: (value: boolean) => void;
  /** Deep-linked post, set once it's known to belong in this body's bucket. */
  targetPostId: string | null;
  onTargetPostMissing: (id: string) => void;
}

function OptimizedFeedBody({
  isLoggedIn,
  viewingOtherUser,
  filteredUserId,
  includeInactive,
  hideInactive,
  onHideInactiveChange,
  onClearUserFilter,
  showDrafts,
  onShowDraftsChange,
  targetPostId,
  onTargetPostMissing,
}: OptimizedFeedBodyProps) {
  const { user: currentUser } = useGlobalAuth();
  const { posts, fadingIds, restoringIds, isLoading, isLoadingMore, error, hasMore, loadMore, refresh } =
    useOptimizedFeed({ includeInactive });

  // Feed search (Trello #129). Kept for the session, like sort, so coming
  // back from a post or a profile shows the same results.
  const [searchText, setSearchTextState] = useState<string>(() => {
    try {
      return sessionStorage.getItem('pif-feed-search') ?? '';
    } catch {
      return '';
    }
  });
  const setSearchText = useCallback((value: string) => {
    setSearchTextState(value);
    try {
      if (value) sessionStorage.setItem('pif-feed-search', value);
      else sessionStorage.removeItem('pif-feed-search');
    } catch {
      // Private mode: search just isn't remembered.
    }
  }, []);
  const search = useFeedSearch(showDrafts ? '' : searchText, includeInactive);
  const searchQueryClient = useQueryClient();
  // A link to a post (?post=) must find it in the feed, not in old results.
  useEffect(() => {
    if (targetPostId) setSearchText('');
  }, [targetPostId, setSearchText]);

  // True all/pifs/wishes counts, independent of how many pages have been
  // paginated in locally — see useFeedTypeCounts.
  const { counts: feedTypeCounts } = useFeedTypeCounts(
    includeInactive,
    filteredUserId ?? undefined,
  );

  const { measureFetch } = usePerformanceMonitor('OptimizedFeedContainer');
  const { announce } = useAnnouncement();
  const { t } = useTranslation();

  // Shared with the map view (same localStorage key) so the user only
  // has to grant location once and the distance preference syncs.
  const { getStoredLocation, setStoredLocation } = useLocationStorage();
  const [userLocation, setUserLocation] = useState<[number, number] | null>(
    () => getStoredLocation()
  );

  // Trello: "Sort the feed on distance and/or on published time." Persisted
  // the same way useDistanceFiltering persists selectedDistance (plain
  // sessionStorage, not the shared feedFiltersStore) -- sort is feed-only,
  // the map view has no equivalent linear order to sort.
  const [sortBy, setSortByState] = useState<FeedSortMode>(() => {
    try {
      const raw = sessionStorage.getItem(FEED_SORT_STORAGE_KEY);
      return raw === 'distance' ? 'distance' : 'recent';
    } catch {
      return 'recent';
    }
  });
  const { startTracking } = useLocationProvider();
  const { toast } = useToast();

  const setSortBy = useCallback((mode: FeedSortMode) => {
    setSortByState(mode);
    try {
      sessionStorage.setItem(FEED_SORT_STORAGE_KEY, mode);
    } catch { /* best-effort */ }

    // Picking "distance" without a known location yet: request it via the
    // same geolocation flow FeedDistanceFilter already uses, rather than
    // silently no-op'ing the sort (sortPosts() falls back to server order
    // when userLocation is null, which would look like the option did
    // nothing). Persist to the SAME storage key the distance filter and
    // map view read, so granting it here also benefits those.
    if (mode === 'distance' && !userLocation) {
      startTracking(
        ({ coords }) => {
          setUserLocation(coords);
          setStoredLocation(coords);
        },
        (err) => {
          const description =
            err.code === err.PERMISSION_DENIED
              ? t('interactions.location_permission_description')
              : t('feed.sort_distance_needs_location');
          toast({ variant: 'destructive', description });
        },
      );
    }
  }, [userLocation, startTracking, toast, t]);

  // While searching, the server's matches replace the paged feed; every
  // filter below still applies to them.
  const memoizedPosts = useMemo(
    () => (search.active ? search.posts : posts),
    [search.active, search.posts, posts],
  );

  const { filteredPosts, selectedDistance, setSelectedDistance } =
    useDistanceFiltering({ posts: memoizedPosts as Post[], userLocation });

  // Shared filter state with the /map view.
  const selectedCategories = useFeedFiltersStore((s) => s.categories);
  const selectedConditions = useFeedFiltersStore((s) => s.conditions);
  const selectedItemTypes = useFeedFiltersStore((s) => s.itemTypes);
  const hideOwnPosts = useFeedFiltersStore((s) => s.hideOwnPosts);
  const storedMyList = useFeedFiltersStore((s) => s.myList);
  const setCategories = useFeedFiltersStore((s) => s.setCategories);
  const setConditions = useFeedFiltersStore((s) => s.setConditions);
  const setItemTypes = useFeedFiltersStore((s) => s.setItemTypes);
  const setHideOwnPosts = useFeedFiltersStore((s) => s.setHideOwnPosts);
  const setMyList = useFeedFiltersStore((s) => s.setMyList);
  const clearAllFilters = useFeedFiltersStore((s) => s.clearAll);

  // "Alla | Mitt" (Trello #154). Your own lists only on your own feed.
  const canUseMine = isLoggedIn && !viewingOtherUser;
  const myList = canUseMine ? storedMyList : null;
  const mineView = canUseMine && (showDrafts || myList !== null);
  const myListChoice: MyListChoice = showDrafts ? 'drafts' : (myList ?? 'posts');

  const { ids: myInterestedIds, isLoaded: interestedIdsLoaded } = useMyInterestedIds();
  const { ids: myLikedIds, isLoaded: likedIdsLoaded } = useMyLikedIds();
  const { ids: myCommentedIds, isLoaded: commentedIdsLoaded } = useMyCommentedIds();
  const { ids: withInterestIds } = useMyPostsWithInterestIds(myList === 'with_interest');
  const [hydratedInteractionKey, setHydratedInteractionKey] = useState('');

  const fullyFilteredPosts = useMemo(() => {
    const base = applyPostFilters(
      filteredPosts,
      {
        categories: selectedCategories,
        conditions: selectedConditions,
        itemTypes: selectedItemTypes,
        hideOwnPosts: canUseMine && hideOwnPosts,
        myList,
        currentUserId: currentUser?.id,
      },
      {
        interested: myInterestedIds,
        saved: myLikedIds,
        commented: myCommentedIds,
        // Nothing until loaded, rather than every own post for a moment.
        withInterest: withInterestIds ?? new Set<string>(),
      },
    );
    // Defense-in-depth: enforce the archive boundary at the render layer so
    // no stale cache, prefetch, or realtime race can leak the wrong bucket
    // into the visible list. Terminal = archived OR completed OR archived_at.
    const isTerminal = (p: Post) => {
      const s = String((p as any).status ?? '');
      return s === 'archived' || s === 'completed' || !!p.archived_at;
    };
    const bucketed = includeInactive ? base : base.filter((p) => !isTerminal(p));
    return filteredUserId
      ? bucketed.filter((p) => p.postedBy?.id === filteredUserId)
      : bucketed;
  }, [
    filteredPosts,
    selectedCategories,
    selectedConditions,
    selectedItemTypes,
    hideOwnPosts,
    myList,
    canUseMine,
    currentUser?.id,
    myInterestedIds,
    myLikedIds,
    myCommentedIds,
    withInterestIds,
    filteredUserId,
    viewingOtherUser,
    includeInactive,
  ]);

  // Trello: "Sort the feed on distance and/or on published time." A no-op
  // for 'recent' (the server query is already created_at DESC) -- see
  // sortPosts()'s own comment for why 'distance' is client-side, matching
  // the existing distance FILTER's architecture.
  const sortedPosts = useMemo(
    () => sortPosts(fullyFilteredPosts, sortBy, userLocation),
    [fullyFilteredPosts, sortBy, userLocation],
  );

  const visiblePostIdsKey = useMemo(
    () => sortedPosts.map((post) => String(post.id)).join(','),
    [sortedPosts],
  );

  useEffect(() => {
    if (DEMO_MODE || isLoading || !likedIdsLoaded || !interestedIdsLoaded || !commentedIdsLoaded) return;

    const visibleIds = sortedPosts.map((post) => String(post.id));
    useMyLikedStore.getState().setMany(
      visibleIds.map((itemId) => ({ itemId, value: myLikedIds.has(itemId) })),
    );
    useMyInterestStore.getState().setMany(
      visibleIds.map((itemId) => ({ itemId, value: myInterestedIds.has(itemId) })),
    );
    useMyCommentedStore.getState().setMany(
      visibleIds.map((itemId) => ({ itemId, value: myCommentedIds.has(itemId) })),
    );
    setHydratedInteractionKey(visiblePostIdsKey);
  }, [
    sortedPosts,
    interestedIdsLoaded,
    isLoading,
    likedIdsLoaded,
    commentedIdsLoaded,
    myInterestedIds,
    myLikedIds,
    myCommentedIds,
    visiblePostIdsKey,
  ]);

  // Single shared refresh action (announce + begin/end + try/finally)
  // — identical to the one used by the map view.
  const fetchFeed = useCallback(() => measureFetch(refresh), [measureFetch, refresh]);
  const { refresh: handleRefresh, isRefreshing } = useSharedRefresh(fetchFeed, "feed");

  const handleLoadMore = useCallback(async () => {
    announce(t('interactions.loading_more_posts'), "polite");
    await measureFetch(loadMore);
  }, [announce, measureFetch, loadMore, t]);

  const handleClearAll = useCallback(() => {
    clearAllFilters();
    setSelectedDistance(null);
  }, [clearAllFilters, setSelectedDistance]);

  // "Alla | Mitt" and the Mitt lists. Drafts are the ?view=drafts view, so
  // the stored list is kept while they're open.
  const showAll = useCallback(() => {
    setMyList(null);
    if (showDrafts) onShowDraftsChange(false);
  }, [setMyList, showDrafts, onShowDraftsChange]);
  const showMine = useCallback(() => {
    if (!storedMyList) setMyList('posts');
  }, [storedMyList, setMyList]);
  const chooseMyList = useCallback((choice: MyListChoice) => {
    if (choice === 'drafts') {
      if (!storedMyList) setMyList('posts');
      if (!showDrafts) onShowDraftsChange(true);
      return;
    }
    setMyList(choice);
    if (showDrafts) onShowDraftsChange(false);
  }, [storedMyList, setMyList, showDrafts, onShowDraftsChange]);

  const resetAll = useCallback(() => {
    handleClearAll();
    setUserLocation(null);
    onHideInactiveChange(false);
    onClearUserFilter();
  }, [handleClearAll, onHideInactiveChange, onClearUserFilter]);

  // Deep link: keep loading pages until the post is loaded, clear the
  // filters once if they're what hides it, and give up (-> pinned above
  // the feed) when it can't be found within MAX_DEEP_LINK_PAGES.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterFocus, setFilterFocus] = useState<FilterSection | null>(null);
  const openFilters = useCallback((section: FilterSection | null) => {
    setFilterFocus(section);
    setFiltersOpen(true);
  }, []);
  const [deepLinkPagesLoaded, setDeepLinkPagesLoaded] = useState(0);
  const [scrollToPostId, setScrollToPostId] = useState<string | null>(null);
  const deepLinkResolvedRef = useRef<string | null>(null);
  const filtersClearedForRef = useRef<string | null>(null);

  useEffect(() => {
    if (!targetPostId || deepLinkResolvedRef.current === targetPostId) return;
    if (isLoading || isLoadingMore || isRefreshing) return;
    const matches = (p: Post) => String(p.id) === targetPostId;
    if (sortedPosts.some(matches)) {
      deepLinkResolvedRef.current = targetPostId;
      setScrollToPostId(targetPostId);
      return;
    }
    if (posts.some(matches)) {
      if (filtersClearedForRef.current !== targetPostId) {
        filtersClearedForRef.current = targetPostId;
        handleClearAll();
        setMyList(null);
        if (filteredUserId) onClearUserFilter();
        return;
      }
    } else if (hasMore && deepLinkPagesLoaded < MAX_DEEP_LINK_PAGES) {
      setDeepLinkPagesLoaded((n) => n + 1);
      loadMore();
      return;
    }
    deepLinkResolvedRef.current = targetPostId;
    onTargetPostMissing(targetPostId);
  }, [
    targetPostId,
    isLoading,
    isLoadingMore,
    isRefreshing,
    sortedPosts,
    posts,
    hasMore,
    deepLinkPagesLoaded,
    loadMore,
    handleClearAll,
    setMyList,
    filteredUserId,
    onClearUserFilter,
    onTargetPostMissing,
  ]);

  if (DEMO_MODE) {
    return (
      <div className="space-y-4">
        <DemoModeBanner />
        <section role="feed" aria-label={t('interactions.community_posts_demo')}>
          <FeedItemList
            posts={memoizedPosts}
            fadingIds={fadingIds}
            restoringIds={restoringIds}
            selectedCategories={[]}
            clearFilters={() => {}}
            viewMode="all"
            isLoading={false}
            isShowingMockData={true}
          />
        </section>
      </div>
    );
  }

  const profileHeader = filteredUserId ? (
    <FeedProfileHeader userId={filteredUserId} onClear={onClearUserFilter} />
  ) : null;

  // Filters that only live in the sheet get a removable chip; type,
  // distance and category already show on their quick chips.
  const filterChips: ActiveFilterChip[] = [
    ...selectedConditions.map((key) => ({
      key: `cond-${key}`,
      label: t(`conditions.${key}`),
      onRemove: () => setConditions(selectedConditions.filter((c) => c !== key)),
    })),
    ...(canUseMine && hideInactive
      ? [{ key: 'inactive', label: t('feed.hide_inactive', 'Dölj ej aktiva'), onRemove: () => onHideInactiveChange(false) }]
      : []),
    ...(canUseMine && !mineView && hideOwnPosts
      ? [{ key: 'own', label: t('map.hide_own_posts', 'Dölj mina egna inlägg'), onRemove: () => setHideOwnPosts(false) }]
      : []),
  ];

  const activeCount =
    (selectedItemTypes.length === 1 ? 1 : 0) +
    (selectedCategories.length > 0 ? 1 : 0) +
    (selectedConditions.length > 0 ? 1 : 0) +
    (selectedDistance !== null ? 1 : 0) +
    (canUseMine && hideInactive ? 1 : 0) +
    (canUseMine && !mineView && hideOwnPosts ? 1 : 0) +
    (filteredUserId ? 1 : 0);

  // "Visa 23 inlägg" only when the number is the real one: the feed pages
  // in, so until the last page is loaded the total isn't known here.
  const resultCount = showDrafts ? null : search.active || !hasMore ? sortedPosts.length : null;

  const filtersPanel = (
    <div className="space-y-2">
      {canUseMine && (
        <div className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-1" role="tablist" aria-label={t('filters.view_label', 'Visa')}>
          {([['all', !mineView, showAll], ['mine', mineView, showMine]] as const).map(([key, selected, onSelect]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={onSelect}
              className={`h-9 rounded-md text-sm font-semibold transition-colors ${
                selected ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {t(`filters.view_${key}`)}
            </button>
          ))}
        </div>
      )}
      {mineView && <MyListChips lists={FEED_MY_LISTS} value={myListChoice} onChange={chooseMyList} />}
      {!showDrafts && <FeedSearchField value={searchText} onChange={setSearchText} />}
      {!showDrafts && (
        <QuickFilterRow
          onOpenSheet={openFilters}
          activeCount={activeCount}
          selectedItemTypes={selectedItemTypes}
          onItemTypeChange={setItemTypes}
          selectedCategories={selectedCategories}
          selectedDistance={selectedDistance}
          trailing={
            /* Sort never narrows the result set, so it isn't a filter. */
            <Select value={sortBy} onValueChange={(v) => setSortBy(v as FeedSortMode)}>
              <SelectTrigger
                className="h-9 w-auto shrink-0 gap-1.5 rounded-full bg-background px-3.5 text-sm font-medium"
                aria-label={t('feed.sort_label', 'Sortera')}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">{t('feed.sort_recent', 'Senast publicerad')}</SelectItem>
                <SelectItem value="distance">{t('feed.sort_distance', 'Närmast mig')}</SelectItem>
              </SelectContent>
            </Select>
          }
        />
      )}
      {!showDrafts && <FeedActiveFilterChips chips={filterChips} onClearAll={resetAll} />}
      <PostFiltersSheet
        open={filtersOpen}
        onOpenChange={setFiltersOpen}
        focusSection={filterFocus}
        // The totals are for everyone's posts, so not in a Mitt list.
        typeCounts={mineView ? undefined : feedTypeCounts}
        selectedItemTypes={selectedItemTypes}
        onItemTypeChange={setItemTypes}
        selectedDistance={selectedDistance}
        onDistanceChange={setSelectedDistance}
        userLocation={userLocation}
        onUserLocationChange={setUserLocation}
        selectedCategories={selectedCategories}
        onCategoryChange={setCategories}
        selectedConditions={selectedConditions}
        onConditionChange={setConditions}
        hideOwnPosts={canUseMine && !mineView ? hideOwnPosts : undefined}
        onHideOwnPostsChange={setHideOwnPosts}
        hideInactive={canUseMine ? hideInactive : undefined}
        onHideInactiveChange={onHideInactiveChange}
        resultCount={resultCount}
        activeCount={activeCount}
        onResetAll={resetAll}
      />
    </div>
  );

  // One tree for every state so the toolbar (and an open Filtrera sheet)
  // keeps its place -- switching to the drafts list or a loading state
  // must not remount it.
  const showingList = !showDrafts && !(isLoading && posts.length === 0) && !error && posts.length > 0;
  const refreshingList = showingList && isRefreshing;

  let content: ReactNode;
  if (showDrafts) {
    content = <DraftsList />;
  } else if (search.active) {
    content = (
      <>
        <FeedUserResults users={search.users} />
        {search.error ? (
          <FeedErrorState
            errorMessage={search.error.message || t('interactions.error_label')}
            onRetry={() => setSearchText(searchText)}
          />
        ) : search.pending && sortedPosts.length === 0 ? (
          <div role="status" aria-busy="true" aria-label={t('feed.search_searching', 'Söker…')}>
            <FeedSkeleton count={2} />
          </div>
        ) : sortedPosts.length === 0 ? (
          <div className="rounded-lg border bg-muted/30 p-6 text-center">
            <p className="font-medium">
              {t('feed.search_no_posts', { query: searchText.trim(), defaultValue: 'Inga inlägg matchar "{{query}}"' })}
            </p>
            <p className="mt-1 text-sm text-muted-foreground">
              {activeCount > 0
                ? t('feed.search_no_posts_filters', 'Testa att ta bort ett filter, eller sök på något annat.')
                : t('feed.search_no_posts_hint', 'Testa ett annat ord.')}
            </p>
          </div>
        ) : (
          <section role="feed" aria-label={t('feed.search_results', 'Sökresultat')}>
            <h2 className="mb-2 text-sm font-semibold">
              {t('feed.search_post_count', { count: sortedPosts.length, defaultValue: '{{count}} inlägg' })}
            </h2>
            <FeedItemList
              posts={sortedPosts}
              fadingIds={fadingIds}
              restoringIds={restoringIds}
              selectedCategories={selectedCategories}
              clearFilters={handleClearAll}
              viewMode="all"
              isLoading={false}
              onItemOperationSuccess={() => searchQueryClient.invalidateQueries({ queryKey: ['feed-search'] })}
            />
          </section>
        )}
      </>
    );
  } else if (isLoading && posts.length === 0) {
    content = (
      <div role="status" aria-label={t('interactions.loading_feed')} aria-busy="true">
        <FeedSkeleton count={4} />
      </div>
    );
  } else if (error) {
    content = (
      <FeedErrorState
        errorMessage={error.message || t('interactions.error_label')}
        onRetry={handleRefresh}
      />
    );
  } else if (posts.length === 0) {
    content = <FeedEmptyState viewMode="all" selectedCategories={[]} clearFilters={() => {}} />;
  } else {
    content = (
      <>
          <section role="feed" aria-label={t('interactions.community_posts')}>
            {isRefreshing ? (
              <FeedSkeleton count={Math.min(3, Math.max(1, sortedPosts.length))} />
            ) : (
              <FeedItemList
                posts={sortedPosts}
                fadingIds={fadingIds}
                restoringIds={restoringIds}
                selectedCategories={selectedCategories}
                clearFilters={handleClearAll}
                viewMode={mineView ? `mine_${myListChoice}` : "all"}
                isLoading={false}
                scrollToPostId={scrollToPostId}
                onItemOperationSuccess={(_id, op) => {
                  if (op === 'archive' || op === 'delete' || op === 'restore') return;
                  handleRefresh();
                }}
              />
            )}
          </section>

          {isLoadingMore && !isRefreshing && (
            <div aria-label={t('interactions.loading_more')} role="status">
              <FeedSkeleton count={2} />
            </div>
          )}

          <InfiniteScrollSentinel
            hasMore={!!hasMore}
            isLoading={isLoadingMore || isRefreshing}
            onLoadMore={handleLoadMore}
            loadedCount={posts.length}
          />

          {hasMore && (
            <div className="flex justify-center" role="navigation" aria-label={t('interactions.load_more_posts')}>
              <button
                onClick={handleLoadMore}
                disabled={isLoadingMore || isRefreshing}
                className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90 disabled:opacity-50 focus:ring-2 focus:ring-primary focus:ring-offset-2"
                aria-label={isLoadingMore ? t('interactions.loading_more') : t('interactions.load_more_posts')}
              >
                {isLoadingMore ? <EnhancedLoading size="sm" text={t('interactions.loading_more')} /> : t('interactions.load_more')}
              </button>
            </div>
          )}
      </>
    );
  }

  return (
    <>
      <RefreshOverlay show={refreshingList} />
      <div
        className={refreshingList ? "space-y-4 opacity-60 pointer-events-none select-none" : "space-y-4"}
        aria-busy={refreshingList}
        {...(refreshingList ? { inert: "" as unknown as boolean } : {})}
      >
        {profileHeader}
        {filtersPanel}
        {content}
      </div>
    </>
  );
}
