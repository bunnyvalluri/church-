export const dynamic = 'force-dynamic';

import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { prisma } from '@/lib/prisma';
import { requireAuth, isAdminRole } from '@/lib/authMiddleware';
import { ok, err, safeJson, handleApiError } from '@/lib/apiResponse';
import {
  MemberEventRsvpSchema,
  MemberEventCancelSchema,
  normalizeBranchName,
} from '@/lib/validators/member';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    const queryUserId = searchParams.get('userId');
    const branchFilter = normalizeBranchName(searchParams.get('branch'));

    const effectiveUserId =
      isAdminRole(auth.role) && queryUserId ? queryUserId : auth.uid;

    const where: Record<string, unknown> = {
      isDeleted: false,
      isPublished: true,
    };

    if (branchFilter && branchFilter !== 'ALL') {
      where.OR = [
        { branch: { name: { equals: branchFilter, mode: 'insensitive' } } },
        { location: { contains: branchFilter, mode: 'insensitive' } },
      ];
    }

    const [dbEvents, registrations] = await Promise.all([
      prisma.event.findMany({
        where,
        include: {
          branch: { select: { id: true, name: true } },
        },
        orderBy: { date: 'asc' },
      }),
      prisma.eventRegistration.findMany({
        where: {
          userId: effectiveUserId,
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
    ]);

    const registeredEventIds = registrations.map((r) => r.eventId);

    return ok({
      events: dbEvents,
      registeredEventIds,
      registrations,
    });
  } catch (error) {
    console.error('[EVENTS/GET] Error:', error);
    return handleApiError(error, 'Database error occurred while fetching events');
  }
}

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const rawBody = await safeJson(req);
    if (!rawBody) {
      return err('Invalid JSON request body', 400);
    }

    const parsed = MemberEventRsvpSchema.parse(rawBody);
    const effectiveUserId = auth.uid;

    const txResult = await prisma.$transaction(async (tx) => {
      if (parsed.idempotencyKey) {
        const dup = await tx.eventRegistration.findUnique({
          where: { idempotencyKey: parsed.idempotencyKey },
        });
        if (dup && dup.userId === effectiveUserId) {
          return { registration: dup, alreadyRegistered: true, waitlisted: dup.status === 'WAITLISTED' };
        }
      }

      const [targetUser, event] = await Promise.all([
        tx.user.findUnique({ where: { id: effectiveUserId } }),
        tx.event.findUnique({
          where: { id: parsed.eventId },
          include: { branch: { select: { name: true } } },
        }),
      ]);

      if (!targetUser) {
        return { error: 'user_not_found' as const };
      }
      if (!event || event.isDeleted || !event.isPublished || event.status === 'CANCELLED') {
        return { error: 'event_not_available' as const };
      }

      const existing = await tx.eventRegistration.findUnique({
        where: {
          userId_eventId: {
            userId: effectiveUserId,
            eventId: parsed.eventId,
          },
        },
      });

      if (existing && existing.status !== 'CANCELLED') {
        return {
          registration: existing,
          alreadyRegistered: true,
          waitlisted: existing.status === 'WAITLISTED',
        };
      }

      let finalStatus: 'REGISTERED' | 'WAITLISTED' = 'REGISTERED';

      // Atomic seat decrement preventing race-condition overbooking
      if (event.remainingSeats !== null) {
        const seatClaimed = await tx.event.updateMany({
          where: {
            id: event.id,
            remainingSeats: { gt: 0 },
          },
          data: {
            remainingSeats: { decrement: 1 },
          },
        });
        if (seatClaimed.count === 0) {
          finalStatus = 'WAITLISTED';
        }
      }

      const eventBranch =
        normalizeBranchName(parsed.branch) ||
        event.branch?.name ||
        normalizeBranchName(event.location) ||
        targetUser.branch ||
        null;

      const qrToken = `KCM-RSVP-${event.id.slice(-6).toUpperCase()}-${crypto
        .randomBytes(4)
        .toString('hex')
        .toUpperCase()}`;

      const registration = existing
        ? await tx.eventRegistration.update({
            where: { id: existing.id },
            data: {
              status: finalStatus,
              name: targetUser.name || 'Attendee',
              email: targetUser.email || 'attendee@kcm.org',
              phone: parsed.phone ?? targetUser.phone ?? null,
              branch: eventBranch,
              qrCode: existing.qrCode || qrToken,
              idempotencyKey: parsed.idempotencyKey ?? existing.idempotencyKey,
            },
          })
        : await tx.eventRegistration.create({
            data: {
              userId: effectiveUserId,
              eventId: parsed.eventId,
              name: targetUser.name || 'Attendee',
              email: targetUser.email || 'attendee@kcm.org',
              phone: parsed.phone ?? targetUser.phone ?? null,
              branch: eventBranch,
              status: finalStatus,
              qrCode: qrToken,
              idempotencyKey: parsed.idempotencyKey ?? null,
            },
          });

      await tx.auditLog
        .create({
          data: {
            userId: effectiveUserId,
            action: 'EVENT_RSVP_CREATED',
            details: JSON.stringify({ eventId: event.id, status: finalStatus, registrationId: registration.id }),
          },
        })
        .catch(() => {});

      return {
        registration,
        alreadyRegistered: false,
        waitlisted: finalStatus === 'WAITLISTED',
      };
    });

    if ('error' in txResult) {
      if (txResult.error === 'user_not_found') return err('Member profile not found', 404);
      return err('Event is no longer open for registration', 404);
    }

    return ok(txResult, txResult.alreadyRegistered ? 200 : 201);
  } catch (error) {
    console.error('[EVENTS/REGISTER] Error:', error);
    return handleApiError(error, 'Database error occurred while registering for the event');
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (auth instanceof NextResponse) return auth;

    const { searchParams } = new URL(req.url);
    let eventId = searchParams.get('eventId')?.trim();
    if (!eventId) {
      const body = await safeJson<{ eventId?: string }>(req);
      eventId = body?.eventId?.trim();
    }

    const parsed = MemberEventCancelSchema.parse({ eventId });

    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.eventRegistration.findUnique({
        where: {
          userId_eventId: {
            userId: auth.uid,
            eventId: parsed.eventId,
          },
        },
      });

      if (!existing) {
        return { error: 'not_found' as const };
      }

      if (existing.status === 'CANCELLED') {
        return { registration: existing, alreadyCancelled: true };
      }

      const wasRegistered = existing.status === 'REGISTERED';

      const cancelled = await tx.eventRegistration.update({
        where: { id: existing.id },
        data: { status: 'CANCELLED' },
      });

      if (wasRegistered) {
        const event = await tx.event.findUnique({
          where: { id: parsed.eventId },
          select: { id: true, remainingSeats: true, registrationLimit: true },
        });

        if (event && event.remainingSeats !== null) {
          // Promote earliest waitlisted registrant if any exists
          const nextWaitlisted = await tx.eventRegistration.findFirst({
            where: { eventId: parsed.eventId, status: 'WAITLISTED' },
            orderBy: { createdAt: 'asc' },
          });

          if (nextWaitlisted) {
            await tx.eventRegistration.update({
              where: { id: nextWaitlisted.id },
              data: { status: 'REGISTERED' },
            });
          } else {
            await tx.event.updateMany({
              where: {
                id: parsed.eventId,
                ...(event.registrationLimit !== null
                  ? { remainingSeats: { lt: event.registrationLimit } }
                  : {}),
              },
              data: { remainingSeats: { increment: 1 } },
            });
          }
        }
      }

      await tx.auditLog
        .create({
          data: {
            userId: auth.uid,
            action: 'EVENT_RSVP_CANCELLED',
            details: JSON.stringify({ eventId: parsed.eventId, registrationId: cancelled.id }),
          },
        })
        .catch(() => {});

      return { registration: cancelled, alreadyCancelled: false };
    });

    if ('error' in outcome) {
      return err('RSVP registration not found', 404);
    }

    return ok({
      eventId: parsed.eventId,
      status: 'CANCELLED',
      registration: outcome.registration,
      alreadyCancelled: outcome.alreadyCancelled,
    });
  } catch (error) {
    console.error('[EVENTS/CANCEL] Error:', error);
    return handleApiError(error, 'Failed to cancel event RSVP');
  }
}
