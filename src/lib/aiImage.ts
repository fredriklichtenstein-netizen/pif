import { supabase } from "@/integrations/supabase/client";
import { compressImage } from "@/utils/image/compress";

/** How many of a post's photos the analysis looks at (the edge function's cap). */
export const MAX_ANALYSED_PHOTOS = 6;

/** Trello D1: suggested title/description/category/condition for a post photo. */
export interface PostSuggestion {
  title: string;
  description: string;
  category: string;
  condition: string;
}

/** Trello D2: the profile-photo check. Never blocks; `flagged` only means "ask". */
export interface AvatarCheck {
  flagged: boolean;
  reason: string;
}

const lang = (l: string | undefined) => (l?.startsWith("en") ? "en" : "sv");

/** Null when the analysis failed for any reason; the form just carries on. */
export async function suggestFromPostImages(
  imageUrls: string[],
  itemType: "offer" | "request",
  language: string | undefined,
): Promise<PostSuggestion | null> {
  try {
    const { data, error } = await supabase.functions.invoke("analyze-image", {
      body: { mode: "post", imageUrls: imageUrls.slice(0, MAX_ANALYSED_PHOTOS), itemType, lang: lang(language) },
    });
    if (error || !data?.title) return null;
    return data as PostSuggestion;
  } catch {
    return null;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Null when the check couldn't run (offline, not configured, error). */
export async function checkAvatarPhoto(
  image: Blob,
  language: string | undefined,
): Promise<AvatarCheck | null> {
  try {
    const file = image instanceof File ? image : new File([image], "avatar", { type: image.type || "image/webp" });
    const small = await compressImage(file, { maxDimension: 768, quality: 0.8, force: true });
    const imageBase64 = await blobToBase64(small);
    const { data, error } = await supabase.functions.invoke("analyze-image", {
      body: { mode: "avatar", imageBase64, mediaType: small.type || "image/webp", lang: lang(language) },
    });
    if (error || typeof data?.flagged !== "boolean") return null;
    return data as AvatarCheck;
  } catch {
    return null;
  }
}

/** The user keeps a flagged photo: the moderators get a notice (once). */
export async function keepFlaggedProfilePhoto(): Promise<void> {
  try {
    await supabase.rpc("keep_flagged_profile_photo" as never);
  } catch {
    /* the nudge never blocks */
  }
}
