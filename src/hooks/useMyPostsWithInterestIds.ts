import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { DEMO_MODE } from "@/config/demoMode";

/**
 * Ids of the viewer's own posts that anyone has shown interest in -- the
 * "Mitt → Med intresse" list (Trello #154). Every interest counts: waiting,
 * chosen and not chosen. Only fetched while that list is open.
 */
export function useMyPostsWithInterestIds(enabled: boolean) {
  const { user } = useGlobalAuth();
  const userId = user?.id;
  const query = useQuery({
    queryKey: ["my-posts-with-interest", userId],
    enabled: enabled && !!userId && !DEMO_MODE,
    staleTime: 30_000,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("interests")
        .select("item_id, items!inner(user_id)")
        .eq("items.user_id", userId!);
      if (error) throw error;
      return new Set<string>((data ?? []).map((r: { item_id: number | string }) => String(r.item_id)));
    },
  });
  return { ids: query.data, isLoaded: !enabled || query.isFetched };
}
