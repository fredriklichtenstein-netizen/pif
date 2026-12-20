
import React, { useEffect, useState } from "react";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { AddressInput } from "@/components/profile/address/AddressInput";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { ChevronDown, Handshake, DoorOpen, Sparkles } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import type { PostFormData } from "@/types/post";
import { useTranslation } from 'react-i18next';
import { cn } from "@/lib/utils";
import { PostFieldError } from "./PostFieldError";
import { PostFormExtraPlaces } from "./PostFormExtraPlaces";
import { DISTANCE_STEPS } from "@/utils/distance";

// Slider steps: 1, 2, 3, 5, 10, 15, 25, null(Unlimited) — mirrors the
// viewer-side distance filter's step set for a consistent distance vocabulary.
const RADIUS_MAX_STEP = DISTANCE_STEPS.length; // index for "Unlimited"

function radiusToStep(radius: number | null | undefined): number {
  if (radius == null) return RADIUS_MAX_STEP;
  const idx = DISTANCE_STEPS.indexOf(radius);
  return idx >= 0 ? idx : RADIUS_MAX_STEP;
}

function stepToRadius(step: number): number | null {
  if (step >= RADIUS_MAX_STEP) return null;
  return DISTANCE_STEPS[step];
}

interface PostFormLocationProps {
  formData: PostFormData;
  setFormData: (formData: PostFormData | ((prev: PostFormData) => PostFormData)) => void;
  onAddressSelect?: (address: string, coordinates: { lat: number; lng: number }) => void;
  fieldErrors?: Partial<Record<string, string>>;
}

type PickupOption = 'meetup' | 'leave_at_door' | 'flexible';


export function PostFormLocation({
  formData,
  setFormData,
  onAddressSelect,
  fieldErrors = {},
}: PostFormLocationProps) {
  const { t } = useTranslation();
  const isRequest = formData.item_type === 'request';

  const pickupOptions: { value: PickupOption; label: string; icon: React.ElementType }[] = [
    { value: 'meetup', label: t('post.pickup_meetup'), icon: Handshake },
    { value: 'leave_at_door', label: t('post.pickup_leave_at_door'), icon: DoorOpen },
    { value: 'flexible', label: t('post.pickup_flexible'), icon: Sparkles },
  ];

  const selectedPref = formData.pickup_preference as PickupOption | '' | undefined;

  const selectPref = (value: PickupOption) => {
    setFormData((prev) => ({
      ...prev,
      pickup_preference: prev.pickup_preference === value ? '' : value,
    }));
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 className="text-lg font-semibold">
          {isRequest ? t('post.step_search_area') : t('post.step_location')}
        </h3>
        <p className="text-sm text-muted-foreground">
          {isRequest
            ? t('post.search_area_placeholder')
            : t('post.location_question')
          }
        </p>

      </div>

      <div className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="location">
            {isRequest ? t('post.search_area_label') : t('post.location_label')} *
          </Label>
          <AddressInput
            value={formData.location}
            alwaysShowMap
            defaultCenter={formData.coordinates ?? undefined}
            onChange={(address, coordinates) => {
              setFormData(prev => ({
                ...prev,
                location: address,
                coordinates: coordinates || null
              }));
              if (onAddressSelect && coordinates) {
                onAddressSelect(address, coordinates);
              }
            }}
            belowSearch={
              <div className="space-y-3">
                <PostFieldError message={fieldErrors.location} />
                <div
                  className={cn(
                    "text-sm p-3 rounded-lg border",
                    isRequest
                      ? "text-blue-600 bg-blue-50 border-blue-200"
                      : "text-green-600 bg-green-50 border-green-200"
                  )}
                >
                  <strong>🔒 {t('post.privacy_notice').split(':')[0]}:</strong> {t('post.privacy_notice').split(':')[1]}
                </div>
                {/* Also at other saved addresses (Trello #148). */}
                <PostFormExtraPlaces formData={formData} setFormData={setFormData} />
                {/* Above the map, outside the collapsed pickup details, so it
                    can be ticked without opening them. Shows "Kan mötas upp"
                    on the card. */}
                {!isRequest && (
                  <div className="flex items-start gap-3 rounded-lg border p-3">
                    <Checkbox
                      id="can-meet-elsewhere"
                      checked={!!formData.can_meet_elsewhere}
                      onCheckedChange={(checked) =>
                        setFormData((prev) => ({ ...prev, can_meet_elsewhere: checked === true }))
                      }
                      className="mt-0.5"
                    />
                    <Label htmlFor="can-meet-elsewhere" className="cursor-pointer space-y-1">
                      <span className="block text-sm font-medium">{t('post.can_meet_elsewhere')}</span>
                      <span className="block text-xs font-normal text-muted-foreground">{t('post.can_meet_elsewhere_hint')}</span>
                    </Label>
                  </div>
                )}
              </div>
            }
          />
        </div>

        {isRequest && (
          <p className="text-sm text-muted-foreground">
            {t('post.search_area_description')}
          </p>
        )}

        <div className="space-y-2">
          <Label>{t('post.visibility_radius_label')}</Label>
          <p className="text-xs text-muted-foreground">{t('post.visibility_radius_description')}</p>
          <div className="flex items-center gap-3">
            <Slider
              value={[radiusToStep(formData.visibilityRadiusKm)]}
              min={0}
              max={RADIUS_MAX_STEP}
              step={1}
              onValueChange={(value) =>
                setFormData((prev) => ({ ...prev, visibilityRadiusKm: stepToRadius(value[0]) }))
              }
              className="flex-1 max-w-xs"
              aria-label={t('post.visibility_radius_label')}
            />
            <span className="text-sm font-semibold text-foreground whitespace-nowrap min-w-[4.5rem] text-right">
              {formData.visibilityRadiusKm ? `${formData.visibilityRadiusKm} km` : t('interactions.all')}
            </span>
          </div>
        </div>

        {/* Only the handover choice is set here: others see it on the post.
            Address, door code, floor, instructions and phone are chosen when
            the receiver is chosen (Trello #148, 2026-12-20). */}
        {!isRequest && (
          <Collapsible defaultOpen={!!formData.pickup_preference} className="border rounded-lg">
            <CollapsibleTrigger className="flex w-full items-center justify-between p-4 text-sm font-medium hover:bg-muted/30 transition-colors">
              <span>{t('post.pickup_handover_optional')}</span>
              <ChevronDown className="h-4 w-4 transition-transform data-[state=open]:rotate-180" />
            </CollapsibleTrigger>
            <CollapsibleContent className="p-4 pt-0 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {pickupOptions.map(({ value, label, icon: Icon }) => {
                  const active = selectedPref === value;
                  return (
                    <Button
                      key={value}
                      type="button"
                      variant={active ? "default" : "outline"}
                      onClick={() => selectPref(value)}
                      className={cn(
                        "h-auto min-h-[64px] py-3 px-3 flex flex-col items-center justify-center gap-1.5 text-center whitespace-normal",
                        active && "ring-2 ring-primary"
                      )}
                    >
                      <Icon className="h-5 w-5" />
                      <span className="text-sm font-medium leading-tight">{label}</span>
                    </Button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">{t('post.pickup_details_at_selection')}</p>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </div>
  );
}
