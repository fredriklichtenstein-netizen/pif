
import { useState, useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import { optimizeImageUrl, preloadImages } from "@/utils/image";
import { getCropPreviewStyle } from "@/utils/image/cropPreview";
import { useCategoryTranslations } from "@/utils/translations/categories";
import type { ItemType } from "./types";
import type { ImageCrop } from "@/types/post";
import { useTranslation } from "react-i18next";
import { ImageLightbox } from "./ImageLightbox";
import { ItemTypeBadge } from "./ItemTypeBadge";
import { Badge } from "@/components/ui/badge";

interface ItemCardGalleryProps {
  images: string[];
  /** Per-image preview-frame metadata, parallel to `images`. */
  imageCrops?: (ImageCrop | null)[];
  title: string;
  category: string;
  item_type?: ItemType;
  /** The piffer can hand over somewhere other than the pif's address. */
  canMeetUp?: boolean;
}

const SWIPE_THRESHOLD = 50;

export function ItemCardGallery({ images, imageCrops = [], title, category, item_type, canMeetUp = false }: ItemCardGalleryProps) {
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [isImageLoaded, setIsImageLoaded] = useState(false);
  const [imageUrls, setImageUrls] = useState<string[]>([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const mountedRef = useRef(true);
  const touchStartX = useRef<number | null>(null);
  const touchDeltaX = useRef(0);
  const { translateCategory } = useCategoryTranslations();
  const { t } = useTranslation();

  useEffect(() => {
    const validImages = images
      ?.filter(img => img && typeof img === 'string' && img.trim() !== '')
      .map(img => optimizeImageUrl(img, 600)) || [];
      
    const finalImages = validImages.length > 0 
      ? validImages 
      : ["https://placehold.co/600x400/e2e8f0/94a3b8?text=No+Image"];
    
    setImageUrls(finalImages);
    
    if (finalImages.length > 1) {
      preloadImages(finalImages.slice(1, 3));
    }
    
    return () => {
      mountedRef.current = false;
    };
  }, [images]);

  if (!imageUrls || imageUrls.length === 0) {
    return (
      <div className="relative aspect-square bg-muted flex items-center justify-center">
        <p className="text-muted-foreground">{t('interactions.no_image_available')}</p>
      </div>
    );
  }

  const handleNext = () => {
    setIsImageLoaded(false);
    setCurrentImageIndex((prev) => (prev + 1) % imageUrls.length);
  };

  const handlePrev = () => {
    setIsImageLoaded(false);
    setCurrentImageIndex((prev) => (prev - 1 + imageUrls.length) % imageUrls.length);
  };

  // Trello C1: same touch-handler pattern already proven in ImageLightbox.tsx,
  // adapted for the one difference that matters here -- this swipe area is
  // ALSO the tap target that opens the lightbox (onClick below), so a real
  // swipe has to stop that tap from firing too. preventDefault() in
  // touchend reliably suppresses the synthetic click that would otherwise
  // follow on mobile browsers; below the threshold, nothing is called and
  // the normal click opens the lightbox exactly as before.
  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
    touchDeltaX.current = 0;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    touchDeltaX.current = e.touches[0].clientX - touchStartX.current;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (touchStartX.current === null) return;
    const delta = touchDeltaX.current;
    touchStartX.current = null;
    touchDeltaX.current = 0;
    if (Math.abs(delta) < SWIPE_THRESHOLD || imageUrls.length <= 1) return;
    e.preventDefault();
    if (delta < 0) handleNext();
    else handlePrev();
  };

  return (
    <div className="relative aspect-square overflow-hidden">
      {!isImageLoaded && (
        <div className="absolute inset-0 bg-gray-200 animate-pulse" />
      )}

      <button
        type="button"
        onClick={() => setLightboxOpen(true)}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className="block absolute inset-0 w-full h-full p-0 m-0 border-0 bg-transparent cursor-zoom-in overflow-hidden"
        aria-label={t('interactions.expand_image', 'Expand image')}
      >
        <img
          src={imageUrls[currentImageIndex]}
          alt={title}
          style={{
            ...getCropPreviewStyle(imageCrops[currentImageIndex]),
            opacity: isImageLoaded ? 1 : 0,
            transition: "opacity 300ms",
          }}
          onLoad={() => setIsImageLoaded(true)}
          onError={(e) => {
            e.currentTarget.src = "https://placehold.co/600x400/e2e8f0/94a3b8?text=No+Image";
            setIsImageLoaded(true);
          }}
          loading="lazy"
        />
      </button>
      
      {/* Type Badge */}
      <ItemTypeBadge item_type={item_type} />

      {canMeetUp && (
        <div className="absolute top-3 right-3 z-10">
          <Badge className="flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium shadow-lg bg-white/90 text-foreground hover:bg-white/90">
            <MapPin className="h-3.5 w-3.5" />
            {t('post.badge_can_meet_up')}
          </Badge>
        </div>
      )}
      
      
      {/* Title and Category Overlay */}
      <div className="absolute bottom-0 left-0 right-0 p-4 bg-gradient-to-t from-black/80 via-black/50 to-transparent">
        <div className="flex flex-col gap-1">
          {/* order-2/order-1 keep title first in reading order (screen readers hit the
              primary heading before the subtitle) while visually placing category above
              it, matching the card's existing small-over-big rhythm. */}
          {/* Titles wrap to at most two rows. The size steps down as the title
              gets longer so a long one still fits those two rows on a narrow
              screen instead of being cut off after a few characters — the
              uppercase + tracking-wide display face is wide, so the thresholds
              are deliberately conservative. Titles over 28 characters may use
              three rows: measured on 360-375 px phones, 45-50 characters need
              three even at the smallest size (Trello E3, 2026-12-16). The clamp
              is the final backstop. */}
          <h2
            className={`order-2 text-white font-display font-bold tracking-wide drop-shadow-md uppercase break-words ${
              title.length <= 28 ? "line-clamp-2" : "line-clamp-3"
            } ${
              title.length <= 18
                ? "text-3xl"
                : title.length <= 28
                  ? "text-2xl"
                  : title.length <= 40
                    ? "text-xl"
                    : "text-lg"
            }`}
          >
            {title}
          </h2>
          <h3 className="order-1 text-white text-base sm:text-lg font-display font-medium tracking-wide drop-shadow-md">
            {translateCategory(category)}
          </h3>
        </div>
      </div>
      
      {/* Navigation controls */}
      {imageUrls.length > 1 && (
        <>
          <button 
            className="absolute left-2 top-1/2 -translate-y-1/2 bg-white/80 rounded-full p-1 text-gray-800 hover:bg-white z-10"
            onClick={(e) => { e.stopPropagation(); handlePrev(); }}
            aria-label={t('interactions.previous_image')}
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button 
            className="absolute right-2 top-1/2 -translate-y-1/2 bg-white/80 rounded-full p-1 text-gray-800 hover:bg-white z-10"
            onClick={(e) => { e.stopPropagation(); handleNext(); }}
            aria-label={t('interactions.next_image')}
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          <div className="absolute bottom-20 left-1/2 -translate-x-1/2 flex gap-1">
            {imageUrls.map((_, index) => (
              <div 
                key={index}
                className={`h-1.5 w-1.5 rounded-full ${currentImageIndex === index ? 'bg-white' : 'bg-white/50'}`}
              />
            ))}
          </div>
        </>
      )}

      <ImageLightbox
        images={imageUrls}
        initialIndex={currentImageIndex}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        alt={title}
      />
    </div>
  );
}
