import { describe, expect, it } from "vitest";
import { isSearchActive, orFiltersFor, searchTerms } from "./searchTerms";

describe("searchTerms", () => {
  it("splits into words and drops PostgREST syntax", () => {
    expect(searchTerms("  barn cykel ")).toEqual(["barn", "cykel"]);
    expect(searchTerms("a,b(c)*d%e")).toEqual(["a", "b", "c", "d", "e"]);
    expect(searchTerms("f\\g\"h'i")).toEqual(["f", "g", "h", "i"]);
    expect(searchTerms("")).toEqual([]);
  });

  it("caps the number and length of words", () => {
    expect(searchTerms("a b c d e f g")).toHaveLength(5);
    expect(searchTerms("x".repeat(100))[0]).toHaveLength(40);
  });

  it("needs two characters", () => {
    expect(isSearchActive("a")).toBe(false);
    expect(isSearchActive(" ,, ")).toBe(false);
    expect(isSearchActive("ab")).toBe(true);
    expect(isSearchActive("å ö")).toBe(true);
  });

  it("builds one or-filter per word", () => {
    expect(orFiltersFor(["soffa", "grå"], ["title", "description"])).toEqual([
      "title.ilike.*soffa*,description.ilike.*soffa*",
      "title.ilike.*grå*,description.ilike.*grå*",
    ]);
  });
});
