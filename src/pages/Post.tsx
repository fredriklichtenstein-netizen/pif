
import React, { Suspense } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Loader2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { MainNav } from "@/components/MainNav";
import { MainHeader } from "@/components/layout/MainHeader";
import { useTranslation } from "react-i18next";
import { useModerationStore } from "@/stores/moderationStore";

// Lazy load the PostForm component
const PostForm = React.lazy(() => import("@/components/post/PostForm"));

const Post = () => {
  const { session, loading: authLoading } = useAuth();
  const { t } = useTranslation();
  const suspended = useModerationStore((s) => s.suspended);
  const suspensionReason = useModerationStore((s) => s.suspensionReason);

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  // Redirect to auth page if not logged in
  if (!session) {
    return <Navigate to="/auth" replace />;
  }

  return (
    <div className="min-h-screen flex flex-col">
      <MainHeader />
      <div className="flex-1">
        {suspended ? (
          // A suspended account can't post (D6): say so before the form.
          <div className="container max-w-3xl mx-auto px-4 pt-8 space-y-3">
            <h1 className="text-xl font-semibold">{t("moderation.suspended_title")}</h1>
            <p className="text-muted-foreground">{t("moderation.suspended_body")}</p>
            {suspensionReason && (
              <p className="text-muted-foreground">{t("moderation.suspended_reason", { reason: suspensionReason })}</p>
            )}
            <p className="text-muted-foreground">{t("moderation.suspended_contact")}</p>
          </div>
        ) : (
        <Suspense fallback={
          // Matches PostFormContainer's max-w-3xl so the skeleton doesn't
          // visibly jump in width once PostForm finishes lazy-loading.
          <div className="container max-w-3xl mx-auto px-4 pt-4">
            <Skeleton className="h-[70vh] w-full rounded-lg" />
          </div>
        }>
          <PostForm />
        </Suspense>
        )}
      </div>
      <MainNav />
    </div>
  );
};

export default Post;
