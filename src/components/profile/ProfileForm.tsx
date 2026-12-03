
import { Card, CardContent } from "@/components/ui/card";
import { AddressInput } from "./address/AddressInput";
import { PhoneInput } from "./PhoneInput";
import { NameFields } from "@/components/forms/fields/NameFields";
import { Label } from "@/components/ui/label";
import { useTranslation } from "react-i18next";
import { PickupPreferencesFields } from "./PickupPreferencesFields";
import { Textarea } from "@/components/ui/textarea";

export const BIO_MAX_LENGTH = 300;

interface ProfileFormData {
  firstName: string;
  lastName: string;
  phone: string;
  address: string;
  dateOfBirth?: Date;
  countryCode: string;
  pickupPreference?: 'meetup' | 'leave_at_door' | 'flexible' | '';
  canMeetElsewhere?: boolean;
  pickupAddress?: string;
  pickupAddressMode?: 'primary' | 'custom';
  pickupDoorCode?: string;
  pickupFloor?: string;
  pickupInstructions?: string;
  bio?: string;
}

interface ProfileFormProps {
  formData: ProfileFormData;
  onChange: (data: ProfileFormData) => void;
}

export function ProfileForm({ formData, onChange }: ProfileFormProps) {
  const { t } = useTranslation();
  const handleChange = (updates: Partial<ProfileFormData>) => {
    onChange({
      ...formData,
      ...updates
    });
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="pt-6">
          <div className="space-y-4">
            <NameFields
              firstName={formData.firstName}
              lastName={formData.lastName}
              onFirstNameChange={(firstName) => handleChange({ firstName })}
              onLastNameChange={(lastName) => handleChange({ lastName })}
            />

            <div className="space-y-2">
              <Label htmlFor="profile-bio">{t('profile.bio')}</Label>
              <Textarea
                id="profile-bio"
                value={formData.bio ?? ""}
                onChange={(e) => handleChange({ bio: e.target.value.slice(0, BIO_MAX_LENGTH) })}
                placeholder={t('profile.bio_placeholder')}
                maxLength={BIO_MAX_LENGTH}
                rows={3}
              />
              <p className="text-xs text-muted-foreground flex justify-between gap-2">
                <span>{t('profile.bio_hint')}</span>
                <span>{(formData.bio ?? "").length}/{BIO_MAX_LENGTH}</span>
              </p>
            </div>

            <div className="space-y-2">
              <Label>{t('profile.mobile_phone')}</Label>
              <PhoneInput
                value={formData.phone}
                countryCode={formData.countryCode}
                onPhoneChange={(phone, countryCode) =>
                  handleChange({ phone, countryCode })
                }
              />
            </div>

            <div className="space-y-2">
              <Label>{t('profile.primary_address')}</Label>
              {/* alwaysShowMap: same fix as onboarding's StepAddressPhone --
                  without it the map only renders after an address has
                  already been picked, so there's no way to tap the map to
                  set a location before typing anything. */}
              <AddressInput
                value={formData.address}
                onChange={(address) => handleChange({ address })}
                hidePifAddress
                alwaysShowMap
              />
            </div>

            <PickupPreferencesFields
              primaryAddress={formData.address}
              formData={formData}
              onChange={(patch) => handleChange(patch)}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
