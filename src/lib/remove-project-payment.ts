import type { Prisma } from "@prisma/client";
import { check, payerRows } from "./project-group";

export async function removeProjectPayment(
  tx: Prisma.TransactionClient,
  id: string,
  workspaceId: string,
  userId: string,
  version: Date,
  uncheck: boolean,
) {
  const bill = await tx.expense.findFirst({
    where: { id, workspaceId, updatedAt: version, group: { ownerId: userId }, guestPayerId: { not: null } },
  });
  check(bill && bill.groupId);
  const rows = payerRows({ ...bill, ownerPaid: !uncheck && bill.ownerPaid });
  check(rows);
  const { groupId, name, amount, currency, date } = bill;
  const guest = await tx.guestBill.create({
    data: { id, groupId, name, amount, currency, date, splitData: JSON.stringify(rows) },
  });
  await tx.expense.delete({ where: { id, workspaceId, updatedAt: version } });
  await tx.projectNote.updateMany({ where: { groupId, billId: id, version }, data: { version: guest.updatedAt } });
  return guest;
}
