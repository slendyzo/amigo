import { calculateEqualSplit, parseSplitData, type SplitPerson } from "./split-utils";

export type Member = { id: string; name: string; active: boolean };
export type Share = { id: string; amount: number; paid: boolean };
export type Bill = {
  id: string;
  name: string;
  date: string;
  currency: string;
  amount: number;
  payer: string;
  shares: Share[];
  version: string;
  review?: boolean;
  monthly?: boolean;
};
export type GroupView = {
  name: string;
  people: Member[];
  bills: Bill[];
  owner: boolean;
  token?: string;
  notes: { billId: string; member: string; text: string; stale: boolean }[];
};

export function check(value: unknown): asserts value {
  if (!value) throw new Error("INVALID_GROUP");
}

export function addMember(people: Member[], value: unknown) {
  check(typeof value === "string");
  const name = value.trim();
  check(name && name.length <= 60 && !people.some((p) => p.name.toLowerCase() === name.toLowerCase()));
  check(people.filter((p) => p.active).length < 20);
  people.push({ id: crypto.randomUUID(), name, active: true });
}

export function initialGroup(ownerId: string, names: unknown) {
  check(Array.isArray(names) && names.length && names.length <= 20);
  const people: Member[] = [];
  for (const name of names) addMember(people, name);
  return { ownerId, people: JSON.stringify(people) };
}

// The payer occupies the first row, matching the monthly owner's split format.
// A payer who advanced money only has a zero share.
export function groupSplit(
  people: Member[],
  payer: string,
  ids: string[],
  amount: number,
  previous?: string | null,
  reviewed = true,
) {
  check(Array.isArray(ids) && ids.length && new Set(ids).size === ids.length);
  check(Number.isFinite(amount) && amount > 0 && amount <= 9999999999.99);
  const old = parseSplitData(previous) || (reviewed && previous ? (JSON.parse(previous) as SplitPerson[]) : []);
  const order = [payer, ...ids.filter((id) => id !== payer)];
  check(order.length <= 20);
  const amounts = calculateEqualSplit(amount, ids.length);
  if (!ids.includes(payer)) amounts.unshift(0);
  const rows: SplitPerson[] = order.map((id, i) => {
    const person = people.find((p) => p.id === id);
    check(person && (person.active || old.some((row) => row.id === id) || (!previous && id === people[0].id)));
    return { id, label: person.name, amount: amounts[i], locked: false };
  });
  for (const row of old.slice(1)) {
    const next = rows.slice(1).find((r) => (reviewed ? r.id === row.id : r.label === row.label));
    if (
      row.repayment?.paid &&
      (!next || next.amount !== row.amount || (reviewed ? payer !== old[0].id : payer !== people[0].id))
    )
      throw new Error("REPAYMENT_PROTECTED");
    if (next && (old[0].id === payer || (!reviewed && payer === people[0].id))) {
      next.repayment = row.repayment;
      next.personId = row.personId;
    }
  }
  return {
    splitCount: rows.length > 1 ? rows.length : null,
    splitData: rows.length > 1 ? JSON.stringify(rows) : null,
    rows,
  };
}

export function profile(bills: Bill[], id: string) {
  const balances = new Map<string, number>();
  const entries = [];
  for (const bill of bills) {
    if (bill.review) continue;
    const paid = bill.payer === id;
    const mine = bill.shares.find((s) => s.id === id);
    if (!paid && !mine) continue;
    const owing = paid ? bill.shares.filter((s) => !s.paid) : mine && !mine.paid ? [mine] : [];
    const cents = owing.reduce((sum, s) => sum + Math.round(100 * s.amount), 0);
    balances.set(bill.currency, (balances.get(bill.currency) || 0) + (paid ? cents : -cents));
    entries.push({ bill, paid, mine, owing });
  }
  return { balances, entries };
}

// The project addresses the payer first, while monthly totals read the owner's
// share first. Swapping the same two rows both ways preserves rounding order.
export function payerRows(source: {
  splitData: string | null;
  guestPayerId?: string | null;
  ownerPaid?: boolean;
}) {
  const rows = parseSplitData(source.splitData);
  if (!source.guestPayerId) return rows;
  check(rows);
  const index = rows.findIndex((r) => r.id === source.guestPayerId);
  check(index > 0);
  [rows[0], rows[index]] = [rows[index], rows[0]];
  rows[index].repayment = { paid: !!source.ownerPaid };
  return rows;
}

export function asMonthly(rows: SplitPerson[], owner: string) {
  const index = rows.findIndex((r) => r.id === owner);
  check(index > 0 && rows[0].id);
  const monthly = rows.map((r) => ({ ...r }));
  [monthly[0], monthly[index]] = [monthly[index], monthly[0]];
  delete monthly[0].repayment;
  delete monthly[0].personId;
  return {
    guestPayerId: rows[0].id,
    ownerPaid: !!rows[index].repayment?.paid,
    splitData: JSON.stringify(monthly),
    splitCount: monthly.length,
  };
}

export type MonthlyChoice = {
  projectId: string;
  project: string;
  bill: Bill;
  payerName: string;
  share: number;
};

export function monthlyChoice(projectId: string, group: GroupView, bill: Bill): MonthlyChoice | undefined {
  const me = group.people[0]?.id;
  const mine = bill.shares.find((s) => s.id === me);
  if (!group.owner || bill.review || bill.monthly || bill.payer === me || !mine || mine.amount <= 0) return;
  return {
    projectId,
    project: group.name,
    bill,
    share: mine.amount,
    payerName: group.people.find((p) => p.id === bill.payer)!.name,
  };
}
