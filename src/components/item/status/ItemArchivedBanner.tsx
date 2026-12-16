import { Archive } from "lucide-react";
import { useTranslation } from "react-i18next";
import { formatRelativeTime } from "@/utils/formatDate";

interface ItemArchivedBannerProps {
  reason?: string;
  archivedAt?: string | null;
}

/** Shown to the item's owner only (see ItemCardWrapperContent). */
export function ItemArchivedBanner({ reason, archivedAt }: ItemArchivedBannerProps) {
  const { t } = useTranslation();
  const timeAgo = archivedAt ? formatRelativeTime(new Date(archivedAt)) : null;

  return (
    <div data-archived-banner className="bg-yellow-50 p-2 pr-24 flex items-center gap-2 text-sm text-amber-700">
      <Archive className="h-4 w-4" />
      <span>
        {timeAgo
          ? t('interactions.archived_banner', { time: timeAgo })
          : t('interactions.archived_banner_no_time')}
        {reason === 'moderator' ? (
          <>
            {' · '}
            <span className="font-medium">{t('moderation.archived_by_moderator')}</span>
          </>
        ) : reason && (
          <>
            {' · '}
            <span className="font-medium">{t('interactions.archived_reason_label')}:</span>{' '}
            <span className="italic">{reason}</span>
          </>
        )}
      </span>
    </div>
  );
}
