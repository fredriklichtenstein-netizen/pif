import { create } from "zustand";
import {
  loadMapFilters,
  saveMapFilters,
  type MapFilterData,
} from "@/utils/mapFiltersStorage";

/**
 * Shared filter store used by both the `/feed` and `/map` views so the
 * two stay perfectly in sync. Persistence is delegated to the existing
 * versioned `mapFiltersStorage` helper (same localStorage key) so saved
 * selections carry over seamlessly.
 *
 * Cross-tab sync: a `storage` listener rehydrates the store whenever
 * another tab writes to the same key.
 */
interface FeedFiltersState extends MapFilterData {
  setCategories: (categories: string[]) => void;
  setConditions: (conditions: string[]) => void;
  setItemTypes: (itemTypes: string[]) => void;
  setOnlyInterested: (value: boolean) => void;
  setHideOwnPosts: (value: boolean) => void;
  setOnlyOwnPosts: (value: boolean) => void;
  setOnlySaved: (value: boolean) => void;
  setOnlyCommented: (value: boolean) => void;
  clearAll: () => void;
  /** Re-read the persisted payload (used by the cross-tab listener). */
  hydrate: () => void;
}

const initial = loadMapFilters();

export const useFeedFiltersStore = create<FeedFiltersState>((set, get) => ({
  categories: initial.categories,
  conditions: initial.conditions,
  itemTypes: initial.itemTypes,
  onlyInterested: initial.onlyInterested,
  hideOwnPosts: initial.hideOwnPosts,
  onlyOwnPosts: initial.onlyOwnPosts,
  onlySaved: initial.onlySaved,
  onlyCommented: initial.onlyCommented,

  setCategories: (categories) => {
    set({ categories });
    persist(get());
  },
  setConditions: (conditions) => {
    set({ conditions });
    persist(get());
  },
  setItemTypes: (itemTypes) => {
    set({ itemTypes });
    persist(get());
  },
  setOnlyInterested: (onlyInterested) => {
    set({ onlyInterested });
    persist(get());
  },
  setHideOwnPosts: (hideOwnPosts) => {
    set({ hideOwnPosts });
    persist(get());
  },
  setOnlyOwnPosts: (onlyOwnPosts) => {
    set({ onlyOwnPosts });
    persist(get());
  },
  setOnlySaved: (onlySaved) => {
    set({ onlySaved });
    persist(get());
  },
  setOnlyCommented: (onlyCommented) => {
    set({ onlyCommented });
    persist(get());
  },
  clearAll: () => {
    const cleared: MapFilterData = {
      categories: [],
      conditions: [],
      itemTypes: [],
      onlyInterested: false,
      hideOwnPosts: false,
      onlyOwnPosts: false,
      onlySaved: false,
      onlyCommented: false,
    };
    set(cleared);
    persist(get());
  },
  hydrate: () => {
    const fresh = loadMapFilters();
    set({
      categories: fresh.categories,
      conditions: fresh.conditions,
      itemTypes: fresh.itemTypes,
      onlyInterested: fresh.onlyInterested,
      hideOwnPosts: fresh.hideOwnPosts,
      onlyOwnPosts: fresh.onlyOwnPosts,
      onlySaved: fresh.onlySaved,
      onlyCommented: fresh.onlyCommented,
    });
  },
}));

function persist(state: FeedFiltersState) {
  saveMapFilters({
    categories: state.categories,
    conditions: state.conditions,
    itemTypes: state.itemTypes,
    onlyInterested: state.onlyInterested,
    hideOwnPosts: state.hideOwnPosts,
    onlyOwnPosts: state.onlyOwnPosts,
    onlySaved: state.onlySaved,
    onlyCommented: state.onlyCommented,
  });
}

// Cross-tab sync — rehydrate when the persisted payload changes elsewhere.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === "map_filters") {
      useFeedFiltersStore.getState().hydrate();
    }
  });
}
