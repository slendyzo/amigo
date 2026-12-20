import { annualIncomeWhere, annualSpendingWhere, annualSummary } from "@/lib/dashboard-totals";
import { buildWrapped, wrappedEdition } from "@/lib/amigo-wrapped";
import { getActiveWorkspace } from "@/lib/workspace";
import { spendingEur } from "@/lib/expense-spending";
import { hasRecordedSalary } from "@/lib/income-classification";
import { auth } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { upgradeToHierarchy } from "@/lib/default-categories";
import DashboardOverview from "./overview-client";

// Disable caching to ensure fresh data on every request
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ skipUsername?: string; wrapped?: string; edition?: string }>;
}) {
  const t0 = performance.now();

  const session = await auth();
  const tAuth = performance.now();

  if (!session?.user) {
    redirect("/auth/signin");
  }

  const params = await searchParams;

  // Resolve active workspace consistently with the mutation APIs.
  const [user, context] = await Promise.all([
    prisma.user.findUnique({ where: { id: session.user.id }, select: { username: true, name: true, seenAnnouncements: true } }),
    getActiveWorkspace(),
  ]);
  const workspace = context ? await prisma.workspace.findUnique({
    where: { id: context.workspace.id },
    select: { id: true, monthlyBudget: true, monthlySalary: true, onboardingCompleted: true, currencyDisplayMode: true, defaultCurrency: true },
  }) : null;

  const tUserWorkspace = performance.now();

  if (!user?.username && params.skipUsername !== "true") {
    redirect("/auth/setup-username");
  }

  if (!workspace) {
    return (
      <div className="text-center py-12">
        <p className="text-[var(--ink-muted)]">No workspace found. Please contact support.</p>
      </div>
    );
  }

  // Silently sync any new system categories the developer has added
  try { await upgradeToHierarchy(workspace.id); } catch {}

  // Calculate date ranges
  const now = new Date();
  const edition = wrappedEdition(now);
  const annualFields = { id: true, amount: true, amountEur: true, date: true, status: true, type: true, splitCount: true, splitData: true, fullyReimbursed: true, projectTotalMode: true } as const;
  const categoryFields = { select: { id: true, name: true, icon: true, color: true } } as const;
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

  // Previous month for burn chart (fetch server-side to eliminate client waterfall)
  const prevMonth = now.getMonth() === 0 ? 11 : now.getMonth() - 1;
  const prevYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const startOfPrevMonth = new Date(prevYear, prevMonth, 1);
  const endOfPrevMonth = new Date(prevYear, prevMonth + 1, 0, 23, 59, 59);

  // Run ALL queries in parallel for maximum performance
  const [
    projects,
    categories,
    bankAccounts,
    expenses,
    previousMonthExpenses,
    monthlyIncomes,
    recurringIncomes,
    exchangeConnections,
    portfolioAssets,
    portfolioValueAgg,
    realAssets,
    liabilities,
    recurringTemplates,
    annualIncomes,
    annualExpenses,
    linkedDeposits,
    previousEditionExpenses,
  ] = await Promise.all([
    // Projects for filter dropdown
    prisma.project.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // Categories for add modal
    prisma.category.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // Bank accounts for add modal
    prisma.bankAccount.findMany({
      where: { workspaceId: workspace.id },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    // Current month expenses — select only needed fields
    prisma.expense.findMany({
      where: {
        workspaceId: workspace.id,
        date: { gte: startOfMonth, lte: endOfMonth },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        date: true,
        type: true,
        amount: true,
        currency: true,
        amountEur: true,
        amountExpression: true,
        excludeFromBudget: true,
        fullyReimbursed: true,
        projectTotalMode: true,
        splitCount: true,
        splitData: true, groupId:true, guestPayerId:true, ownerPaid:true,
        installmentNumber: true,
        recurringTemplate: { select: { installmentMonths: true } },
        createdAt: true,
        category: { select: { id: true, name: true, parentId: true, parent: { select: { id: true, name: true } } } },
        projects: { select: { id: true, name: true } },
      },
    }),
    // Previous month expenses (for burn chart) — select only needed fields
    prisma.expense.findMany({
      where: {
        workspaceId: workspace.id,
        date: { gte: startOfPrevMonth, lte: endOfPrevMonth },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      select: {
        id: true,
        name: true,
        date: true,
        type: true,
        amount: true,
        currency: true,
        amountEur: true,
        amountExpression: true,
        excludeFromBudget: true,
        fullyReimbursed: true,
        projectTotalMode: true,
        splitCount: true,
        splitData: true, groupId:true, guestPayerId:true, ownerPaid:true,
        installmentNumber: true,
        recurringTemplate: { select: { installmentMonths: true } },
        createdAt: true,
        category: { select: { id: true, name: true, parentId: true, parent: { select: { id: true, name: true } } } },
        projects: { select: { id: true, name: true } },
      },
    }),
    // Current month income (with full details for transaction list)
    prisma.income.findMany({
      where: {
        workspaceId: workspace.id,
        date: { gte: startOfMonth, lte: endOfMonth },
      },
      select: {
        id: true,
        name: true,
        type: true,
        amount: true,
        currency: true,
        amountEur: true,
        date: true,
        isRecurring: true,
        dayOfMonth: true,
        bankAccountId: true,
        createdAt: true,
      },
    }),
    // Recurring income for expected monthly (also used to find recurring from previous months)
    prisma.income.findMany({
      where: {
        workspaceId: workspace.id,
        isRecurring: true,
      },
      select: {
        id: true,
        name: true,
        type: true,
        amount: true,
        currency: true,
        amountEur: true,
        date: true,
        isRecurring: true,
        dayOfMonth: true,
        bankAccountId: true,
        createdAt: true,
      },
    }),
    // Exchange connections (for portfolio conditional display)
    prisma.exchangeConnection.findMany({
      where: { workspaceId: workspace.id, isActive: true },
      select: {
        id: true,
        provider: true,
        label: true,
        freeCash: true,
        freeCashCurrency: true,
        _count: { select: { assets: true } },
      },
    }),
    // Portfolio assets (top 5 by value for dashboard)
    prisma.portfolioAsset.findMany({
      where: {
        exchangeConnection: { workspaceId: workspace.id, isActive: true },
      },
      orderBy: { currentValueEur: "desc" },
      take: 5,
      select: {
        id: true,
        symbol: true,
        name: true,
        assetType: true,
        quantity: true,
        averageBuyPriceEur: true,
        currentPriceEur: true,
        currentValueEur: true,
        totalCostEur: true,
        unrealizedPnlEur: true,
        unrealizedPnlPct: true,
        currency: true,
        exchangeConnection: {
          select: { provider: true, label: true },
        },
      },
    }),
    // Full portfolio value across ALL active assets (for net worth — the top-5
    // list above isn't the total)
    prisma.portfolioAsset.aggregate({
      where: { exchangeConnection: { workspaceId: workspace.id, isActive: true } },
      _sum: { currentValueEur: true },
    }),
    // Active real-world assets (for net worth + RWA equity)
    prisma.realAsset.findMany({
      where: { workspaceId: workspace.id, status: "ACTIVE" },
      select: { id: true, name: true, type: true, currentValueEur: true, purchasePriceEur: true },
    }),
    // Active liabilities (for net worth + linked-loan netting)
    prisma.liability.findMany({
      where: { workspaceId: workspace.id, status: "ACTIVE" },
      select: { currentBalanceEur: true, realAssetId: true },
    }),
    // Active monthly recurring templates (for the dashboard "Upcoming" row)
    prisma.recurringTemplate.findMany({
      where: { workspaceId: workspace.id, isActive: true, interval: "MONTHLY" },
      select: {
        id: true, name: true, amount: true, currency: true, dayOfMonth: true,
        startDate: true, endDate: true, installmentMonths: true,
        _count: { select: { expenses: { where: { status: "PAID" } } } },
      },
    }),
    // Include schedules that started in prior years; expand only elapsed paydays.
    prisma.income.findMany({
      where: annualIncomeWhere(workspace.id, now),
      select: { amountEur: true, date: true, isRecurring: true, type: true, name: true, currency: true, bankAccountId: true, interval: true, dayOfMonth: true },
    }),
    prisma.expense.findMany({
      where: annualSpendingWhere(workspace.id, now),
      select: { ...annualFields, category: edition?.currentMonth === 11 ? categoryFields : false },
    }),
    prisma.exchangeDeposit.findMany({
      where: { exchangeConnection: { workspaceId: workspace.id }, linkedExpenseId: { not: null } },
      select: { linkedExpenseId: true },
    }),
    edition && edition.currentMonth === null ? prisma.expense.findMany({
      where: annualSpendingWhere(workspace.id, new Date(edition.end)),
      select: { ...annualFields, category: categoryFields },
    }) : null,
  ]);

  const transfers = linkedDeposits.flatMap(row => row.linkedExpenseId ? [row.linkedExpenseId] : []);
  const annual = annualSummary(annualIncomes, annualExpenses, now, transfers);
  const preview = process.env.NODE_ENV === "development" && ["active", "single", "empty"].includes(params.wrapped ?? "");
  const wrapped = preview
    ? (await import("@/lib/amigo-wrapped-preview")).wrappedPreview(params.wrapped!, params.edition === "january", now)
    : edition ? buildWrapped(edition, previousEditionExpenses ?? annualExpenses, transfers) : null;

  const tQueries = performance.now();

  console.log(
    `[PERF] Dashboard: auth=${(tAuth - t0).toFixed(0)}ms | user+workspace=${(tUserWorkspace - tAuth).toFixed(0)}ms | dashboard queries=${(tQueries - tUserWorkspace).toFixed(0)}ms | total=${(tQueries - t0).toFixed(0)}ms | expenses=${expenses.length} | prevExpenses=${previousMonthExpenses.length}`
  );

  // Include recurring incomes from previous months that should apply to current month
  // Late-month threshold: if paid on day >= 25, that salary funds NEXT month's budget
  const LATE_MONTH_THRESHOLD = 25;
  const currentMonthIncomeIds = new Set(monthlyIncomes.map((i) => i.id));
  const virtualRecurringIncomes = recurringIncomes
    .filter((i) => !currentMonthIncomeIds.has(i.id) && i.date < startOfMonth && !hasRecordedSalary(i, monthlyIncomes))
    .map((i) => {
      const dayOfMonth = i.dayOfMonth || 1;
      const isLateMonthPay = dayOfMonth >= LATE_MONTH_THRESHOLD;

      // For late-month pay (day >= 25), show PREVIOUS month's payday as this month's income
      // e.g., February's budget comes from January 29th salary
      let sourceMonth = now.getMonth();
      let sourceYear = now.getFullYear();

      if (isLateMonthPay) {
        sourceMonth = now.getMonth() - 1;
        if (sourceMonth < 0) {
          sourceMonth = 11;
          sourceYear = now.getFullYear() - 1;
        }
      }

      // Cap dayOfMonth to the last day of the source month
      const lastDayOfSourceMonth = new Date(sourceYear, sourceMonth + 1, 0).getDate();
      const safeDay = Math.min(dayOfMonth, lastDayOfSourceMonth);

      return {
        ...i,
        date: new Date(sourceYear, sourceMonth, safeDay),
      };
    });

  // Merge actual incomes with virtual recurring entries
  const allMonthlyIncomes = [...monthlyIncomes.filter(i => !i.isRecurring || !hasRecordedSalary(i, monthlyIncomes)), ...virtualRecurringIncomes];

  const monthlyIncome = allMonthlyIncomes.reduce((sum, i) => sum + Number(i.amountEur), 0);
  const expectedMonthlyIncome = recurringIncomes.filter(i => !hasRecordedSalary(i, monthlyIncomes))
    .reduce((sum, i) => sum + Number(i.amountEur), 0)
    + monthlyIncomes.filter(i => i.type === "SALARY" && !i.isRecurring)
      .reduce((sum, i) => sum + Number(i.amountEur), 0);

  // Transform expenses for client component
  const transformExpense = (e: typeof expenses[0]) => ({
    id: e.id,
    name: e.name,
    date: e.date.toISOString(),
    type: e.type,
    amount: Number(e.amount),
    currency: e.currency,
    amountEur: Number(e.amountEur),
    amountExpression: e.amountExpression || null,
    categoryName: e.category?.name || "Uncategorized",
    projects: e.projects.map((p: { id: string; name: string }) => ({ id: p.id, name: p.name })),
    excludeFromBudget: e.excludeFromBudget,
    fullyReimbursed: e.fullyReimbursed,
    projectTotalMode: e.projectTotalMode,
    splitCount: e.splitCount,
    splitData: e.splitData, groupId:e.groupId, guestPayerId:e.guestPayerId, ownerPaid:e.ownerPaid,
    installmentNumber: e.installmentNumber,
    installmentMonths: e.recurringTemplate?.installmentMonths ?? null,
    createdAt: e.createdAt.toISOString(),
  });

  // Transform incomes for client component (unified transaction format)
  const transformIncome = (i: typeof allMonthlyIncomes[0]) => ({
    id: i.id,
    name: i.name,
    date: i.date.toISOString(),
    type: "INCOME" as const,
    incomeType: i.type,
    amount: Number(i.amount),
    currency: i.currency,
    amountEur: Number(i.amountEur),
    categoryName: i.type, // Use income type as category for display
    projects: [] as { id: string; name: string }[],
    excludeFromBudget: false,
    isIncome: true as const,
    createdAt: i.createdAt.toISOString(),
  });

  // Transform portfolio data for client (Decimal → number)
  const connectionsForDashboard = exchangeConnections.map((c) => ({
    id: c.id,
    provider: c.provider,
    label: c.label,
    freeCash: c.freeCash !== null ? Number(c.freeCash) : 0,
    freeCashCurrency: c.freeCashCurrency ?? "EUR",
    assetCount: c._count.assets,
  }));

  const assetsForDashboard = portfolioAssets.map((a) => ({
    id: a.id,
    symbol: a.symbol,
    name: a.name,
    assetType: a.assetType,
    quantity: Number(a.quantity),
    averageBuyPriceEur: Number(a.averageBuyPriceEur),
    currentPriceEur: Number(a.currentPriceEur),
    currentValueEur: Number(a.currentValueEur),
    totalCostEur: Number(a.totalCostEur),
    unrealizedPnlEur: Number(a.unrealizedPnlEur),
    unrealizedPnlPct: Number(a.unrealizedPnlPct),
    currency: a.currency,
    exchange: {
      provider: a.exchangeConnection.provider,
      label: a.exchangeConnection.label,
    },
  }));

  // ── Net worth + RWA equity (mirrors the net-worth page math) ──────────────
  // Net worth = investments + real-world assets − all active liabilities.
  // RWA equity = real-world assets − loans linked to them (the AMIGO-263 rule).
  const portfolioTotalEur = Number(portfolioValueAgg._sum.currentValueEur ?? 0);
  const rwaAssetsEur = realAssets.reduce(
    (s, a) => s + Number(a.currentValueEur ?? a.purchasePriceEur),
    0,
  );
  const activeLiabilitiesEur = liabilities.reduce((s, l) => s + Number(l.currentBalanceEur), 0);
  const linkedLiabilitiesEur = liabilities
    .filter((l) => l.realAssetId)
    .reduce((s, l) => s + Number(l.currentBalanceEur), 0);
  const netWorthEur = portfolioTotalEur + rwaAssetsEur - activeLiabilitiesEur;
  const rwaEquityEur = rwaAssetsEur - linkedLiabilitiesEur;

  // Top spend categories this month — exclude project-tagged spend (own ledger)
  // and income; refunds (negative) net the category down.
  const categoryTotals = new Map<string, number>();
  for (const e of expenses) {
    if (e.type === "PROJECT") continue;
    const name = e.category?.name ?? "Uncategorized";
    categoryTotals.set(name, (categoryTotals.get(name) ?? 0) + spendingEur(e));
  }
  const topCategories = Array.from(categoryTotals.entries())
    .map(([name, amountEur]) => ({ name, amountEur }))
    .filter((c) => c.amountEur > 0)
    .sort((a, b) => b.amountEur - a.amountEur)
    .slice(0, 4);

  // Top RWA assets by value (for the dashboard RWA rail card)
  const rwaTopAssets = realAssets
    .map((a) => ({ id: a.id, name: a.name, valueEur: Number(a.currentValueEur ?? a.purchasePriceEur) }))
    .sort((x, y) => y.valueEur - x.valueEur)
    .slice(0, 2);

  // ── "This month" deltas ───────────────────────────────────────────────────
  // Compare today's values against the last known value at/before the start of
  // the month: portfolio from snapshots, RWA from valuation history (per-asset
  // latest before the month). Liabilities amortize slowly — omitted from the
  // delta. Null when there's no history yet (so the hero hides the delta line).
  const connectionIds = exchangeConnections.map((c) => c.id);
  const realAssetIds = realAssets.map((a) => a.id);
  const [portfolioStartSnaps, rwaStartVals] = await Promise.all([
    connectionIds.length
      ? prisma.portfolioSnapshot.findMany({
          where: { exchangeConnectionId: { in: connectionIds }, date: { lte: startOfMonth } },
          orderBy: [{ exchangeConnectionId: "asc" }, { date: "desc" }],
          distinct: ["exchangeConnectionId"],
          select: { totalValueEur: true },
        })
      : Promise.resolve([] as { totalValueEur: unknown }[]),
    realAssetIds.length
      ? prisma.valuationHistory.findMany({
          where: { realAssetId: { in: realAssetIds }, recordedAt: { lte: startOfMonth } },
          orderBy: [{ realAssetId: "asc" }, { recordedAt: "desc" }],
          distinct: ["realAssetId"],
          select: { valueEur: true },
        })
      : Promise.resolve([] as { valueEur: unknown }[]),
  ]);
  const portfolioStartValue = portfolioStartSnaps.reduce((s, r) => s + Number(r.totalValueEur), 0);
  const rwaStartValue = rwaStartVals.reduce((s, r) => s + Number(r.valueEur), 0);
  const portfolioDeltaEur = portfolioStartSnaps.length > 0 ? portfolioTotalEur - portfolioStartValue : null;
  const rwaDeltaEur = rwaStartVals.length > 0 ? rwaAssetsEur - rwaStartValue : 0;
  const netWorthDeltaEur =
    portfolioStartSnaps.length > 0 || rwaStartVals.length > 0
      ? (portfolioDeltaEur ?? 0) + rwaDeltaEur
      : null;

  // Recurring templates for the Upcoming row (Decimal → number, Date → ISO)
  const upcomingTemplates = recurringTemplates.map((r) => ({
    id: r.id,
    name: r.name,
    amount: r.amount !== null ? Number(r.amount) : null,
    currency: r.currency,
    dayOfMonth: r.dayOfMonth,
    startDate: r.startDate ? r.startDate.toISOString() : null,
    endDate: r.endDate ? r.endDate.toISOString() : null,
    installmentMonths: r.installmentMonths,
    expenseCount: r._count.expenses,
  }));

  // Use username (nickname) if set, otherwise fall back to name or "User"
  const displayName = user?.username || user?.name || session.user.name || "User";

  return (
    <DashboardOverview
      workspaceId={workspace.id}
      userName={displayName}
      initialExpenses={expenses.map(transformExpense)}
      initialIncomes={allMonthlyIncomes.map(transformIncome)}
      initialPreviousMonthExpenses={previousMonthExpenses.map(transformExpense)}
      projects={projects}
      categories={categories}
      bankAccounts={bankAccounts}
      initialMonth={now.getMonth()}
      initialYear={now.getUTCFullYear()}
      asOf={now.toISOString()}
      annual={annual}
      wrapped={wrapped}
      monthlyBudget={workspace.monthlyBudget ? Number(workspace.monthlyBudget) : null}
      monthlySalary={workspace.monthlySalary ? Number(workspace.monthlySalary) : null}
      monthlyIncome={monthlyIncome}
      expectedMonthlyIncome={expectedMonthlyIncome}
      onboardingCompleted={workspace.onboardingCompleted}
      seenAnnouncements={user?.seenAnnouncements || []}
      currencyDisplayMode={workspace.currencyDisplayMode ?? "converted"}
      defaultCurrency={workspace.defaultCurrency ?? "EUR"}
      exchangeConnections={connectionsForDashboard}
      portfolioAssets={assetsForDashboard}
      netWorthEur={netWorthEur}
      netWorthDeltaEur={netWorthDeltaEur}
      portfolioTotalEur={portfolioTotalEur}
      portfolioDeltaEur={portfolioDeltaEur}
      rwaEquityEur={rwaEquityEur}
      rwaTopAssets={rwaTopAssets}
      rwaLinkedDebtEur={linkedLiabilitiesEur}
      topCategories={topCategories}
      upcomingTemplates={upcomingTemplates}
    />
  );
}
