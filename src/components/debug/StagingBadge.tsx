import { IS_STAGING } from "@/integrations/supabase/client";

/**
 * Small always-visible indicator so a staging build is never mistaken for production.
 * A local build with VITE_HIDE_STAGING_BADGE=1 hides it, for store screenshots only;
 * CI never sets the flag.
 */
export function StagingBadge() {
  if (!IS_STAGING || import.meta.env.VITE_HIDE_STAGING_BADGE === "1") return null;

  return (
    <div
      className="fixed bottom-24 left-2 z-50 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-semibold text-white shadow pointer-events-none"
      aria-hidden="true"
    >
      STAGING
    </div>
  );
}
