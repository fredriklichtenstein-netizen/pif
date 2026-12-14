import { useEffect, useRef } from "react";

interface InfiniteScrollSentinelProps {
  hasMore: boolean;
  isLoading: boolean;
  onLoadMore: () => void;
  /**
   * Changes whenever another page has been added (e.g. the number of
   * loaded posts). While the sentinel is still on screen afterwards, the
   * next page is requested.
   */
  loadedCount?: number;
  /** Distance from viewport at which to trigger loading the next page. */
  rootMargin?: string;
}

/**
 * A zero-height div that triggers `onLoadMore` once the user scrolls
 * within `rootMargin` of it. Used to replace the manual "Load more"
 * button with seamless infinite scrolling.
 *
 * An IntersectionObserver only reports changes. When a page adds nothing
 * visible (a client-side filter such as "Mina inlägg" hides it all) or comes
 * straight from the prefetch cache, the sentinel never leaves the screen and
 * no new event arrives, so the feed stopped after a few posts (Trello #157).
 * The latest intersection state is kept and checked again after each page.
 */
export function InfiniteScrollSentinel({
  hasMore,
  isLoading,
  onLoadMore,
  loadedCount,
  rootMargin = "400px 0px",
}: InfiniteScrollSentinelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const intersectingRef = useRef(false);
  const stateRef = useRef({ hasMore, isLoading, onLoadMore });
  stateRef.current = { hasMore, isLoading, onLoadMore };

  useEffect(() => {
    if (!hasMore) {
      intersectingRef.current = false;
      return;
    }
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") return;

    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          intersectingRef.current = entry.isIntersecting;
          const s = stateRef.current;
          if (entry.isIntersecting && s.hasMore && !s.isLoading) {
            s.onLoadMore();
          }
        }
      },
      { rootMargin },
    );

    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, rootMargin]);

  // After a page lands (or loading ends), ask for the next one if the
  // sentinel is still in view. Deferred a tick so the feed hook has
  // released its in-flight guard for the page that just finished.
  useEffect(() => {
    if (!hasMore || isLoading) return;
    const timer = setTimeout(() => {
      const s = stateRef.current;
      if (intersectingRef.current && s.hasMore && !s.isLoading) {
        s.onLoadMore();
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [hasMore, isLoading, loadedCount]);

  if (!hasMore) return null;
  return <div ref={ref} aria-hidden="true" className="h-px w-full" />;
}
