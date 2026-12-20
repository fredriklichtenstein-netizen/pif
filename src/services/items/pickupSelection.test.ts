import { describe, expect, it } from "vitest";
import { buildPickupPrefill, type PickupContext } from "./pickupSelection";

const base: PickupContext = {
  places: [
    { position: 0, address: "Hemgatan 1, Stockholm" },
    { position: 1, address: "Jobbvägen 2, Kista" },
  ],
  placeDetails: {
    0: { doorCode: "", floor: "", instructions: "" },
    1: { doorCode: "", floor: "", instructions: "" },
  },
  itemPhone: "",
  saved: [{ address: "jobbvägen 2, kista", pickupDoorCode: "5555", pickupFloor: "3", pickupInstructions: "Receptionen" }],
  profile: { addresses: ["Hemgatan 1, Stockholm"], doorCode: "1111", floor: "2", instructions: "", phone: "0701" },
};

describe("buildPickupPrefill", () => {
  it("uses the profile's details for the PIF address, phone filled but off", () => {
    const d = buildPickupPrefill(base, 0);
    expect(d).toMatchObject({ doorCode: "1111", floor: "2", phone: "0701" });
    expect(d.on).toEqual({ address: true, doorCode: true, floor: true, instructions: false, phone: false });
  });

  it("uses the matching saved address for an extra place", () => {
    const d = buildPickupPrefill(base, 1);
    expect(d).toMatchObject({ doorCode: "5555", floor: "3", instructions: "Receptionen" });
    expect(d.on.instructions).toBe(true);
  });

  it("prefers what the post itself stored, and its phone starts on", () => {
    const ctx = { ...base, itemPhone: "0709", placeDetails: { ...base.placeDetails, 0: { doorCode: "9999", floor: "", instructions: "" } } };
    const d = buildPickupPrefill(ctx, 0);
    expect(d).toMatchObject({ doorCode: "9999", floor: "", phone: "0709" });
    expect(d.on.phone).toBe(true);
  });

  it("starts empty for an address nothing is known about", () => {
    const ctx = { ...base, places: [{ position: 0, address: "Annanstans 5" }], saved: [] };
    const d = buildPickupPrefill(ctx, 0);
    expect(d).toMatchObject({ doorCode: "", floor: "", instructions: "" });
    expect(d.on.address).toBe(true);
  });
});
