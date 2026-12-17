
import React from "react";
import { useToast } from "@/hooks/use-toast";
import { useNavigate } from "react-router-dom";
import { useAuthCheck } from "../item/utils/authCheck";
import { useTranslation } from "react-i18next";
import { SHARE_ORIGIN } from "@/lib/shareOrigin";
import { shareLink } from "@/lib/shareLink";

export const useItemActions = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const { checkAuth } = useAuthCheck();
  const { t } = useTranslation();

  const handleMessage = async (e: React.MouseEvent, itemId?: string, ownerId?: string) => {
    if (!await checkAuth("message the owner")) {
      e.preventDefault();
      return;
    }
  };

  const handleShare = async (itemId?: string) => {
    if (!await checkAuth("share this item")) return;
    const url = itemId
      ? `${SHARE_ORIGIN}/item/${itemId}`
      : window.location.href;
    try {
      const result = await shareLink({ title: t('interactions.share_title', 'Kolla in det här i PIF'), url });
      if (result !== 'unavailable') return;
      await navigator.clipboard.writeText(url);
      toast({
        title: t('interactions.link_copied', 'Länk kopierad till urklipp!'),
      });
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return;
      toast({
        title: t('interactions.sharing_failed', 'Kunde inte dela'),
        description: url,
        variant: "destructive",
      });
    }
  };

  const handleReport = async () => {
    if (!await checkAuth("report this item")) return;
  };

  return { handleMessage, handleShare, handleReport };
};
