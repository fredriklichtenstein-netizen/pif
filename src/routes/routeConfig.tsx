
import { Navigate } from "react-router-dom";
import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import { PrivateRoute } from "@/components/auth/PrivateRoute";
import { OnboardingGate } from "@/components/auth/OnboardingGate";
import i18n from "@/i18n";
import { DRAFTS_FEED_PATH } from "@/lib/feedLinks";
import { autoRecoverOnce, refreshAssetsAndReload } from "@/lib/assetRecovery";

const LoadingFallback = () => (
  <div className="flex flex-col items-center justify-center min-h-[60vh]">
    <Loader2 className="h-8 w-8 animate-spin text-primary mb-4" />
    <p className="text-muted-foreground">{i18n.t('interactions.loading')}</p>
  </div>
);

let lastLoadError: unknown;

const ErrorFallback = () => (
  <div className="flex flex-col items-center justify-center min-h-[60vh] p-4">
    <p className="text-destructive font-semibold mb-2">{i18n.t('interactions.failed_load_page')}</p>
    <button 
      onClick={() => void refreshAssetsAndReload(lastLoadError)}
      className="mt-2 px-4 py-2 bg-primary text-primary-foreground rounded"
    >
      {i18n.t('interactions.try_again')}
    </button>
  </div>
);

const enhancedLazy = (importFn: () => Promise<any>) => {
  return lazy(() => 
    importFn()
      .catch(error => {
        console.error("Failed to load component:", error);
        lastLoadError = error;
        // Usually a cached HTML copy in place of the chunk after a deploy:
        // refetch the assets past the cache and reload (once a minute at most).
        if (autoRecoverOnce(error)) return { default: LoadingFallback };
        return { default: ErrorFallback };
      })
  );
};

const Home = enhancedLazy(() => import("@/pages/Home"));
const Map = enhancedLazy(() => import("@/pages/Map"));
const Messages = enhancedLazy(() => import("@/pages/Messages"));
const Post = enhancedLazy(() => import("@/pages/Post"));
const PostEdit = enhancedLazy(() => import("@/pages/PostEdit"));
const DraftEdit = enhancedLazy(() => import("@/pages/DraftEdit"));
const Profile = enhancedLazy(() => import("@/pages/Profile"));
const Feed = enhancedLazy(() => import("@/pages/Feed"));
const AccountSettings = enhancedLazy(() => import("@/pages/AccountSettings"));
const Auth = enhancedLazy(() => import("@/pages/Auth"));
const EmailConfirmation = enhancedLazy(() => import("@/pages/EmailConfirmation"));
const ResetPassword = enhancedLazy(() => import("@/pages/ResetPassword"));
const CreateProfile = enhancedLazy(() => import("@/pages/CreateProfile"));
const ProfileEdit = enhancedLazy(() => import("@/pages/ProfileEdit"));
const NotFound = enhancedLazy(() => import("@/pages/NotFound"));
const PostRedirect = enhancedLazy(() => import("@/pages/PostRedirect"));
const Privacy = enhancedLazy(() => import("@/pages/Privacy"));
const Terms = enhancedLazy(() => import("@/pages/Terms"));
const ChildSafety = enhancedLazy(() => import("@/pages/ChildSafety"));
const DeleteAccountInfo = enhancedLazy(() => import("@/pages/DeleteAccountInfo"));
const Moderation = enhancedLazy(() => import("@/pages/Moderation"));

const withSuspense = (Component: React.ComponentType) => (
  <Suspense fallback={<LoadingFallback />}>
    <Component />
  </Suspense>
);

const gated = (element: React.ReactNode) => <OnboardingGate>{element}</OnboardingGate>;

export const publicRoutes = [
  { path: "/", element: gated(withSuspense(Home)) },
  { path: "/feed", element: gated(withSuspense(Feed)) },
  { path: "/map", element: gated(withSuspense(Map)) },
  { path: "/auth", element: withSuspense(Auth) },
  { path: "/email-confirmation", element: withSuspense(EmailConfirmation) },
  { path: "/reset-password", element: withSuspense(ResetPassword) },
  { path: "/item/:id", element: withSuspense(PostRedirect) },
  { path: "/share/:id", element: withSuspense(PostRedirect) },
  { path: "/privacy", element: withSuspense(Privacy) },
  { path: "/villkor", element: withSuspense(Terms) },
  { path: "/terms", element: <Navigate to="/villkor" replace /> },
  { path: "/barnsakerhet", element: withSuspense(ChildSafety) },
  { path: "/child-safety", element: <Navigate to="/barnsakerhet" replace /> },
  { path: "/radera-konto", element: withSuspense(DeleteAccountInfo) },
  { path: "/delete-account", element: <Navigate to="/radera-konto" replace /> },
  { path: "*", element: withSuspense(NotFound) },
];

export const privateRoutes = [
  { 
    path: "/messages", 
    element: <PrivateRoute>{withSuspense(Messages)}</PrivateRoute>
  },
  { 
    path: "/post", 
    element: <PrivateRoute>{withSuspense(Post)}</PrivateRoute>
  },
  { 
    path: "/post/edit/:id", 
    element: <PrivateRoute>{withSuspense(PostEdit)}</PrivateRoute>
  },
  {
    path: "/post/draft/:id",
    element: <PrivateRoute>{withSuspense(DraftEdit)}</PrivateRoute>
  },
  {
    // Old drafts page, still the target of earlier emails/notifications.
    path: "/drafts",
    element: <Navigate to={DRAFTS_FEED_PATH} replace />
  },
  { 
    path: "/profile", 
    element: <PrivateRoute>{withSuspense(Profile)}</PrivateRoute>
  },
  {
    path: "/moderering",
    element: <PrivateRoute>{withSuspense(Moderation)}</PrivateRoute>
  },
  { 
    path: "/account-settings", 
    element: <PrivateRoute>{withSuspense(AccountSettings)}</PrivateRoute>
  },
  { 
    path: "/create-profile", 
    element: <PrivateRoute>{withSuspense(CreateProfile)}</PrivateRoute>
  },
  { 
    path: "/profile/edit", 
    element: <PrivateRoute>{withSuspense(ProfileEdit)}</PrivateRoute>
  },
];
