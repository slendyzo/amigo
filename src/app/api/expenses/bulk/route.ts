import { NextRequest, NextResponse } from "next/server";
import { getActiveWorkspace } from "@/lib/workspace";
import { removeProjectPayment } from "@/lib/remove-project-payment";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db";

// DELETE /api/expenses/bulk - Delete expenses by IDs or all expenses
export async function DELETE(request: NextRequest) {
  try {
    const context = await getActiveWorkspace();
    if (!context) return NextResponse.json({error:"Unauthorized"},{status:401});
    const { confirmText, ids, uncheck } = await request.json();
    if (ids !== undefined && (!Array.isArray(ids) || !ids.length || !ids.every(id=>typeof id==="string"))) {
      return NextResponse.json({error:"Invalid expense selection"},{status:400});
    }
    const selected = Array.isArray(ids);
    if (!selected && confirmText !== "DELETE ALL") return NextResponse.json({error:"Confirmation required"},{status:400});
    const workspaceId = context.workspace.id;
    const where = { workspaceId, projects: {none:{group:{ownerId:{not:context.userId}}}},
      ...(selected ? { id:{in:ids} } : {}) };
    return await prisma.$transaction(async tx => {
      const linked = await tx.expense.findMany({
        where: {...where, guestPayerId:{not:null}, groupId:{not:null}},
        select:{id:true,updatedAt:true,ownerPaid:true}
      });
      if (linked.some(e=>e.ownerPaid) && typeof uncheck !== "boolean")
        return NextResponse.json({error:"CHOOSE_PROJECT_PAYMENT"},{status:409});
      for(const row of linked) await removeProjectPayment(tx,row.id,workspaceId,context.userId,row.updatedAt,!!uncheck);
      const deleted = await tx.expense.deleteMany({where});
      return NextResponse.json({success:true,deleted:deleted.count+linked.length});
    },{isolationLevel:"Serializable", timeout:15000});
  } catch (error) {
    console.error("Failed to delete expenses:", error);
    return NextResponse.json(
      { error: "Failed to delete expenses" },
      { status: 500 }
    );
  }
}

// PATCH /api/expenses/bulk — bulk-link or unlink expenses to a RealAsset.
// Body: { ids: string[], realAssetId: string | null }.
export async function PATCH(request: NextRequest) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const membership = await prisma.workspaceMember.findFirst({
      where: { userId: session.user.id },
      include: { workspace: true },
    });
    if (!membership) {
      return NextResponse.json({ error: "No workspace found" }, { status: 404 });
    }
    const workspaceId = membership.workspaceId;
    const writable = { projects: { none: { group: { ownerId: { not: session.user.id } } } } };

    const body = await request.json().catch(() => ({}));
    const { ids, realAssetId } = body as { ids?: unknown; realAssetId?: unknown };

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: "ids array required" }, { status: 400 });
    }
    const validIds = ids.filter((x): x is string => typeof x === "string");
    if (validIds.length === 0) {
      return NextResponse.json({ error: "ids array required" }, { status: 400 });
    }

    if (realAssetId !== null && typeof realAssetId !== "string") {
      return NextResponse.json(
        { error: "realAssetId must be a string or null" },
        { status: 400 },
      );
    }

    // Validate the target asset belongs to this workspace (when linking).
    if (typeof realAssetId === "string") {
      const owns = await prisma.realAsset.findFirst({
        where: { id: realAssetId, workspaceId },
        select: { id: true },
      });
      if (!owns) {
        return NextResponse.json({ error: "Asset not found" }, { status: 404 });
      }
    }

    const result = await prisma.expense.updateMany({
      where: { id: { in: validIds }, workspaceId, ...writable },
      data: { realAssetId },
    });

    return NextResponse.json({ updated: result.count });
  } catch (error) {
    console.error("Failed to bulk-link expenses:", error);
    return NextResponse.json(
      { error: "Failed to update expenses" },
      { status: 500 },
    );
  }
}
