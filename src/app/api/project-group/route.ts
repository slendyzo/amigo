import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { getActiveWorkspace } from "@/lib/workspace";
import { convertToEur } from "@/lib/currency";
import {
  addMember,
  asMonthly,
  payerRows,
  check,
  groupSplit,
  initialGroup,
  type Bill,
  type GroupView,
  type Member,
} from "@/lib/project-group";
import { removeProjectPayment } from "@/lib/remove-project-payment";

const fields = {
  id: true,
  name: true,
  date: true,
  amount: true,
  currency: true,
  splitData: true,
  updatedAt: true,
} as const;
const unavailable = () => Response.json({ error: "Unavailable" }, { status: 404 });
const respond = (data: unknown) => Response.json(data, { headers: { "Cache-Control": "private, no-store" } });

export async function POST(request: Request) {
  try {
    if (!request.headers.get("content-type")?.startsWith("application/json")) return unavailable();
    const body = await request.json();
    const { action, member, billId, token } = body;
    const visitor = token !== undefined;
    if (visitor && (typeof token !== "string" || !/^[\w-]{43}$/.test(token) || !["view", "note"].includes(action)))
      return unavailable();
    const context = visitor ? null : await getActiveWorkspace();
    if (!visitor && (!context || typeof body.projectId !== "string")) return unavailable();

    return await prisma.$transaction(
      async (tx) => {
        const project = await tx.project.findFirst({
          where: context ? { id: body.projectId, workspaceId: context.workspace.id } : { group: { token } },
          select: {
            id: true,
            name: true,
            ownerId: true,
            workspaceId: true,
            group: { include: { guests: { select: fields }, notes: !visitor } },
          },
        });
        if (!project) return unavailable();
        const { group, workspaceId, id: groupId } = project;
        const owner =
          !!context && (group?.ownerId ?? project.ownerId ?? context.workspace.ownerId) === context.userId;
        if (!visitor && !owner && action !== "view") return unavailable();
        if (!group) {
          if (visitor) return unavailable();
          if (action === "start" && context && owner) {
            const expenses = await tx.expense.count({
              where: { workspaceId, projects: { some: { id: groupId } }, groupId: { not: null } },
            });
            if (expenses) throw new Error("CONFLICT");
            await tx.projectGroup.create({
              data: { projectId: groupId, ...initialGroup(context.userId, body.names) },
            });
            return respond({ ok: true });
          }
          return respond({ name: project.name, owner, people: [], bills: [], notes: [] });
        }
        const people: Member[] = JSON.parse(group.people);
        const me = people[0].id;
        const monthly = await tx.expense.findMany({
          where: { workspaceId, projects: { some: { id: groupId } }, ...(visitor ? { groupId } : {}) },
          select: {
            ...fields,
            groupId: true,
            guestPayerId: true,
            ownerPaid: true,
            recurringTemplateId: true,
            projects: { select: { id: true } },
          },
        });
        const bills: Bill[] = [...monthly, ...group.guests]
          .map((b) => {
            const review = "groupId" in b && b.groupId !== groupId;
            const rows = review ? null : payerRows(b);
            const payer = rows?.[0].id ?? ("groupId" in b ? me : JSON.parse(b.splitData)[0].id);
            return {
              id: b.id,
              name: b.name,
              amount: Number(b.amount),
              currency: b.currency,
              date: b.date.toISOString().slice(0, 10),
              version: b.updatedAt.toISOString(),
              payer,
              review,
              monthly: owner ? "groupId" in b : undefined,
              shares: rows
                ? rows.map((r, i) => ({ id: r.id!, amount: r.amount, paid: !i || !!r.repayment?.paid }))
                : [{ id: payer, amount: Number(b.amount), paid: true }],
            };
          })
          .sort((a, b) => b.date.localeCompare(a.date));
        if (action === "view") {
          const result: GroupView = {
            name: project.name,
            people,
            bills,
            owner,
            token: owner ? (group.token ?? undefined) : undefined,
            notes: owner
              ? group.notes
                  .filter((n) => bills.some((b) => b.id === n.billId))
                  .map((n) => ({
                    billId: n.billId,
                    member: n.member,
                    text: n.text,
                    stale: bills.find((b) => b.id === n.billId)?.version !== n.version.toISOString(),
                  }))
              : [],
          };
          return respond(result);
        }
        const bill = bills.find((b) => b.id === billId);
        const expense = monthly.find((b) => b.id === billId);
        const guest = group.guests.find((b) => b.id === billId);
        const source = expense || guest;
        const key = { groupId, billId, member };
        if (visitor) {
          check(
            action === "note" &&
              bill &&
              !bill.review &&
              bill.version === body.version &&
              bill.shares.some((s) => s.id === member && !s.paid) &&
              typeof body.text === "string" &&
              body.text.trim() &&
              body.text.length <= 400,
          );
          await tx.projectNote.create({
            data: { ...key, text: body.text.trim(), version: new Date(bill.version) },
          });
          return respond({ ok: true });
        }
        check(owner);
        if (action === "link" || action === "revoke") {
          check(action === "revoke" || !bills.some((b) => b.review));
          await tx.projectGroup.update({
            where: { projectId: groupId },
            data: { token: action === "revoke" ? null : randomBytes(32).toString("base64url") },
          });
        } else if (action === "add" || action === "toggle") {
          if (action === "add") addMember(people, body.name);
          else {
            const person = people.find((p) => p.id === member);
            check(person && member !== me && (person.active || people.filter((p) => p.active).length < 20));
            person.active = !person.active;
          }
          await tx.projectGroup.update({
            where: { projectId: groupId },
            data: { people: JSON.stringify(people) },
          });
        } else if (action === "dismiss") {
          check(typeof member === "string" && typeof billId === "string");
          await tx.projectNote.delete({ where: { groupId_billId_member: key } });
        } else if (action === "record") {
          check(guest && bill && !expense && bill.version === body.version && typeof body.categoryId === "string");
          const category = await tx.category.findFirst({
            where: { id: body.categoryId, workspaceId },
            select: { id: true },
          });
          const rows = payerRows(guest);
          const mine = rows?.slice(1).find((r) => r.id === me);
          check(category && rows && mine && mine.amount > 0);
          mine.repayment = { paid: true };
          const { id, name, amount, currency, date } = guest;
          const conversion = await convertToEur(Number(amount), currency);
          const recorded = await tx.expense.create({
            data: {
              id,
              workspaceId,
              groupId,
              name,
              amount,
              currency,
              date,
              ...conversion,
              ...asMonthly(rows, me),
              categoryId: category.id,
              type: "PROJECT",
              status: "PAID",
              projects: { connect: { id: groupId } },
            },
            include: { category: true, projects: true },
          });
          await tx.guestBill.delete({ where: { id, groupId, updatedAt: guest.updatedAt } });
          await tx.projectNote.deleteMany({ where: { groupId, billId: id, member: me } });
          await tx.projectNote.updateMany({
            where: { groupId, billId: id, version: guest.updatedAt },
            data: { version: recorded.updatedAt },
          });
          return respond({ expense: recorded });
        } else if (action === "pay") {
          check(bill && source && !bill.review && bill.version === body.version && typeof body.paid === "boolean");
          const rows = payerRows(source);
          const row = rows?.slice(1).find((r) => r.id === member);
          check(row && rows);
          if (member === me) {
            if (body.paid) check(expense?.guestPayerId);
            if (!body.paid && expense?.guestPayerId) {
              check(typeof body.removeMonthly === "boolean");
              if (body.removeMonthly) {
                await removeProjectPayment(tx, expense.id, workspaceId, context!.userId, expense.updatedAt, true);
                return respond({ ok: true });
              }
            }
          }
          row.repayment = { paid: body.paid };
          const data = expense?.guestPayerId ? asMonthly(rows, me) : { splitData: JSON.stringify(rows) };
          const updated = expense
            ? await tx.expense.update({ where: { id: billId, workspaceId, groupId }, data })
            : await tx.guestBill.update({ where: { id: billId, groupId }, data });
          await tx.projectNote.deleteMany({ where: key });
          await tx.projectNote.updateMany({
            where: { groupId, billId, version: source.updatedAt },
            data: { version: updated.updatedAt },
          });
        } else if (action === "delete") {
          check(bill && bill.version === body.version && !bill.review);
          if (expense) await tx.expense.delete({ where: { id: billId, workspaceId, groupId } });
          else await tx.guestBill.delete({ where: { id: billId, groupId } });
          await tx.projectNote.deleteMany({ where: { groupId, billId } });
        } else if (action === "save") {
          check(billId === undefined || (bill && source && bill.version === body.version));
          check(!expense?.groupId || expense.groupId === groupId);
          const { payer, ids, amount, currency, name, date } = body;
          check(typeof amount === "number" && Number(amount.toFixed(2)) === amount);
          check(
            typeof name === "string" &&
              name.trim() &&
              name.length <= 255 &&
              typeof currency === "string" &&
              (source ? source.currency === currency : currency === "EUR") &&
              /^\d{4}-\d\d-\d\d$/.test(date),
          );
          const { splitCount, splitData, rows } = groupSplit(
            people,
            payer,
            ids,
            amount,
            expense?.guestPayerId ? JSON.stringify(payerRows(expense)) : source?.splitData,
            !bill?.review,
          );
          const common = { name: name.trim(), amount, currency, date: new Date(date), groupId };
          if (payer === me || expense?.guestPayerId) {
            const conversion: { amountEur?: number; exchangeRate?: number } =
              expense && Number(expense.amount) === amount ? {} : await convertToEur(amount, currency);
            const data = {
              ...common,
              ...conversion,
              ...(payer === me
                ? { splitCount, splitData, guestPayerId: null, ownerPaid: false }
                : asMonthly(rows, me)),
            };
            if (expense)
              await tx.expense.update({
                where: { id: expense.id, workspaceId },
                data: { ...data, ...(Number(expense.amount) !== amount ? { amountExpression: null } : {}) },
              });
            else {
              const prior =
                guest &&
                (await tx.guestBill.findUnique({
                  where: { id: guest.id, groupId },
                  select: { monthlyDetails: true },
                }));
              const metadata = prior?.monthlyDetails ? JSON.parse(prior.monthlyDetails) : {};
              await tx.expense.create({
                data: {
                  type: "PROJECT",
                  ...metadata,
                  ...data,
                  ...(guest ? { id: guest.id } : {}),
                  amountEur: conversion.amountEur ?? amount,
                  workspaceId,
                  projects: { connect: { id: groupId } },
                },
              });
              if (guest) await tx.guestBill.delete({ where: { id: guest.id, groupId } });
            }
          } else {
            const data = { ...common, splitData: JSON.stringify(rows) };
            if (guest) await tx.guestBill.update({ where: { id: guest.id, groupId }, data });
            else {
              if (expense && (expense.projects.length > 1 || expense.recurringTemplateId))
                throw new Error("CONFLICT");
              // Keep private fields out of shared reads, including when a payer changes twice.
              const metadata =
                expense &&
                (await tx.expense.findUnique({
                  where: { id: expense.id, workspaceId },
                  select: {
                    categoryId: true,
                    bankAccountId: true,
                    description: true,
                    imageUrls: true,
                    merchant: true,
                    type: true,
                    status: true,
                    dueDate: true,
                    paidAt: true,
                    fullyReimbursed: true,
                    projectTotalMode: true,
                    excludeFromBudget: true,
                    realAssetId: true,
                    importLogId: true,
                  },
                }));
              await tx.guestBill.create({
                data: {
                  ...data,
                  ...(expense ? { id: expense.id, monthlyDetails: JSON.stringify(metadata) } : {}),
                },
              });
              if (expense) await tx.expense.delete({ where: { id: expense.id, workspaceId } });
            }
          }
        } else return unavailable();
        return respond({ ok: true });
      },
      { isolationLevel: "Serializable" },
    );
  } catch (error) {
    const reason = error instanceof Error ? error.message : "";
    return Response.json(
      { error: ["CONFLICT", "REPAYMENT_PROTECTED"].includes(reason) ? reason : "Invalid" },
      { status: 409 },
    );
  }
}
