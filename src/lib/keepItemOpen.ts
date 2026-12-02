import { supabase } from "@/integrations/supabase/client";

/** Reminder kinds whose post can still be auto-archived after 30 days
 *  (`_process_stale_items`), i.e. where "Behåll aktiv" makes sense. */
export const ARCHIVABLE_STALE_CTAS = new Set(["no_interest", "select_receiver", "select_fulfiller"]);

export type KeepOpenResult = "kept" | "inactive" | "error";

/**
 * "Behåll aktiv": restarts the post's 30-day clock (keep_item_open, owner
 * only). "inactive" = the post is no longer active (already archived or
 * completed), so nothing changed.
 */
export async function keepItemOpen(itemId: number | string): Promise<KeepOpenResult> {
  const id = typeof itemId === "number" ? itemId : parseInt(String(itemId), 10);
  if (!Number.isFinite(id)) return "error";
  const { data, error } = await (supabase as any).rpc("keep_item_open", { p_item_id: id });
  if (error) {
    console.error("keep_item_open failed", error);
    return "error";
  }
  return data === false ? "inactive" : "kept";
}
