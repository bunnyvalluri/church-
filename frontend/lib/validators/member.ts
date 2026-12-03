import { z } from 'zod';

export const CHURCH_BRANCHES = [
  'Shapur Nagar',
  'Subhash Nagar',
  'Bahadurpally',
] as const;

export type ChurchBranchName = (typeof CHURCH_BRANCHES)[number];

/**
 * Normalizes any branch name/slug/variant into the canonical DB Branch name
 * ('Shapur Nagar' | 'Subhash Nagar' | 'Bahadurpally' | 'ALL') or null.
 */
export function normalizeBranchName(input?: string | null): string | null {
  if (!input) return null;
  const cleaned = input.trim();
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  if (lower === 'all' || lower === 'all branches' || lower === 'global') {
    return 'ALL';
  }
  if (lower.includes('shapur')) return 'Shapur Nagar';
  if (lower.includes('subhash')) return 'Subhash Nagar';
  if (lower.includes('bahadur')) return 'Bahadurpally';
  return cleaned;
}

/**
 * Resolves a branch string stored either in User.branch or legacy User.address `[Branch] ...` prefix.
 */
export function extractBranchFromProfile(
  branch?: string | null,
  address?: string | null
): { branch: string; cleanAddress: string } {
  const addr = address || '';
  const match = addr.match(/^\[([^\]]+)\]\s*(.*)$/);
  const normalizedExplicit = normalizeBranchName(branch);

  if (normalizedExplicit && normalizedExplicit !== 'ALL') {
    return {
      branch: normalizedExplicit,
      cleanAddress: match ? match[2].trim() : addr.trim(),
    };
  }
  if (match) {
    return {
      branch: normalizeBranchName(match[1]) || 'Subhash Nagar',
      cleanAddress: match[2].trim(),
    };
  }
  return {
    branch: 'Subhash Nagar',
    cleanAddress: addr.trim(),
  };
}

const optionalTrimmedString = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .optional()
    .nullable();

const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8, 'Idempotency key too short')
  .max(128, 'Idempotency key too long')
  .optional();

const phoneSchema = z
  .string()
  .trim()
  .max(24, 'Phone number too long')
  .refine(
    (v) => v === '' || /^[+\d][\d\s\-().]{6,22}$/.test(v),
    'Please enter a valid phone number'
  )
  .optional()
  .nullable();

const imageUrlOrDataSchema = z
  .string()
  .trim()
  .max(2_800_000, 'Image payload is too large (max ~2MB)')
  .refine(
    (v) =>
      v === '' ||
      v.startsWith('https://') ||
      v.startsWith('http://') ||
      v.startsWith('/') ||
      /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(v),
    'Image must be a valid URL or base64 image'
  )
  .optional()
  .nullable();

export const MemberProfileUpdateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(120, 'Name must be at most 120 characters')
    .optional(),
  phone: phoneSchema,
  address: optionalTrimmedString(500),
  branch: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => (v ? normalizeBranchName(v) : null)),
  branchId: optionalTrimmedString(64),
  image: imageUrlOrDataSchema,
  /** Optimistic Concurrency Control token matching User.updatedAt ISO timestamp */
  expectedUpdatedAt: z.string().datetime().optional().nullable(),
});

export const PrayerCategorySchema = z.enum([
  'HEALTH',
  'FAMILY',
  'FINANCIAL',
  'SPIRITUAL',
  'GUIDANCE',
  'THANKSGIVING',
  'OTHER',
]);

export const PrayerStatusSchema = z.enum(['PENDING', 'PRAYING', 'ANSWERED']);

export const MemberPrayerCreateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(3, 'Prayer title must be at least 3 characters')
    .max(180, 'Prayer title must be at most 180 characters'),
  description: z
    .string()
    .trim()
    .min(5, 'Please share a bit more detail (at least 5 characters)')
    .max(4000, 'Prayer request description is too long'),
  category: PrayerCategorySchema.default('OTHER'),
  branch: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => (v ? normalizeBranchName(v) : null)),
  isAnonymous: z.boolean().optional().default(false),
  idempotencyKey: idempotencyKeySchema,
});

export const MemberPrayerUpdateSchema = z.object({
  id: z.string().trim().min(1, 'Prayer request ID is required'),
  status: PrayerStatusSchema.optional(),
  title: z.string().trim().min(3).max(180).optional(),
  description: z.string().trim().min(5).max(4000).optional(),
  category: PrayerCategorySchema.optional(),
  isAnonymous: z.boolean().optional(),
  pastoralNote: optionalTrimmedString(2000),
});

export const MemberEventRsvpSchema = z.object({
  eventId: z.string().trim().min(1, 'Event ID is required'),
  branch: optionalTrimmedString(80),
  phone: phoneSchema,
  idempotencyKey: idempotencyKeySchema,
});

export const MemberEventCancelSchema = z.object({
  eventId: z.string().trim().min(1, 'Event ID is required'),
});

export const VolunteerCreateSchema = z.object({
  type: z.enum(['MINISTRY', 'NGO']).default('MINISTRY'),
  ministry: z
    .string()
    .trim()
    .min(2, 'Please select a ministry or outreach program')
    .max(120),
  branch: z
    .string()
    .trim()
    .min(2, 'Please select a branch')
    .max(80)
    .transform((v) => normalizeBranchName(v) || 'Subhash Nagar'),
  phone: z
    .string()
    .trim()
    .min(7, 'Please enter a valid contact phone number')
    .max(24)
    .refine(
      (v) => /^[+\d][\d\s\-().]{6,22}$/.test(v),
      'Please enter a valid phone number'
    ),
  availability: z
    .array(z.string().trim().min(1).max(60))
    .min(1, 'Please select at least one availability slot')
    .max(12),
  skills: optionalTrimmedString(1500),
  experience: optionalTrimmedString(1500),
  contactMethod: z.enum(['WhatsApp', 'Call', 'Email']).default('WhatsApp'),
  projectId: optionalTrimmedString(64),
  idempotencyKey: idempotencyKeySchema,
});

export const VolunteerStatusUpdateSchema = z.object({
  id: z.string().trim().min(1, 'Application ID is required'),
  status: z.enum(['Pending', 'Approved', 'Active', 'Rejected', 'PENDING', 'APPROVED', 'ACTIVE', 'REJECTED']),
  reviewNotes: optionalTrimmedString(1000),
  type: z.enum(['MINISTRY', 'NGO']).optional(),
});

export const MemberNotificationPreferencesSchema = z.object({
  smsEnabled: z.boolean().optional(),
  emailEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  events: z.boolean().optional(),
  sundayService: z.boolean().optional(),
  prayerMeetings: z.boolean().optional(),
  sermons: z.boolean().optional(),
  specialPrograms: z.boolean().optional(),
  donations: z.boolean().optional(),
  emergencyAlerts: z.boolean().optional(),
  youthPrograms: z.boolean().optional(),
});

export const FeedbackCategorySchema = z.enum([
  'WORSHIP',
  'SERMONS',
  'EVENTS',
  'COMMUNITY',
  'FACILITIES',
  'ONLINE_PLATFORM',
  'LEADERSHIP',
  'OVERALL',
]);

export const MemberFeedbackCreateSchema = z.object({
  rating: z.coerce.number().int().min(1, 'Rating must be between 1 and 5').max(5, 'Rating must be between 1 and 5'),
  category: FeedbackCategorySchema.default('OVERALL'),
  comment: z.string().trim().max(3000, 'Comment is too long').optional().nullable(),
  isAnonymous: z.boolean().optional().default(false),
  emoji: z.string().trim().max(16).optional().nullable(),
});

export const AnnouncementCreateSchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(200),
  content: z.string().trim().min(3, 'Content is required').max(4000),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  branch: z
    .string()
    .trim()
    .max(80)
    .optional()
    .nullable()
    .transform((v) => normalizeBranchName(v) || 'ALL'),
  expiresAt: z
    .string()
    .datetime()
    .optional()
    .nullable()
    .or(z.literal('')),
});
