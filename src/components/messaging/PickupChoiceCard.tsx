import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useToast } from "@/hooks/use-toast";
import { useDistanceCalculation } from "@/hooks/useDistanceCalculation";
import { choosePickupPlace, fetchPickupChoices, type PickupChoice } from "@/services/items/pickupSelection";

interface Props {
  itemId: number;
  role: "piffer" | "receiver";
  otherName: string;
  /** Changes when the chat's messages change: the choice may have been made. */
  refreshKey: number;
}

/**
 * The receiver picks the pickup address (Trello #148, 2026-12-26). Shown in a
 * pif's chat while the giver has let the receiver choose and nobody has yet.
 * The receiver sees each place's area and distance, never an address, until
 * they pick; the giver sees the addresses and can pick on the receiver's
 * behalf. The choice is final; changes are agreed in the chat.
 */
export function PickupChoiceCard({ itemId, role, otherName, refreshKey }: Props) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [choices, setChoices] = useState<PickupChoice[]>([]);
  const [picked, setPicked] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(role === "receiver");

  const load = useCallback(() => {
    fetchPickupChoices(itemId)
      .then(setChoices)
      .catch((e) => {
        console.warn("[PickupChoiceCard] lookup failed", e);
        setChoices([]);
      });
  }, [itemId]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  if (choices.length === 0) return null;

  const submit = async () => {
    if (!picked || busy) return;
    setBusy(true);
    const { error } = await choosePickupPlace(itemId, Number(picked));
    setBusy(false);
    if (error) {
      console.error("[PickupChoiceCard] choose failed", error);
      toast({ title: t("interactions.pickup_choice_failed"), variant: "destructive" });
    }
    // Chosen, or chosen by the other person meanwhile: either way reload.
    load();
  };

  return (
    <div className="rounded-lg border border-primary/40 bg-primary/5 p-3 space-y-3" data-pickup-choice>
      <div className="flex items-start gap-2">
        <MapPin className="h-4 w-4 mt-0.5 text-primary shrink-0" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {role === "receiver"
              ? t("interactions.pickup_choice_title")
              : t("interactions.pickup_choice_waiting", { name: otherName })}
          </p>
          <p className="text-xs text-muted-foreground">
            {role === "receiver"
              ? t("interactions.pickup_choice_hint", { count: choices.length })
              : t("interactions.pickup_choice_waiting_hint", { name: otherName })}
          </p>
        </div>
      </div>

      {!open ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
          {t("interactions.pickup_choice_for", { name: otherName })}
        </Button>
      ) : (
        <>
          <RadioGroup value={picked} onValueChange={setPicked} className="gap-2">
            {choices.map((c) => (
              <ChoiceRow key={c.place} choice={c} showAddress={role === "piffer"} />
            ))}
          </RadioGroup>
          <Button type="button" size="sm" className="w-full" disabled={!picked || busy} onClick={submit}>
            {role === "receiver"
              ? t("interactions.pickup_choice_submit")
              : t("interactions.pickup_choice_submit_for", { name: otherName })}
          </Button>
        </>
      )}
    </div>
  );
}

function ChoiceRow({ choice, showAddress }: { choice: PickupChoice; showAddress: boolean }) {
  const distance = useDistanceCalculation(choice.coordinates);
  const id = `pickup-choice-${choice.place}`;
  return (
    <div className="flex items-start gap-2 rounded-md bg-background border px-3 py-2">
      <RadioGroupItem value={String(choice.place)} id={id} className="mt-0.5" />
      <Label htmlFor={id} className="flex-1 min-w-0 cursor-pointer font-normal">
        <span className="block text-sm font-medium break-words">
          {showAddress && choice.address ? choice.address : choice.area}
        </span>
        {distance && <span className="block text-xs text-muted-foreground">{distance}</span>}
      </Label>
    </div>
  );
}
