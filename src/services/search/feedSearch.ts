import { supabase } from "@/integrations/supabase/client";
import { OptimizedQueries } from "@/services/database";
import { transformPostData } from "@/services/posts/transform";
import { useInitialCountsStore } from "@/stores/initialCountsStore";
import { orFiltersFor } from "@/lib/searchTerms";
import type { Post } from "@/types/post";

/** Enough for a neighbourhood app; the feed shows them all, no paging. */
const POST_LIMIT = 60;
const USER_LIMIT = 6;

/**
 * Posts whose title or description contains every word (Trello #129).
 * Same columns and transform as the feed, so cards look the same.
 */
export async function searchPosts(
  terms: string[],
  includeInactive: boolean,
  isAuthenticated: boolean,
): Promise<Post[]> {
  if (terms.length === 0) return [];
  const data = await OptimizedQueries.getPosts({
    searchTerms: terms,
    includeInactive,
    isAuthenticated,
    limit: POST_LIMIT,
    offset: 0,
  });
  if (!Array.isArray(data) || data.length === 0) return [];
  const ids = (data as any[]).map((item) => item.id);
  const counts = await OptimizedQueries.getInteractionCounts(ids).catch(() => new Map());
  try {
    const entries: Array<{ itemId: number; likesCount: number; commentsCount: number; interestsCount: number }> = [];
    counts.forEach((v: any, k: any) =>
      entries.push({
        itemId: k,
        likesCount: Number(v.likesCount) || 0,
        commentsCount: Number(v.commentsCount) || 0,
        interestsCount: Number(v.interestsCount) || 0,
      }),
    );
    if (entries.length) useInitialCountsStore.getState().setBulkCounts(entries);
  } catch {
    // Non-fatal — counts load lazily.
  }
  return (data as any[]).map((item) =>
    transformPostData(item, counts.get(item.id) || { likesCount: 0, interestsCount: 0, commentsCount: 0 }),
  );
}

export interface UserSearchResult {
  id: string;
  name: string;
  avatar?: string;
  /** The area only (profiles.city) — never an address. */
  city?: string;
}

/**
 * People whose first or last name contains every word. Signed-in viewers
 * only: last_name isn't readable for anon. Public columns only
 * (see services/profile/publicColumns.ts).
 */
export async function searchUsers(terms: string[]): Promise<UserSearchResult[]> {
  if (terms.length === 0) return [];
  let query = supabase
    .from("profiles")
    .select("id, first_name, last_name, avatar_url, city")
    .eq("onboarding_completed", true);
  for (const filter of orFiltersFor(terms, ["first_name", "last_name"])) {
    query = query.or(filter);
  }
  const { data, error } = await query.order("first_name").limit(USER_LIMIT);
  if (error) throw error;
  return ((data ?? []) as any[]).map((row) => ({
    id: row.id,
    name: [row.first_name, row.last_name].filter(Boolean).join(" ").trim(),
    avatar: row.avatar_url ?? undefined,
    city: row.city?.trim() || undefined,
  }));
}
