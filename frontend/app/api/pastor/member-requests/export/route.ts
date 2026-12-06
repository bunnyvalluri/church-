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
    const q = (searchParams.get('q') || '').trim();
    const statusParam = (searchParams.get('status') || 'ALL').trim();

    const where: any = {};
    if (statusParam && statusParam.toUpperCase() !== 'ALL') {
      where.status = { equals: statusParam, mode: 'insensitive' };
    }
    if (q.length > 0) {
      where.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { email: { contains: q, mode: 'insensitive' } },
        { type: { contains: q, mode: 'insensitive' } },
      ];
    }

    const rows = await prisma.memberRequest.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 5000,
    });

    const headers = ['ID', 'Name', 'Email', 'Phone', 'Request Type', 'Status', 'Submitted'];
    const csvRows = rows.map((r) =>
      [r.id, r.name, r.email, r.phone || '', r.type, r.status, r.time || r.createdAt.toISOString()]
        .map(sanitizeCsvCell)
        .join(',')
    );

    const csvContent = '\uFEFF' + [headers.join(','), ...csvRows].join('\r\n');

    return new Response(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="kcm-member-requests-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    console.error('[PASTOR/MEMBER-REQUESTS/EXPORT] Error:', err);
    return NextResponse.json({ success: false, error: 'Failed to export CSV' }, { status: 500 });
  }
}
