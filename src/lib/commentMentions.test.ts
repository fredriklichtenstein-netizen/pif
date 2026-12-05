import { describe, expect, it } from "vitest";
import { activeMentionQuery, filterCandidates, mentionsStillInText, splitMentions } from "./commentMentions";

describe("activeMentionQuery", () => {
  it("finds the @query before the caret", () => {
    expect(activeMentionQuery("hej @An", 7)).toEqual({ start: 4, query: "An" });
    expect(activeMentionQuery("@", 1)).toEqual({ start: 0, query: "" });
  });
  it("ignores @ inside a word and finished tags", () => {
    expect(activeMentionQuery("mail@x", 6)).toBeNull();
    expect(activeMentionQuery("@Anna har en cykel", 18)).toBeNull();
    expect(activeMentionQuery("hej\n@", 5)).toEqual({ start: 4, query: "" });
    expect(activeMentionQuery("@An\nna", 6)).toBeNull();
  });
});

describe("mentionsStillInText", () => {
  it("keeps tags still in the text, once per person", () => {
    const picks = [
      { id: "1", name: "Anna" },
      { id: "2", name: "Bo" },
      { id: "1", name: "Anna" },
    ];
    expect(mentionsStillInText("hej @Anna!", picks)).toEqual([{ id: "1", name: "Anna" }]);
    expect(mentionsStillInText("hej", undefined)).toEqual([]);
  });
});

describe("filterCandidates", () => {
  const all = [
    { id: "1", firstName: "Anna", lastName: "Berg", avatarUrl: null, isOwner: true },
    { id: "2", firstName: "Bo", lastName: "Ek", avatarUrl: null, isOwner: false },
  ];
  it("matches first or last name, case-insensitive", () => {
    expect(filterCandidates(all, "ek").map((c) => c.id)).toEqual(["2"]);
    expect(filterCandidates(all, "").length).toBe(2);
  });
});

describe("splitMentions", () => {
  it("marks @name tags and leaves the rest", () => {
    expect(splitMentions("hej @Anna och @Annika", ["Anna"])).toEqual([
      { text: "hej ", mention: false },
      { text: "@Anna", mention: true },
      { text: " och @Annika", mention: false },
    ]);
  });
  it("returns the text whole without names", () => {
    expect(splitMentions("hej @Anna", undefined)).toEqual([{ text: "hej @Anna", mention: false }]);
  });
});
