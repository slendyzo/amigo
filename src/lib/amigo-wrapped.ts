import { annualSpendingRows, roundEur, type SpendingRow } from "./dashboard-totals";
import { countsAsSpending, spendingEur } from "./expense-spending";

/** Match the dashboard's UTC calendar and inclusive, to-the-instant cutoff. */
export function wrappedEdition(now: Date) {
  const month = now.getUTCMonth();
  if (month !== 0 && month !== 11) return null;
  const end = month === 0 ? new Date(Date.UTC(now.getUTCFullYear(), 0, 1) - 1) : now;
  return { year: end.getUTCFullYear(), end: end.toISOString(), currentMonth: month === 0 ? null : month };
}

type Edition = NonNullable<ReturnType<typeof wrappedEdition>>;
export type WrappedCategory = { id: string; name: string; icon: string | null; color: string | null };
export type WrappedExpense = SpendingRow & { category: WrappedCategory | null };
export type Story = "opening" | "total" | "categories" | "months" | "detail" | "closing" | "empty";

export function buildWrapped(edition: Edition, expenses: WrappedExpense[], transfers: Iterable<string>) {
  const rows = annualSpendingRows(expenses, new Date(edition.end), transfers).filter(countsAsSpending);
  const months = Array.from({ length: 12 }, (_, index) => ({ index, total: 0, count: 0 }));
  const groups = new Map<string, { category: WrappedCategory | null; total: number; count: number; active: Set<number> }>();
  let sum = 0;
  for (const row of rows) {
    const value = spendingEur(row);
    const month = new Date(row.date).getUTCMonth();
    sum += value;
    months[month].total += value;
    months[month].count++;
    const key = row.category?.id ?? "";
    const group = groups.get(key) ?? { category: row.category, total: 0, count: 0, active: new Set<number>() };
    group.total += value;
    group.count++;
    group.active.add(month);
    groups.set(key, group);
  }
  const total = roundEur(sum);
  for (const month of months) month.total = roundEur(month.total);
  const active = months.filter(month => month.count > 0);
  const maxMonth = active.reduce((max, month) => Math.max(max, month.total), -Infinity);
  const peaks = active.filter(month => month.total === maxMonth).map(month => month.index);
  const ranked = Array.from(groups.values(), group => ({ ...group, rawTotal: group.total, total: roundEur(group.total) }))
    .sort((a, b) => b.total - a.total || (a.category?.id ?? "").localeCompare(b.category?.id ?? ""));
  // Net refunds in another category can make a percentage of the total misleading.
  const positive = total > 0 && ranked.every(group => group.rawTotal >= 0)
    ? ranked.filter(group => group.total > 0) : [];
  // Keep complete tie groups: never arbitrarily award third place.
  const podium = positive.slice(0, 3).filter(group => group.total !== positive[3]?.total)
    .map(({ category, total: amount, rawTotal }) => ({ category, amount, share: rawTotal / sum }));
  const byCount = [...ranked].sort((a, b) => b.count - a.count);
  const frequent = byCount[0];
  const consistent = ranked.find(group => group.category && group.active.size === active.length);
  let detail: { kind: "frequent" | "consistent"; category: WrappedCategory; value: number } | null = null;
  if (frequent?.category && frequent.count >= 3 && frequent.count > (byCount[1]?.count ?? 0)
    && frequent.total < ranked[0].total && podium.length > 0) {
    detail = { kind: "frequent", category: frequent.category, value: frequent.count };
  } else if (active.length >= 3 && ranked.length >= 2 && consistent?.category) {
    detail = { kind: "consistent", category: consistent.category, value: active.length };
  }
  const stories: Story[] = rows.length ? ["opening", "total"] : ["empty"];
  if (rows.length >= 3 && positive.length >= 2 && podium.length) stories.push("categories");
  if (active.length >= 2) stories.push("months");
  if (detail) stories.push("detail");
  if (rows.length) stories.push("closing");
  return { edition, count: rows.length, total, months, peaks, podium, detail, stories };
}

export type WrappedSummary = ReturnType<typeof buildWrapped>;
