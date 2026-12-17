
import { ItemCardContent } from "./content/ItemCardContent";
import { ItemCardHeader } from "./ItemCardHeader";
import { ItemCardGallery } from "./ItemCardGallery";
import { ItemCardActions } from "./ItemCardActions";
import { ItemCardLayout } from "./layout/ItemCardLayout";
import { ItemArchivedBanner } from "./status/ItemArchivedBanner";
import { useDistanceCalculation, useNearestPlace } from "@/hooks/useDistanceCalculation";

// No new interest once a post is no longer active (enforced in RLS too).
const CLOSED_STATUSES = new Set(["archived", "completed", "piffed"]);

export function ItemCardWrapperContent({
  id,
  title,
  description,
  image,
  images = [],
  imageCrops = [],
  location,
  category,
  condition,
  item_type,
  measurements,
  postedBy,
  createdAt,
  isOwner,
  showOwnerTint,
  isItemArchived,
  archived_at,
  pif_status,
  archived_reason,
  can_meet_elsewhere,
  stale_reminder_stage,
  completed_at,
  realtimeError,
  handleRefresh,
  parsedCoordinates,
  places,
  handleReportClick,
  handleEdit,
  handleDeleteClick,
  isLiked,
  showComments,
  isBookmarked,
  showInterest,
  commentsCount,
  hasCommented,
  likesCount,
  interestsCount,
  likers,
  interestedUsers,
  commenters,
  comments,
  commentsLoading,
  commentsError,
  interactionsLoading,
  isLoadingInterested,
  interestedError,
  handleLike,
  handleCommentToggle,
  handleShowInterest,
  handleBookmark,
  handleMessage,
  handleShare,
  handleReport,
  getInterestedUsers,
  setComments,
  isRealtimeSubscribed
}) {
  const numericItemId = typeof id === 'string' ? parseInt(id, 10) : id;
  
  // Distance to the nearest of the post's places (Trello #148); the distance
  // link opens the map at that place.
  const nearest = useNearestPlace(parsedCoordinates, places);
  const distanceText = useDistanceCalculation(nearest.coordinates);
  
  return (
    <ItemCardLayout
      id={id}
      item_type={item_type}
      isOwner={!!isOwner}
      showOwnerTint={!!showOwnerTint}
      isRealtimeError={!!realtimeError}
      refreshItemData={handleRefresh}
      // Owner-only: everyone else just sees the feed card's "Arkiverad" badge.
      statusBanner={isItemArchived && isOwner ? <ItemArchivedBanner reason={archived_reason} archivedAt={archived_at} /> : undefined}
      header={
        <ItemCardHeader
          itemId={id}
          itemTitle={title}
          postedBy={postedBy}
          createdAt={createdAt}
          distanceText={distanceText}
          location={location}
          coordinates={parsedCoordinates}
          mapPlace={nearest.position}
          isOwner={isOwner}
          isBookmarked={isBookmarked}
          isArchived={isItemArchived}
          isCompleted={pif_status === "completed"}
          itemType={item_type}
          staleReminderStage={stale_reminder_stage}
          completedAt={completed_at}
          handleBookmark={handleBookmark}
          handleShare={handleShare}
          handleReport={handleReportClick}
          handleEdit={handleEdit}
          onDeleteSuccess={handleRefresh}
        />
      }
      gallery={
        <ItemCardGallery
          images={images.length > 0 ? images : image ? [image] : []}
          imageCrops={imageCrops}
          title={title}
          category={category}
          item_type={item_type}
          canMeetUp={!!can_meet_elsewhere}
        />
      }
      actions={
        <ItemCardActions 
          id={id} 
          postedBy={postedBy} 
          isOwner={isOwner} 
          isLiked={isLiked} 
          showComments={showComments} 
          isBookmarked={isBookmarked} 
          showInterest={showInterest} 
          interestClosed={isItemArchived || CLOSED_STATUSES.has(pif_status ?? "")}
          itemType={item_type}
          itemTitle={title}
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
          onLikeToggle={handleLike} 
          onCommentToggle={handleCommentToggle} 
          onShowInterest={handleShowInterest} 
          onBookmarkToggle={handleBookmark} 
          onMessage={handleMessage} 
          onShare={handleShare} 
          onReport={handleReport} 
          onEdit={handleEdit}
          onDelete={handleDeleteClick}
          getInterestedUsers={getInterestedUsers} 
          setComments={setComments} 
          isRealtimeSubscribed={isRealtimeSubscribed} 
        />
      }
      content={
        <ItemCardContent 
          description={description} 
          condition={condition} 
          measurements={measurements} 
        />
      }
    />
  );
}
