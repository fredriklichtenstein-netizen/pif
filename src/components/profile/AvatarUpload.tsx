
import { useState, useCallback, useEffect, useRef } from "react";
import { Upload, Camera } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { ImageCropper } from "./ImageCropper";
import { UploadOptions } from "./UploadOptions";
import { getCroppedImg, normalizeImageOrientation } from "@/utils/image";
import { compressImage } from "@/utils/image/compress";
import { nudgeViewportAfterCamera } from "@/utils/pwa/platform";
import { Button } from "../ui/button";
import { useTranslation } from "react-i18next";
import { checkAvatarPhoto, keepFlaggedProfilePhoto } from "@/lib/aiImage";

interface AvatarUploadProps {
  avatarUrl: string | null;
  onFileChange: (file: File) => void;
}

export function AvatarUpload({ avatarUrl, onFileChange }: AvatarUploadProps) {
  const { toast } = useToast();
  const { t, i18n } = useTranslation();
  // Trello D2: a gentle nudge when the photo doesn't look like a person.
  const [photoNudge, setPhotoNudge] = useState<string | null>(null);
  const checkSeq = useRef(0);
  const [tempImage, setTempImage] = useState<string | null>(null);
  const [showCropper, setShowCropper] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(avatarUrl);

  useEffect(() => {
    setPreviewUrl(avatarUrl);
  }, [avatarUrl]);

  const fallbackSrc = `https://api.dicebear.com/7.x/avataaars/svg?seed=${Date.now()}`;

  const handleFileChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Apply EXIF orientation so the crop preview isn't sideways.
      const normalized = await normalizeImageOrientation(file);
      const reader = new FileReader();
      reader.onload = () => {
        setTempImage(reader.result as string);
        setShowCropper(true);
        setIsEditing(false);
      };
      reader.readAsDataURL(normalized);
    }
  }, []);

  const handleEditCurrent = useCallback(() => {
    if (avatarUrl) {
      setTempImage(avatarUrl);
      setShowCropper(true);
      setIsEditing(true);
      setShowOptions(false);
    }
  }, [avatarUrl]);

  const handleSaveCrop = useCallback(async (croppedAreaPixels: any) => {
    if (!tempImage) return;
    
    try {
      const croppedImage = await getCroppedImg(tempImage, croppedAreaPixels);
      if (croppedImage) {
        // Resize (max 1600px) and convert to WEBP before upload
        const compressed = await compressImage(croppedImage, { maxDimension: 1600, quality: 0.85 });
        const tempPreviewUrl = URL.createObjectURL(compressed);
        setPreviewUrl(tempPreviewUrl);
        onFileChange(compressed);
        // Runs in the background; a failed check simply says nothing.
        const seq = ++checkSeq.current;
        setPhotoNudge(null);
        void checkAvatarPhoto(compressed, i18n.language).then((result) => {
          if (seq === checkSeq.current && result?.flagged) {
            setPhotoNudge(result.reason || t('interactions.photo_nudge_fallback'));
          }
        });
        setShowCropper(false);
        setTempImage(null);
        setIsEditing(false);
      } else {
        throw new Error('Failed to process image');
      }
    } catch (e) {
      console.error('Cropping error:', e);
      toast({
        title: t('post.error'),
        description: t('interactions.crop_error'),
        variant: "destructive",
      });
    }
  }, [tempImage, onFileChange, toast, t, i18n.language]);

  const handleCancel = useCallback(() => {
    setShowCropper(false);
    setTempImage(null);
    setIsEditing(false);
    setShowOptions(false);
  }, []);

  return (
    <div className="flex flex-col items-center space-y-4">
      <Dialog open={!!photoNudge} onOpenChange={(open) => { if (!open) setPhotoNudge(null); }}>
        <DialogContent className="sm:max-w-[425px]" data-testid="photo-nudge">
          <DialogHeader>
            <DialogTitle>{t('interactions.photo_nudge_title')}</DialogTitle>
            <DialogDescription>{t('interactions.photo_nudge_body')}</DialogDescription>
          </DialogHeader>
          {photoNudge && <p className="text-sm text-muted-foreground">{photoNudge}</p>}
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setPhotoNudge(null);
                void keepFlaggedProfilePhoto();
              }}
            >
              {t('interactions.photo_nudge_keep')}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setPhotoNudge(null);
                setShowOptions(true);
              }}
            >
              {t('interactions.photo_nudge_change')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={showCropper} onOpenChange={setShowCropper}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t('interactions.edit_profile_picture')}</DialogTitle>
            <DialogDescription>
              {tempImage
                ? t('interactions.edit_profile_picture_description', {
                    defaultValue:
                      'Dra bilden för att justera positionen och använd reglaget för att zooma in eller ut.',
                  })
                : t('interactions.upload_profile_picture_description', {
                    defaultValue:
                      'Välj en bild från enheten, ta en ny med kameran, eller redigera din nuvarande profilbild.',
                  })}
            </DialogDescription>
          </DialogHeader>
          
          {tempImage ? (
            <ImageCropper
              image={tempImage}
              onSave={handleSaveCrop}
              onCancel={handleCancel}
              cropShape="round"
            />
          ) : (
            <UploadOptions
              onFileSelect={() => document.getElementById('avatar-upload')?.click()}
              onEditCurrent={handleEditCurrent}
              hasExistingImage={!!avatarUrl}
              onCameraCapture={() => document.getElementById('avatar-camera-capture')?.click()}
            />
          )}
        </DialogContent>
      </Dialog>
      
      <Dialog open={showOptions} onOpenChange={setShowOptions}>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>{t('interactions.profile_picture_options')}</DialogTitle>
            <DialogDescription>
              {t('interactions.profile_picture_options_description', {
                defaultValue:
                  'Välj en bild från enheten, ta en ny med kameran, eller redigera din nuvarande profilbild.',
              })}
            </DialogDescription>
          </DialogHeader>
          <UploadOptions
            onFileSelect={() => {
              setShowOptions(false);
              document.getElementById('avatar-upload')?.click();
            }}
            onEditCurrent={() => {
              handleEditCurrent();
              setShowOptions(false);
            }}
            hasExistingImage={!!avatarUrl}
            onCameraCapture={() => {
              setShowOptions(false);
              document.getElementById('avatar-camera-capture')?.click();
            }}
          />
        </DialogContent>
      </Dialog>
      
      <div className="relative group">
        <Avatar 
          className="h-32 w-32 cursor-pointer border-2 border-gray-200 group-hover:border-primary transition-colors" 
          onClick={() => setShowOptions(true)}
        >
          {previewUrl ? (
            <AvatarImage 
              src={previewUrl} 
              alt="Profile picture" 
              className="object-cover"
              onError={() => {
                console.error("Error loading avatar image:", previewUrl);
                setPreviewUrl(fallbackSrc);
              }}
            />
          ) : (
            <AvatarFallback className="bg-gray-100">
              <Upload className="h-8 w-8 text-gray-400" />
            </AvatarFallback>
          )}
        </Avatar>
        
        <div className="absolute bottom-0 right-0 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button 
            size="sm" 
            className="rounded-full h-8 w-8 p-0"
            onClick={() => setShowOptions(true)}
          >
            <Camera className="h-4 w-4" />
          </Button>
        </div>
      </div>
      
      <input
        id="avatar-upload"
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        id="avatar-camera-capture"
        type="file"
        accept="image/*"
        capture="user"
        className="hidden"
        onClick={(e) => { (e.target as HTMLInputElement).value = ''; }}
        onChange={(e) => { nudgeViewportAfterCamera(); handleFileChange(e); }}
      />
    </div>
  );
}
