/**
 * Photos in chat messages (Trello #156).
 *
 * Files live in the PRIVATE bucket `chat-images` at
 * `<conversation_id>/<sender_id>/<random>.<ext>`; `messages.image_path` points
 * at one. The database lets only the chat's participants read a photo (and a
 * moderator one that was reported), so the app shows it through short-lived
 * signed URLs. Every photo is re-encoded through a canvas before upload,
 * which drops EXIF data such as the GPS position (never reveal an address).
 */
import { useQuery } from "@tanstack/react-query";
import i18n from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { compressImage } from "@/utils/image/compress";
import { normalizeImageOrientation } from "@/utils/image/orientation";

export const CHAT_IMAGES_BUCKET = "chat-images";

/** `content` of a message that is only a photo. Stored in Swedish so older
 *  app builds, push texts and email digests show something sensible; the
 *  app hides it under the photo and translates it in previews. */
export const CHAT_IMAGE_ONLY_TEXT = "📷 Bild";

const SIGNED_URL_SECONDS = 60 * 60;

/** Re-encode a picked photo: upright, at most 1600 px, metadata stripped.
 *  Throws if the browser can't re-encode it (then nothing is uploaded). */
export async function prepareChatImage(raw: File): Promise<File> {
  const upright = await normalizeImageOrientation(raw);
  const opts = { maxDimension: 1600, quality: 0.82, force: true } as const;
  let file = await compressImage(upright, { ...opts, mimeType: "image/webp" });
  // Browsers without a WEBP encoder hand back PNG, which is large for a photo.
  if (file.type !== "image/webp") {
    file = await compressImage(upright, { ...opts, mimeType: "image/jpeg" });
  }
  return file;
}

function extensionFor(type: string): string {
  if (type === "image/webp") return "webp";
  if (type === "image/png") return "png";
  return "jpg";
}

/** Upload a prepared photo; returns its storage path. */
export async function uploadChatImage(
  conversationId: string,
  userId: string,
  file: File,
): Promise<string> {
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${conversationId}/${userId}/${id}.${extensionFor(file.type)}`;
  const { error } = await supabase.storage
    .from(CHAT_IMAGES_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false, cacheControl: "3600" });
  if (error) throw error;
  return path;
}

/** Remove a photo file (sender, or a moderator after hiding the message).
 *  Failures are logged only: the database already hides the photo of a
 *  deleted message. */
export async function removeChatImage(path: string | null | undefined): Promise<void> {
  if (!path) return;
  const { error } = await supabase.storage.from(CHAT_IMAGES_BUCKET).remove([path]);
  if (error) console.warn("Could not remove chat photo:", error.message);
}

/** Signed URL for a chat photo, cached a little under its lifetime. */
export function useChatImageUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ["chat-image-url", path],
    enabled: !!path,
    staleTime: (SIGNED_URL_SECONDS - 600) * 1000,
    gcTime: (SIGNED_URL_SECONDS - 300) * 1000,
    retry: 1,
    queryFn: async () => {
      const { data, error } = await supabase.storage
        .from(CHAT_IMAGES_BUCKET)
        .createSignedUrl(path!, SIGNED_URL_SECONDS);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

/** Text shown for a message in previews (inbox list). */
export function chatMessagePreview(content: string | null | undefined, imagePath?: string | null): string {
  const text = (content ?? "").trim();
  if (!imagePath) {
    return text === CHAT_IMAGE_ONLY_TEXT ? i18n.t("messages.photo_preview") : text;
  }
  if (!text || text === CHAT_IMAGE_ONLY_TEXT) return i18n.t("messages.photo_preview");
  return `📷 ${text}`;
}
