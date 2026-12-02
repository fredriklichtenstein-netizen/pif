import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { formatDistanceToNow } from "date-fns";
import { sv, enUS } from "date-fns/locale";
import { useState } from "react";
import { ChevronRight, RotateCcw } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { ARCHIVABLE_STALE_CTAS, keepItemOpen } from "@/lib/keepItemOpen";
import type { Notification } from "@/hooks/useNotifications";
import { describeNotification } from "@/lib/notificationDisplay";

interface ThreadEventRowProps {
  event: Notification;
  itemType?: "offer" | "request" | null;
  onOpen?: (event: Notification) => void;
}

/**
 * One notification shown as an event line inside a post's thread. Unread
 * events are dark, read ones grey. Tapping one that points somewhere (a
 * comment, the post) opens it. A reminder that the post will be archived
 * after 30 days carries a "Behåll aktiv" button (Trello #147).
 */
export function ThreadEventRow({ event, itemType, onOpen }: ThreadEventRowProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { title, content, ctaUrl } = describeNotification(event, t, itemType);
  const dateLocale = i18n.language?.startsWith("sv") ? sv : enUS;
  const unread = !event.is_read;

  const { toast } = useToast();
  const canKeepOpen =
    event.type === "stale_item_owner" && !!event.item_id && ARCHIVABLE_STALE_CTAS.has(String(event.cta ?? ""));
  const [keepState, setKeepState] = useState<"idle" | "busy" | "done">("idle");

  const keepOpen = async () => {
    if (!event.item_id || keepState !== "idle") return;
    setKeepState("busy");
    const result = await keepItemOpen(event.item_id);
    if (result === "error") {
      setKeepState("idle");
      toast({ title: t("ui.keep_open_failed"), variant: "destructive" });
      return;
    }
    setKeepState("done");
    toast({ title: t(result === "kept" ? "ui.kept_open" : "ui.keep_open_inactive") });
  };

  const open = () => {
    onOpen?.(event);
    if (ctaUrl) navigate(ctaUrl);
  };

  const body = (
    <>
      <span className={unread ? "font-medium text-foreground" : "text-muted-foreground"}>{title}</span>
      {content && (
        <span className={`block text-xs mt-0.5 ${unread ? "text-foreground/80" : "text-muted-foreground/80"}`}>
          {content}
        </span>
      )}
      <span className="block text-[11px] text-muted-foreground mt-0.5">
        {formatDistanceToNow(new Date(event.created_at), { addSuffix: true, locale: dateLocale })}
      </span>
    </>
  );

  return (
    <div className="flex flex-col items-center my-1" data-testid="thread-event">
      {ctaUrl ? (
        <button
          type="button"
          onClick={open}
          className={`max-w-[90%] rounded-lg px-3 py-1.5 text-center text-xs transition-colors flex items-center gap-1 ${
            unread ? "bg-primary/10 hover:bg-primary/15" : "hover:bg-muted/60"
          }`}
        >
          <span>{body}</span>
          <ChevronRight className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>
      ) : (
        <div
          className={`max-w-[90%] rounded-lg px-3 py-1.5 text-center text-xs ${unread ? "bg-primary/10" : ""}`}
        >
          {body}
        </div>
      )}
      {canKeepOpen && keepState !== "done" && (
        <button
          type="button"
          onClick={keepOpen}
          disabled={keepState === "busy"}
          className="mt-1 inline-flex items-center gap-1 rounded-full border border-primary/40 px-3 py-1 text-xs font-medium text-primary hover:bg-primary/10 disabled:opacity-60"
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {t("ui.keep_open_30")}
        </button>
      )}
    </div>
  );
}
