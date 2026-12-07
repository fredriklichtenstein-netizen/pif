import { create } from "zustand";
import { supabase } from "@/integrations/supabase/client";

/**
 * The signed-in person's moderation status (Trello D6): are they a moderator,
 * and is their account suspended? Loaded by ModerationHost (mounted in App).
 * The database enforces both; this only drives the UI. A failed lookup leaves
 * everything false, so it never blocks anyone.
 */
interface ModerationState {
  loadedFor: string | null;
  isModerator: boolean;
  suspended: boolean;
  suspensionReason: string | null;
  dialogOpen: boolean;
  load: (userId: string | null) => Promise<void>;
  openDialog: () => void;
  closeDialog: () => void;
}

const EMPTY = { isModerator: false, suspended: false, suspensionReason: null };

export const useModerationStore = create<ModerationState>((set) => ({
  loadedFor: null,
  ...EMPTY,
  dialogOpen: false,
  load: async (userId) => {
    if (!userId) {
      set({ loadedFor: null, ...EMPTY, dialogOpen: false });
      return;
    }
    const { data, error } = await (supabase.rpc as any)("get_my_moderation_status");
    if (error || !data) {
      set({ loadedFor: userId, ...EMPTY });
      return;
    }
    set({
      loadedFor: userId,
      isModerator: !!data.is_moderator,
      suspended: !!data.suspended,
      suspensionReason: data.suspension_reason ?? null,
    });
  },
  openDialog: () => set({ dialogOpen: true }),
  closeDialog: () => set({ dialogOpen: false }),
}));

/**
 * Call before posting, showing interest, commenting or sending a message.
 * Returns false (and explains why) when the account is suspended.
 */
export function ensureNotSuspended(): boolean {
  const { suspended, openDialog } = useModerationStore.getState();
  if (!suspended) return true;
  openDialog();
  return false;
}

/** The database refuses writes from a suspended account with this message. */
export const isSuspendedError = (error: unknown): boolean =>
  /user_suspended/.test(String((error as { message?: string } | null)?.message ?? error ?? ""));
