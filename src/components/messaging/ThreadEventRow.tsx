import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { formatDistanceToNow } from "date-fns";
import { sv, enUS } from "date-fns/locale";
import { ChevronRight } from "lucide-react";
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
 * comment, the post) opens it.
 */
export function ThreadEventRow({ event, itemType, onOpen }: ThreadEventRowProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { title, content, ctaUrl } = describeNotification(event, t, itemType);
  const dateLocale = i18n.language?.startsWith("sv") ? sv : enUS;
  const unread = !event.is_read;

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
    <div className="flex justify-center my-1" data-testid="thread-event">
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
    </div>
  );
}
