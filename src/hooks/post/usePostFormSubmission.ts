
import { useState } from "react";
import { ensureTermsAccepted } from "@/stores/termsStore";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import type { PostFormData } from "@/types/post";
import { DEMO_MODE } from "@/config/demoMode";
import { useDemoPostsStore } from "@/stores/demoPostsStore";
import { DEMO_USER } from "@/data/mockUser";
import { useTranslation } from "react-i18next";
import { clearPostsCache } from "@/services/posts/optimized";
import { buildItemFields } from "@/services/items/itemFields";
import { saveItemPlaces } from "@/services/items/places";
import { DRAFTS_QUERY_KEY, draftErrorKey, publishDraft, saveDraft } from "@/services/drafts";
import { DRAFTS_FEED_PATH, feedPostPath } from "@/lib/feedLinks";

export function usePostFormSubmission(initialData?: any) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const queryClient = useQueryClient();
  const addDemoPost = useDemoPostsStore((state) => state.addPost);
  const updateDemoPost = useDemoPostsStore((state) => state.updatePost);
  const { t } = useTranslation();

  const handleSubmit = async (formData: PostFormData) => {
    if (DEMO_MODE) {
      if (!formData.title || !formData.category || !formData.coordinates || formData.images.length === 0) {
        return;
      }

      setIsSubmitting(true);
      
      try {
        await new Promise(resolve => setTimeout(resolve, 500));
        
        if (initialData?.id) {
          updateDemoPost(initialData.id, formData);
        } else {
          addDemoPost(formData, {
            id: DEMO_USER.id,
            name: DEMO_USER.user_metadata?.full_name || "Demo User",
            avatar: DEMO_USER.user_metadata?.avatar_url || "",
          });
          
        }
        
        navigate("/feed");
      } catch (error) {
        console.error("Error in demo submission:", error);
      } finally {
        setIsSubmitting(false);
      }
      return;
    }
    
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) {
      toast({
        title: t('post.not_logged_in'),
        description: t('post.not_logged_in_description'),
        variant: "destructive",
      });
      navigate("/auth");
      return;
    }
    
    if (!formData.title || !formData.category || !formData.condition || !formData.coordinates || formData.images.length === 0) {
      toast({
        title: t('post.required_fields_missing'),
        description: t('post.required_fields_description'),
        variant: "destructive",
      });
      return;
    }

    // A new post (or publishing a draft) needs the current terms; editing an
    // existing post doesn't.
    if (!initialData?.id && !ensureTermsAccepted()) return;

    setIsSubmitting(true);

    try {
      const insertData = {
        ...buildItemFields(formData),
        pif_status: 'active',
        user_id: user.id,
      } as any;
      let result;
      // The post's id, so the publisher lands on it in the feed.
      let itemId: number | string | null = null;
      if (initialData?.draftId) {
        // Publishing an existing draft: save the latest form state (clearing
        // any schedule), then let publish_draft move it into items.
        try {
          await saveDraft(formData, initialData.draftId, null);
          itemId = await publishDraft(initialData.draftId);
          result = { error: null };
        } catch (draftError) {
          result = { error: draftError as any };
        }
        queryClient.invalidateQueries({ queryKey: DRAFTS_QUERY_KEY });
      } else if (initialData?.id) {
        result = await supabase
          .from("items")
          .update(insertData)
          .eq("id", initialData.id);
        itemId = initialData.id;
      } else {
        result = await (supabase
          .from("items") as any)
          .insert([insertData])
          .select("id")
          .single();
        itemId = result.data?.id ?? null;
      }
      if (result.error) {
        console.error("Supabase error details:", {
          message: result.error.message,
          details: result.error.details,
          hint: result.error.hint,
          code: result.error.code
        });
        throw result.error;
      }
      // Extra places (Trello #148). A draft carried them into publish_draft
      // already. The post itself is saved, so a failure here only warns.
      if (!initialData?.draftId && itemId != null && formData.extraPlaces
          && (initialData?.id || formData.extraPlaces.length > 0)) {
        try {
          await saveItemPlaces(itemId, formData.extraPlaces);
        } catch (placesError) {
          console.error("Saving extra places failed:", placesError);
          toast({ title: t('post.places_save_failed'), variant: "destructive" });
        }
      }
      // Clear secondary feed caches before invalidating; otherwise the
      // publisher can navigate to /feed and get a stale cached first page
      // before the INSERT realtime event is observed there.
      clearPostsCache();
      await queryClient.invalidateQueries({ queryKey: ['posts'] });


      navigate(itemId != null ? feedPostPath(itemId) : "/feed");
    } catch (error: any) {
      console.error("Error in handleSubmit:", {
        message: error.message,
        details: error.details,
        hint: error.hint,
        code: error.code,
        stack: error.stack
      });
      
      let errorMessage = t('post.error_saving');
      
      const draftKey = draftErrorKey(error);
      if (draftKey) {
        errorMessage = t(draftKey);
      } else if (error.message?.includes('invalid input syntax for type point')) {
        errorMessage = t('post.error_location');
      } else if (error.message) {
        errorMessage = error.message;
      }
      
      toast({
        title: t('post.error'),
        description: errorMessage,
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  /**
   * Saves the form as a draft (new or existing). With `scheduledAt`, the
   * draft is also scheduled; the database rejects a schedule unless the
   * draft is complete and the time is within the allowed window.
   */
  const saveAsDraft = async (
    formData: PostFormData,
    scheduledAt?: Date | null,
    navigateTo: string = DRAFTS_FEED_PATH,
  ): Promise<boolean> => {
    if (DEMO_MODE) return false;
    const hasContent =
      formData.title.trim() !== "" || formData.description.trim() !== "" || formData.images.length > 0;
    // The form only offers saving a draft once it has content.
    if (!hasContent) return false;

    setIsSubmitting(true);
    try {
      await saveDraft(formData, initialData?.draftId ?? null, scheduledAt);
      await queryClient.invalidateQueries({ queryKey: DRAFTS_QUERY_KEY });
      // No toast: the drafts view shows the draft and its schedule badge.
      navigate(navigateTo);
      return true;
    } catch (error: any) {
      console.error("Error saving draft:", error);
      const key = draftErrorKey(error);
      toast({
        title: t('post.error'),
        description: key ? t(key) : t('drafts.error_saving'),
        variant: "destructive",
      });
      return false;
    } finally {
      setIsSubmitting(false);
    }
  };

  return {
    isSubmitting,
    handleSubmit,
    saveAsDraft,
  };
}
