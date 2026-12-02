import { useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDistanceToNow } from "date-fns";
import { sv, enUS } from "date-fns/locale";
import { Bell, ChevronDown, ChevronRight, Gift, Sparkles, Star } from "lucide-react";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import type { PostThread } from "@/hooks/usePostThreads";
import { OTHER_THREAD_KEY } from "@/hooks/usePostThreads";
import { resolveDisplayName } from "@/utils/displayName";

interface PostThreadListProps {
  threads: PostThread[];
  activeKey: string | null;
  onSelect: (key: string) => void;
  onMarkAllRead: () => void;
}

/** The inbox: one row per post, newest activity first. */
export function PostThreadList({
  threads,
  activeKey,
  onSelect,
  onMarkAllRead,
}: PostThreadListProps) {
  const { t, i18n } = useTranslation();
  const { user } = useGlobalAuth();
  const dateLocale = i18n.language?.startsWith("sv") ? sv : enUS;
  const [historyOpen, setHistoryOpen] = useState(false);

  const totalUnread = threads.reduce((n, th) => n + (th.unread > 0 ? 1 : 0), 0);
  // Unread shows only as each row's badge (and the sum on the bottom nav).
  const active = threads.filter((th) => !th.isHistoric);
  const history = threads.filter((th) => th.isHistoric);

  const subline = (th: PostThread) => {
    const parts: string[] = [];
    const item = th.item;
    if (item) {
      const own = !!item.ownerId && item.ownerId === user?.id;
      const wish = item.itemType === "request";
      if (own) parts.push(wish ? t("messages.thread_your_wish", "Din önskan") : t("messages.thread_your_pif", "Din pif"));
      if (th.conversations.length === 1) {
        const other = th.conversations[0].participants.find((p) => p.user_id !== user?.id);
        parts.push(resolveDisplayName(other?.profile, t("messages.unknown_user")));
      } else if (th.conversations.length > 1) {
        parts.push(t("messages.thread_people", { defaultValue: "{{count}} personer", count: th.conversations.length }));
      }
    }
    parts.push(formatDistanceToNow(new Date(th.lastActivityAt), { addSuffix: true, locale: dateLocale }));
    return parts.join(" · ");
  };

  const renderRow = (th: PostThread) => {
    const unread = th.unread > 0;
    // Active threads are black, past ones (Historik) grey. Unread shows only as the badge.
    const past = th.isHistoric;
    const isOther = th.key === OTHER_THREAD_KEY;
    const wish = th.item?.itemType === "request";
    return (
      <button
        key={th.key}
        type="button"
        onClick={() => onSelect(th.key)}
        className={`w-full text-left p-3 flex items-start gap-3 transition-colors hover:bg-accent ${
          activeKey === th.key ? "bg-accent" : ""
        }`}
        data-testid="post-thread-row"
      >
        {th.item?.image ? (
          <img
            src={th.item.image}
            alt=""
            loading="lazy"
            className={`h-11 w-11 rounded-md object-cover border flex-shrink-0 ${past ? "opacity-70" : ""}`}
          />
        ) : (
          <div className="h-11 w-11 rounded-md bg-muted flex items-center justify-center flex-shrink-0">
            {isOther ? (
              <Bell className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            ) : wish ? (
              <Sparkles className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            ) : (
              <Gift className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
            )}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="flex items-start justify-between gap-2">
            <h4 className={`truncate font-medium ${past ? "text-muted-foreground" : "text-foreground"}`}>
              {isOther
                ? t("messages.thread_other", "Övrigt")
                : th.item?.title || t("messages.thread_untitled", "Inlägg")}
            </h4>
            {unread && (
              <span
                className="rounded-full bg-primary text-primary-foreground text-xs px-2 py-0.5 min-w-[20px] text-center flex-shrink-0"
                aria-label={t("messages.unread_aria", { defaultValue: "{{count}} olästa", count: th.unread })}
              >
                {th.unread}
              </span>
            )}
          </div>
          <p className={`text-sm truncate mt-0.5 ${past ? "text-muted-foreground" : "text-foreground"}`}>
            {th.lastText || t("interactions.no_messages_yet_short")}
          </p>
          <p className="text-xs text-muted-foreground truncate mt-0.5">{subline(th)}</p>
          {th.ratingPending && (
            <p className="text-xs font-medium text-primary mt-1 flex items-center gap-1">
              <Star className="h-3.5 w-3.5" aria-hidden="true" />
              {t("messages.thread_rating_pending", "Väntar på ditt betyg")}
            </p>
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="h-full overflow-y-auto">
      {totalUnread > 0 && (
        <div className="flex items-center justify-end px-3 py-2 border-b bg-background sticky top-0 z-10">
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-xs font-medium px-3 py-1 rounded-md border border-input bg-background hover:bg-muted"
          >
            {t("interactions.mark_all_read")}
          </button>
        </div>
      )}

      {active.length === 0 ? (
        <div className="px-4 py-8 text-center text-sm text-muted-foreground">{t("messages.active_empty")}</div>
      ) : (
        <div className="divide-y">{active.map(renderRow)}</div>
      )}

      {history.length > 0 && (
        <div className="border-t mt-2">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="w-full flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:bg-accent/50"
            aria-expanded={historyOpen}
          >
            <span>
              {t("messages.history_section")} ({history.length})
            </span>
            {historyOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
          {historyOpen && <div className="divide-y border-t">{history.map(renderRow)}</div>}
        </div>
      )}
    </div>
  );
}
