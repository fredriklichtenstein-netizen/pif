import { create } from "zustand";

/**
 * The app walkthrough (Trello #88). WalkthroughHost (mounted in App) renders
 * it and starts it by itself once for a new account; the home page and
 * Settings call `start()` to replay it.
 */
interface WalkthroughState {
  open: boolean;
  step: number;
  start: () => void;
  goTo: (step: number) => void;
  close: () => void;
}

export const useWalkthroughStore = create<WalkthroughState>((set) => ({
  open: false,
  step: 0,
  start: () => set({ open: true, step: 0 }),
  goTo: (step) => set({ step }),
  close: () => set({ open: false, step: 0 }),
}));
