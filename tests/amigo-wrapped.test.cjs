const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");

// Use the project compiler so these pure modules run in node:test without a DB.
require.extensions[".ts"] = (module, filename) => {
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  module._compile(outputText, filename);
};
const { buildWrapped, wrappedEdition } = require("../src/lib/amigo-wrapped.ts");
const { annualSummary } = require("../src/lib/dashboard-totals.ts");
const { wrappedPreview } = require("../src/lib/amigo-wrapped-preview.ts");

const now = new Date("2026-12-07T10:00:00Z");
const edition = wrappedEdition(now);
function row(id, amount, date = "2026-02-01", category = "Food") {
  return { id, amount, amountEur: amount, status: "PAID", type: "LIFESTYLE", date,
    category: { id: category, name: category, icon: null, color: null } };
}

test("UTC rollover completes the same edition in January; February to November have no card", () => {
  assert.equal(edition.currentMonth, 11);
  assert.equal(edition.end, now.toISOString());
  const complete = wrappedEdition(new Date("2027-01-01T00:00:00Z"));
  assert.deepEqual(complete, { year: 2026, end: "2026-12-31T23:59:59.999Z", currentMonth: null });
  assert.equal(wrappedEdition(new Date("2027-01-31T23:59:59Z")).year, 2026);
  assert.equal(wrappedEdition(new Date("2027-02-01T00:00Z")), null);
  assert.equal(wrappedEdition(new Date("2026-11-30T23:59Z")), null);
  const late = row("last", 3, complete.end);
  assert.equal(buildWrapped(edition, [late], []).count, 0);
  assert.equal(buildWrapped(complete, [late, row("next", 5, "2027-01-01")], []).total, 3);
});

test("year, months and podium use dashboard actuals; no raw transactions leave the calculator", () => {
  const expenses = [
    { ...row("split", 100), amountEur: 80, splitCount: 2, splitData: JSON.stringify([
      { label: "Owner", amount: 25, locked: true }, { label: "Private name", amount: 75, locked: false },
    ]) },
    { ...row("project", 100), type: "PROJECT", excludeFromBudget: true },
    row("refund", -12.85), row("other", 80, "2026-03-01", "Travel"),
    row("cash1", 10), row("cash2", 10),
    { ...row("paid-back", 400), fullyReimbursed: true },
    { ...row("excluded", 500), projectTotalMode: "EXCLUDE" },
    { ...row("pending", 600), status: "PENDING" }, { ...row("investment", 700), type: "INVESTMENT" },
    row("transfer", 1000), row("future", 1000, "2026-12-07T10:00:00.001Z"),
  ];
  const summary = buildWrapped(edition, expenses, ["transfer"]);
  assert.equal(summary.total, annualSummary([], expenses, now, ["transfer"]).spent);
  assert.equal(summary.total, 207.15);
  assert.equal(summary.count, 6);
  assert.equal(summary.months[1].total, 127.15);
  assert.equal(summary.months[0].count, 0);
  assert.equal(summary.podium[0].share, 127.15 / 207.15);
  assert.doesNotMatch(JSON.stringify(summary), /Private name|cash1|splitData/);
});

test("story length follows evidence and development previews use the real calculator", () => {
  assert.deepEqual(wrappedPreview("empty", false, now).stories, ["empty"]);
  assert.deepEqual(wrappedPreview("single", false, now).stories, ["opening", "total", "closing"]);
  const active = wrappedPreview("active", false, now);
  assert.deepEqual(active.stories, ["opening", "total", "categories", "months", "detail", "closing"]);
  assert.equal(active.detail.kind, "frequent");
  assert.notEqual(active.detail.category.id, active.podium[0].category.id);
  assert.equal(wrappedPreview("active", true, now).total - active.total, 145);
});

test("ties are preserved at cent precision and never broken to fill a podium", () => {
  const expenses = ["A","B","C","D"].map((cat, i) => row(cat, 10, new Date(Date.UTC(2026, i, 1)), cat));
  const allTied = buildWrapped(edition, expenses, []);
  assert.deepEqual(allTied.peaks, [0, 1, 2, 3]);
  assert.deepEqual(allTied.podium, []);
  assert.equal(allTied.detail, null);
  const two = buildWrapped(edition, [...expenses.slice(0, 2), row("tiny", 0.001)], []);
  assert.equal(two.podium[0].amount, two.podium[1].amount);
});

test("active months with a net zero balance still have entries, refunds do not produce invalid percentages", () => {
  const summary = buildWrapped(edition, [row("refund", -20), row("charge", 20)], []);
  assert.equal(summary.count, 2);
  assert.equal(summary.months[1].count, 2);
  assert.equal(summary.total, 0);
  assert.deepEqual(summary.podium, []);
  const negative = buildWrapped(edition, [row("credit", -20), row("bus", 30, "2026-04-04", "Travel")], []);
  assert.equal(negative.total, 10);
  assert.deepEqual(negative.podium, []);
});

test("category shares use the unrounded converted amounts even when half-cents display equally", () => {
  const expenses = ["A", "B", "C"].map(cat => ({ ...row(cat, .01, "2026-04-04", cat), splitCount: cat === "C" ? 1 : 2 }));
  const summary = buildWrapped(edition, expenses, []);
  assert.equal(summary.total, .02);
  assert.deepEqual(summary.podium.map(group => group.share).sort(), [.25, .25, .5]);
});
