import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireEventManagerOrDev } from "@/lib/authMiddleware";
import { getTrashItem, listTrashItems, purgeTrashItem } from "@/lib/trashVault";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireEventManagerOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const items = await listTrashItems();
    return NextResponse.json({ success: true, items });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to load trash items." },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  const auth = await requireEventManagerOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { trashId } = await req.json();
    if (!trashId) {
      return NextResponse.json({ error: "trashId is required." }, { status: 400 });
    }

    const item = await getTrashItem(trashId);
    if (!item) {
      return NextResponse.json({ error: "Trash item not found or expired." }, { status: 404 });
    }

    const p = item.payload;

    if (item.entityType === "EVENT") {
      await prisma.event.create({
        data: {
          title: p.title,
          slug: p.slug || `restored-${Date.now()}`,
          description: p.description || "",
          date: p.date ? new Date(p.date) : new Date(),
          time: p.time || "10:00 AM",
          location: p.location || "Main Sanctuary",
          category: p.category || "SPECIAL",
          status: p.status || "DRAFT",
          branchId: p.branchId || null,
          createdById: p.createdById || auth.uid,
          image: p.image || null,
        },
      });
    } else if (item.entityType === "REPORT") {
      await prisma.eventReport.create({
        data: {
          branchId: p.branchId,
          title: p.title,
          description: p.description || "",
          attendanceCount: p.attendanceCount ?? 0,
          offeringAmount: p.offeringAmount ?? 0,
          reportDate: p.reportDate ? new Date(p.reportDate) : new Date(),
          gpsLocation: p.gpsLocation || null,
          volunteerNames: Array.isArray(p.volunteerNames) ? p.volunteerNames : [],
          status: p.status || "PENDING",
          createdById: p.createdById || auth.uid,
        },
      });
    } else if (item.entityType === "SERMON") {
      await prisma.sermon.create({
        data: {
          title: p.title,
          slug: p.slug || `restored-sermon-${Date.now()}`,
          speaker: p.speaker || p.pastor || "Pastor",
          bibleVerse: p.bibleVerse || p.scripture || null,
          category: p.category || "General",
          date: p.date ? new Date(p.date) : new Date(),
          videoUrl: p.videoUrl || null,
          thumbnail: p.thumbnail || null,
          description: p.description || null,
          status: p.status || "DRAFT",
          createdById: p.createdById || auth.uid,
        },
      });
    }

    await purgeTrashItem(trashId);
    return NextResponse.json({ success: true, restored: item.entityType });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to restore trash item." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const auth = await requireEventManagerOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const trashId = searchParams.get("id");
    if (!trashId) {
      return NextResponse.json({ error: "Trash item id is required." }, { status: 400 });
    }
    await purgeTrashItem(trashId);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || "Failed to purge trash item." },
      { status: 500 }
    );
  }
}
