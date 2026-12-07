import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuthStore } from "@/hooks/auth/authStore";
import { useModerationStore } from "@/stores/moderationStore";
import { onAppResume } from "@/lib/onAppResume";

/**
 * Mounted once in App. Loads the signed-in person's moderation status and
 * shows the "your account is suspended" dialog that ensureNotSuspended()
 * opens when a suspended person tries to post, comment, message or show
 * interest.
 */
export function ModerationHost() {
  const { t } = useTranslation();
  const userId = useAuthStore((s) => s.user?.id) ?? null;
  const load = useModerationStore((s) => s.load);
  const dialogOpen = useModerationStore((s) => s.dialogOpen);
  const reason = useModerationStore((s) => s.suspensionReason);
  const closeDialog = useModerationStore((s) => s.closeDialog);

  useEffect(() => {
    void load(userId);
    if (!userId) return;
    // A suspension (or its lifting) can happen while the app is open.
    return onAppResume(() => void load(userId));
  }, [userId, load]);

  return (
    <AlertDialog open={dialogOpen} onOpenChange={(open) => { if (!open) closeDialog(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("moderation.suspended_title")}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              <p>{t("moderation.suspended_body")}</p>
              {reason && <p>{t("moderation.suspended_reason", { reason })}</p>}
              <p>{t("moderation.suspended_contact")}</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogAction onClick={closeDialog}>{t("moderation.suspended_ok")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
