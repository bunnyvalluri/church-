import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireEventManagerOrDev, requireFieldVolunteerOrDev } from "@/lib/authMiddleware";
import { safeTriggerCompanionEvent } from "@/lib/socketTrigger";

export const dynamic = "force-dynamic";

// GET /api/event-manager/reports
// Fetch list of field reports with filters
export async function GET(req: Request) {
  const auth = await requireFieldVolunteerOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const { searchParams } = new URL(req.url);
    const branchId = searchParams.get("branchId") || undefined;
    const status = searchParams.get("status") || undefined;

    const where: any = {};
    if (branchId && branchId !== "all") {
      where.branchId = branchId;
    }
    if (status && status !== "all") {
      where.status = status;
    }

    const [reports, totalReports, pendingReview, approvedAgg, branchShareRaw] = await Promise.all([
      prisma.eventReport.findMany({
        where,
        orderBy: { reportDate: "desc" },
        include: {
          branch: true,
          media: true,
          createdBy: {
            select: { name: true, email: true },
          },
        },
      }),
      prisma.eventReport.count({ where }),
      prisma.eventReport.count({ where: { ...where, status: "PENDING" } }),
      prisma.eventReport.aggregate({
        where: { ...where, status: "APPROVED" },
        _sum: { attendanceCount: true, offeringAmount: true },
      }),
      prisma.eventReport.groupBy({
        by: ["branchId"],
        where: { ...where, status: "APPROVED" },
        _sum: { attendanceCount: true, offeringAmount: true },
        _count: { id: true },
      }),
    ]);

    return NextResponse.json({
      success: true,
      reports,
      aggregations: {
        totalReports,
        pendingReview,
        totalAttendance: approvedAgg._sum.attendanceCount ?? 0,
        totalOffering: approvedAgg._sum.offeringAmount ?? 0,
        branchShare: branchShareRaw.map((b) => ({
          branchId: b.branchId,
          count: b._count.id,
          attendance: b._sum.attendanceCount ?? 0,
          offering: b._sum.offeringAmount ?? 0,
        })),
      },
    });
  } catch (err: any) {
    console.error("[API/EVENT_MANAGER/GET] Error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to load reports." },
      { status: 500 }
    );
  }
}

// PUT /api/event-manager/reports
// Update report status (Approve / Reject)
export async function PUT(req: Request) {
  const auth = await requireEventManagerOrDev(req);
  if (auth instanceof NextResponse) return auth;

  try {
    const body = await req.json();
    const { reportId, status } = body;

    if (!reportId || !status || !["PENDING", "APPROVED", "REJECTED"].includes(status)) {
      return NextResponse.json(
        { error: "Invalid parameters. ReportId and valid status required." },
        { status: 400 }
      );
    }

    const updatedReport = await prisma.eventReport.update({
      where: { id: reportId },
      data: { status },
      include: { branch: true, media: true },
    });

    // ── Auto Publishing Engine ──────────────────────────────────────────────
    if (status === "APPROVED") {
      try {
        // 1. Create the public Event record
        const newEvent = await prisma.event.create({
          data: {
            title: updatedReport.title,
            slug: `report-${updatedReport.id}`,
            description: updatedReport.description,
            date: updatedReport.reportDate,
            time: "10:00 AM", // default church service time
            location: updatedReport.branch.name,
            category: "SPECIAL", // default category for branch activities
            status: "PUBLISHED",
            branchId: updatedReport.branchId,
            createdById: updatedReport.createdById,
            image: updatedReport.media.length > 0 ? updatedReport.media[0].url : null,
          }
        });

        // 2. Map MediaReport attachments to public EventMedia and Gallery items
        for (const item of updatedReport.media) {
          // Copy to EventMedia
          await prisma.eventMedia.create({
            data: {
              eventId: newEvent.id,
              imageUrl: item.url,
              caption: updatedReport.title,
              uploadedById: item.uploadedById,
            }
          });

          // Copy to Gallery for live website integration
          const galleryItem = await prisma.gallery.create({
            data: {
              title: updatedReport.title,
              description: updatedReport.description,
              imageUrl: item.url,
              thumbnailUrl: item.url,
              category: item.type === "VIDEO" ? "Outreach" : "Events",
              branchId: updatedReport.branchId,
            }
          });

          // Trigger Socket.io real-time update for gallery
          await safeTriggerCompanionEvent("gallery.image.created", {
            id: galleryItem.id,
            imageUrl: galleryItem.imageUrl,
            thumbnailUrl: galleryItem.thumbnailUrl || galleryItem.imageUrl,
            title: galleryItem.title,
            category: galleryItem.category,
            createdAt: galleryItem.createdAt,
            branchId: galleryItem.branchId,
          });
        }

        // 3. Trigger Socket.io real-time update for live website updates
        await safeTriggerCompanionEvent("new-event", {
          id: newEvent.id,
          title: newEvent.title,
          description: newEvent.description,
          date: newEvent.date,
          location: newEvent.location,
          category: newEvent.category,
          status: newEvent.status,
          branchName: updatedReport.branch.name,
          image: newEvent.image,
        });

      } catch (pubErr) {
        console.error("[API/EVENT_MANAGER/AUTO_PUBLISH] Fail:", pubErr);
      }
    }

    // Create DB notification for status change
    await prisma.notification.create({
      data: {
        type: "FIELD_REPORT_STATUS",
        title: `Report ${status.toLowerCase()}`,
        content: `Report "${updatedReport.title}" for ${updatedReport.branch.name} has been ${status.toLowerCase()}.`,
        link: `/event-manager?reportId=${updatedReport.id}`,
      },
    });

    // Webhook notification to Socket.io helper
    await safeTriggerCompanionEvent("report_status_changed", {
      id: updatedReport.id,
      title: updatedReport.title,
      branchName: updatedReport.branch.name,
      status: updatedReport.status,
    });

    return NextResponse.json({ success: true, report: updatedReport });
  } catch (err: any) {
    console.error("[API/EVENT_MANAGER/PUT] Error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to update report status." },
      { status: 500 }
    );
  }
}
