import { useState } from "react";
import { ImageOff, Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ImageLightbox } from "@/components/item/ImageLightbox";
import { useChatImageUrl } from "@/lib/chatImages";

/** A photo in a chat bubble (Trello #156). Tap opens it full size. */
export function ChatImage({ path }: { path: string }) {
  const { t } = useTranslation();
  const { data: url, isLoading, isError } = useChatImageUrl(path);
  const [broken, setBroken] = useState(false);
  const [open, setOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex h-40 w-48 max-w-full items-center justify-center rounded-md bg-black/5">
        <Loader2 className="h-5 w-5 animate-spin opacity-60" />
      </div>
    );
  }
  if (isError || !url || broken) {
    return (
      <div className="flex items-center gap-2 rounded-md bg-black/5 px-3 py-2 text-xs opacity-80">
        <ImageOff className="h-4 w-4 shrink-0" />
        {t("messages.photo_unavailable")}
      </div>
    );
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("messages.open_photo")}
        className="block overflow-hidden rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <img
          src={url}
          alt={t("messages.photo_alt")}
          loading="lazy"
          onError={() => setBroken(true)}
          className="max-h-64 w-auto max-w-full object-cover"
        />
      </button>
      <ImageLightbox images={[url]} open={open} onClose={() => setOpen(false)} alt={t("messages.photo_alt")} />
    </>
  );
}
