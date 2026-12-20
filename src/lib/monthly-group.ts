import { prisma } from "./db";
import { asMonthly, payerRows, check, groupSplit, type Member } from "./project-group";
import { parseSplitData } from "./split-utils";

export async function monthlyGroup(
  workspaceId: string,
  userId: string,
  ids: string[],
  amount: number,
  selected?: string[],
  old?: { guestPayerId?: string | null; ownerPaid?: boolean; groupId: string | null; splitData: string | null },
) {
  check(Array.isArray(ids) && ids.every((id) => typeof id === "string"));
  const projects = await prisma.project.findMany({
    where: { workspaceId, id: { in: ids } },
    select: { group: { select: { ownerId: true, people: true, projectId: true } } },
  });
  return resolveMonthlyGroup(projects, ids, userId, amount, selected, old);
}

export function resolveMonthlyGroup(
  projects: { group?: { ownerId: string; projectId: string; people: string } | null }[],
  ids: string[],
  userId: string,
  amount: number,
  selected?: string[],
  old?: { guestPayerId?: string | null; ownerPaid?: boolean; groupId: string | null; splitData: string | null },
) {
  const groups = projects.flatMap((p) => (p.group ? [p.group] : []));
  check(projects.length === ids.length && groups.length <= 1);
  const group = groups[0];
  if (!group) {
    check(!selected && !old?.guestPayerId);
    return old?.groupId ? { groupId: null } : {};
  }
  check(group.ownerId === userId && (!old?.groupId || old.groupId === group.projectId));
  const people: Member[] = JSON.parse(group.people);
  if (old?.guestPayerId) {
    check(ids.length === 1);
    const original = payerRows(old);
    check(original);
    const members = original.filter((r, i) => i || r.amount > 0).map((r) => r.id!);
    const { rows } = groupSplit(people, old.guestPayerId, members, amount, JSON.stringify(original));
    return { groupId: group.projectId, ...asMonthly(rows, people[0].id) };
  }
  const previous = parseSplitData(old?.splitData);
  const included =
    selected ??
    (old?.groupId
      ? (previous?.filter((p, i) => i || p.amount > 0).map((p) => p.id!) ?? [people[0].id])
      : people.filter((p) => p.active).map((p) => p.id));
  const { splitCount, splitData } = groupSplit(
    people,
    people[0].id,
    included,
    amount,
    old?.splitData,
    !!old?.groupId,
  );
  return { groupId: group.projectId, splitCount, splitData };
}
