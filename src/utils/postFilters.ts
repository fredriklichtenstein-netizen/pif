import type { Post } from "@/types/post";
import type { MyList } from "@/utils/mapFiltersStorage";

export interface PostFilterCriteria {
  categories: string[];
  conditions: string[];
  itemTypes: string[];
  /** "Dölj mina egna inlägg". Ignored in a "Mitt" list. */
  hideOwnPosts?: boolean;
  /** One of the viewer's own lists ("Mitt"), or null for everyone's posts. */
  myList?: MyList | null;
  currentUserId?: string | null;
}

/** Post ids behind each "Mitt" list. A list whose ids aren't given is not applied. */
export interface MyListIds {
  interested?: Set<string>;
  saved?: Set<string>;
  commented?: Set<string>;
  /** The viewer's own posts that anyone has shown interest in (any status). */
  withInterest?: Set<string>;
}

const ownerOf = (post: Post) => post.user_id ?? post.postedBy?.id;

/**
 * Single predicate used by both the feed and the map so the two views
 * always agree on which posts pass.
 */
export function applyPostFilters(posts: Post[], filters: PostFilterCriteria, ids: MyListIds = {}): Post[] {
  const { categories, conditions, itemTypes, hideOwnPosts, myList, currentUserId } = filters;
  const isMine = (post: Post) => {
    const owner = ownerOf(post);
    return !!currentUserId && owner != null && String(owner) === String(currentUserId);
  };
  const listIds: Set<string> | undefined =
    myList === "interested"
      ? ids.interested
      : myList === "saved"
        ? ids.saved
        : myList === "commented"
          ? ids.commented
          : myList === "with_interest"
            ? ids.withInterest
            : undefined;

  return posts.filter((post) => {
    if (itemTypes.length > 0 && !itemTypes.includes(post.item_type || "offer")) return false;
    if (categories.length > 0 && (!post.category || !categories.includes(post.category))) return false;
    if (conditions.length > 0 && (!post.condition || !conditions.includes(post.condition))) return false;

    if (myList) {
      if ((myList === "posts" || myList === "with_interest") && currentUserId && !isMine(post)) return false;
      if (listIds && !listIds.has(String(post.id))) return false;
      return true;
    }
    if (hideOwnPosts && isMine(post)) return false;
    return true;
  });
}
