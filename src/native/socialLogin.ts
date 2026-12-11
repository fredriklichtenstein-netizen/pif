import { Capacitor } from "@capacitor/core";
import { setLastSignInMethod } from "@/lib/lastSignInMethod";
import { SocialLogin } from "@capgo/capacitor-social-login";
import { supabase } from "@/integrations/supabase/client";

// Native sign-in for the iOS/Android apps. The web keeps Google Identity
// Services (GoogleSignInButton): Google refuses to sign users in from inside
// an app's web view, so the apps use the system sign-in sheets instead and
// hand the resulting ID token to Supabase, exactly like the web flow does.

// Public OAuth client ids (Google Cloud project "PIF App", pif-app-490223).
// Web client: the audience of Android ID tokens, and the one Supabase trusts.
export const GOOGLE_WEB_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  "992970004204-1qjdivgukepd9nj3u5ve62pa0m0dgu0e.apps.googleusercontent.com";
// iOS client (type "iOS", bundle id community.pif.pif). Its reversed form is
// the URL scheme in ios/App/App/Info.plist; Supabase lists it under the
// Google provider's additional client ids.
export const GOOGLE_IOS_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_IOS_CLIENT_ID ||
  "992970004204-d2vebr9i05cuijh4p9rnmn46rpm66kt4.apps.googleusercontent.com";

export type NativeProvider = "google" | "apple";

export function nativeProviders(): NativeProvider[] {
  if (!Capacitor.isNativePlatform()) return [];
  const platform = Capacitor.getPlatform();
  const providers: NativeProvider[] = [];
  // Apple first on iOS, as Apple's guidelines ask for equal or better prominence.
  if (platform === "ios") providers.push("apple");
  if (platform === "android" || (platform === "ios" && GOOGLE_IOS_CLIENT_ID)) providers.push("google");
  return providers;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

let initialized: Promise<void> | null = null;
function initialize(): Promise<void> {
  initialized ??= SocialLogin.initialize({
    google: {
      webClientId: GOOGLE_WEB_CLIENT_ID,
      iOSClientId: GOOGLE_IOS_CLIENT_ID || undefined,
      iOSServerClientId: GOOGLE_WEB_CLIENT_ID,
      mode: "online",
    },
    // Apple is iOS-only. On Android the plugin refuses an Apple config without
    // a web redirect URL, and that failure took Google sign-in down with it.
    ...(Capacitor.getPlatform() === "ios"
      ? { apple: { clientId: "community.pif.pif", redirectUrl: "" } }
      : {}),
  }).catch((err) => {
    initialized = null;
    throw err;
  });
  return initialized;
}

export class NativeSignInCancelled extends Error {}

function looksCancelled(err: unknown): boolean {
  const text = `${(err as { code?: unknown })?.code ?? ""} ${(err as Error)?.message ?? ""}`.toLowerCase();
  return /cancel|1001|dismiss|user closed/.test(text);
}

/**
 * Shows the system sign-in sheet and signs the user in to Supabase with the
 * returned ID token. The provider sees only the SHA-256 of the nonce; Supabase
 * gets the raw value and checks the two match, so a stolen token can't be
 * replayed. Throws NativeSignInCancelled when the user backs out.
 */
export async function signInNatively(provider: NativeProvider): Promise<void> {
  await initialize();
  const rawNonce = crypto.randomUUID();
  const hashedNonce = await sha256Hex(rawNonce);

  let idToken: string | null | undefined;
  // Apple's one-time authorization code (the plugin's legacy mode puts it in
  // accessToken.token). Handed to apple-token after sign-in; see below.
  let appleCode: string | null | undefined;
  // Apple sends the name only on the first authorization (and never a photo),
  // and not inside the ID token, so Supabase never sees it on its own.
  let appleName: { given: string; family: string } | null = null;
  try {
    if (provider === "google") {
      const res = await SocialLogin.login({
        provider: "google",
        // Android already asks for email + profile + openid by default, and
        // refuses any `scopes` unless MainActivity is changed for the plugin.
        options:
          Capacitor.getPlatform() === "android"
            ? { nonce: hashedNonce }
            : { scopes: ["email", "profile"], nonce: hashedNonce },
      });
      idToken = (res.result as { idToken?: string | null }).idToken;
    } else {
      const res = await SocialLogin.login({
        provider: "apple",
        options: { scopes: ["email", "name"], nonce: hashedNonce },
      });
      idToken = res.result.idToken;
      appleCode = res.result.authorizationCode ?? res.result.accessToken?.token;
      const given = res.result.profile?.givenName?.trim() ?? "";
      const family = res.result.profile?.familyName?.trim() ?? "";
      if (given || family) appleName = { given, family };
    }
  } catch (err) {
    if (looksCancelled(err)) throw new NativeSignInCancelled();
    throw err;
  }

  if (!idToken) throw new Error(`${provider}: no ID token returned`);

  const { error } = await supabase.auth.signInWithIdToken({
    provider,
    token: idToken,
    nonce: rawNonce,
  });
  if (error) throw error;
  setLastSignInMethod(provider);

  if (provider === "apple" && appleCode) storeAppleToken(appleCode);
  if (appleName) await saveAppleName(appleName);
}

/**
 * Puts Apple's name on the account like Google's (given_name / family_name /
 * full_name), so "Skapa profil" starts from it. Only when the account has no
 * name yet; awaited so the profile page sees it, but never fails the sign-in.
 */
async function saveAppleName({ given, family }: { given: string; family: string }): Promise<void> {
  try {
    const { data } = await supabase.auth.getUser();
    const meta = data.user?.user_metadata ?? {};
    if (meta.full_name || meta.given_name) return;
    const { error } = await supabase.auth.updateUser({
      data: { given_name: given, family_name: family, full_name: `${given} ${family}`.trim() },
    });
    if (error) console.warn("[socialLogin] saving Apple name failed", error);
  } catch (err) {
    console.warn("[socialLogin] saving Apple name failed", err);
  }
}

/**
 * Lets the server swap Apple's authorization code for a refresh token, which
 * delete-account revokes when the account is deleted (App Store guideline
 * 5.1.1(v)). Fire and forget: a failure never affects the sign-in, and the
 * next Apple sign-in tries again.
 */
function storeAppleToken(code: string): void {
  void supabase.functions
    .invoke("apple-token", { body: { code } })
    .then(({ error }) => {
      if (error) console.warn("[socialLogin] apple-token failed", error);
    })
    .catch((err) => console.warn("[socialLogin] apple-token failed", err));
}

/**
 * After the account is deleted: drop the Apple name the plugin keeps on the
 * device (Apple sends it only once, so the plugin caches it). No-op on the web
 * and Android; never throws.
 */
export async function forgetAppleOnDevice(): Promise<void> {
  if (Capacitor.getPlatform() !== "ios") return;
  try {
    await initialize();
    await SocialLogin.logout({ provider: "apple", clearCachedUserInfo: true });
  } catch (err) {
    console.warn("[socialLogin] clearing Apple info failed", err);
  }
}
