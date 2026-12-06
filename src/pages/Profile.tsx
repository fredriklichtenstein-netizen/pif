
import { useEffect, useState } from "react";
import { Card } from "@/components/ui/card";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Link, useNavigate } from "react-router-dom";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { Settings } from "lucide-react";
import { PublicProfileHeader, usePublicProfile } from "@/components/profile/PublicProfileHeader";
import { MainNav } from "@/components/MainNav";
import { DEMO_MODE } from "@/config/demoMode";
import { DEMO_PROFILE } from "@/data/mockProfiles";
import { useTranslation } from "react-i18next";
import { useCachedProfile } from "@/hooks/profile/useCachedProfile";
import { ProfilePostGrid } from "@/components/profile/ProfilePostGrid";
import { useUserFilterProfileStore } from "@/stores/userFilterProfileStore";

// Mirror PrivateRoute: never let an unresolved auth state spin forever.
const PROFILE_AUTH_TIMEOUT_MS = 5000;


function formatPublicName(profile: any) {
  if (!profile.first_name) return "";
  return `${profile.first_name} ${profile.last_name || ""}`.trim();
}

const Profile = () => {
  const { user, isLoading: authLoading } = useGlobalAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setFilterProfile = useUserFilterProfileStore((s) => s.setProfile);

  const { profile: liveProfile, isLoading: profileLoading } = useCachedProfile(user?.id);
  const profileData = DEMO_MODE ? DEMO_PROFILE : liveProfile;
  const profile = profileData || user || null;

  // The top of the page is the profile as others see it (same as the popup).
  const { profile: publicProfile, stats } = usePublicProfile(DEMO_MODE ? null : user?.id ?? null);

  const loading = !DEMO_MODE && profileLoading && !profileData;

  // Safety timeout — if auth never resolves (e.g. orphaned tab from email-app
  // in-app-browser handoff), stop showing the loader and fall through to the
  // "auth_required" card so the user can sign in.
  const [bailOut, setBailOut] = useState(false);
  useEffect(() => {
    if (!authLoading) {
      setBailOut(false);
      return;
    }
    const timer = window.setTimeout(() => setBailOut(true), PROFILE_AUTH_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [authLoading]);

  if ((authLoading && !bailOut) || loading) {
    return (
      <div className="min-h-screen-dvh flex items-center justify-center bg-gray-50">
        <span className="text-muted-foreground">{t('profile.loading')}</span>
      </div>
    );
  }


  if (!profile) {
    return (
      <div className="min-h-screen-dvh bg-gray-50 flex items-center justify-center">
        <Card className="flex flex-col items-center p-8 gap-4 max-w-md">
          <AlertCircle className="h-12 w-12 text-amber-500" />
          <div className="text-xl font-bold">{t('profile.auth_required')}</div>
          <div className="text-muted-foreground text-center">{t('profile.sign_in_to_view')}</div>
          <Link to="/auth">
            <Button>{t('profile.sign_in')}</Button>
          </Link>
        </Card>
      </div>
    );
  }

  const currentAvatarUrl = profileData?.avatar_url || null;
  const displayName = formatPublicName(profileData || profile);

  return (
    <>
      <div className="min-h-screen-dvh bg-gray-50 py-8 px-2 flex flex-col items-center pb-20">
        <div className="w-full max-w-3xl mx-auto">
          <Card className="p-6 mb-6 flex flex-col items-center shadow rounded-xl">
            <PublicProfileHeader
              userId={user?.id ?? ""}
              name={publicProfile?.name || displayName || t('common.user')}
              avatar={publicProfile?.avatar ?? currentAvatarUrl}
              profile={publicProfile}
              stats={stats}
            />
            <div className="mt-6 flex gap-3">
              <Link to="/profile/edit">
                <Button variant="outline" size="sm" className="flex items-center gap-2">
                  <Settings size={16} />
                  {t('profile.edit_profile')}
                </Button>
              </Link>
              <Link to="/account-settings">
                <Button variant="outline" size="sm">{t('profile.account_settings')}</Button>
              </Link>
            </div>
          </Card>
          {user?.id && !DEMO_MODE && (
            <Card className="p-4 mb-6 shadow rounded-xl">
              <ProfilePostGrid
                userId={user.id}
                showSaved
                onShowAll={() => {
                  setFilterProfile({
                    id: user.id,
                    name: displayName,
                    avatar: currentAvatarUrl ?? undefined,
                    location: (profileData as any)?.city ?? undefined,
                  });
                  navigate(`/feed?user=${user.id}`);
                }}
              />
            </Card>
          )}
        </div>
      </div>
      <MainNav />
    </>
  );
};

export default Profile;
