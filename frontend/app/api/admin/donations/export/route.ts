import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePastorSession } from '@/lib/pastorAuth';

export const dynamic = 'force-dynamic';

function sanitizeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  const neutralized = /^[=+\-@]/.test(str) ? `'${str}` : str;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export async function GET(req: Request) {
  const auth = await requirePastorSession(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const purpose = searchParams.get('purpose');
    const status = searchParams.get('status');
    const method = searchParams.get('method');
    const dateFrom = searchParams.get('from');
    const dateTo = searchParams.get('to');

    const where: any = {};
    if (purpose) where.purpose = purpose;
    if (status) where.status = status;
    if (method) where.paymentMethod = method;
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo) where.createdAt.lte = new Date(new Date(dateTo).setHours(23, 59, 59, 999));
    }

    const donations = await prisma.donation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
      select: {
        id: true,
        donorName: true,
        donorEmail: true,
        amount: true,
        currency: true,
        purpose: true,
        paymentMethod: true,
        status: true,
        razorpayPaymentId: true,
        createdAt: true,
      },
    });

    const headers = ['ID', 'Donor Name', 'Donor Email', 'Amount', 'Currency', 'Purpose', 'Method', 'Status', 'Reference', 'Date'];
    const rows = donations.map((d) =>
      [
        d.id,
        d.donorName || 'Anonymous',
        d.donorEmail || '',
        d.amount,
        d.currency,
        d.purpose,
        d.paymentMethod,
        d.status,
        d.razorpayPaymentId || '',
        d.createdAt.toISOString(),
      ]
        .map(sanitizeCsvCell)
        .join(',')
    );

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\r\n');

    return new Response(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="kcm-donations-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[ADMIN/DONATIONS/EXPORT] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to export CSV' }, { status: 500 });
  }
}
