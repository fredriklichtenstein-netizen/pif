
import { useEffect, useState } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { useGlobalAuth } from "@/hooks/useGlobalAuth";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertCircle, ArrowLeft, Loader2 } from "lucide-react";
import { ProfileFormData } from "@/hooks/profile/types";
import { useToast } from "@/hooks/use-toast";
import { AvatarUpload } from "@/components/profile/AvatarUpload";
import { useProfileAvatar } from "@/hooks/profile/useProfileAvatar";
import { useTranslation } from "react-i18next";
import { MainNav } from "@/components/MainNav";
import { usePifAddress } from "@/hooks/usePifAddress";
import { SavedAddressesSection } from "@/components/profile/SavedAddressesSection";

function ProfileEdit() {
  const { user, isLoading } = useGlobalAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { toast } = useToast();
  const { t } = useTranslation();
  const [formData, setFormData] = useState<ProfileFormData>({
    firstName: "",
    lastName: "",
    phone: "",
    address: "",
    countryCode: "+46",
    pickupPreference: "",
    pickupAddress: "",
    pickupAddressMode: "primary",
    pickupDoorCode: "",
    pickupFloor: "",
    pickupInstructions: "",
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const { setAvatar, avatarUrl, loading: avatarLoading, setAvatarUrl } = useProfileAvatar();
  const { clearCache: clearPifAddressCache } = usePifAddress();
  
  useEffect(() => {
  }, [avatarUrl, user]);

  // /profile/edit#bio (linked from announcements): bring "Om mig" into view.
  useEffect(() => {
    if (profileLoading || location.hash !== "#bio") return;
    const el = document.getElementById("profile-bio");
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.focus({ preventScroll: true });
  }, [profileLoading, location.hash]);

  useEffect(() => {
    if (!isLoading && !user) {
      navigate("/auth");
      return;
    }

    if (user) {
      fetchProfileData();
    }
  }, [user, isLoading, navigate]);

  const fetchProfileData = async () => {
    if (!user) return;

    try {
      // Own profile via RPC — see fetchMyProfile() for why a table select
      // cannot reach these columns any more.
      const { fetchMyProfile } = await import("@/services/profile/myProfile");
      const { data, error } = await fetchMyProfile();

      if (error) throw error;

      if (data) {
        const primaryAddr = data.address || "";
        const savedPickup = (data as any).pickup_address || "";
        const mode: 'primary' | 'custom' =
          savedPickup && savedPickup !== primaryAddr ? 'custom' : 'primary';
        setFormData({
          firstName: data.first_name || "",
          lastName: data.last_name || "",
          phone: data.phone || "",
          address: primaryAddr,
          countryCode: "+46",
          pickupPreference: (data as any).pickup_preference || "",
          canMeetElsewhere: !!(data as any).pickup_can_meet_elsewhere,
          pickupAddress: mode === 'primary' ? primaryAddr : savedPickup,
          pickupAddressMode: mode,
          pickupDoorCode: (data as any).pickup_door_code || "",
          pickupFloor: (data as any).pickup_floor != null ? String((data as any).pickup_floor) : "",
          pickupInstructions: (data as any).pickup_instructions || "",
        });
        if (data.avatar_url) {
          setAvatarUrl(data.avatar_url);
        }
        // bio isn't in get_my_profile(); it's readable by signed-in users.
        const { supabase } = await import("@/integrations/supabase/client");
        const { data: bioRow } = await (supabase.from("profiles") as any)
          .select("bio")
          .eq("id", user.id)
          .maybeSingle();
        if (bioRow?.bio) setFormData((prev) => ({ ...prev, bio: bioRow.bio }));
      }
    } catch (error) {
      console.error("Error fetching profile:", error);
    } finally {
      setProfileLoading(false);
    }
  };

  const handleFormChange = (updates: Partial<ProfileFormData>) => {
    setFormData(prev => ({ ...prev, ...updates }));
  };

  const geocodeAddress = async (address: string): Promise<string | null> => {
    if (!address) return null;
    try {
      const { supabase } = await import("@/integrations/supabase/client");
      const { mapboxTokenInvokeOptions } = await import("@/lib/mapboxToken");
      const { data: tokenData } = await supabase.functions.invoke('get-mapbox-token', mapboxTokenInvokeOptions());
      if (!tokenData?.token) return null;
      const encoded = encodeURIComponent(address);
      const res = await fetch(
        `https://api.mapbox.com/geocoding/v5/mapbox.places/${encoded}.json?access_token=${tokenData.token}&limit=1`
      );
      const json = await res.json();
      if (json.features?.length > 0) {
        const [lng, lat] = json.features[0].center;
        return `(${lng},${lat})`;
      }
    } catch (err) {
      console.error("Geocoding error:", err);
    }
    return null;
  };

  const handleSubmit = async () => {
    if (!user) return;

    setIsSubmitting(true);
    try {
      const { supabase } = await import("@/integrations/supabase/client");

      // Geocode address to get coordinates
      const location = await geocodeAddress(formData.address);
      
      const floorParsed = formData.pickupFloor && formData.pickupFloor.trim() !== ''
        ? parseInt(formData.pickupFloor, 10)
        : null;
      const updateData: any = {
  first_name: formData.firstName,
  last_name: formData.lastName,
  phone: formData.phone || null,
  address: formData.address || null,
  pickup_preference: formData.pickupPreference || null,
  pickup_can_meet_elsewhere: !!formData.canMeetElsewhere,
  pickup_address: formData.pickupPreference
    ? (formData.pickupAddressMode === 'custom'
        ? (formData.pickupAddress || null)
        : (formData.address || null))
    : null,
  pickup_door_code: formData.pickupDoorCode || null,
  pickup_floor: Number.isFinite(floorParsed as number) ? floorParsed : null,
  pickup_instructions: formData.pickupInstructions || null,
  bio: formData.bio?.trim() ? formData.bio.trim() : null,
};

// Only update location if geocoding succeeded
if (location) {
  const match = location.match(/\(([^,]+),([^)]+)\)/);
  if (match) {
    const lng = parseFloat(match[1]);
    const lat = parseFloat(match[2]);
    if (Number.isFinite(lng) && Number.isFinite(lat)) {
      updateData.location_json = { lng, lat };
      const { reverseGeocodeCity } = await import("@/utils/location/reverseGeocodeCity");
      const city = await reverseGeocodeCity(lng, lat);
      updateData.city = city || null;
    }
  }
}

      if (avatarUrl) {
        updateData.avatar_url = avatarUrl;
      }

      // Optimistically update the cached profile so name/avatar appear instantly
      const { updateCachedProfile } = await import("@/hooks/profile/useCachedProfile");
      updateCachedProfile(user.id, updateData);

      const { error } = await supabase
        .from("profiles")
        .update(updateData)
        .eq("id", user.id);

      if (error) throw error;

      clearPifAddressCache();


      navigate("/profile");
    } catch (error) {
      console.error("Error updating profile:", error);
      toast({
        title: t('common.error'),
        description: t('common.action_failed'),
        variant: "destructive",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoading || profileLoading) {
    return (
      <div className="container max-w-3xl mx-auto py-8 px-4">
        <Skeleton className="h-8 w-48 mb-6" />
        <div className="space-y-4">
          <Skeleton className="h-24 w-24 rounded-full mx-auto" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="container max-w-3xl mx-auto py-8 px-4">
        <Card className="p-8 flex flex-col items-center">
          <AlertCircle className="text-amber-500 h-10 w-10 mb-4" />
          <h2 className="text-xl font-semibold mb-2">{t('auth.authentication_required')}</h2>
          <p className="text-muted-foreground">{t('auth.please_log_in')}</p>
        </Card>
      </div>
    );
  }

  const currentAvatarUrl = avatarUrl || (user as any).avatar_url;
  
  return (
    <>
      <div className="container max-w-3xl mx-auto py-8 px-4 pb-24">
        <div className="mb-2">
          <Link to="/profile">
            <Button variant="ghost" size="sm" className="gap-1 -ml-2">
              <ArrowLeft size={16} />
              {t('nav.back_to_profile')}
            </Button>
          </Link>
        </div>
        <h1 className="text-3xl font-bold text-foreground text-center mb-6">{t('profile.edit_profile')}</h1>
        
        <div className="mb-6 flex justify-center">
          <AvatarUpload 
            avatarUrl={currentAvatarUrl} 
            onFileChange={setAvatar} 
          />
        </div>
        
        <ProfileForm formData={formData} onChange={handleFormChange} />
        <div className="mt-6 flex justify-end">
          <Button 
            onClick={handleSubmit} 
            disabled={isSubmitting || avatarLoading}
            className="w-full sm:w-auto"
          >
            {isSubmitting || avatarLoading ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t('common.saving')}
              </>
            ) : (
              t('common.save_changes')
            )}
          </Button>
        </div>
        {/* Saved on their own, separately from the form above (Trello #148). */}
        <SavedAddressesSection />
      </div>
      <MainNav />
    </>
  );
}

export default ProfileEdit;
