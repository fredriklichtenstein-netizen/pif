/**
 * Which sign-in method was last used on this device (Trello #137), so the
 * sign-in screen can mark it "Senast använd". Device-local only: it says
 * nothing about the account and is never sent anywhere.
 */
export type SignInMethod = "email" | "google" | "apple";

const KEY = "pif:last_sign_in_method";
const METHODS: SignInMethod[] = ["email", "google", "apple"];

export function getLastSignInMethod(): SignInMethod | null {
  try {
    const v = localStorage.getItem(KEY);
    return METHODS.includes(v as SignInMethod) ? (v as SignInMethod) : null;
  } catch {
    return null;
  }
}

export function setLastSignInMethod(method: SignInMethod): void {
  try {
    localStorage.setItem(KEY, method);
  } catch {
    // Private mode / storage full: the badge is a nicety, never an error.
  }
}
