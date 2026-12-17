
import { useEffect } from "react";
import { useItemCardWrapper } from "./hooks/useItemCardWrapper";
import { ItemCardWrapperContent } from "./ItemCardWrapperContent";
import { ItemCardError } from "./ItemCardError";
import { ReportPostDialog } from "./ReportPostDialog";
import { WithdrawInterestDialog } from "./WithdrawInterestDialog";
import type { ItemCardProps } from "./types";
import type { OperationType } from "@/hooks/feed/useOptimisticFeedUpdates";

export function ItemCardWrapper({
  id,
  title,
  description,
  image,
  images = [],
  imageCrops = [],
  location,
  coordinates,
  places,
  category,
  condition,
  item_type,
  measurements = {},
  postedBy,
  createdAt,
  archived_at,
  pif_status,
  archived_reason,
  can_meet_elsewhere,
  stale_reminder_stage,
  completed_at,
  onOperationSuccess,
  showOwnerTint = false,
}: ItemCardProps) {
  const {
    isReportDialogOpen,
    setIsReportDialogOpen,
    isItemArchived,
    errors,
    showError,
    handleRetry,
    handleDismissError,
    parsedCoordinates,
    isOwner,
    handleEdit,
    handleMessage,
    checkInterestedUsers,
    isLiked,
    likesCount,
    showComments,
    comments,
    commentsCount,
    commentsLoading,
    commentsError,
    hasCommented,
    interactionsLoading,
    showInterest,
    interestsCount,
    isBookmarked,
    likers,
    commenters,
    interestedUsers,
    isLoadingInterested,
    interestedError,
    handleLike,
    handleCommentToggle,
    handleShowInterest,
    handleShare,
    handleReport,
    handleBookmark,
    setComments,
    getInterestedUsers,
    isRealtimeSubscribed,
    realtimeError,
    cleanupRealtime,
    handleRefresh,
    isItemDeleted,
    handleDeleteClick,
    handleReportClick,
    withdrawConfirmOpen,
    setWithdrawConfirmOpen,
    confirmWithdrawInterest,
    withdrawCopy,
  } = useItemCardWrapper({
    id,
    postedBy,
    archived_at,
    archived_reason,
    onOperationSuccess,
    coordinates,
    item_type,
  });

  // Cleanup effect to ensure realtime connections are removed
  useEffect(() => {
    return () => {
      cleanupRealtime();
    };
  }, [id, cleanupRealtime]);

  // If the item was deleted, don't render it anymore
  if (isItemDeleted) {
    return null;
  }

  // If there are errors, show a simplified error card
  if (showError && errors.length > 0) {
    return (
      <ItemCardError
        showError={showError}
        errors={errors}
        onRetry={handleRetry}
        onDismiss={handleDismissError}
      />
    );
  }
  
  return (
    <>
      <ItemCardWrapperContent
        id={id}
        title={title}
        description={description}
        image={image}
        images={images}
        imageCrops={imageCrops}
        location={location}
        category={category}
        condition={condition}
        item_type={item_type}
        measurements={measurements}
        postedBy={postedBy}
        createdAt={createdAt}
        isOwner={isOwner}
        showOwnerTint={showOwnerTint}
        isItemArchived={isItemArchived}
        archived_at={archived_at}
        pif_status={pif_status}
        archived_reason={archived_reason}
        can_meet_elsewhere={can_meet_elsewhere}
        stale_reminder_stage={stale_reminder_stage}
        completed_at={completed_at}
        realtimeError={realtimeError}
        handleRefresh={handleRefresh}
        parsedCoordinates={parsedCoordinates}
        places={places}
        handleReportClick={handleReportClick}
        handleEdit={handleEdit}
        handleDeleteClick={handleDeleteClick}
        isLiked={isLiked}
        showComments={showComments}
        isBookmarked={isBookmarked}
        showInterest={showInterest}
        commentsCount={commentsCount}
        hasCommented={hasCommented}
        likesCount={likesCount}
        interestsCount={interestsCount}
        likers={likers}
        interestedUsers={interestedUsers}
        commenters={commenters}
        comments={comments}
        commentsLoading={commentsLoading}
        commentsError={commentsError}
        interactionsLoading={interactionsLoading}
        isLoadingInterested={isLoadingInterested}
        interestedError={interestedError}
        handleLike={handleLike}
        handleCommentToggle={handleCommentToggle}
        handleShowInterest={handleShowInterest}
        handleBookmark={handleBookmark}
        handleMessage={handleMessage}
        handleShare={handleShare}
        handleReport={handleReport}
        getInterestedUsers={getInterestedUsers}
        setComments={setComments}
        isRealtimeSubscribed={isRealtimeSubscribed}
      />

      <WithdrawInterestDialog
        open={withdrawConfirmOpen}
        onOpenChange={setWithdrawConfirmOpen}
        onConfirm={confirmWithdrawInterest}
        copy={withdrawCopy}
      />

      <ReportPostDialog
        open={isReportDialogOpen}
        onOpenChange={setIsReportDialogOpen}
        itemId={id}
        reportedUserId={postedBy?.id ?? null}
        reportedUserName={postedBy?.name ?? null}
      />
    </>
  );
}
