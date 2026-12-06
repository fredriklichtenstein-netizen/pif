import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { useProfileSheetStore } from "@/stores/profileSheetStore";
import { useUserFilterProfileStore } from "@/stores/userFilterProfileStore";
import { useBlockStore } from "@/stores/blockStore";
import { ReportPostDialog } from "@/components/item/ReportPostDialog";
import { ProfilePostGrid } from "@/components/profile/ProfilePostGrid";
import { PublicProfileHeader, usePublicProfile } from "@/components/profile/PublicProfileHeader";

/** "Annas" / "Lars" (sv), "Anna's" / "James'" (en). */
function possessive(name: string, english: boolean): string {
  if (english) return /s$/i.test(name) ? `${name}'` : `${name}'s`;
  return /[sxz]$/i.test(name) ? name : `${name}s`;
}

/**
 * The profile popup shown wherever a user's name or photo is tapped (signed
 * in only; ProfileLink sends visitors to sign in). Area + approximate map
 * only -- never an address (CLAUDE.md's address rule): `city` and the offset
 * `coordinates_public`.
 */
export function UserProfileSheet() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { user } = useGlobalAuth();
  const target = useProfileSheetStore((s) => s.target);
  const close = useProfileSheetStore((s) => s.close);
  const setFilterProfile = useUserFilterProfileStore((s) => s.setProfile);
  const [reportOpen, setReportOpen] = useState(false);
  const requestBlock = useBlockStore((s) => s.requestBlock);
  const isHidden = useBlockStore((s) => !!target?.id && s.hiddenIds.has(target.id));

  const userId = target?.id ?? null;
  const isOwn = !!userId && userId === user?.id;
  const { profile, stats } = usePublicProfile(userId);

  const name = profile?.name || target?.name || t("interactions.user", "Användare");
  const firstName = name.split(" ")[0];
  const ownerOf = possessive(firstName, i18n.language?.startsWith("en") ?? false);
  const avatar = profile?.avatar ?? target?.avatar;

  const showPosts = () => {
    if (!userId) return;
    setFilterProfile({ id: userId, name, avatar, location: profile?.city });
    close();
    navigate(`/feed?user=${userId}`);
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
  };

  return (
    <>
      <Sheet open={!!target} onOpenChange={(open) => { if (!open) close(); }}>
        <SheetContent
          side="bottom"
          className="max-w-md mx-auto rounded-t-2xl max-h-[90dvh] overflow-y-auto"
          // The block confirmation and the report dialog open on top of this
          // sheet; their clicks/focus count as "outside" and would close it.
          onInteractOutside={(e) => {
            if (reportOpen || useBlockStore.getState().pending) e.preventDefault();
          }}
          onFocusOutside={(e) => {
            if (reportOpen || useBlockStore.getState().pending) e.preventDefault();
          }}
        >
          <SheetHeader>
            <SheetTitle className="sr-only">{name}</SheetTitle>
            <SheetDescription className="sr-only">{t("profile.popup_description", "Profil")}</SheetDescription>
          </SheetHeader>

          <div className="flex flex-col items-center gap-2 pt-2 pb-2">
            {userId && (
              <PublicProfileHeader userId={userId} name={name} avatar={avatar} profile={profile} stats={stats} />
            )}

            {userId && !isHidden && (
              <div className="mt-3 w-full">
                <ProfilePostGrid
                  userId={userId}
                  onNavigate={close}
                  onShowAll={isOwn ? showPosts : undefined}
                  showSaved={isOwn}
                  totalCount={stats?.totalPosts}
                />
              </div>
            )}

            <div className="mt-3 flex w-full flex-col gap-2">
              {isOwn ? (
                <Button
                  className="w-full"
                  onClick={() => { close(); navigate("/profile/edit"); }}
                >
                  {t("profile.edit_profile")}
                </Button>
              ) : (
                <Button className="w-full" onClick={showPosts}>
                  {stats
                    ? t("profile.view_all_posts_count", "Visa alla {{name}} inlägg ({{count}})", {
                        name: ownerOf,
                        count: stats.totalPosts,
                      })
                    : t("profile.view_all_posts", "Visa alla {{name}} inlägg", { name: ownerOf })}
                </Button>
              )}
              <Button variant="ghost" className="w-full" onClick={close}>
                {t("common.close", "Stäng")}
              </Button>
              {!isOwn && user && userId && (
                <div className="flex justify-center gap-4 pt-1 text-xs">
                  <button
                    type="button"
                    className="text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() => setReportOpen(true)}
                  >
                    {t("blocking.report_user", { name: firstName })}
                  </button>
                  {!isHidden && (
                    <button
                      type="button"
                      className="text-destructive underline-offset-2 hover:underline"
                      onClick={() => {
                        // The sheet stays open under the dialog, whether the
                        // block is confirmed or cancelled.
                        requestBlock({ id: userId, name });
                      }}
                    >
                      {t("blocking.menu_block", { name: firstName })}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <ReportPostDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        reportedUserId={userId}
        reportedUserName={name}
      />

    </>
  );
}
