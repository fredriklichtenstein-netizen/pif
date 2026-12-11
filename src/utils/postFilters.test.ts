import { describe, expect, it } from "vitest";
import { applyPostFilters } from "./postFilters";
import type { Post } from "@/types/post";

const post = (id: number, user_id = "owner", item_type = "offer") =>
  ({ id: String(id), user_id, item_type } as unknown as Post);
const posts = [post(1), post(2), post(3, "me"), post(4, "me", "request")];
const base = { categories: [], conditions: [], itemTypes: [], currentUserId: "me" };
const ids = (out: Post[]) => out.map((p) => p.id);

describe("applyPostFilters: Mitt lists", () => {
  it("'posts' keeps only the viewer's own posts", () => {
    expect(ids(applyPostFilters(posts, { ...base, myList: "posts" }))).toEqual(["3", "4"]);
  });

  it("'with_interest' keeps own posts that have interest", () => {
    const out = applyPostFilters(posts, { ...base, myList: "with_interest" }, { withInterest: new Set(["4", "1"]) });
    expect(ids(out)).toEqual(["4"]);
  });

  it("'saved' keeps only saved posts", () => {
    expect(ids(applyPostFilters(posts, { ...base, myList: "saved" }, { saved: new Set(["2"]) }))).toEqual(["2"]);
  });

  it("'commented' keeps only posts the viewer commented on", () => {
    const out = applyPostFilters(posts, { ...base, myList: "commented" }, { commented: new Set(["1", "3"]) });
    expect(ids(out)).toEqual(["1", "3"]);
  });

  it("'interested' keeps posts the viewer showed interest in", () => {
    const out = applyPostFilters(posts, { ...base, myList: "interested" }, { interested: new Set(["2"]) });
    expect(ids(out)).toEqual(["2"]);
  });

  it("a list whose ids aren't loaded is not applied", () => {
    expect(applyPostFilters(posts, { ...base, myList: "saved" })).toHaveLength(4);
  });

  it("type filter still applies inside a list", () => {
    expect(ids(applyPostFilters(posts, { ...base, myList: "posts", itemTypes: ["request"] }))).toEqual(["4"]);
  });
});

describe("applyPostFilters: hideOwnPosts", () => {
  it("hides own posts in the Alla view", () => {
    expect(ids(applyPostFilters(posts, { ...base, hideOwnPosts: true }))).toEqual(["1", "2"]);
  });

  it("is ignored inside a Mitt list", () => {
    expect(ids(applyPostFilters(posts, { ...base, hideOwnPosts: true, myList: "posts" }))).toEqual(["3", "4"]);
  });

  it("does nothing when off", () => {
    expect(applyPostFilters(posts, base)).toHaveLength(4);
  });
});
