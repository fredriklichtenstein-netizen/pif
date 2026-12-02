import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";

/**
 * "Tillbaka" for pages that have no other way back (Trello #119; used on
 * /auth, which has no bottom nav). The
 * installed web app and the native app have no browser back button, so a page
 * without one is a dead end. Goes back in the app's history, or to `fallback`
 * when the page was opened directly (a link from an email, a fresh tab).
 */
export function BackButton({ fallback = "/feed", className = "" }: { fallback?: string; className?: string }) {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const handleClick = () => {
    const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (idx > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  };
  return (
    <Button type="button" variant="ghost" size="sm" className={`gap-1 -ml-2 ${className}`} onClick={handleClick}>
      <ArrowLeft size={16} />
      {t("common.back", { defaultValue: "Tillbaka" })}
    </Button>
  );
}
