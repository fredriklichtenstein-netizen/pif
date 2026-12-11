import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { fetchMyProfile } from "@/services/profile/myProfile";
import { supabase } from "@/integrations/supabase/client";
import { useAuthStore } from "@/hooks/auth/authStore";
import { TERMS_VERSION } from "@/lib/terms";
import { savePendingPushToken } from "@/native/push";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "react-i18next";
import { Card, CardContent } from "@/components/ui/card";
import { LanguageSelector } from "@/components/common/LanguageSelector";
import { sanitizeFilename } from "@/utils/sanitizeFilename";
import { OnboardingProgress } from "@/components/profile/onboarding/OnboardingProgress";
import { StepWelcomeName } from "@/components/profile/onboarding/StepWelcomeName";
import { StepAvatar } from "@/components/profile/onboarding/StepAvatar";
import { StepAddressPhone } from "@/components/profile/onboarding/StepAddressPhone";
import { StepPickupPreferences } from "@/components/profile/onboarding/StepPickupPreferences";
import { StepLocationPermission } from "@/components/profile/onboarding/StepLocationPermission";
import type { PickupPreferencesData } from "@/components/profile/PickupPreferencesFields";

type Coordinates = { lat: number; lng: number };

const TOTAL_STEPS = 5;

// Mirror PrivateRoute/Profile: never let the prefill auth fetch spin forever.
const PREFILL_AUTH_TIMEOUT_MS = 5000;

const KNOWN_COUNTRY_CODES = ["+358", "+46", "+45", "+47"];

function splitPhone(phone: string | null | undefined): { countryCode: string; local: string } {
  const raw = (phone || "").trim();
  if (!raw) return { countryCode: "+46", local: "" };
  for (const code of KNOWN_COUNTRY_CODES) {
    if (raw.startsWith(code)) {
      return { countryCode: code, local: raw.slice(code.length) };
    }
  }
  return { countryCode: "+46", local: raw.replace(/^\+/, "") };
}

function parseLocation(loc: any): Coordinates | null {
  if (!loc) return null;
  const lng = Number(loc.lng ?? loc.x);
  const lat = Number(loc.lat ?? loc.y);
  if (Number.isFinite(lng) && Number.isFinite(lat)) return { lat, lng };
  return null;
}

/** Google's profile photo as a File, at a size fit for an avatar. Null if it can't be fetched. */
async function fetchGooglePhoto(url: string): Promise<File | null> {
  try {
    // googleusercontent URLs end in a size directive like "=s96-c".
    const sized = url.replace(/=s\d+(-c)?$/, "=s512-c");
    const res = await fetch(sized);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/")) return null;
    const ext = blob.type.split("/")[1] || "jpg";
    return new File([blob], `google-photo.${ext}`, { type: blob.type });
  } catch {
    return null;
  }
}

export default function CreateProfile() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { toast } = useToast();

  const [prefillLoading, setPrefillLoading] = useState(true);
  const [bailOut, setBailOut] = useState(false);
  const [hasSession, setHasSession] = useState<boolean | null>(null);
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [loading, setLoading] = useState(false);

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");

  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [existingAvatarUrl, setExistingAvatarUrl] = useState<string | null>(null);

  const [address, setAddress] = useState("");
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [existingCity, setExistingCity] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [countryCode, setCountryCode] = useState("+46");

  const [pickupData, setPickupData] = useState<PickupPreferencesData>({});
  const [termsAccepted, setTermsAccepted] = useState(false);

  // Prefill from existing profile row, then decide where to resume.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) {
          if (!cancelled) {
            setHasSession(false);
            setPrefillLoading(false);
          }
          return;
        }
        if (!cancelled) setHasSession(true);
        // Own profile during onboarding — address, phone and location_json are
        // not table-readable by any role; the RPC returns them by the same names.
        const { data: profile } = await fetchMyProfile();

        if (cancelled) return;

        // Single source of truth: if the DB flag says onboarding is done,
        // never render any wizard step — sync the store and redirect.
        if (profile?.onboarding_completed === true) {
          useAuthStore.getState().setProfileCompleted(true);
      // The phone registered for push at sign-in, before the profile existed.
      void savePendingPushToken();
          navigate("/", { replace: true });
          return;
        }

        // A Google or Apple sign-up has no profile name yet; start from the
        // one on the account (still editable in the name step). Apple's name
        // is put there by socialLogin.ts; Apple never shares a photo.
        const meta = (user as any)?.user_metadata || {};
        const [metaFirst = "", ...metaRest] = String(meta.full_name || meta.name || "").trim().split(/\s+/);
        const fName = (profile?.first_name || meta.given_name || metaFirst || "").trim();
        const lName = (profile?.last_name || meta.family_name || metaRest.join(" ") || "").trim();
        const avUrl = profile?.avatar_url || null;
        const addr = (profile?.address || "").trim();
        const coords = parseLocation((profile as any)?.location_json);
        const { countryCode: cc, local } = splitPhone(profile?.phone);

        setFirstName(fName);
        setLastName(lName);
        setExistingAvatarUrl(avUrl);
        setAvatarPreview(avUrl);
        // Start a Google sign-up from the Google profile photo. It's
        // downloaded and uploaded like a picked file (on "Nästa"), so the
        // avatar lives in our storage rather than hotlinking Google's.
        const googlePhoto: string | undefined = meta.avatar_url || meta.picture;
        if (!avUrl && googlePhoto) {
          void fetchGooglePhoto(googlePhoto).then((file) => {
            if (cancelled || !file) return;
            setAvatarFile((prev) => prev ?? file);
            setAvatarPreview((prev) => prev ?? URL.createObjectURL(file));
          });
        }
        setAddress(addr);
        setCoordinates(coords);
        setExistingCity(profile?.city || null);
        setCountryCode(cc);
        setPhone(local);

        const hasName = fName.length > 0 && lName.length > 0;
        const hasAvatar = !!avUrl;
        const hasAddress = addr.length > 0 && !!coords;

        // Silent completion: all mandatory fields present but the flag is
        // not yet set. Flip it in the background and go straight to /home
        // without ever rendering the wizard.
        if (hasName && hasAvatar && hasAddress && !profile?.onboarding_completed) {
          const { error } = await supabase
            .from("profiles")
            .update({ onboarding_completed: true })
            .eq("id", user.id);
          if (!error) {
            useAuthStore.getState().setProfileCompleted(true);
            navigate("/", { replace: true });
            return;
          }
        }

        // Otherwise resume at the first step missing mandatory data.
        if (!hasName) setStep(1);
        else if (!hasAvatar) setStep(2);
        else setStep(3);

        setPrefillLoading(false);
      } catch (err) {
        console.warn("Onboarding prefill failed:", err);
        if (!cancelled) setPrefillLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  // Safety timeout — if prefill never resolves (e.g. orphaned tab from email-app
  // in-app-browser handoff), stop showing the loader and fall through:
  // - no session detected -> render the sign-in fallback card
  // - session present but prefill still stalled -> proceed with empty defaults
  useEffect(() => {
    if (!prefillLoading) {
      setBailOut(false);
      return;
    }
    const timer = window.setTimeout(() => setBailOut(true), PREFILL_AUTH_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [prefillLoading]);

  const handleAvatarChange = (file: File) => {
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const handleAddressChange = (nextAddress: string, coords?: Coordinates) => {
    setAddress(nextAddress);
    if (coords) {
      setCoordinates(coords);
    } else {
      // Free typing invalidates a previously geocoded selection.
      setCoordinates(null);
    }
  };

  const handleComplete = async () => {
    if (loading) return; // re-entrancy guard: step 5 has two onComplete triggers
    if (!coordinates) return;
    if (!avatarFile && !existingAvatarUrl) return;
    setLoading(true);

    try {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!user) throw new Error("No user found");

      // Upload avatar only if the user picked a new file.
      let avatarUrl = existingAvatarUrl;
      if (avatarFile) {
        const safeName = sanitizeFilename(avatarFile.name);
        const fileExt = safeName.includes(".") ? safeName.split(".").pop() : "jpg";
        const fileName = `${user.id}/${Date.now()}.${fileExt}`;
        const { error: uploadError } = await supabase.storage
          .from("profile-photos")
          .upload(fileName, avatarFile);
        if (uploadError) throw uploadError;
        const { data: { publicUrl } } = supabase.storage
          .from("profile-photos")
          .getPublicUrl(fileName);
        avatarUrl = publicUrl;
      }

      // Resolve city from coordinates (skip if we already have one that matches).
      let city: string | null = existingCity;
      if (!city) {
        try {
          const { reverseGeocodeCity } = await import("@/utils/location/reverseGeocodeCity");
          city = (await reverseGeocodeCity(coordinates.lng, coordinates.lat)) || null;
        } catch (err) {
          console.warn("Reverse geocode failed:", err);
        }
      }

      const username = user.email ? user.email.split("@")[0] : `user_${Date.now()}`;
      const trimmedPhone = phone.trim();
      const persistedPhone = trimmedPhone.length > 0 ? `${countryCode}${trimmedPhone}` : null;

      const trimmedAddress = address.trim();
      const floorParsed = pickupData.pickupFloor && pickupData.pickupFloor.trim() !== ""
        ? parseInt(pickupData.pickupFloor, 10)
        : null;

      // A direct table upsert() can't work here: authenticated only has
      // column-level SELECT on profiles' public columns (see
      // services/profile/publicColumns.ts), and handle_new_user() already
      // inserted a bare row on signup, so this always resolves via
      // ON CONFLICT DO UPDATE — which requires SELECT on every column the
      // DO UPDATE clause touches, private ones included. complete_onboarding()
      // is a SECURITY DEFINER RPC scoped to auth.uid() that does the write
      // server-side instead, mirroring get_my_profile() on the read side.
      const { error: rpcError } = await supabase.rpc("complete_onboarding", {
        p_username: username,
        p_first_name: firstName.trim(),
        p_last_name: lastName.trim(),
        p_avatar_url: avatarUrl,
        p_address: trimmedAddress,
        p_city: city,
        p_location_json: { lng: coordinates.lng, lat: coordinates.lat },
        p_phone: persistedPhone,
        p_onboarding_completed: true,
        p_pickup_preference: pickupData.pickupPreference || null,
        p_pickup_address: pickupData.pickupAddressMode === 'custom'
          ? (pickupData.pickupAddress || null)
          : (pickupData.pickupPreference ? trimmedAddress || null : null),
        p_pickup_door_code: pickupData.pickupDoorCode || null,
        p_pickup_floor: Number.isFinite(floorParsed as number) ? floorParsed : null,
        p_pickup_instructions: pickupData.pickupInstructions || null,
      });
      if (rpcError) throw rpcError;

      // complete_onboarding() predates this default (Trello #149) and keeps
      // its signature for installed app builds, so it's written separately.
      // A failure here only loses the default, not the onboarding.
      if (pickupData.canMeetElsewhere) {
        const { error: meetError } = await (supabase.from("profiles") as any)
          .update({ pickup_can_meet_elsewhere: true })
          .eq("id", user.id);
        if (meetError) console.warn("saving pickup_can_meet_elsewhere failed", meetError);
      }

      // Step 1 required the terms checkbox. Recorded after the profile
      // exists; if this one call fails, the one-time terms screen asks again
      // later instead of failing the whole onboarding.
      if (termsAccepted) {
        const { error: termsError } = await (supabase.rpc as any)("accept_terms", { p_version: TERMS_VERSION });
        if (termsError) console.warn("accept_terms after onboarding failed", termsError);
      }

      useAuthStore.getState().setProfileCompleted(true);


      navigate("/", { replace: true });
    } catch (error: any) {
      console.error("Onboarding submission error:", error);
      toast({
        title: t("profile.create_error"),
        description: error.message || t("profile.unexpected_error"),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  // Orphaned-tab fallback: prefill timed out AND we could confirm there's no
  // session. Show a clear sign-in card instead of spinning forever.
  if ((bailOut && hasSession === false) || (!prefillLoading && hasSession === false)) {
    return (
      <div className="min-h-screen-dvh bg-background flex items-center justify-center p-4">
        <Card className="max-w-md w-full">
          <CardContent className="pt-6 flex flex-col items-center gap-4 text-center">
            <div className="text-xl font-bold">{t("profile.auth_required")}</div>
            <p className="text-muted-foreground">{t("profile.sign_in_to_view")}</p>
            <button
              className="text-primary underline"
              onClick={() => navigate("/auth", { replace: true })}
            >
              {t("profile.sign_in")}
            </button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Still loading and haven't timed out — show spinner. Once bailOut fires
  // with an assumed-valid session, fall through to render the wizard with
  // whatever defaults we have (Option A: keep the user moving).
  if (prefillLoading && !bailOut) {
    return (
      <div className="min-h-screen-dvh bg-background flex flex-col items-center justify-center p-4">
        <Loader2 className="h-8 w-8 animate-spin text-primary mb-4" />
        <p className="text-muted-foreground">{t("profile.loading")}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen-dvh bg-background py-8 px-4">
      <div className="max-w-md mx-auto space-y-6">
        <div className="flex justify-end">
          <LanguageSelector />
        </div>

        <OnboardingProgress current={step} total={TOTAL_STEPS} />

        <Card>
          <CardContent className="pt-6">
            {step === 1 && (
              <StepWelcomeName
                firstName={firstName}
                lastName={lastName}
                onChange={(patch) => {
                  if (patch.firstName !== undefined) setFirstName(patch.firstName);
                  if (patch.lastName !== undefined) setLastName(patch.lastName);
                }}
                onNext={() => setStep(2)}
                termsAccepted={termsAccepted}
                onTermsAcceptedChange={setTermsAccepted}
              />
            )}

            {step === 2 && (
              <StepAvatar
                avatarFile={avatarFile}
                avatarUrl={avatarPreview}
                hasExistingAvatar={!!existingAvatarUrl}
                onFileChange={handleAvatarChange}
                onNext={() => setStep(3)}
                onBack={() => setStep(1)}
              />
            )}

            {step === 3 && (
              <StepAddressPhone
                address={address}
                coordinates={coordinates}
                phone={phone}
                countryCode={countryCode}
                loading={loading}
                onAddressChange={handleAddressChange}
                onPhoneChange={(newPhone, newCountryCode) => {
                  setPhone(newPhone);
                  setCountryCode(newCountryCode);
                }}
                onBack={() => setStep(2)}
                onComplete={() => setStep(4)}
                completeLabel={t("profile.onboarding.next")}
              />
            )}

            {step === 4 && (
              <StepPickupPreferences
                address={address}
                data={pickupData}
                loading={loading}
                onChange={setPickupData}
                onBack={() => setStep(3)}
                onComplete={() => setStep(5)}
                advanceLabel={t("profile.onboarding.next")}
              />
            )}

            {step === 5 && (
              <StepLocationPermission
                loading={loading}
                onBack={() => setStep(4)}
                onComplete={handleComplete}
              />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
