import { create } from "zustand";
import {
  loadMapFilters,
  saveMapFilters,
  type MapFilterData,
  type MyList,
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
  setHideOwnPosts: (value: boolean) => void;
  /** "Alla" (null) or one of the viewer's own lists ("Mitt"). */
  setMyList: (value: MyList | null) => void;
  /** Clears the narrowing filters. Keeps the Alla/Mitt choice: that's a view, not a filter. */
  clearAll: () => void;
  /** Re-read the persisted payload (used by the cross-tab listener). */
  hydrate: () => void;
}

const initial = loadMapFilters();

export const useFeedFiltersStore = create<FeedFiltersState>((set, get) => ({
  categories: initial.categories,
  conditions: initial.conditions,
  itemTypes: initial.itemTypes,
  hideOwnPosts: initial.hideOwnPosts,
  myList: initial.myList,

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
  setHideOwnPosts: (hideOwnPosts) => {
    set({ hideOwnPosts });
    persist(get());
  },
  setMyList: (myList) => {
    set({ myList });
    persist(get());
  },
  clearAll: () => {
    set({ categories: [], conditions: [], itemTypes: [], hideOwnPosts: false });
    persist(get());
  },
  hydrate: () => {
    const fresh = loadMapFilters();
    set({
      categories: fresh.categories,
      conditions: fresh.conditions,
      itemTypes: fresh.itemTypes,
      hideOwnPosts: fresh.hideOwnPosts,
      myList: fresh.myList,
    });
  },
}));

function persist(state: FeedFiltersState) {
  saveMapFilters({
    categories: state.categories,
    conditions: state.conditions,
    itemTypes: state.itemTypes,
    hideOwnPosts: state.hideOwnPosts,
    myList: state.myList,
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
