
import { useCallback, useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useTranslation } from 'react-i18next';
import { SHARE_ORIGIN } from '@/lib/shareOrigin';
import { shareLink } from '@/lib/shareLink';

export const useItemSharing = (itemId: string) => {
  const { toast } = useToast();
  const { t } = useTranslation();
  const [isSharing, setIsSharing] = useState(false);

  const handleShare = useCallback(async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    const shareUrl = `${SHARE_ORIGIN}/item/${itemId}`;
    setIsSharing(true);

    try {
      // Native apps and mobile browsers: the system share sheet
      const result = await shareLink({ title: t('interactions.share_title', 'Kolla in det här i PIF'), url: shareUrl });
      if (result !== 'unavailable') return;

      // Desktop: copy to clipboard silently
      await navigator.clipboard.writeText(shareUrl);
    } catch (error) {
      // User cancelled native share — silent
      if ((error as Error)?.name === 'AbortError') return;

      console.error('Error sharing:', error);
      toast({
        title: t('interactions.sharing_failed', 'Kunde inte dela'),
        description: shareUrl,
        variant: 'destructive',
      });
    } finally {
      setIsSharing(false);
    }
  }, [itemId, toast, t]);

  return {
    isSharing,
    handleShare,
  };
};
