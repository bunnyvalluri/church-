/**
 * frontend/lib/authErrors.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Unified Sanitized & Localized Auth Error Translation Pipeline
 * Maps client Zod codes, HTTP API error codes (429 / 503 / 401 / 409),
 * and Firebase Auth codes through `t.pages.login` / `t.pages.register`.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { translations } from '@/lib/translations';

export type AuthErrorFlow = 'login' | 'register';

function extractAuthCode(msg?: string): string | null {
  if (!msg) return null;
  const match = msg.match(/\(auth\/[^)]+\)/);
  return match ? match[0].replace(/[()]/g, '') : null;
}

export function resolveAuthErrorMessage(
  errStr: string,
  t: any,
  flow: AuthErrorFlow,
  retryAfterSeconds?: number
): string {
  if (!errStr) return '';

  const loginT = t?.pages?.login || translations.en.pages.login;
  const registerT = t?.pages?.register || translations.en.pages.register;

  // Silent cancellations
  if (
    errStr === 'auth/popup-closed-by-user' ||
    errStr === 'auth/user-cancelled' ||
    errStr === 'auth/cancelled-popup-request'
  ) {
    return '';
  }

  const baseRateLimitMsg =
    flow === 'register' ? registerT.errors.rateLimited : loginT.errors.rateLimited;
  const rateLimitMessage =
    retryAfterSeconds && retryAfterSeconds > 0
      ? `${baseRateLimitMsg} (${retryAfterSeconds}s)`
      : baseRateLimitMsg;

  const loginMap: Record<string, string> = {
    'auth/invalid-credential': loginT.errors.invalidCredential,
    'auth/invalid-login-credentials': loginT.errors.invalidCredential,
    'auth/user-not-found': loginT.errors.userNotFound,
    'auth/wrong-password': loginT.errors.wrongPassword,
    'auth/user-disabled':
      'Your account has been disabled. Please contact the church administrator.',
    'auth/invalid-email': loginT.errors.invalidEmail,
    'auth/missing-password': loginT.errors.missingPassword,
    'auth/password-too-long': loginT.errors.passwordTooLong,
    'auth/too-many-requests': rateLimitMessage,
    RATE_LIMIT_EXCEEDED: rateLimitMessage,
    'auth/operation-not-allowed': loginT.errors.operationNotAllowed,
    'auth/popup-blocked': loginT.errors.popupBlocked,
    'auth/network-request-failed': loginT.errors.networkFailed,
    'auth/unauthorized-domain': loginT.errors.unauthorizedDomain,
    'auth/auth-domain-config-required': loginT.errors.unauthorizedDomain,
    'auth/internal-error': loginT.errors.genericFailed,
    AUTH_SERVICE_UNAVAILABLE: loginT.errors.serviceUnavailable,
    OAUTH_SERVICE_UNAVAILABLE: loginT.errors.serviceUnavailable,
    'social-redirect-failed': loginT.errors.socialFailed,
    'social-generic-failed': loginT.errors.socialFailed,
    'sign-in-failed': loginT.errors.genericFailed,
    'network-offline': loginT.errors.networkFailed,
    'auth-not-ready': loginT.errors.serviceUnavailable,
  };

  const registerMap: Record<string, string> = {
    'first-name-required': registerT.errors.firstNameRequired,
    'first-name-too-long': registerT.errors.firstNameTooLong,
    'last-name-required': registerT.errors.lastNameRequired,
    'last-name-too-long': registerT.errors.lastNameTooLong,
    'phone-too-long': registerT.errors.phoneTooLong,
    'passwords-mismatch': registerT.errors.mismatch,
    'password-too-short': registerT.errors.tooShort,
    'password-too-long': registerT.errors.tooLong,
    'password-missing-uppercase': registerT.errors.missingUppercase,
    'password-missing-number': registerT.errors.missingNumber,
    'password-missing-special': registerT.errors.missingSpecial,
    'invalid-email-format': registerT.errors.invalidEmail,
    'terms-required': registerT.errors.termsRequired,
    'auth/email-already-in-use': registerT.errors.emailInUse,
    'auth/weak-password': registerT.errors.weakPassword,
    'auth/invalid-email': registerT.errors.invalidEmail,
    'auth/network-request-failed': loginT.errors.networkFailed,
    'auth/too-many-requests': rateLimitMessage,
    RATE_LIMIT_EXCEEDED: rateLimitMessage,
    AUTH_SERVICE_UNAVAILABLE: registerT.errors.serviceUnavailable,
    'auth-not-ready': registerT.errors.serviceUnavailable,
    'registration-failed': registerT.errors.genericFailed,
  };

  const activeMap = flow === 'register' ? registerMap : loginMap;
  if (activeMap[errStr]) return activeMap[errStr];

  const extracted = extractAuthCode(errStr);
  if (extracted && activeMap[extracted]) return activeMap[extracted];

  const rawMsgMap: Record<string, string> = {
    'Invalid email or password.': loginT.errors.invalidCredential,
    'Invalid email or password format': loginT.errors.invalidCredential,
    'Passwords do not match.': registerT.errors.mismatch,
    'Passwords do not match': registerT.errors.mismatch,
    'Password must be at least 8 characters.': registerT.errors.tooShort,
    'Password must be at least 8 characters long': registerT.errors.tooShort,
    'Password cannot exceed 128 characters': registerT.errors.tooLong,
    'Password must contain at least one uppercase letter': registerT.errors.missingUppercase,
    'Password must contain at least one number': registerT.errors.missingNumber,
    'Password must contain at least one special character': registerT.errors.missingSpecial,
    'You must accept the Terms of Service and Privacy Policy to register':
      registerT.errors.termsRequired,
    'An account with this email address already exists. Please sign in.':
      registerT.errors.emailInUse,
    'Please enter a valid email address':
      flow === 'register' ? registerT.errors.invalidEmail : loginT.errors.invalidEmail,
  };

  if (rawMsgMap[errStr]) return rawMsgMap[errStr];

  if (errStr.startsWith('auth/')) {
    return flow === 'register' ? registerT.errors.genericFailed : loginT.errors.genericFailed;
  }

  return errStr;
}
