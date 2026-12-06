import { describe, expect, it } from "vitest";
import { linkPifChats, type LinkableChat } from "./linkedChats";

const chat = (over: Partial<LinkableChat>): LinkableChat => ({
  conversationId: "c1",
  itemId: "1",
  title: "Lampa",
  itemType: "offer",
  itemStatus: "active",
  closedAt: null,
  reopenedAt: null,
  otherUserId: "u2",
  ...over,
});

describe("linkPifChats", () => {
  it("links open chats with the same person about active pifs", () => {
    const out = linkPifChats([
      chat({ conversationId: "c1", itemId: "10", title: "Lampa" }),
      chat({ conversationId: "c2", itemId: "11", title: "Stol" }),
      chat({ conversationId: "c3", itemId: "12", title: "Bok", otherUserId: "u3" }),
    ]);
    expect(out.c1).toEqual([{ conversationId: "c2", itemId: "11", title: "Stol" }]);
    expect(out.c2).toEqual([{ conversationId: "c1", itemId: "10", title: "Lampa" }]);
    expect(out.c3).toBeUndefined();
  });

  it("leaves out wishes, finished posts and closed chats", () => {
    const out = linkPifChats([
      chat({ conversationId: "c1", itemId: "10" }),
      chat({ conversationId: "c2", itemId: "11", itemType: "request" }),
      chat({ conversationId: "c3", itemId: "12", itemStatus: "completed" }),
      chat({ conversationId: "c4", itemId: "13", closedAt: "2026-12-01" }),
    ]);
    expect(out).toEqual({});
  });

  it("keeps a reopened chat linked", () => {
    const out = linkPifChats([
      chat({ conversationId: "c1", itemId: "10" }),
      chat({ conversationId: "c2", itemId: "11", closedAt: "2026-12-01", reopenedAt: "2026-12-02" }),
    ]);
    expect(Object.keys(out).sort()).toEqual(["c1", "c2"]);
  });

  it("lists three linked pifs oldest first", () => {
    const out = linkPifChats([
      chat({ conversationId: "c3", itemId: "30" }),
      chat({ conversationId: "c1", itemId: "10" }),
      chat({ conversationId: "c2", itemId: "20" }),
    ]);
    expect(out.c2.map((l) => l.itemId)).toEqual(["10", "30"]);
  });
});
