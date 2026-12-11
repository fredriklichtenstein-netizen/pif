import { useState, useRef, useEffect } from "react";
import { Send, Smile, Loader2, ImagePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import EmojiPicker from "@emoji-mart/react";
import data from "@emoji-mart/data";
import { useTranslation } from "react-i18next";

interface EnhancedMessageInputProps {
  value: string;
  onChange: (value: string) => void;
  /** Called with the picked photo, if any. Throwing keeps the draft. */
  onSend: (image: File | null) => void | Promise<void>;
  /** Show the photo button (Trello #156). */
  allowImage?: boolean;
  disabled?: boolean;
  placeholder?: string;
  onTyping?: () => void;
}

export const EnhancedMessageInput = ({
  value,
  onChange,
  onSend,
  disabled = false,
  placeholder,
  onTyping,
  allowImage = false,
}: EnhancedMessageInputProps) => {
  const { t } = useTranslation();
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);

  useEffect(() => {
    if (!image) {
      setImagePreview(null);
      return;
    }
    const url = URL.createObjectURL(image);
    setImagePreview(url);
    return () => URL.revokeObjectURL(url);
  }, [image]);

  const pickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setImageError(t("messages.photo_not_image"));
      return;
    }
    setImageError(null);
    setImage(file);
  };
  const resolvedPlaceholder = placeholder ?? t("messages.type_message");

  const hasContent = !!value.trim() || !!image;

  const handleSend = async () => {
    if (!hasContent || disabled || isSending) return;
    try {
      setIsSending(true);
      await onSend(image);
      setImage(null);
    } catch {
      // The caller has shown the error; keep the draft and the photo.
    } finally {
      setIsSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
      return;
    }
    if (onTyping) onTyping();
  };

  const handleEmojiSelect = (emoji: any) => {
    const currentValue = value;
    const cursorPosition = textareaRef.current?.selectionStart || currentValue.length;
    const newValue =
      currentValue.slice(0, cursorPosition) +
      emoji.native +
      currentValue.slice(cursorPosition);

    onChange(newValue);
    setIsEmojiPickerOpen(false);

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(
          cursorPosition + emoji.native.length,
          cursorPosition + emoji.native.length
        );
      }
    }, 100);
  };

  const sendDisabled = !hasContent || disabled || isSending;

  return (
    <div className="border-t bg-background p-3">
      {imagePreview && (
        <div className="mb-2 flex items-start gap-2">
          <div className="relative">
            <img
              src={imagePreview}
              alt=""
              className="h-20 w-20 rounded-md border object-cover"
            />
            <button
              type="button"
              onClick={() => setImage(null)}
              disabled={isSending}
              aria-label={t("messages.remove_photo")}
              title={t("messages.remove_photo")}
              className="absolute -right-2 -top-2 flex h-6 w-6 items-center justify-center rounded-full bg-foreground text-background shadow"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
      {imageError && <p className="mb-2 text-xs text-destructive">{imageError}</p>}

      <div className="flex gap-2 items-end">
        {allowImage && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={pickImage}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-12 w-10 shrink-0 text-muted-foreground hover:text-foreground"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled || isSending}
              aria-label={t("messages.add_photo")}
              title={t("messages.add_photo")}
            >
              <ImagePlus className="h-5 w-5" />
            </Button>
          </>
        )}
        <div className="flex-1 relative">
          <Textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            className="min-h-[60px] max-h-32 resize-none pr-12"
            disabled={disabled || isSending}
          />

          <div className="absolute right-2 bottom-2 flex gap-1">
            <Popover open={isEmojiPickerOpen} onOpenChange={setIsEmojiPickerOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-8 w-8 p-0 text-gray-500 hover:text-gray-700"
                  type="button"
                >
                  <Smile className="h-4 w-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0 border-0 shadow-lg" side="top" align="end">
                <EmojiPicker
                  data={data}
                  onEmojiSelect={handleEmojiSelect}
                  theme="light"
                  previewPosition="none"
                  searchPosition="none"
                  skinTonePosition="none"
                  set="native"
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <Button
          onClick={handleSend}
          disabled={sendDisabled}
          className="h-12 w-12 shrink-0"
          aria-busy={isSending}
        >
          {isSending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
        </Button>
      </div>
    </div>
  );
};
