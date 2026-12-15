import { useTranslation } from "react-i18next";

/**
 * Small "Senast använd" pill pinned to the top-right corner of a sign-in
 * button. The parent must be `relative`.
 */
export function LastUsedBadge() {
  const { t } = useTranslation();
  return (
    <span className="pointer-events-none absolute -top-2.5 right-2 z-10 rounded-full bg-brand-pink px-2.5 py-0.5 text-xs font-bold leading-tight text-brand-pink-foreground shadow-[0_2px_6px_rgba(0,0,0,0.25)]">
      {t("auth.last_used", "Senast använd")}
    </span>
  );
}
