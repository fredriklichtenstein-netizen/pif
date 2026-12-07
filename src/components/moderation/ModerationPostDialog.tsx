import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { FeedItemCard } from "@/components/feed/FeedItemCard";
import { getPostById } from "@/services/posts/optimized";
import type { Post } from "@/types/post";

interface ModerationPostDialogProps {
  /** The reported post (or the post a reported comment is on); null = closed. */
  itemId: number | null;
  onClose: () => void;
}

/**
 * The reported post in a popup over the Moderering page, so a moderator can
 * read it (and a reported comment in its thread) without leaving the page.
 * A comment is opened and highlighted through ?post=&comment= on the page's
 * own URL, which the comment hooks read when the card mounts; the caller
 * sets and clears those.
 */
export function ModerationPostDialog({ itemId, onClose }: ModerationPostDialogProps) {
  const { t } = useTranslation();
  const [state, setState] = useState<{ status: "loading" | "found" | "missing"; post?: Post }>({
    status: "loading",
  });

  useEffect(() => {
    if (itemId == null) return;
    let cancelled = false;
    setState({ status: "loading" });
    getPostById(String(itemId), true)
      .then((post) => {
        if (!cancelled) setState(post ? { status: "found", post } : { status: "missing" });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "missing" });
      });
    return () => {
      cancelled = true;
    };
  }, [itemId]);

  return (
    <Dialog open={itemId != null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto p-2 pt-10">
        <DialogTitle className="sr-only">{state.post?.title ?? t("moderation.open_post")}</DialogTitle>
        {state.status === "loading" && (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        )}
        {state.status === "missing" && (
          <p className="px-4 py-8 text-center text-sm text-muted-foreground">{t("moderation.post_missing")}</p>
        )}
        {state.status === "found" && state.post && <FeedItemCard post={state.post} />}
      </DialogContent>
    </Dialog>
  );
}
