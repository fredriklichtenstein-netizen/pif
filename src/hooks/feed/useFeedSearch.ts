import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuthStore } from "@/hooks/auth/authStore";
import { useBlockStore } from "@/stores/blockStore";
import { isSearchActive, searchTerms } from "@/lib/searchTerms";
import { searchPosts, searchUsers } from "@/services/search/feedSearch";

const DEBOUNCE_MS = 300;

/**
 * Feed search (Trello #129): posts by title/description, and (signed in)
 * people by name. Runs on the server, so it finds posts the feed hasn't paged
 * in yet. Blocked users are left out both ways, like the feed itself.
 */
export function useFeedSearch(raw: string, includeInactive: boolean) {
  const [debounced, setDebounced] = useState(raw);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(raw), DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [raw]);

  const authUserId = useAuthStore((s) => s.user?.id) ?? null;
  const isAuthenticated = !!authUserId;
  const hiddenIds = useBlockStore((s) => s.hiddenIds);

  const terms = useMemo(() => searchTerms(debounced), [debounced]);
  const active = isSearchActive(debounced);
  const key = terms.join(" ").toLowerCase();

  const postsQuery = useQuery({
    queryKey: ["feed-search", key, includeInactive, authUserId],
    queryFn: () => searchPosts(terms, includeInactive, isAuthenticated),
    enabled: active,
    staleTime: 30 * 1000,
  });

  const usersQuery = useQuery({
    queryKey: ["user-search", key, authUserId],
    queryFn: () => searchUsers(terms),
    enabled: active && isAuthenticated,
    staleTime: 60 * 1000,
  });

  const posts = useMemo(
    () =>
      (postsQuery.data ?? []).filter((p) => {
        const authorId = String((p as any).user_id ?? p.postedBy?.id ?? "");
        return !authorId || !hiddenIds.has(authorId);
      }),
    [postsQuery.data, hiddenIds],
  );
  const users = useMemo(
    () => (usersQuery.data ?? []).filter((u) => !hiddenIds.has(u.id) && u.id !== authUserId),
    [usersQuery.data, hiddenIds, authUserId],
  );

  return {
    /** The typed text is long enough to search (debounced). */
    active,
    /** Typing, or waiting for the server. */
    pending: (isSearchActive(raw) && raw !== debounced) || (active && postsQuery.isLoading),
    posts,
    users,
    error: postsQuery.error as Error | null,
  };
}
