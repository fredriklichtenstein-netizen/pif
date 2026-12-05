import { describe, expect, it } from "vitest";
import { methodFromSession } from "./lastSignInMethod";

const token = (amr: unknown) =>
  `x.${btoa(JSON.stringify({ amr })).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}.y`;

describe("methodFromSession", () => {
  it("password sessions are email", () => {
    expect(methodFromSession({ access_token: token([{ method: "password", timestamp: 1 }]) })).toBe("email");
  });
  it("oauth uses the one social provider", () => {
    const user = { app_metadata: { providers: ["email", "google"] } };
    expect(methodFromSession({ access_token: token([{ method: "oauth", timestamp: 1 }]), user })).toBe("google");
  });
  it("newest authentication wins", () => {
    const user = { app_metadata: { providers: ["apple"] } };
    const amr = [{ method: "password", timestamp: 1 }, { method: "oauth", timestamp: 2 }];
    expect(methodFromSession({ access_token: token(amr), user })).toBe("apple");
  });
  it("gives null when unclear", () => {
    const both = { app_metadata: { providers: ["google", "apple"] } };
    expect(methodFromSession({ access_token: token([{ method: "oauth", timestamp: 1 }]), user: both })).toBeNull();
    expect(methodFromSession({ access_token: token([{ method: "otp", timestamp: 1 }]) })).toBeNull();
    expect(methodFromSession({ access_token: "garbage" })).toBeNull();
    expect(methodFromSession(null)).toBeNull();
  });
});
