import { NextResponse } from "next/server";
import { getActiveWorkspace } from "@/lib/workspace";
import { prisma } from "@/lib/db";
import { convertToEur } from "@/lib/currency";
import { projectCountingUpdate } from "@/lib/project-expense-totals";
import { preserveRepayments } from "@/lib/split-utils";

const LEARNING_THRESHOLD = 3;

// Helper to trigger category learning after categorization
async function triggerCategoryLearning(
  expenseName: string,
  categoryId: string,
  workspaceId: string
) {
  const keyword = expenseName.toLowerCase().trim();

  // Skip very short keywords
  if (keyword.length < 3) return;

  // Check if mapping already exists
  const existingMapping = await prisma.keywordMapping.findUnique({
    where: {
      workspaceId_keyword: {
        workspaceId,
        keyword,
      },
    },
  });

  if (existingMapping) return;

  // Count categorizations of this name to this category
  const count = await prisma.expense.count({
    where: {
      workspaceId,
      categoryId,
      name: {
        equals: expenseName,
        mode: "insensitive",
      },
    },
  });

  // Create mapping if threshold reached
  if (count >= LEARNING_THRESHOLD) {
    await prisma.keywordMapping.create({
      data: {
        workspaceId,
        keyword,
        categoryId,
        isSystem: false,
      },
    });
    console.log(`[Learning] Created mapping: "${keyword}" → category ${categoryId}`);
  }
}

// GET - Get single expense
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const context = await getActiveWorkspace();
    if (!context) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { workspace } = context;

    const { id } = await params;

    const expense = await prisma.expense.findFirst({
      where: { id, workspaceId: workspace.id },
      include: {
        category: { include: { parent: true } },
        bankAccount: true,
        projects: true,
      },
    });

    if (!expense) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    return NextResponse.json({ expense });
  } catch (error) {
    console.error("Get expense error:", error);
    return NextResponse.json({ error: "Failed to fetch expense" }, { status: 500 });
  }
}

// PUT - Update expense
export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const context = await getActiveWorkspace();
    if (!context) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { workspace } = context;

    const { id } = await params;
    const body = await request.json();
    const { name, amount, amountExpression, type, categoryId, bankAccountId, projectId, projectIds, date, currency, excludeFromBudget, status, imageUrls, categorizedAt, splitCount, splitData, description, realAssetId } = body;

    // Support both single projectId (legacy) and projectIds array
    const projectIdsToSet: string[] | undefined = projectIds !== undefined
      ? projectIds
      : (projectId !== undefined ? (projectId ? [projectId] : []) : undefined);

    // Verify expense exists and belongs to workspace
    const existing = await prisma.expense.findFirst({
      where: { id, workspaceId: workspace.id, projects: { none: { group: { ownerId: { not: context.userId } } } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    // Build update data
    type UpdateData = {
      name?: string;
      amount?: number;
      amountExpression?: string | null;
      amountEur?: number;
      exchangeRate?: number;
      type?: "SURVIVAL_FIXED" | "SURVIVAL_VARIABLE" | "LIFESTYLE" | "PROJECT";
      status?: "PAID" | "PENDING";
      categoryId?: string | null;
      bankAccountId?: string | null;
      date?: Date;
      currency?: string;
      projects?: { set: { id: string }[] };
      excludeFromBudget?: boolean;
      paidAt?: Date | null;
      imageUrls?: string | null;
      categorizedAt?: Date | null;
      splitCount?: number | null;
      splitData?: string | null;
      description?: string | null;
      realAssetId?: string | null;
    };

    const updateData: UpdateData = {};

    if (name !== undefined) updateData.name = name;
    if (amountExpression !== undefined) updateData.amountExpression = amountExpression || null;
    if (type !== undefined) updateData.type = type;
    if (categoryId !== undefined) updateData.categoryId = categoryId || null;
    if (bankAccountId !== undefined) updateData.bankAccountId = bankAccountId || null;
    if (projectIdsToSet !== undefined) {
      updateData.projects = { set: projectIdsToSet.map(pid => ({ id: pid })) };
    }
    if (date !== undefined) updateData.date = new Date(date);
    if (excludeFromBudget !== undefined) updateData.excludeFromBudget = excludeFromBudget;
    if (imageUrls !== undefined) updateData.imageUrls = imageUrls || null;
    if (categorizedAt !== undefined) updateData.categorizedAt = categorizedAt ? new Date(categorizedAt) : null;
    if (splitCount !== undefined) updateData.splitCount = splitCount || null;
    if (splitData !== undefined || splitCount !== undefined) {
      try {
        updateData.splitData = preserveRepayments(existing.splitData, splitData !== undefined ? splitData || null : existing.splitData,
          splitCount !== undefined ? splitCount || null : existing.splitCount);
        if (splitCount === null && updateData.splitData) throw new Error("Invalid split data");
      } catch (error) {
        return NextResponse.json({ error: (error as Error).message }, { status: 400 });
      }
    }
    if (description !== undefined) updateData.description = description || null;
    if (realAssetId !== undefined) updateData.realAssetId = realAssetId || null;
    if (status !== undefined) {
      updateData.status = status;
      // Set paidAt when marking as paid
      if (status === "PAID" && existing.status === "PENDING") {
        updateData.paidAt = new Date();
      } else if (status === "PENDING") {
        updateData.paidAt = null;
      }
    }

    // Handle amount and currency changes together
    const newAmount = amount !== undefined ? parseFloat(amount) : existing.amount.toNumber();
    const newCurrency = currency !== undefined ? currency : existing.currency;

    // Recalculate EUR amount if amount or currency changed
    if (amount !== undefined || currency !== undefined) {
      const { amountEur, exchangeRate } = await convertToEur(newAmount, newCurrency);
      updateData.amount = newAmount;
      updateData.currency = newCurrency;
      updateData.amountEur = amountEur;
      updateData.exchangeRate = exchangeRate;
    }

    if (existing.groupId || projectIdsToSet?.length) {
      try {
        const { monthlyGroup } = await import("@/lib/monthly-group");
        const group = await monthlyGroup(workspace.id, context.userId, projectIdsToSet ?? [existing.groupId!],
          newAmount, body.groupMembers, existing);
        Object.assign(updateData, group);
      } catch (error) {
        return NextResponse.json({ error: (error as Error).message }, { status: 400 });
      }
    }

    let projectCounting;
    try { projectCounting = projectCountingUpdate(body); }
    catch (error) { return NextResponse.json({ error: (error as Error).message }, { status: 400 }); }

    const expense = await prisma.expense.update({
      where: { id, updatedAt: existing.updatedAt },
      data: { ...updateData, ...projectCounting },
      include: {
        category: { include: { parent: true } },
        bankAccount: true,
        projects: true,
      },
    });

    // Trigger learning if category was updated
    if (categoryId && expense.name) {
      // Fire and forget - don't wait for learning to complete
      triggerCategoryLearning(expense.name, categoryId, workspace.id).catch(
        (err) => console.error("Category learning failed:", err)
      );
    }

    return NextResponse.json({ expense });
  } catch (error) {
    if ((error as { code?: string }).code === "P2025") return NextResponse.json({ error: "Expense changed. Reopen and try again." }, { status: 409 });
    console.error("Update expense error:", error);
    return NextResponse.json({ error: "Failed to update expense" }, { status: 500 });
  }
}

// DELETE - Delete expense
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const context = await getActiveWorkspace();
    if (!context) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const { workspace } = context;

    const { id } = await params;

    // Verify expense exists and belongs to workspace
    const existing = await prisma.expense.findFirst({
      where: { id, workspaceId: workspace.id, projects: { none: { group: { ownerId: { not: context.userId } } } } },
    });

    if (!existing) {
      return NextResponse.json({ error: "Expense not found" }, { status: 404 });
    }

    if (existing.guestPayerId && existing.groupId) {
      const decision = new URL(request.url).searchParams.get("uncheck");
      if (existing.ownerPaid && decision !== "true" && decision !== "false") {
        return NextResponse.json({error:"CHOOSE_PROJECT_PAYMENT"}, {status:409});
      }
      const { removeProjectPayment } = await import("@/lib/remove-project-payment");
      await prisma.$transaction(tx => removeProjectPayment(tx,id,workspace.id,context.userId,existing.updatedAt,decision === "true"));
    } else {
      await prisma.expense.delete({where:{id, workspaceId:workspace.id, updatedAt:existing.updatedAt,
        projects:{none:{group:{ownerId:{not:context.userId}}}}}});
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Delete expense error:", error);
    return NextResponse.json({ error: "Failed to delete expense" }, { status: 500 });
  }
}
