export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/authMiddleware';
import {
  normalizeBranchName,
  extractBranchFromProfile,
} from '@/lib/validators/member';

const POLL_INTERVAL_MS = 3500;
const HEARTBEAT_EVERY_TICKS = 4; // ~14s
const STREAM_MAX_MS = 48_000; // Close cleanly before Vercel 60s limit so EventSource auto-reconnects seamlessly

function computeDigest(input: unknown): string {
  return crypto
    .createHash('sha1')
    .update(JSON.stringify(input))
    .digest('hex');
}

function normalizeVolStatus(status: string): 'PENDING' | 'APPROVED' | 'ACTIVE' | 'REJECTED' {
  const s = (status || 'PENDING').toUpperCase();
  if (s === 'APPROVED') return 'APPROVED';
  if (s === 'ACTIVE') return 'ACTIVE';
  if (s === 'REJECTED') return 'REJECTED';
  return 'PENDING';
}

async function fetchMemberRealtimeState(
  userId: string,
  userEmail: string,
  requestedBranch: string | null
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      address: true,
      branch: true,
      branchId: true,
      image: true,
      role: true,
      updatedAt: true,
      createdAt: true,
    },
  });

  const resolvedProfileBranch = user
    ? extractBranchFromProfile(user.branch, user.address)
    : { branch: 'Subhash Nagar', cleanAddress: '' };

  const activeBranch =
    requestedBranch && requestedBranch !== 'ALL'
      ? requestedBranch
      : requestedBranch === 'ALL'
      ? 'ALL'
      : resolvedProfileBranch.branch;

  const now = new Date();
  const branchAnnouncementClause =
    activeBranch && activeBranch !== 'ALL'
      ? {
          OR: [
            { branch: 'ALL' },
            { branch: activeBranch },
            { branchRef: { name: { equals: activeBranch, mode: 'insensitive' as const } } },
          ],
        }
      : {};

  const volunteerOwnership = {
    OR: [
      { memberId: userId },
      ...(userEmail ? [{ email: userEmail }] : []),
    ],
  };

  const [
    prayers,
    announcements,
    events,
    registrations,
    ministryVols,
    ngoVols,
    donations,
  ] = await Promise.all([
    prisma.prayerRequest.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      select: {
        id: true,
        userId: true,
        title: true,
        description: true,
        category: true,
        branch: true,
        pastoralNote: true,
        isAnonymous: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.announcement.findMany({
      where: {
        isActive: true,
        AND: [
          { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
          branchAnnouncementClause,
        ],
      },
      include: { branchRef: { select: { id: true, name: true } } },
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
      take: 40,
    }),
    prisma.event.findMany({
      where: { isDeleted: false, isPublished: true },
      include: { branch: { select: { id: true, name: true } } },
      orderBy: { date: 'asc' },
      take: 100,
    }),
    prisma.eventRegistration.findMany({
      where: {
        userId,
        status: { in: ['REGISTERED', 'WAITLISTED'] },
      },
      select: {
        id: true,
        eventId: true,
        status: true,
        qrCode: true,
        branch: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    prisma.volunteer.findMany({
      where: volunteerOwnership,
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.ngoVolunteer.findMany({
      where: volunteerOwnership,
      include: { project: { select: { id: true, title: true } } },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
    prisma.donation.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 30,
      include: {
        purposeRelation: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
        receipt: {
          select: {
            id: true,
            receiptNumber: true,
            verificationCode: true,
            pdfUrl: true,
            issuedAt: true,
          },
        },
      },
    }),
  ]);

  const volunteers = [
    ...ministryVols.map((v) => ({
      id: v.id,
      type: (v.applicationType === 'NGO' ? 'NGO' : 'MINISTRY') as 'MINISTRY' | 'NGO',
      memberId: v.memberId,
      name: v.name,
      email: v.email,
      phone: v.phone || '',
      ministry: v.ministry,
      branch: v.branch || 'Subhash Nagar',
      availability: v.availability || [],
      skills: v.skills || '',
      experience: v.experience || '',
      contactMethod: (v.contactMethod as 'WhatsApp' | 'Call' | 'Email') || 'WhatsApp',
      reviewNotes: v.reviewNotes || null,
      status: normalizeVolStatus(v.status),
      rawStatus: v.status,
      appliedAt: v.appliedAt,
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    })),
    ...ngoVols.map((v) => ({
      id: v.id,
      type: 'NGO' as const,
      memberId: v.memberId,
      name: v.name,
      email: v.email,
      phone: v.phone || '',
      ministry: v.ministry || v.project?.title || 'KCM Relief & NGO Outreach',
      branch: v.branch || 'Subhash Nagar',
      availability: v.availability || [],
      skills: v.skills || '',
      experience: '',
      contactMethod: (v.contactMethod as 'WhatsApp' | 'Call' | 'Email') || 'WhatsApp',
      reviewNotes: v.reviewNotes || null,
      status: normalizeVolStatus(v.status),
      rawStatus: v.status,
      appliedAt: v.createdAt.toISOString().slice(0, 10),
      createdAt: v.createdAt.toISOString(),
      updatedAt: v.updatedAt.toISOString(),
    })),
  ].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const formattedDonations = donations.map((d) => ({
    id: d.id,
    amount: d.amount,
    currency: d.currency,
    purpose: d.purposeRelation?.name || d.purpose,
    purposeId: d.purposeId,
    branch: d.branch?.name || d.branchName || 'Subhash Nagar',
    paymentMethod: d.paymentMethod,
    upiApp: d.upiApp,
    razorpayOrderId: d.razorpayOrderId,
    razorpayPaymentId: d.razorpayPaymentId,
    status: d.status,
    donorName: d.donorName,
    donorEmail: d.donorEmail,
    isAnonymous: d.isAnonymous,
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
    receipt: d.receipt
      ? {
          id: d.receipt.id,
          receiptNumber: d.receipt.receiptNumber,
          verificationCode: d.receipt.verificationCode,
          issuedAt: d.receipt.issuedAt.toISOString(),
          htmlUrl: `/api/donations/receipt/${d.id}?format=html`,
          downloadUrl: `/api/donations/receipt/${d.id}?format=download`,
          pdfUrl: `/api/receipts/${d.receipt.id}/pdf`,
        }
      : null,
  }));

  const registeredEventIds = registrations.map((r) => r.eventId);

  const profilePayload = user
    ? {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone || '',
        address: resolvedProfileBranch.cleanAddress,
        branch: resolvedProfileBranch.branch,
        image: user.image || '',
        role: user.role,
        updatedAt: user.updatedAt.toISOString(),
      }
    : null;

  const digests = {
    profile: computeDigest(profilePayload),
    prayers: computeDigest(prayers.map((p) => [p.id, p.status, p.updatedAt])),
    announcements: computeDigest(announcements.map((a) => [a.id, a.priority, a.branch, a.updatedAt])),
    events: computeDigest({
      events: events.map((e) => [e.id, e.remainingSeats, e.updatedAt]),
      regs: registrations.map((r) => [r.id, r.status, r.updatedAt]),
    }),
    volunteers: computeDigest(volunteers.map((v) => [v.id, v.status, v.updatedAt])),
    donations: computeDigest(
      formattedDonations.map((d) => [d.id, d.status, d.receipt?.id || null, d.updatedAt])
    ),
  };

  return {
    activeBranch,
    profile: profilePayload,
    prayers,
    announcements,
    events,
    registeredEventIds,
    registrations,
    volunteers,
    donations: formattedDonations,
    digests,
  };
}

/**
 * GET /api/member/stream
 * Vercel-safe Server-Sent Events stream scoped strictly to the authenticated member.
 * Automatically closes cleanly before function timeout with `retry: 2500` so browser
 * EventSource seamlessly reconnects with zero dropped status changes.
 */
export async function GET(req: Request) {
  const auth = await requireAuth(req);
  if (auth instanceof NextResponse) return auth;

  const { searchParams } = new URL(req.url);
  const requestedBranch = normalizeBranchName(searchParams.get('branch'));
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const startedAt = Date.now();

      const closeStream = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // Already closed
        }
      };

      const sendEvent = (event: string, data: unknown) => {
        if (closed || req.signal.aborted) return;
        try {
          const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
          controller.enqueue(encoder.encode(payload));
        } catch {
          closeStream();
        }
      };

      const sendComment = (text: string) => {
        if (closed || req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`: ${text}\n\n`));
        } catch {
          closeStream();
        }
      };

      req.signal.addEventListener('abort', closeStream);

      try {
        controller.enqueue(encoder.encode('retry: 2500\n\n'));

        const initial = await fetchMemberRealtimeState(
          auth.uid,
          auth.email,
          requestedBranch
        );
        let prevDigests = initial.digests;
        let prevPrayerStatuses = new Map(initial.prayers.map((p) => [p.id, p.status]));
        let prevVolunteerStatuses = new Map(initial.volunteers.map((v) => [v.id, v.status]));
        let prevDonationStatuses = new Map(initial.donations.map((d) => [d.id, d.status]));

        sendEvent('snapshot', {
          timestamp: new Date().toISOString(),
          branch: initial.activeBranch,
          profile: initial.profile,
          prayers: initial.prayers,
          announcements: initial.announcements,
          events: initial.events,
          registeredEventIds: initial.registeredEventIds,
          registrations: initial.registrations,
          volunteers: initial.volunteers,
          donations: initial.donations,
        });

        let tick = 0;
        while (!closed && !req.signal.aborted) {
          if (Date.now() - startedAt >= STREAM_MAX_MS) {
            sendEvent('reconnect', { reason: 'ttl_rotation', timestamp: new Date().toISOString() });
            closeStream();
            break;
          }

          await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
          if (closed || req.signal.aborted) break;

          tick += 1;
          if (tick % HEARTBEAT_EVERY_TICKS === 0) {
            sendComment(`heartbeat ${Date.now()}`);
          }

          const current = await fetchMemberRealtimeState(
            auth.uid,
            auth.email,
            requestedBranch
          );

          if (current.digests.profile !== prevDigests.profile) {
            sendEvent('profile_update', { profile: current.profile });
          }

          if (current.digests.prayers !== prevDigests.prayers) {
            const changedStatuses = current.prayers
              .filter((p) => {
                const prev = prevPrayerStatuses.get(p.id);
                return prev !== undefined && prev !== p.status;
              })
              .map((p) => ({ id: p.id, title: p.title, status: p.status }));
            prevPrayerStatuses = new Map(current.prayers.map((p) => [p.id, p.status]));
            sendEvent('prayer_update', { prayers: current.prayers, changedStatuses });
          }

          if (current.digests.announcements !== prevDigests.announcements) {
            sendEvent('announcement_update', {
              announcements: current.announcements,
              branch: current.activeBranch,
            });
          }

          if (current.digests.events !== prevDigests.events) {
            sendEvent('event_update', {
              events: current.events,
              registeredEventIds: current.registeredEventIds,
              registrations: current.registrations,
            });
          }

          if (current.digests.volunteers !== prevDigests.volunteers) {
            const changedStatuses = current.volunteers
              .filter((v) => {
                const prev = prevVolunteerStatuses.get(v.id);
                return prev !== undefined && prev !== v.status;
              })
              .map((v) => ({ id: v.id, ministry: v.ministry, status: v.status }));
            prevVolunteerStatuses = new Map(current.volunteers.map((v) => [v.id, v.status]));
            sendEvent('volunteer_update', { volunteers: current.volunteers, changedStatuses });
          }

          if (current.digests.donations !== prevDigests.donations) {
            const newlyCompleted = current.donations
              .filter((d) => {
                const prev = prevDonationStatuses.get(d.id);
                return prev !== 'COMPLETED' && d.status === 'COMPLETED';
              })
              .map((d) => ({
                id: d.id,
                amount: d.amount,
                purpose: d.purpose,
                receiptNumber: d.receipt?.receiptNumber || null,
              }));
            prevDonationStatuses = new Map(current.donations.map((d) => [d.id, d.status]));
            sendEvent('donation_update', { donations: current.donations, newlyCompleted });
          }

          prevDigests = current.digests;
        }
      } catch (err) {
        if (!closed && !req.signal.aborted) {
          sendEvent('error', { message: 'Stream interrupted, reconnecting...' });
        }
        closeStream();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
