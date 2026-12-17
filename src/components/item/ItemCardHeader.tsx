
import { MapPin, MoreVertical } from "lucide-react";
import { AvatarImage } from "../ui/optimized-image";
import { Button } from "../ui/button";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "../ui/dropdown-menu";
import { ProfileLink } from "@/components/profile/ProfileLink";
import { useToast } from "@/hooks/use-toast";
import { useNavigate } from "react-router-dom";
import { useTranslation } from 'react-i18next';
import { useState } from "react";
import { SimpleDeleteDialog } from "./delete/SimpleDeleteDialog";
import { MarkGivenAwayDialog } from "./MarkGivenAwayDialog";
import { BookmarkPlus, BookmarkCheck, Flag, Archive, Trash2, Pencil, RotateCcw, CheckCircle2 } from "lucide-react";
import { useItemSharing } from "@/hooks/item/useItemSharing";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { clearPostsCache } from "@/services/posts/optimized";
import { formatRelativeTime } from "@/utils/formatDate";
import { BlockUserMenuItem } from "@/components/blocking/BlockUserMenuItem";
import { keepItemOpen } from "@/lib/keepItemOpen";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** The owner can undo a completion within this many days (Trello #161). */
const UNDO_COMPLETION_DAYS = 30;

interface ItemCardHeaderProps {
  postedBy: {
    id?: string;
    name: string;
    avatar?: string;
  };
  itemId: string | number;
  itemTitle?: string;
  /** ISO timestamp of when the post was published — rendered as a
   *  relative time ("2h ago") next to the distance badge. Trello: "Sort
   *  the feed on distance and/or on published time" / "Display published
   *  time stamp at the top of every post." */
  createdAt?: string;
  distanceText?: string;
  /** Which of the post's places the distance is to (0 = main; Trello #148). */
  mapPlace?: number;
  location?: string;
  coordinates?: {
    lat: number;
    lng: number;
  };
  isOwner: boolean;
  isBookmarked: boolean;
  isArchived?: boolean;
  /** Completed (handed over, or given away outside the app). */
  isCompleted?: boolean;
  itemType?: "offer" | "request";
  /** Set once the stale-item reminder cron has sent at least one nudge; shows the "keep open" action. */
  staleReminderStage?: number;
  /** items.completed_at; "Ångra piffad/uppfylld" is offered for 30 days after it. */
  completedAt?: string;
  handleBookmark?: () => void;
  handleShare?: () => void;
  handleReport?: (e: React.MouseEvent) => void;
  handleEdit?: () => void;
  handleDeleteClick?: () => void;
  onDeleteSuccess?: () => void;
}

export function ItemCardHeader({
  postedBy,
  itemId,
  itemTitle,
  createdAt,
  distanceText,
  mapPlace = 0,
  location,
  coordinates,
  isOwner,
  isBookmarked,
  isArchived = false,
  isCompleted = false,
  itemType,
  staleReminderStage = 0,
  completedAt,
  handleBookmark,
  handleShare,
  handleReport,
  handleEdit,
  handleDeleteClick,
  onDeleteSuccess
}: ItemCardHeaderProps) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { session } = useGlobalAuth();
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showGivenAwayDialog, setShowGivenAwayDialog] = useState(false);
  const isWish = itemType === "request";
  const [isRestoring, setIsRestoring] = useState(false);
  const [isKeepingOpen, setIsKeepingOpen] = useState(false);
  const [showUndoDialog, setShowUndoDialog] = useState(false);
  const [isUndoing, setIsUndoing] = useState(false);
  const completedAtMs = completedAt ? new Date(completedAt).getTime() : NaN;
  const canUndoCompletion =
    isOwner &&
    isCompleted &&
    !isArchived &&
    !isNaN(completedAtMs) &&
    Date.now() - completedAtMs < UNDO_COMPLETION_DAYS * 24 * 60 * 60 * 1000;
  const { handleShare: shareItem } = useItemSharing(String(itemId));
  const isAuthenticated = !!session?.user;
  const queryClient = useQueryClient();

  // Guard against an unparseable/missing timestamp rather than letting
  // formatRelativeTime(new Date(undefined)) render "Invalid Date".
  const parsedCreatedAt = createdAt ? new Date(createdAt) : null;
  const timeText =
    parsedCreatedAt && !isNaN(parsedCreatedAt.getTime())
      ? formatRelativeTime(parsedCreatedAt)
      : null;

  const handleRestoreClick = async () => {
    if (isRestoring) return;
    setIsRestoring(true);
    try {
      const numericId = typeof itemId === 'number' ? itemId : parseInt(String(itemId), 10);
      const { error: rpcError } = await (supabase as any).rpc('restore_item', { p_item_id: numericId });
      if (rpcError) {
        const { error: updateError } = await (supabase
          .from('items')
          .update({ pif_status: 'active', archived_at: null, archived_reason: null } as any) as any)
          .eq('id', numericId);
        if (updateError) throw updateError;
      }
      try {
        clearPostsCache();
        queryClient.removeQueries({ queryKey: ['posts', 'optimized'] });
        queryClient.invalidateQueries({ queryKey: ['posts'] });
      } catch (e) { console.error('feed cache invalidation failed', e); }
      try {
        document.dispatchEvent(new CustomEvent('item-operation-success', {
          detail: { itemId: numericId, operationType: 'restore' },
        }));
        document.dispatchEvent(new CustomEvent('item-operation-undone', {
          detail: { itemId: numericId, operationType: 'archive' },
        }));
      } catch (e) { console.error('dispatch restore failed', e); }
      toast({ title: t('ui.republished') });
      onDeleteSuccess?.();
    } catch (err: any) {
      console.error('Restore failed', err);
      const blocked = /moderator_archived/.test(String(err?.message ?? ''));
      toast({
        title: t('ui.republish_failed'),
        description: blocked ? t('moderation.republish_blocked') : err?.message,
        variant: 'destructive',
      });
    } finally {
      setIsRestoring(false);
    }
  };
  
  const handleUndoCompletion = async () => {
    if (isUndoing) return;
    setIsUndoing(true);
    try {
      const numericId = typeof itemId === 'number' ? itemId : parseInt(String(itemId), 10);
      const { error } = await (supabase as any).rpc('undo_completion', { p_item_id: numericId });
      if (error) throw error;
      try {
        clearPostsCache();
        queryClient.removeQueries({ queryKey: ['posts', 'optimized'] });
        queryClient.invalidateQueries({ queryKey: ['posts'] });
        document.dispatchEvent(new CustomEvent('item-operation-success', {
          detail: { itemId: numericId, operationType: 'restore' },
        }));
        window.dispatchEvent(new CustomEvent('pif:conversations-refresh'));
      } catch (e) { console.error('undo completion refresh failed', e); }
      toast({ title: t(isWish ? 'ui.undo_completion_done_wish' : 'ui.undo_completion_done_pif') });
      setShowUndoDialog(false);
      onDeleteSuccess?.();
    } catch (err: any) {
      console.error('Undo completion failed', err);
      const expired = /undo_window_expired/.test(String(err?.message ?? ''));
      toast({
        title: t('ui.undo_completion_failed'),
        description: expired ? t('ui.undo_completion_expired') : err?.message,
        variant: 'destructive',
      });
    } finally {
      setIsUndoing(false);
    }
  };

  const handleKeepOpenClick = async () => {
    if (isKeepingOpen) return;
    setIsKeepingOpen(true);
    try {
      const result = await keepItemOpen(itemId);
      if (result === 'error') throw new Error();
      toast({ title: t(result === 'kept' ? 'ui.kept_open' : 'ui.keep_open_inactive') });
    } catch (err: any) {
      console.error('Keep open failed', err);
      toast({ title: t('ui.keep_open_failed'), description: err?.message, variant: 'destructive' });
    } finally {
      setIsKeepingOpen(false);
    }
  };

  const handleBookmarkClick = async () => {
    // Check authentication
    if (!handleBookmark) return;
    
    handleBookmark();
  };

  const handleReportClick = async () => {
    if (!handleReport) return;
    
    handleReport({} as React.MouseEvent);
  };
  
  const handleLocalDeleteClick = () => {
    setShowDeleteDialog(true);
  };

  
  const handleEditClick = () => {
    if (handleEdit) {
      handleEdit();
    } else if (isOwner && itemId) {
      navigate(`/post/edit/${itemId}`);
    }
  };

  const handleLocationClick = () => {
    if (itemId) {
      navigate(mapPlace > 0 ? `/map?item=${itemId}&place=${mapPlace}` : `/map?item=${itemId}`);
    }
  };

  return (
    <>
      <div className="p-3 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          {/* Trello: "Display published time stamp at the top of every
              post." Restructured name from a single line to a 2-line
              block (name, then a distance+time subtitle) rather than
              cramming a 4th inline item into the old single row, which
              would have overflowed next to a long display name on
              narrow phones. The distance sub-affordance is now a nested
              `span` (not a `button`) with stopPropagation, since a real
              <button> can't nest inside the outer name button -- same
              click behavior, just not independently focusable by
              keyboard, an acceptable trade for a secondary affordance
              that was already inside a two-target row before this. */}
          {postedBy.id ? (
            <ProfileLink
              userId={postedBy.id}
              name={postedBy.name}
              avatar={postedBy.avatar}
              className="flex items-center text-left min-w-0"
            >
              <div className="h-8 w-8 rounded-full overflow-hidden mr-2 flex-shrink-0">
                <AvatarImage src={postedBy.avatar} alt={postedBy.name} size={32} className="w-full h-full object-cover" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{postedBy.name}</div>
                {(distanceText || timeText) && (
                  <div className="text-xs text-gray-500 flex items-center gap-2">
                    {distanceText && (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => { e.stopPropagation(); handleLocationClick(); }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.stopPropagation();
                            e.preventDefault();
                            handleLocationClick();
                          }
                        }}
                        className="flex items-center hover:text-primary transition-colors"
                      >
                        <MapPin size={12} className="mr-1" />
                        {distanceText}
                      </span>
                    )}
                    {timeText && <span>{t('feed.posted_time', { time: timeText })}</span>}
                  </div>
                )}
              </div>
            </ProfileLink>
          ) : (
            <div className="flex items-center min-w-0">
              <div className="h-8 w-8 rounded-full overflow-hidden mr-2 flex-shrink-0">
                <AvatarImage src={postedBy.avatar} alt={postedBy.name} size={32} className="w-full h-full object-cover" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium truncate">{postedBy.name}</div>
                {(distanceText || timeText) && (
                  <div className="text-xs text-gray-500 flex items-center gap-2">
                    {distanceText && (
                      <button
                        type="button"
                        onClick={handleLocationClick}
                        className="flex items-center hover:text-primary transition-colors"
                      >
                        <MapPin size={12} className="mr-1" />
                        {distanceText}
                      </button>
                    )}
                    {timeText && <span>{t('feed.posted_time', { time: timeText })}</span>}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        
        {/* Not modal: a modal menu sets pointer-events: none on <body>, and a dialog
            opened from it while it closes restores that value on close, leaving the
            page unclickable (bottom nav dead after "Ångra piffad"). */}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
              <MoreVertical className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            {isOwner ? (
              <>
                <DropdownMenuItem onClick={handleEditClick}>
                  <Pencil className="mr-2 h-4 w-4" />
                  {t('ui.edit')}
                </DropdownMenuItem>
                {isArchived ? (
                  <>
                    <DropdownMenuItem
                      onClick={handleRestoreClick}
                      disabled={isRestoring}
                      className="text-primary"
                    >
                      <RotateCcw className="mr-2 h-4 w-4" />
                      <span>{t('ui.republish')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={handleLocalDeleteClick}
                      className="text-destructive"
                    >
                      <Trash2 className="mr-2 h-4 w-4" />
                      <span>{t('ui.delete_archived_item')}</span>
                    </DropdownMenuItem>
                  </>
                ) : (
                  <>
                    {canUndoCompletion && (
                      <DropdownMenuItem onClick={() => setShowUndoDialog(true)} className="text-primary">
                        <RotateCcw className="mr-2 h-4 w-4" />
                        <span>{t(isWish ? 'ui.undo_completion_wish' : 'ui.undo_completion_pif')}</span>
                      </DropdownMenuItem>
                    )}
                    {!isCompleted && (
                      <DropdownMenuItem onClick={() => setShowGivenAwayDialog(true)} className="text-primary">
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        <span>{t(isWish ? 'ui.mark_given_away_wish' : 'ui.mark_given_away_pif')}</span>
                      </DropdownMenuItem>
                    )}
                    {staleReminderStage > 0 && (
                      <DropdownMenuItem
                        onClick={handleKeepOpenClick}
                        disabled={isKeepingOpen}
                        className="text-primary"
                      >
                        <RotateCcw className="mr-2 h-4 w-4" />
                        <span>{t('ui.keep_open')}</span>
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={handleLocalDeleteClick}
                      className="text-destructive"
                    >
                      <Archive className="mr-2 h-4 w-4" />
                      <span>{t('ui.archive')}</span>
                    </DropdownMenuItem>
                  </>
                )}
              </>
            ) : (
              <>
                {isAuthenticated && handleReport && (
                  <DropdownMenuItem onClick={handleReportClick} className="text-destructive">
                    <Flag className="mr-2 h-4 w-4" />
                    <span>{t('ui.report')}</span>
                  </DropdownMenuItem>
                )}
                {isAuthenticated && (
                  <BlockUserMenuItem userId={postedBy.id} name={postedBy.name} />
                )}
              </>
            )}
            
            {!isArchived && !isCompleted && (
              <DropdownMenuItem onClick={() => shareItem()}>
                <span>{t('interactions.share')}</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      
      <SimpleDeleteDialog 
        itemId={itemId}
        itemTitle={itemTitle}
        isOpen={showDeleteDialog}
        onClose={() => setShowDeleteDialog(false)}
        onSuccess={onDeleteSuccess}
        isArchived={isArchived}
        archiveOnly={!isArchived}
      />

      <AlertDialog open={showUndoDialog} onOpenChange={(open) => !isUndoing && setShowUndoDialog(open)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(isWish ? 'ui.undo_completion_title_wish' : 'ui.undo_completion_title_pif')}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(isWish ? 'ui.undo_completion_body_wish' : 'ui.undo_completion_body_pif')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isUndoing}>{t('common.cancel', 'Avbryt')}</AlertDialogCancel>
            <AlertDialogAction
              disabled={isUndoing}
              onClick={(e) => {
                e.preventDefault();
                void handleUndoCompletion();
              }}
            >
              {t('ui.undo_completion_confirm')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MarkGivenAwayDialog
        itemId={itemId}
        itemTitle={itemTitle}
        isWish={isWish}
        itemOwnerId={postedBy.id}
        isOpen={showGivenAwayDialog}
        onClose={() => setShowGivenAwayDialog(false)}
        onSuccess={onDeleteSuccess}
      />
    </>
  );
}
