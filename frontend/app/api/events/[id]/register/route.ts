import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/authMiddleware';
import { z } from 'zod';
import QRCode from 'qrcode';
import { triggerSocketBroadcast, sendEmailNotification, logAuditEvent } from '@/lib/eventServices';
import { normalizeBranchName } from '@/lib/validators/member';

export const dynamic = 'force-dynamic';

const RegistrationSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(120),
  email: z.string().trim().email('Invalid email address'),
  phone: z.string().trim().max(24).optional().nullable(),
});

export async function POST(
  req: Request,
  { params }: { params: { id: string } }
) {
  try {
    const body = await req.json();
    const parsed = RegistrationSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Validation failed', details: parsed.error.flatten() },
        { status: 422 }
      );
    }

    const { name, email, phone } = parsed.data;

    const auth = await getAuthenticatedUser(req);
    const userId = auth ? auth.uid : null;

    const txResult = await prisma.$transaction(async (tx) => {
      const event = await tx.event.findUnique({
        where: { id: params.id, isDeleted: false },
        include: { branch: { select: { name: true } } },
      });

      if (!event) {
        return { error: 'not_found' as const };
      }

      if (event.status !== 'PUBLISHED') {
        return { error: 'not_published' as const };
      }

      const now = new Date();
      if (event.registrationOpenDate && now < new Date(event.registrationOpenDate)) {
        return { error: 'not_open_yet' as const };
      }
      if (event.registrationCloseDate && now > new Date(event.registrationCloseDate)) {
        return { error: 'closed' as const };
      }

      let existingCancelledId: string | null = null;
      if (userId) {
        const existing = await tx.eventRegistration.findUnique({
          where: {
            userId_eventId: {
              userId,
              eventId: event.id,
            },
          },
        });
        if (existing && existing.status !== 'CANCELLED') {
          return { error: 'already_registered' as const, registration: existing };
        }
        if (existing && existing.status === 'CANCELLED') {
          existingCancelledId = existing.id;
        }
      }

      let registrationStatus: 'REGISTERED' | 'WAITLISTED' = 'REGISTERED';
      let isWaitlisted = false;

      if (event.remainingSeats !== null) {
        const claimed = await tx.event.updateMany({
          where: {
            id: event.id,
            remainingSeats: { gt: 0 },
          },
          data: {
            remainingSeats: { decrement: 1 },
          },
        });
        if (claimed.count === 0) {
          registrationStatus = 'WAITLISTED';
          isWaitlisted = true;
        }
      } else if (event.registrationRequired && event.registrationLimit !== null) {
        const currentRegCount = await tx.eventRegistration.count({
          where: { eventId: event.id, status: 'REGISTERED' },
        });
        if (currentRegCount >= event.registrationLimit) {
          registrationStatus = 'WAITLISTED';
          isWaitlisted = true;
        }
      }

      const branchLabel = event.branch?.name || normalizeBranchName(event.location) || null;

      const registration = existingCancelledId
        ? await tx.eventRegistration.update({
            where: { id: existingCancelledId },
            data: {
              name,
              email,
              phone: phone || null,
              branch: branchLabel,
              status: registrationStatus,
            },
          })
        : await tx.eventRegistration.create({
            data: {
              userId,
              eventId: event.id,
              name,
              email,
              phone: phone || null,
              branch: branchLabel,
              status: registrationStatus,
            },
          });

      return { event, registration, registrationStatus, isWaitlisted };
    });

    if ('error' in txResult) {
      if (txResult.error === 'not_found') {
        return NextResponse.json({ success: false, error: 'Event not found.' }, { status: 404 });
      }
      if (txResult.error === 'not_published') {
        return NextResponse.json({ success: false, error: 'Registration is not open for this event.' }, { status: 400 });
      }
      if (txResult.error === 'not_open_yet') {
        return NextResponse.json({ success: false, error: 'Registration is not open yet.' }, { status: 400 });
      }
      if (txResult.error === 'closed') {
        return NextResponse.json({ success: false, error: 'Registration has closed.' }, { status: 400 });
      }
      return NextResponse.json(
        {
          success: false,
          error: 'You are already registered for this event.',
          registration: txResult.registration,
        },
        { status: 409 }
      );
    }

    const { event, registration, registrationStatus, isWaitlisted } = txResult;

    const qrData = `KCM-TICKET-${registration.id}`;
    const qrCodeUrl = await QRCode.toDataURL(qrData);

    const finalRegistration = await prisma.eventRegistration.update({
      where: { id: registration.id },
      data: { qrCode: qrCodeUrl },
    });

    const subject = isWaitlisted
      ? `Waitlisted: KCM Event - ${event.title}`
      : `Ticket Confirmed: KCM Event - ${event.title}`;

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 12px; background-color: #fafafa;">
        <div style="text-align: center; border-bottom: 2px solid #6366f1; padding-bottom: 15px; margin-bottom: 20px;">
          <h2 style="color: #4f46e5; margin: 0; font-size: 24px;">Kingdom of Christ Ministries</h2>
          <p style="margin: 5px 0 0 0; color: #6b7280; font-size: 14px;">Your Event Ticket</p>
        </div>
        <p>Dear <strong>${name}</strong>,</p>
        <p>${
          isWaitlisted
            ? `You have been added to the waitlist for <strong>${event.title}</strong>. We will notify you if a seat opens up!`
            : `Your registration is confirmed! Below is your event entry ticket.`
        }</p>
        <div style="background-color: white; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px; margin: 20px 0; text-align: center; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
          <h3 style="margin: 0 0 10px 0; color: #111827; font-size: 18px;">${event.title}</h3>
          <p style="margin: 5px 0; font-size: 14px; color: #4b5563;"><strong>Location:</strong> ${event.location}</p>
          <p style="margin: 5px 0; font-size: 14px; color: #4b5563;"><strong>Date & Time:</strong> ${new Date(event.date).toLocaleDateString('en-IN')} at ${event.time}</p>
          <p style="margin: 5px 0; font-size: 14px; color: #4b5563;"><strong>Ticket Status:</strong> <span style="color: ${isWaitlisted ? '#f59e0b' : '#10b981'}; font-weight: bold;">${registrationStatus}</span></p>
          ${
            !isWaitlisted
              ? `<div style="margin-top: 20px;">
                  <img src="${qrCodeUrl}" alt="Ticket QR Code" style="width: 180px; height: 180px;" />
                  <p style="margin: 10px 0 0 0; font-size: 12px; color: #9ca3af;">Present this QR code at the entrance for check-in</p>
                 </div>`
              : ''
          }
        </div>
        <p style="color: #6b7280; font-size: 12px; text-align: center; margin-top: 30px;">
          If you have any questions, contact Brother John at info@kcm.org or call +91 98765 43210.
        </p>
      </div>
    `;

    await sendEmailNotification(email, subject, emailHtml).catch(() => {});

    await triggerSocketBroadcast('event.registration.created', {
      eventId: event.id,
      registrationId: finalRegistration.id,
      name,
      status: registrationStatus,
    }).catch(() => {});

    await logAuditEvent(
      userId,
      'EVENT_REGISTER',
      `Registered user/guest "${name}" for event "${event.title}" (${event.id}) in state ${registrationStatus}.`
    ).catch(() => {});

    return NextResponse.json({
      success: true,
      data: { registration: finalRegistration, isWaitlisted },
      registration: finalRegistration,
      isWaitlisted,
    });
  } catch (err: unknown) {
    console.error('[API/EVENTS/REGISTER] Error:', err);
    return NextResponse.json(
      { success: false, error: (err as Error).message || 'Failed to register for event.' },
      { status: 500 }
    );
  }
}
