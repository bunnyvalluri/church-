/**
 * frontend/lib/validators/auth.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Strictly typed Zod schemas shared across BOTH client components (/login,
 * /register, GoogleSignInButton) and server API routes (/api/auth/*).
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { z } from 'zod';

/**
 * Lightweight isomorphic string normalization & basic XSS/control-char stripping
 * safe for Client Components. Server handlers additionally run full `sanitize-html`.
 */
export function normalizeInputString(value: string): string {
  return value
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/<[^>]*>/g, '')
    .trim();
}

export const loginPayloadSchema = z.object({
  email: z
    .string({ required_error: 'auth/invalid-email' })
    .transform(normalizeInputString)
    .pipe(
      z
        .string()
        .min(1, 'auth/invalid-email')
        .max(254, 'auth/invalid-email')
        .email('auth/invalid-email')
        .transform((v) => v.toLowerCase())
    ),
  password: z
    .string({ required_error: 'auth/missing-password' })
    .min(1, 'auth/missing-password')
    .max(128, 'auth/password-too-long'),
});

export type LoginPayload = z.infer<typeof loginPayloadSchema>;

export const registerPayloadSchema = z
  .object({
    firstName: z
      .string({ required_error: 'first-name-required' })
      .transform(normalizeInputString)
      .pipe(
        z
          .string()
          .min(1, 'first-name-required')
          .max(50, 'first-name-too-long')
      ),
    lastName: z
      .string({ required_error: 'last-name-required' })
      .transform(normalizeInputString)
      .pipe(
        z
          .string()
          .min(1, 'last-name-required')
          .max(50, 'last-name-too-long')
      ),
    email: z
      .string({ required_error: 'invalid-email-format' })
      .transform(normalizeInputString)
      .pipe(
        z
          .string()
          .min(1, 'invalid-email-format')
          .max(254, 'invalid-email-format')
          .email('invalid-email-format')
          .transform((v) => v.toLowerCase())
      ),
    phone: z
      .string()
      .transform(normalizeInputString)
      .pipe(z.string().max(30, 'phone-too-long'))
      .optional()
      .nullable()
      .transform((v) => (v && v.length > 0 ? v : null)),
    password: z
      .string({ required_error: 'password-too-short' })
      .min(8, 'password-too-short')
      .max(128, 'password-too-long')
      .regex(/[A-Z]/, 'password-missing-uppercase')
      .regex(/[0-9]/, 'password-missing-number')
      .regex(/[^A-Za-z0-9]/, 'password-missing-special'),
    confirmPassword: z
      .string({ required_error: 'passwords-mismatch' })
      .min(1, 'passwords-mismatch'),
    termsAccepted: z
      .boolean()
      .refine((val) => val === true, {
        message: 'terms-required',
      }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'passwords-mismatch',
    path: ['confirmPassword'],
  });

export type RegisterPayload = z.infer<typeof registerPayloadSchema>;

export const googleAuthPayloadSchema = z
  .object({
    credential: z.string().trim().min(20).max(8192).optional(),
    accessToken: z.string().trim().min(20).max(8192).optional(),
    idToken: z.string().trim().min(20).max(8192).optional(),
  })
  .refine((data) => data.credential || data.accessToken || data.idToken, {
    message: 'Google credential token or access token is required',
  });

export type GoogleAuthPayload = z.infer<typeof googleAuthPayloadSchema>;

export const syncPayloadSchema = z.object({
  uid: z.string().trim().min(1).max(256),
  email: z
    .string()
    .transform(normalizeInputString)
    .pipe(z.string().email().max(254).transform((v) => v.toLowerCase())),
  name: z
    .string()
    .transform(normalizeInputString)
    .pipe(z.string().max(200))
    .optional()
    .nullable(),
  photoURL: z.string().trim().max(100000).optional().nullable(),
  phoneNumber: z
    .string()
    .transform(normalizeInputString)
    .pipe(z.string().max(50))
    .optional()
    .nullable(),
  idToken: z.string().trim().max(8192).optional().nullable(),
});

export type SyncPayload = z.infer<typeof syncPayloadSchema>;

export const forgotPasswordPayloadSchema = z.object({
  email: z
    .string({ required_error: 'invalid-email-format' })
    .transform(normalizeInputString)
    .pipe(z.string().email('invalid-email-format').max(254).transform((v) => v.toLowerCase())),
});

export type ForgotPasswordPayload = z.infer<typeof forgotPasswordPayloadSchema>;
