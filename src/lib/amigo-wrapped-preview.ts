import { buildWrapped, wrappedEdition, type WrappedExpense } from "./amigo-wrapped";

/** Only imported by the dashboard's explicit development preview. */
export function wrappedPreview(state: string, january: boolean, now: Date) {
  const year = wrappedEdition(now)?.year ?? now.getUTCFullYear();
  const clock = january ? new Date(Date.UTC(year + 1, 0, 1)) : new Date(Date.UTC(year, 11, 7, 12));
  const edition = wrappedEdition(clock)!;
  const rows: WrappedExpense[] = [];
  const categories = [
    { id: "food", name: "Groceries", icon: "🛒", color: "#479971" },
    { id: "trip", name: "Travel", icon: "✈️", color: "#7770d8" },
    { id: "art", name: "Cinema", icon: "🎬", color: "#cf7949" },
  ];
  const add = (month: number, day: number, amount: number, index: number) => rows.push({
    id: String(rows.length), status: "PAID", type: "LIFESTYLE", amount, amountEur: amount,
    date: new Date(Date.UTC(year, month, day)), category: categories[index],
  });
  if (state === "single") add(5, 1, 42.15, 0);
  if (state === "active") {
    for (const month of [0, 1, 2, 4, 5, 6, 8, 10, 11]) {
      add(month, 1, 19 + month, 0);
      add(month, 3, 32.85, 0);
      add(month, 5, 13.5, 2);
    }
    add(7, 12, 680, 1);
    add(11, 22, 145, 1);
  }
  return buildWrapped(edition, rows, []);
}
