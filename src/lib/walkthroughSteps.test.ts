import { describe, expect, it } from "vitest";
import { bubblePosition, WALKTHROUGH_STEPS } from "./walkthroughSteps";

describe("bubblePosition", () => {
  const vp = { width: 400, height: 800 };

  it("centres the bubble over the element when there's room", () => {
    const p = bubblePosition({ left: 180, top: 740, width: 40 }, vp, 200);
    expect(p.left).toBe(100);
    expect(p.arrowX).toBe(100);
    expect(p.bottom).toBe(74);
  });

  it("keeps the bubble on screen at the edges, arrow still on the element", () => {
    const left = bubblePosition({ left: 20, top: 740, width: 40 }, vp, 300);
    expect(left.left).toBe(12);
    expect(left.arrowX).toBe(28);
    const right = bubblePosition({ left: 350, top: 740, width: 40 }, vp, 300);
    expect(right.left).toBe(88);
    expect(right.arrowX).toBe(282);
  });
});

describe("WALKTHROUGH_STEPS", () => {
  it("starts and ends with a centred card", () => {
    expect(WALKTHROUGH_STEPS[0].anchor).toBeUndefined();
    expect(WALKTHROUGH_STEPS[WALKTHROUGH_STEPS.length - 1].anchor).toBeUndefined();
  });
});
