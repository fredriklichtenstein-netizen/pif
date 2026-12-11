import { describe, expect, it } from "vitest";
import { splitChatText, splitWebLinks, webHref } from "./chatLinks";

const urls = (text: string) => splitWebLinks(text).filter((s) => s.type === "url").map((s) => s.text);

describe("splitWebLinks", () => {
  it("finds http(s) and www links", () => {
    expect(urls("Kolla https://example.com/a?b=1 och www.blocket.se")).toEqual([
      "https://example.com/a?b=1",
      "www.blocket.se",
    ]);
  });

  it("gives www links an https href", () => {
    const seg = splitWebLinks("www.blocket.se").find((s) => s.type === "url");
    expect(seg && "href" in seg && seg.href).toBe("https://www.blocket.se/");
  });

  it("leaves sentence punctuation and unmatched brackets outside the link", () => {
    expect(urls("Se https://pif.today/feed. Tack!")).toEqual(["https://pif.today/feed"]);
    expect(urls("(se https://x.se/a)")).toEqual(["https://x.se/a"]);
    expect(urls("https://sv.wikipedia.org/wiki/Fika_(svensk)")).toEqual([
      "https://sv.wikipedia.org/wiki/Fika_(svensk)",
    ]);
    expect(urls("Är det här? https://x.se/a?")).toEqual(["https://x.se/a"]);
  });

  it("ignores bare domains, other schemes and broken links", () => {
    expect(urls("pif.today är bäst")).toEqual([]);
    expect(urls("javascript:alert(1) ftp://x.se")).toEqual([]);
    expect(urls("https:// och www.")).toEqual([]);
  });

  it("keeps all text around the links", () => {
    const text = "Hej! https://a.se/x, sedan www.b.se.";
    expect(splitWebLinks(text).map((s) => s.text).join("")).toBe(text);
  });
});

describe("webHref", () => {
  it("only accepts http(s) URLs with a real host", () => {
    expect(webHref("https://localhost")).toBeNull();
    expect(webHref("http://a.se")).toBe("http://a.se/");
  });
});

describe("splitChatText", () => {
  it("links phone numbers outside links but not digits inside them", () => {
    const segs = splitChatText("Ring 070-123 45 67 eller se https://x.se/0701234567");
    expect(segs.map((s) => s.type)).toEqual(["text", "phone", "text", "url"]);
  });
});
