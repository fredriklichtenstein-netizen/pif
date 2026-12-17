import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2, MapPin, Pencil, Plus, Trash2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AddressInput } from "./address/AddressInput";
import { useToast } from "@/hooks/use-toast";
import {
  MAX_SAVED_ADDRESSES,
  createSavedAddress,
  deleteSavedAddress,
  listSavedAddresses,
  updateSavedAddress,
  type SavedAddress,
  type SavedAddressInput,
} from "@/services/profile/savedAddresses";

const EMPTY: SavedAddressInput = {
  label: "",
  address: "",
  coordinates: { lat: NaN, lng: NaN },
  pickupDoorCode: "",
  pickupFloor: "",
  pickupInstructions: "",
};

/**
 * "Mina andra adresser" (Trello #148): up to 3 extra addresses besides the
 * PIF address, e.g. work or a summer house. A post can then also be at them.
 * Saved straight away, separately from the profile form's own save button.
 * Private: nobody else sees the addresses or their names.
 */
export function SavedAddressesSection() {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [addresses, setAddresses] = useState<SavedAddress[] | null>(null);
  const [editing, setEditing] = useState<{ id: number | null; value: SavedAddressInput } | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<SavedAddress | null>(null);

  const load = useCallback(async () => {
    try {
      setAddresses(await listSavedAddresses());
    } catch (e) {
      console.error("[SavedAddresses] load failed", e);
      setAddresses([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const hasCoords = (v: SavedAddressInput) => Number.isFinite(v.coordinates.lat) && Number.isFinite(v.coordinates.lng);
  const canSave = !!editing && editing.value.label.trim().length > 0 && editing.value.address.trim().length > 0 && hasCoords(editing.value);

  const save = async () => {
    if (!editing || !canSave) return;
    setSaving(true);
    try {
      if (editing.id == null) await createSavedAddress(editing.value);
      else await updateSavedAddress(editing.id, editing.value);
      setEditing(null);
      await load();
      toast({ title: t("profile.saved_addresses_saved") });
    } catch (e: any) {
      console.error("[SavedAddresses] save failed", e);
      toast({
        title: t("profile.saved_addresses_error"),
        description: String(e?.message || "").includes("too_many_addresses")
          ? t("profile.saved_addresses_max", { count: MAX_SAVED_ADDRESSES })
          : undefined,
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await deleteSavedAddress(toDelete.id);
      await load();
    } catch (e) {
      console.error("[SavedAddresses] delete failed", e);
      toast({ title: t("profile.saved_addresses_error"), variant: "destructive" });
    } finally {
      setToDelete(null);
    }
  };

  const patch = (p: Partial<SavedAddressInput>) =>
    setEditing((prev) => (prev ? { ...prev, value: { ...prev.value, ...p } } : prev));

  const full = (addresses?.length ?? 0) >= MAX_SAVED_ADDRESSES;

  return (
    <Card className="mt-6">
      <CardContent className="p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">{t("profile.saved_addresses_title")}</h2>
          <p className="text-sm text-muted-foreground">{t("profile.saved_addresses_intro")}</p>
        </div>

        {addresses === null ? (
          <div className="flex justify-center py-4">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : (
          <ul className="space-y-2">
            {addresses.map((a) => (
              <li key={a.id} className="flex items-start gap-3 rounded-lg border p-3">
                <MapPin className="h-4 w-4 mt-0.5 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{a.label}</div>
                  <div className="text-xs text-muted-foreground break-words">{a.address}</div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("common.edit")}
                  onClick={() => setEditing({ id: a.id, value: { ...a } })}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t("common.delete")}
                  onClick={() => setToDelete(a)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}

        <Button
          type="button"
          variant="outline"
          className="w-full"
          disabled={addresses === null || full}
          onClick={() => setEditing({ id: null, value: { ...EMPTY } })}
        >
          <Plus className="h-4 w-4 mr-2" />
          {full ? t("profile.saved_addresses_max", { count: MAX_SAVED_ADDRESSES }) : t("profile.saved_addresses_add")}
        </Button>
      </CardContent>

      <Dialog open={!!editing} onOpenChange={(open) => !open && !saving && setEditing(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editing?.id == null ? t("profile.saved_addresses_add") : t("profile.saved_addresses_edit")}
            </DialogTitle>
            <DialogDescription>{t("profile.saved_addresses_private")}</DialogDescription>
          </DialogHeader>
          {editing && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="saved-address-label">{t("profile.saved_addresses_label")}</Label>
                <Input
                  id="saved-address-label"
                  value={editing.value.label}
                  maxLength={40}
                  placeholder={t("profile.saved_addresses_label_placeholder")}
                  onChange={(e) => patch({ label: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>{t("profile.saved_addresses_address")}</Label>
                <AddressInput
                  value={editing.value.address}
                  hidePifAddress
                  alwaysShowMap
                  defaultCenter={hasCoords(editing.value) ? editing.value.coordinates : undefined}
                  onChange={(address, coordinates) =>
                    patch({ address, coordinates: coordinates ?? { lat: NaN, lng: NaN } })
                  }
                />
              </div>
              <p className="text-sm font-medium pt-1">{t("profile.saved_addresses_pickup")}</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="saved-address-door">{t("post.pickup_door_code")}</Label>
                  <Input
                    id="saved-address-door"
                    value={editing.value.pickupDoorCode}
                    maxLength={40}
                    placeholder={t("post.pickup_door_code_placeholder")}
                    onChange={(e) => patch({ pickupDoorCode: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="saved-address-floor">{t("post.pickup_floor")}</Label>
                  <Input
                    id="saved-address-floor"
                    type="number"
                    inputMode="numeric"
                    value={editing.value.pickupFloor}
                    placeholder={t("post.pickup_floor_placeholder")}
                    onChange={(e) => patch({ pickupFloor: e.target.value })}
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="saved-address-instructions">{t("post.pickup_instructions")}</Label>
                <Textarea
                  id="saved-address-instructions"
                  value={editing.value.pickupInstructions}
                  maxLength={500}
                  placeholder={t("post.pickup_instructions_placeholder")}
                  onChange={(e) => patch({ pickupInstructions: e.target.value })}
                  className="min-h-[70px]"
                />
              </div>
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </Button>
            <Button type="button" disabled={!canSave || saving} onClick={save}>
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!toDelete} onOpenChange={(open) => !open && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("profile.saved_addresses_delete_title", { label: toDelete?.label ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("profile.saved_addresses_delete_body")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmDelete}>{t("common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
