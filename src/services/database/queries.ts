
import { getProfilePublicColumns, getProfileEmbedColumns } from "@/services/profile/publicColumns";
import { orFiltersFor } from '@/lib/searchTerms';
import { supabase } from "@/integrations/supabase/client";
import { withRetry, DatabaseError } from "./connection";
import { monitorQuery } from "./monitor";
import { fetchPublicPlaces } from "@/services/items/places";

// Optimized query builders with monitoring
export class OptimizedQueries {
  private static interactionCountsRpcAvailable = true;

  // Get posts with optimized joins and filtering
  static async getPosts(options: {
    limit?: number;
    offset?: number;
    userId?: string;
    categories?: string[];
    coordinates?: { lat: number; lng: number; radius?: number };
    /** Include archived/completed items alongside active ones (the feed's
     *  default since "Dölj ej aktiva" replaced "Visa endast arkiverade"). */
    includeInactive?: boolean;
    /** One specific item, whatever its status (ignores includeInactive). */
    itemId?: number;
    /** Feed search: every word must appear in the title or description
     *  (already split and sanitised by searchTerms()). */
    searchTerms?: string[];
    /**
     * Reactive auth state from the caller (e.g. useAuthStore), not a fresh
     * supabase.auth.getSession() call made here. This function fires from
     * useOptimizedFeed with no auth-readiness gate -- on the very first
     * feed load, Supabase's own session restore can still be in flight,
     * so a getSession() call made at this point can race it and return
     * null for an actually-logged-in user. Confirmed live: the feed
     * cached a first-name-only result for an authenticated viewer with
     * no self-correction, since nothing here was keyed on auth state.
     * Pass the already-resolved store value instead so the caller's own
     * cache key (which includes this flag) naturally separates an early
     * anon-shaped fetch from the corrected one once auth resolves.
     */
    isAuthenticated?: boolean;
  }) {
    return monitorQuery('getPosts', () =>
      withRetry(async () => {
        // Narrow column list — only what feed cards / transform actually read
        // (measurements included — ItemCardContent/ItemMeasurements render
        // it on every card; image_crops included — card thumbnails use it to
        // frame the square preview). Pickup_* fields stay excluded here:
        // they're private pickup logistics, only relevant once a
        // conversation/selection begins, not bulk feed data. Profiles are
        // fetched in a separate parallel query to keep PostgREST off the
        // embed path (which has been observed to stall under load and
        // silently fall through on permission edges).
        let query = (supabase
          .from('items') as any)
          .select(`
            id, title, description, images, location_public, coordinates_public,
            category, condition, user_id, pif_status, item_type,
            created_at, archived_at, archived_reason, measurements, image_crops,
            visibility_radius_km, can_meet_elsewhere, completed_at, stale_reminder_stage
          `);

        if (options.itemId != null) {
          query = query.eq('id', options.itemId);
        } else if (options.includeInactive) {
          // Active first, then archived/completed (items.is_inactive is a
          // generated column), newest first within each -- done here, not
          // client-side, so every page keeps the order.
          query = query
            .order('is_inactive', { ascending: true })
            .order('created_at', { ascending: false });
        } else {
          query = query
            .or('pif_status.is.null,and(pif_status.neq.archived,pif_status.neq.completed)')
            .is('archived_at', null)
            .order('created_at', { ascending: false });
        }

        if (options.categories?.length) {
          query = query.in('category', options.categories);
        }

        // One `or` per word; PostgREST ANDs repeated filters.
        for (const filter of orFiltersFor(options.searchTerms ?? [], ['title', 'description'])) {
          query = query.or(filter);
        }

        if (options.userId) {
          query = query.eq('user_id', options.userId);
        }

        if (options.limit) {
          query = query.range(options.offset || 0, (options.offset || 0) + options.limit - 1);
        }

        // Fetch items first so we know which authors to look up. We must
        // scope the profiles query to those specific user ids — an unbounded
        // `.select()` hits PostgREST's default 1000-row cap, silently
        // dropping authors past that point and producing "Unknown User"
        // fallbacks in the feed.
        const { data, error } = await query;
        if (error) {
          console.error('🚨 CRITICAL: Database query failed:', error);
          throw new DatabaseError('Failed to fetch posts', error.code, error);
        }

        if (!data || data.length === 0) {
          return [];
        }

        const uniqueUserIds = Array.from(
          new Set((data as any[]).map((row: any) => row.user_id).filter(Boolean)),
        );

        let profilesById = new Map<string, any>();
        if (uniqueUserIds.length > 0) {
          const { data: profiles, error: profilesError } = await supabase
            .from('profiles')
            .select(getProfileEmbedColumns(!!options.isAuthenticated, ['username']))
            .in('id', uniqueUserIds);
          if (profilesError) {
            console.warn('Profiles fetch failed (non-fatal):', profilesError);
          } else if (profiles) {
            profilesById = new Map(profiles.map((p: any) => [p.id, p]));
          }
        }

        // Extra places (Trello #148), fetched alongside like the profiles.
        const placesById = await fetchPublicPlaces((data as any[]).map((row: any) => row.id));

        return (data as any[]).map((row: any) => ({
          ...row,
          profiles: profilesById.get(row.user_id) || null,
          places: placesById.get(String(row.id)) || [],
        }));
      })
    );
  }


  // Batch get interaction counts for multiple items
  static async getInteractionCounts(itemIds: number[]) {
    return monitorQuery('getInteractionCounts', () =>
      withRetry(async () => {
        if (itemIds.length === 0) return new Map();

        if (!this.interactionCountsRpcAvailable) {
          return this.getInteractionCountsFallback(itemIds);
        }
        
        try {
          // Use our optimized RPC function. Live function signature uses
          // `p_item_ids`; older deployments accepted `item_ids`.
          let { data, error } = await (supabase.rpc as any)('get_bulk_interaction_counts', {
            p_item_ids: itemIds,
          });
          if (error && (error.code === 'PGRST202' || /item_ids/.test(error.message || ''))) {
            const fallback = await (supabase.rpc as any)('get_bulk_interaction_counts', {
              item_ids: itemIds,
            });
            data = fallback.data;
            error = fallback.error;
          }
          if (error) throw error;
          
          const countsMap = new Map();
          if (Array.isArray(data)) {
            data.forEach((item: any) => {
              if (item && typeof item === 'object' && 'item_id' in item) {
                countsMap.set(Number(item.item_id), {
                  likesCount: Number(item.likes_count) || 0,
                  interestsCount: Number(item.interests_count) || 0,
                  commentsCount: Number(item.comments_count) || 0
                });
              }
            });
          }
          
          return countsMap;
        } catch (error) {
          if (error instanceof Error === false && typeof error === 'object' && error && 'code' in error && error.code === 'PGRST202') {
            this.interactionCountsRpcAvailable = false;
            console.warn('Bulk interaction counts RPC unavailable, using fallback queries instead.');
          } else {
            console.error('Bulk interaction counts failed:', error);
          }
          // Fallback to individual queries with batching
          return await this.getInteractionCountsFallback(itemIds);
        }
      })
    );
  }

  private static async getInteractionCountsFallback(itemIds: number[]) {
    const [likes, interests, comments] = await Promise.all([
      supabase.from('likes').select('item_id').in('item_id', itemIds),
      supabase.from('interests').select('item_id').in('item_id', itemIds),
      supabase.from('comments').select('item_id').in('item_id', itemIds)
    ]);
    // A failed request must not turn into "0 interested" (the counter then
    // stays blank until a reload, seen on staging 2026-11-24 after a network
    // drop): throw so withRetry tries again.
    const failed = likes.error || interests.error || comments.error;
    if (failed) throw failed;
    
    const countsMap = new Map();
    const likesCounts = new Map<number, number>();
    const interestsCounts = new Map<number, number>();
    const commentsCounts = new Map<number, number>();

    likes.data?.forEach((row: any) => {
      const itemId = Number(row.item_id);
      likesCounts.set(itemId, (likesCounts.get(itemId) || 0) + 1);
    });
    interests.data?.forEach((row: any) => {
      const itemId = Number(row.item_id);
      interestsCounts.set(itemId, (interestsCounts.get(itemId) || 0) + 1);
    });
    comments.data?.forEach((row: any) => {
      const itemId = Number(row.item_id);
      commentsCounts.set(itemId, (commentsCounts.get(itemId) || 0) + 1);
    });
    
    itemIds.forEach(itemId => {
      countsMap.set(itemId, {
        likesCount: likesCounts.get(itemId) || 0,
        interestsCount: interestsCounts.get(itemId) || 0,
        commentsCount: commentsCounts.get(itemId) || 0,
      });
    });
    
    return countsMap;
  }

  // Get user profile with caching
  static async getUserProfile(userId: string) {
    return monitorQuery('getUserProfile', () =>
      withRetry(async () => {
        // Arbitrary user id — public columns only, last_name gated on the
        // current viewer's own auth state.
        const { data: { session } } = await supabase.auth.getSession();
        const { data, error } = await supabase
          .from('profiles')
          .select(getProfilePublicColumns(!!session))
          .eq('id', userId)
          .single();
          
        if (error) {
          throw new DatabaseError('Failed to fetch user profile', error.code, error);
        }
        
        return data;
      })
    );
  }

  // Optimized comments query
  static async getComments(itemId: number, limit = 20, offset = 0) {
    return monitorQuery('getComments', () =>
      withRetry(async () => {
        const { data: { session } } = await supabase.auth.getSession();
        const { data, error } = await supabase
          .from('comments')
          .select(`
            id, content, created_at, parent_id,
            profiles!comments_user_id_fkey(${getProfileEmbedColumns(!!session, ['username'])})
          `)
          .eq('item_id', itemId)
          .order('created_at', { ascending: false })
          .range(offset, offset + limit - 1);
          
        if (error) {
          throw new DatabaseError('Failed to fetch comments', error.code, error);
        }
        
        return data || [];
      })
    );
  }
}
