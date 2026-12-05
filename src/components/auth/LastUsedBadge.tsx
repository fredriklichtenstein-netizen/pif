import { useTranslation } from "react-i18next";

/**
 * Small "Senast använd" pill pinned to the top-right corner of a sign-in
 * button. The parent must be `relative`.
 */
export function LastUsedBadge() {
  const { t } = useTranslation();
  return (
    <span className="pointer-events-none absolute -top-2.5 right-2 z-10 rounded-full border border-primary bg-white px-2 py-0.5 text-[11px] font-semibold leading-tight text-primary shadow-sm">
      {t("auth.last_used", "Senast använd")}
    </span>
  );
}
