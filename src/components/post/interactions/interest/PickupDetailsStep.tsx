import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { PickupDraft, PickupField } from "@/services/items/pickupSelection";

interface Props {
  /** The chosen address, or null when none was chosen. */
  address: string | null;
  value: PickupDraft;
  onChange: (next: PickupDraft) => void;
  /** The address is always sent (the receiver picks among offered places). */
  fixedAddress?: boolean;
  /** Inside a list that scrolls itself. */
  embedded?: boolean;
  /** Keeps element ids unique when several are on screen. */
  idPrefix?: string;
}

/**
 * "Hämtinfo" when choosing a pif's receiver (Trello #148): the chosen address
 * and its pickup details, each with a switch. Only what's switched on is sent.
 */
export function PickupDetailsStep({ address, value, onChange, fixedAddress, embedded, idPrefix = "pickup-step" }: Props) {
  const { t } = useTranslation();
  const toggle = (f: PickupField, on: boolean) => onChange({ ...value, on: { ...value.on, [f]: on } });
  const set = (patch: Partial<PickupDraft>) => onChange({ ...value, ...patch });

  return (
    <div className={embedded ? "space-y-4" : "space-y-4 max-h-[55dvh] overflow-y-auto pr-1"}>
      {!fixedAddress && (
        <>
          <Row label={t("interactions.pickup_send_address")} id={`${idPrefix}-address`} on={!!address && value.on.address} disabled={!address} onToggle={(on) => toggle("address", on)}>
            <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm break-words">{address}</div>
          </Row>
          {!(address && value.on.address) && (
            <p className="text-xs text-muted-foreground -mt-2">{t("interactions.pickup_no_address")}</p>
          )}
        </>
      )}

      <Row label={t("post.pickup_door_code")} id={`${idPrefix}-door`} on={value.on.doorCode} onToggle={(on) => toggle("doorCode", on)}>
        <Input
          id={`${idPrefix}-door`}
          value={value.doorCode}
          maxLength={40}
          placeholder={t("post.pickup_door_code_placeholder")}
          onChange={(e) => set({ doorCode: e.target.value })}
        />
      </Row>

      <Row label={t("post.pickup_floor")} id={`${idPrefix}-floor`} on={value.on.floor} onToggle={(on) => toggle("floor", on)}>
        <Input
          id={`${idPrefix}-floor`}
          type="number"
          inputMode="numeric"
          value={value.floor}
          placeholder={t("post.pickup_floor_placeholder")}
          onChange={(e) => set({ floor: e.target.value })}
        />
      </Row>

      <Row label={t("post.pickup_instructions")} id={`${idPrefix}-instructions`} on={value.on.instructions} onToggle={(on) => toggle("instructions", on)}>
        <Textarea
          id={`${idPrefix}-instructions`}
          value={value.instructions}
          maxLength={500}
          placeholder={t("post.pickup_instructions_placeholder")}
          onChange={(e) => set({ instructions: e.target.value })}
          className="min-h-[70px]"
        />
      </Row>

      <Row label={t("post.pickup_phone")} id={`${idPrefix}-phone`} on={value.on.phone} onToggle={(on) => toggle("phone", on)}>
        <Input
          id={`${idPrefix}-phone`}
          type="tel"
          inputMode="tel"
          value={value.phone}
          maxLength={40}
          placeholder={t("post.pickup_phone_placeholder")}
          onChange={(e) => set({ phone: e.target.value })}
        />
      </Row>
    </div>
  );
}

function Row({
  label,
  id,
  on,
  disabled,
  onToggle,
  children,
}: {
  label: string;
  id: string;
  on: boolean;
  disabled?: boolean;
  onToggle: (on: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={`${id}-switch`}>{label}</Label>
        <Switch id={`${id}-switch`} checked={on} disabled={disabled} onCheckedChange={onToggle} />
      </div>
      {on && children}
    </div>
  );
}
