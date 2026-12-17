
import type { Post } from "@/types/post";
import { useMapInitialization } from "./useMapInitialization";
import { MapMarkersLayer } from "./MapMarkersLayer";
import { PostFiltersSheet, type FilterSection } from "@/components/filters/PostFiltersSheet";
import { QuickFilterRow } from "@/components/filters/QuickFilterRow";
import { FilterChip } from "@/components/filters/FilterChip";
import { MAP_MY_LISTS, MyListChips } from "@/components/filters/MyListChips";
import type { MyList } from "@/utils/mapFiltersStorage";
import { Button } from "@/components/ui/button";
import { Locate, AlertCircle, RefreshCw, Plus, Minus, Compass } from "lucide-react";
import { useEffect, useMemo, useState, memo } from "react";
import { useLocationTracking } from "./useLocationTracking";
import { DistanceRings } from "./distance/DistanceRings";
import { useDistanceFiltering } from "@/hooks/useDistanceFiltering";
import { useTranslation } from "react-i18next";
import { usePifAddress } from "@/hooks/usePifAddress";
import { useRefreshSyncStore } from "@/stores/refreshSyncStore";
import { useFeedFiltersStore } from "@/stores/feedFiltersStore";
import { applyPostFilters } from "@/utils/postFilters";
import { useMyInterestedIds } from "@/hooks/useMyInterestedIds";
import { useMyCommentedIds } from "@/hooks/useMyCommentedIds";
import { useMyLikedIds } from "@/hooks/useMyLikedIds";
import { useMyPostsWithInterestIds } from "@/hooks/useMyPostsWithInterestIds";
import { User } from "lucide-react";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import "./MapStyles.css";

const MAP_SESSION_INIT_KEY = 'map_session_initialized';

interface MapContainerProps {
  mapboxToken: string;
  posts: Post[];
  onPostClick: (postId: string) => void;
  targetItemId?: string | null;
  /** Which of the target post's places to show (0 = main; Trello #148). */
  targetPlace?: number;
}

export const MapContainer = memo(({ mapboxToken, posts, onPostClick, targetItemId, targetPlace = 0 }: MapContainerProps) => {
  const { mapContainer, map, isMapReady, error, retryInitialization } = useMapInitialization(mapboxToken);
  const isRefreshing = useRefreshSyncStore((s) => s.isRefreshing);
  const [isMapVisible, setIsMapVisible] = useState(false);
  const locationTracking = useLocationTracking(isMapReady ? map : null);
  const { t } = useTranslation();
  const { coordinates: pifCoordinates } = usePifAddress();
  // Distance filtering
  const {
    filteredPosts,
    selectedDistance,
    setSelectedDistance
  } = useDistanceFiltering({
    posts,
    userLocation: locationTracking.userLocation
  });

  // Filter state lives in the shared feedFiltersStore so changes made
  // here are mirrored on /feed (and vice-versa) and persisted via the
  // existing versioned mapFiltersStorage helper.
  const selectedCategories = useFeedFiltersStore((s) => s.categories);
  const selectedConditions = useFeedFiltersStore((s) => s.conditions);
  const selectedItemTypes = useFeedFiltersStore((s) => s.itemTypes);
  const hideOwnPosts = useFeedFiltersStore((s) => s.hideOwnPosts);
  const storedMyList = useFeedFiltersStore((s) => s.myList);
  const setSelectedCategories = useFeedFiltersStore((s) => s.setCategories);
  const setSelectedConditions = useFeedFiltersStore((s) => s.setConditions);
  const setSelectedItemTypes = useFeedFiltersStore((s) => s.setItemTypes);
  const setHideOwnPosts = useFeedFiltersStore((s) => s.setHideOwnPosts);
  const setMyList = useFeedFiltersStore((s) => s.setMyList);
  const clearAllFilters = useFeedFiltersStore((s) => s.clearAll);

  const { user } = useGlobalAuth();
  // "Mitt" (Trello #154) is the same choice as the feed's; logged out it's off.
  const myList: MyList | null = user ? storedMyList : null;
  const { ids: myInterestedIds } = useMyInterestedIds();
  const { ids: myCommentedIds } = useMyCommentedIds();
  const { ids: myLikedIds } = useMyLikedIds();
  const { ids: withInterestIds } = useMyPostsWithInterestIds(myList === "with_interest");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterFocus, setFilterFocus] = useState<FilterSection | null>(null);

  // Apply all filters including distance
  const finalFilteredPosts = applyPostFilters(
    filteredPosts,
    {
      categories: selectedCategories,
      conditions: selectedConditions,
      itemTypes: selectedItemTypes,
      hideOwnPosts: !!user && hideOwnPosts,
      myList,
      currentUserId: user?.id ?? null,
    },
    {
      interested: myInterestedIds,
      commented: myCommentedIds,
      saved: myLikedIds,
      withInterest: withInterestIds ?? new Set<string>(),
    },
  );

  const activeCount =
    (selectedItemTypes.length === 1 ? 1 : 0) +
    (selectedCategories.length > 0 ? 1 : 0) +
    (selectedConditions.length > 0 ? 1 : 0) +
    (selectedDistance !== null ? 1 : 0) +
    (user && !myList && hideOwnPosts ? 1 : 0);

  const handleClearFilters = () => {
    clearAllFilters();
    setSelectedDistance(null);
  };

  // Defensive guard: even though the map is wrapped in an `inert`
  // container during refresh, wrap every state-mutating handler so
  // any stray event (programmatic dispatch, focus traps, etc.) cannot
  // change map state mid-update.
  const guarded = <A extends unknown[]>(fn: (...a: A) => void) =>
    (...args: A) => {
      if (useRefreshSyncStore.getState().isRefreshing) return;
      fn(...args);
    };

  useEffect(() => {
    if (isMapReady && map) {
      // Reserve space at the bottom so map center/animations account
      // for the MainNav + Mapbox scale/logo strip.
      try { map.setPadding({ top: 0, right: 0, bottom: 80, left: 0 }); } catch {}
      const timer = setTimeout(() => {
        setIsMapVisible(true);
      }, 100);
      return () => clearTimeout(timer);
    } else {
    }
  }, [isMapReady, map]);


  // When a refresh starts, dismiss any open marker popup so the user
  // can't tap a popup CTA mid-update.
  useEffect(() => {
    if (!isRefreshing) return;
    const popups = document.getElementsByClassName("mapboxgl-popup");
    while (popups[0]) popups[0].remove();
  }, [isRefreshing]);

  // First-load: restore saved mode (current/pif) or center on PIF address by default (once per session)
  useEffect(() => {
    if (!isMapReady || !map) return;
    // A specific item was requested (e.g. tapping a feed card's distance
    // badge, which navigates to /map?item=<id>) -- that's an explicit,
    // synchronous intent to see THIS item's location. Restoring a saved
    // "current location" mode here fires an async geolocation fetch that
    // can resolve after the target-item-centering effect below's flyTo
    // and silently override it -- reported live as the distance link
    // taking the user to their own current location instead of the
    // item's. The target-item effect is the sole authority whenever
    // targetItemId is set; skip (not consume the once-per-session flag)
    // so a later plain /map visit still restores the saved mode normally.
    if (targetItemId) return;
    try {
      const alreadyInitialized = sessionStorage.getItem(MAP_SESSION_INIT_KEY);
      // If the map already has a saved session state (zoom/center), respect it
      // and do not auto-recenter — useMapInitialization restored it already.
      const hasSavedMapState = !!sessionStorage.getItem('map_last_state');
      if (alreadyInitialized || hasSavedMapState) {
        if (!alreadyInitialized) sessionStorage.setItem(MAP_SESSION_INIT_KEY, '1');
        return;
      }

      const savedMode = sessionStorage.getItem('map_location_mode');

      if (savedMode === 'current') {
        sessionStorage.setItem(MAP_SESSION_INIT_KEY, '1');
        locationTracking.goToMyLocation();
        return;
      }

      // Default (and savedMode === 'pif'): center on PIF address if available
      if (!pifCoordinates) return;
      const { lng, lat } = pifCoordinates;
      if (typeof lng !== 'number' || typeof lat !== 'number' || isNaN(lng) || isNaN(lat)) return;
      map.jumpTo({ center: [lng, lat], zoom: 14 });
      locationTracking.setManualLocation([lng, lat]);
      sessionStorage.setItem(MAP_SESSION_INIT_KEY, '1');
      if (!savedMode) sessionStorage.setItem('map_location_mode', 'pif');
    } catch (e) {
      console.error('[MapContainer] session init centering failed:', e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMapReady, map, pifCoordinates, targetItemId]);

  // Handle target item centering
  useEffect(() => {
    if (!isMapReady || !map || !targetItemId || !posts.length) return;
    const targetPost = posts.find(post => post.id === targetItemId);
    // The feed's distance link names the nearest of the post's places.
    const targetCoords = targetPlace > 0
      ? (targetPost as any)?.places?.find((p: any) => p.position === targetPlace)?.coordinates ?? targetPost?.coordinates
      : targetPost?.coordinates;

    if (!targetCoords) {
      return;
    }
    
    const { lng, lat } = targetCoords;
    
    if (typeof lng !== 'number' || typeof lat !== 'number' || isNaN(lng) || isNaN(lat)) {
      console.error("🚨 [MapContainer] Invalid coordinates for target post:", { lng, lat });
      return;
    }
    try {
      map.flyTo({
        center: [lng, lat],
        zoom: 15,
        duration: 1500
      });
    } catch (error) {
      console.error("🚨 [MapContainer] Error during flyTo:", error);
    }
  }, [isMapReady, map, targetItemId, targetPlace, posts]);

  return (
    <div className="map-container">
      <div 
        ref={mapContainer} 
        className="w-full h-full"
        style={{ 
          opacity: isMapVisible ? 1 : 0,
          transition: isMapReady ? 'opacity 0.5s ease-in-out' : 'none'
        }}
      />
      
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-background z-10">
          <div className="text-center p-6">
            <AlertCircle className="h-12 w-12 text-destructive mx-auto mb-4" />
            <p className="text-foreground mb-2 font-medium">{t('map.error_initializing')}</p>
            <p className="text-muted-foreground text-sm mb-6">{error.message}</p>
            <Button 
              onClick={retryInitialization} 
              className="flex items-center gap-2"
              variant="default"
            >
              <RefreshCw className="h-4 w-4" /> {t('common.retry')}
            </Button>
          </div>
        </div>
      )}
      
      {!isMapReady && !error && (
        <div className="absolute inset-0 flex items-center justify-center bg-background">
          <div className="text-center">
            <div className="w-12 h-12 border-4 border-primary border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
            <p className="text-muted-foreground">{t('map.initializing')}</p>
          </div>
        </div>
      )}
      
      {isMapReady && !error && map && (
        <>
          {/* Quick filters (Trello #154), the same row as the feed's. The
              wrapper starts at the viewport top with a safe-area-aware
              padding so the chips sit below the notch while the map stays
              visible behind the status bar. */}
          <div className="absolute top-0 left-0 right-0 z-20 space-y-2 pointer-events-none pt-[max(1rem,env(safe-area-inset-top))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
            <div className="pointer-events-auto">
              <QuickFilterRow
                floating
                onOpenSheet={(section) => {
                  if (useRefreshSyncStore.getState().isRefreshing) return;
                  setFilterFocus(section);
                  setFiltersOpen(true);
                }}
                activeCount={activeCount}
                selectedItemTypes={selectedItemTypes}
                onItemTypeChange={guarded(setSelectedItemTypes)}
                selectedCategories={selectedCategories}
                leading={
                  user ? (
                    <FilterChip
                      floating
                      active={!!myList}
                      icon={<User className="h-4 w-4" />}
                      onClick={guarded(() => setMyList(myList ? null : "posts"))}
                    >
                      {t("filters.view_mine", "Mitt")}
                    </FilterChip>
                  ) : null
                }
              />
            </div>
            {myList && (
              <div className="pointer-events-auto">
                <MyListChips
                  floating
                  lists={MAP_MY_LISTS}
                  value={myList}
                  onChange={guarded((v) => { if (v !== "drafts") setMyList(v); })}
                />
              </div>
            )}
          </div>

          <PostFiltersSheet
            className="z-[70]"
            open={filtersOpen}
            onOpenChange={setFiltersOpen}
            focusSection={filterFocus}
            selectedItemTypes={selectedItemTypes}
            onItemTypeChange={guarded(setSelectedItemTypes)}
            selectedDistance={selectedDistance}
            onDistanceChange={guarded(setSelectedDistance)}
            userLocation={locationTracking.userLocation}
            onUserLocationChange={guarded((loc: [number, number] | null) => {
              if (loc) locationTracking.setManualLocation(loc);
              else locationTracking.goToMyLocation();
            })}
            selectedCategories={selectedCategories}
            onCategoryChange={guarded(setSelectedCategories)}
            selectedConditions={selectedConditions}
            onConditionChange={guarded(setSelectedConditions)}
            hideOwnPosts={user && !myList ? hideOwnPosts : undefined}
            onHideOwnPostsChange={guarded(setHideOwnPosts)}
            resultCount={finalFilteredPosts.length}
            activeCount={activeCount}
            onResetAll={guarded(handleClearFilters)}
          />

          <DistanceRings
            map={map}
            center={locationTracking.userLocation}
            visible={selectedDistance !== null && locationTracking.userLocation !== null}
            rings={selectedDistance ? [selectedDistance] : []}
          />

          <MapMarkersLayer 
            map={map}
            posts={finalFilteredPosts}
            // Guarded so a tap on a Mapbox marker (which lives on the
            // canvas, outside the React tree) cannot open a popup or
            // navigate while a refresh is in flight.
            onPostClick={guarded(onPostClick)}
            targetItemId={targetItemId}
            currentUserId={user?.id ?? null}
          />

          {/* All floating map controls (zoom, compass, locate) consolidated
              into one bottom-left stack. Previously scattered across three
              spots (native top-right NavigationControl for zoom/compass,
              a separate bottom-right "my location" button); reported live
              as both confusing and, on mobile, overlapped by the feedback
              flyout tab's vertical band on the right edge (FeedbackTab.tsx,
              fixed at top-1/2 on the right). Bottom-left has no other fixed
              UI (filter pills are top-only, ScaleControl sits much lower
              at bottom-8px), so it's clear. Zoom buttons are plain React
              buttons calling map.zoomIn()/zoomOut() directly rather than
              Mapbox's native NavigationControl, whose zoom buttons were
              reported broken (click had no effect, cause unreachable
              without a live device repro). */}
          <div className="map-control-stack absolute flex flex-col gap-2 z-10">
            <Button
              onClick={guarded(() => map.zoomIn())}
              className="bg-white hover:bg-gray-100 text-gray-800 cursor-pointer"
              size="icon"
              variant="outline"
              title={t('map.zoom_in')}
              aria-label={t('map.zoom_in')}
            >
              <Plus className="h-4 w-4" strokeWidth={1.5} />
            </Button>
            <Button
              onClick={guarded(() => map.zoomOut())}
              className="bg-white hover:bg-gray-100 text-gray-800 cursor-pointer"
              size="icon"
              variant="outline"
              title={t('map.zoom_out')}
              aria-label={t('map.zoom_out')}
            >
              <Minus className="h-4 w-4" strokeWidth={1.5} />
            </Button>
            <Button
              onClick={guarded(() => map.resetNorth())}
              className="bg-white hover:bg-gray-100 text-gray-800 cursor-pointer"
              size="icon"
              variant="outline"
              title={t('map.reset_north')}
              aria-label={t('map.reset_north')}
            >
              <Compass className="h-4 w-4" strokeWidth={1.5} />
            </Button>
            <Button
              onClick={guarded(() => {
                try { sessionStorage.setItem('map_location_mode', 'current'); } catch {}
                locationTracking.goToMyLocation();
              })}
              disabled={locationTracking.isLoadingLocation || isRefreshing}
              className="bg-white hover:bg-gray-100 text-gray-800 cursor-pointer"
              size="icon"
              variant="outline"
              title={t('map.my_location')}
            >
              {locationTracking.isLoadingLocation ? (
                <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />
              ) : (
                <Locate className="h-4 w-4" strokeWidth={1.5} />
              )}
            </Button>
          </div>
        </>
      )}
    </div>
  );
});

MapContainer.displayName = "MapContainer";
