import { create } from "zustand";

interface State {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

/**
 * Whether the feedback form (FeedbackTab, mounted once in App) is open. The
 * button that opens it lives in MainNav, docked beside the bottom bar (#139).
 */
export const useFeedbackStore = create<State>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
}));
