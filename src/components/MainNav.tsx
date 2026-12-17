import { House, Map, MessageSquare, LogIn } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { AvatarImage } from "@/components/ui/optimized-image";
import { useTranslation } from 'react-i18next';
import { useCachedProfile } from "@/hooks/profile/useCachedProfile";
import { useCachedAvatarSrc } from "@/hooks/profile/useCachedAvatarSrc";
import { useNotifications } from "@/hooks/useNotifications";
import { useUnreadMessagesCount } from "@/hooks/useUnreadMessagesCount";
import { resolveDisplayName } from "@/utils/displayName";
import { FeedbackButton } from "@/components/feedback/FeedbackTab";
import { useEffect } from "react";
import { setAppBadge } from "@/native/appBadge";

export function MainNav() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, initialized } = useGlobalAuth();
  const { t } = useTranslation();
  const { profile: cachedProfile } = useCachedProfile(user?.id);
  const avatarUrl = useCachedAvatarSrc(cachedProfile?.avatar_url ?? null);
  const {
    unreadCount: unreadNotifications,
    isLoading: notificationsLoading,
    fetchError: notificationsError,
  } = useNotifications();
  const { unreadMessagesCount, hasFreshLastRead } = useUnreadMessagesCount();
  const combinedUnread = user ? unreadNotifications + unreadMessagesCount : 0;

  // App icon badge (Trello #162): same number as the Inbox badge below. Only
  // once both counts have loaded, so a launch doesn't wipe the push's badge
  // with a provisional 0; signing out clears it.
  const badgeReady = initialized && (!user || (!notificationsLoading && !notificationsError && hasFreshLastRead));
  useEffect(() => {
    if (badgeReady) void setAppBadge(combinedUnread);
  }, [badgeReady, combinedUnread]);

  const isActive = (path: string) => location.pathname === path;
  const isProfileActive = isActive("/profile") || isActive("/account-settings");
  const isPostActive = isActive("/post");

  const currentFullPath = `${location.pathname}${location.search}${location.hash}`;

  const handleAuthRequiredClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!user) {
      e.preventDefault();
      navigate("/auth", { state: { from: currentFullPath } });
    }
  };

  const emailPrefix = user?.email ? user.email.split('@')[0] : '';
  const displayName = user ? resolveDisplayName(cachedProfile, emailPrefix) : '';

  // flex-auto, not flex-1: items share the width by their label's length, so
  // a longer label gets the room it needs when the bar is narrowed for the
  // feedback button (all five fit at 375 px).
  const itemBase = "flex flex-col items-center justify-center gap-0.5 flex-auto min-w-0 py-1";
  const activeColor = "text-primary";
  const inactiveColor = "text-muted-foreground";

  return (
    <nav
      data-fixed-bottom
      // A floating pill inset equally from the sides and the bottom
      // (Fredrik, 2026-11-16: shape and edge distances after Instagram's bar).
      // 22px all round on phones with a home indicator, 12px from the bottom
      // on screens without one.
      // Signed in, the Feedback button sits on a second bar of the same height
      // and shape behind the main one, spanning the full width (same 22px
      // insets), so its right end shows past the main bar (Fredrik, 2026-11-29).
      className={
        user
          ? "fixed left-1/2 -translate-x-1/2 z-50 flex items-stretch w-[calc(100%-2.75rem)] max-w-[calc(28rem+58px)]"
          : "fixed left-1/2 -translate-x-1/2 z-50 w-[calc(100%-2.75rem)] max-w-md"
      }
      style={{ bottom: "max(0.75rem, calc(env(safe-area-inset-bottom) - 0.75rem))" }}
      aria-label={t('nav.explore_more', 'Navigation')}
    >
      {user && (
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full bg-background/90 backdrop-blur-md border border-black/5 shadow-[0_6px_24px_rgba(0,0,0,0.14)]"
        />
      )}
      <div className="relative flex-1 min-w-0 bg-background/90 backdrop-blur-md border border-black/5 rounded-full shadow-[0_6px_24px_rgba(0,0,0,0.14)] px-2 py-2 flex items-center">

        <Link
          to="/feed"
          data-tour="nav-feed"
          className={`${itemBase} ${isActive("/feed") ? activeColor : inactiveColor}`}
        >
          <House size={22} />
          <span className="text-[10px] leading-none">{t('nav.pifs')}</span>
        </Link>

        <Link
          to="/map"
          data-tour="nav-map"
          className={`${itemBase} ${isActive("/map") ? activeColor : inactiveColor}`}
        >
          <Map size={22} />
          <span className="text-[10px] leading-none">{t('nav.map')}</span>
        </Link>

        <Link
          to="/post"
          data-tour="nav-post"
          onClick={handleAuthRequiredClick}
          className={`${itemBase} ${isPostActive ? activeColor : inactiveColor}`}
        >
          <span className="w-[22px] h-[22px] rounded-full overflow-hidden flex items-center justify-center bg-background">
            <img
              src="/lovable-uploads/53620c2b-b959-4ef7-9b15-68f286e62757.png"
              alt=""
              aria-hidden="true"
              className="w-full h-full object-cover"
            />
          </span>
          <span className="text-[10px] leading-none">{t('nav.post')}</span>
        </Link>

        <Link
          // From another page: /messages reopens the chat that was open (C17).
          // Already in the inbox: back to the thread list.
          to={isActive("/messages") ? "/messages?tab=list" : "/messages"}
          data-tour="nav-messages"
          onClick={handleAuthRequiredClick}
          className={`${itemBase} ${isActive("/messages") ? activeColor : inactiveColor}`}
        >
          <span className="relative">
            <MessageSquare size={22} />
            {combinedUnread > 0 && (
              <span className="absolute -top-1 -right-2 rounded-full bg-primary text-primary-foreground text-[10px] font-medium px-1.5 py-0.5 min-w-[18px] text-center leading-none">
                {combinedUnread > 99 ? "99+" : combinedUnread}
              </span>
            )}
          </span>
          <span className="text-[10px] leading-none">{t('nav.messages')}</span>
        </Link>

        <Link
          to={initialized && !user ? "/auth" : "/profile"}
          data-tour="nav-profile"
          state={initialized && !user ? { from: currentFullPath } : undefined}
          className={`${itemBase} ${isProfileActive ? activeColor : inactiveColor}`}
        >
          {user ? (
            <div className="w-[22px] h-[22px] rounded-full overflow-hidden">
              <AvatarImage
                src={avatarUrl ?? undefined}
                alt={displayName}
                size={22}
                className="w-full h-full object-cover"
              />
            </div>
          ) : (
            <LogIn size={22} />
          )}
          <span className="text-[10px] leading-none truncate max-w-full">
            {user ? t('nav.profile') : t('nav.sign_in', 'Sign in')}
          </span>
        </Link>
      </div>
      {user && (
        <div data-tour="nav-feedback" className="relative flex w-[58px] shrink-0 items-center justify-center">
          <FeedbackButton />
        </div>
      )}
    </nav>
  );
}
