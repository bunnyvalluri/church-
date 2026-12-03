/**
 * frontend/lib/sanitize.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Server-Side XSS Sanitization Utility backed by `sanitize-html`.
 * Strips all HTML tags, scripts, event attributes, and control characters.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import sanitizeHtml from 'sanitize-html';

export function sanitizePlainText(input: string): string {
  const stripped = sanitizeHtml(input, {
    allowedTags: [],
    allowedAttributes: {},
    disallowedTagsMode: 'discard',
  });
  // Strip null bytes and non-printable ASCII control chars (preserve normal whitespace)
  return stripped.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '').trim();
}

export function sanitizeOptionalPlainText(input: string | null | undefined): string | null {
  if (!input) return null;
  const cleaned = sanitizePlainText(input);
  return cleaned.length > 0 ? cleaned : null;
}
