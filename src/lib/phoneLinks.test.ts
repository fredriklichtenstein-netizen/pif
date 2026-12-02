import { describe, expect, it } from "vitest";
import { splitPhoneNumbers } from "./phoneLinks";

const phones = (text: string) =>
  splitPhoneNumbers(text)
    .filter((s) => s.type === "phone")
    .map((s) => (s.type === "phone" ? [s.text, s.href] : []));

describe("splitPhoneNumbers", () => {
  it("finds Swedish mobile numbers in common formats", () => {
    expect(phones("Ring 070-123 45 67 efter fem")).toEqual([["070-123 45 67", "tel:0701234567"]]);
    expect(phones("0701234567")).toEqual([["0701234567", "tel:0701234567"]]);
    expect(phones("nr: 070 123 45 67.")).toEqual([["070 123 45 67", "tel:0701234567"]]);
  });

  it("finds landline and international numbers", () => {
    expect(phones("08-12 34 56")).toEqual([["08-12 34 56", "tel:08123456"]]);
    expect(phones("+46 70 123 45 67")).toEqual([["+46 70 123 45 67", "tel:+46701234567"]]);
    expect(phones("0046701234567")).toEqual([["0046701234567", "tel:+46701234567"]]);
  });

  it("does not swallow a following number", () => {
    expect(phones("0701234567 3 st")).toEqual([["0701234567", "tel:0701234567"]]);
  });

  it("leaves other numbers alone", () => {
    for (const text of ["2026-11-29", "kl 17:30", "123 45 Stockholm", "pris 150 kr", "port 1234", "rum 0 och 1"]) {
      expect(phones(text)).toEqual([]);
    }
  });

  it("keeps the surrounding text", () => {
    expect(splitPhoneNumbers("a 0701234567 b").map((s) => s.text).join("")).toBe("a 0701234567 b");
  });
});
