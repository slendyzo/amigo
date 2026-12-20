const fs = require("fs"),
  ts = require("typescript"),
  assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite"),
  { PGLiteSocketServer } = require("@electric-sql/pglite-socket");
const { PrismaClient } = require("@prisma/client"),
  { PrismaPg } = require("@prisma/adapter-pg");
let prisma;
const mock = {
  "@/lib/db": {
    get prisma() {
      return prisma;
    },
  },
  "./db": {
    get prisma() {
      return prisma;
    },
  },
  "@/lib/workspace": { getActiveWorkspace: async () => ({ workspace: { id: "w", ownerId: "u" }, userId: user }) },
  "@/lib/currency": { convertToEur: async (amount) => ({ amountEur: amount, exchangeRate: 1 }) },
  "@/lib/utils": { stripHtmlTags: (x) => x },
  "@/lib/quick-add": {},
  "next/server": { NextResponse: Response },
};
let user = "u";
function load(file) {
  const m = { exports: {} };
  const code = ts.transpileModule(fs.readFileSync("src/" + file + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("exports", "require", code)(m.exports, (id) => mock[id] || require(id));
  return m.exports;
}
mock["@/lib/split-utils"] = mock["./split-utils"] = load("lib/split-utils");
mock["@/lib/project-group"] = mock["./project-group"] = load("lib/project-group");
mock["@/lib/project-expense-totals"] = load("lib/project-expense-totals");
mock["@/lib/remove-project-payment"] = load("lib/remove-project-payment");
mock["@/lib/monthly-group"] = load("lib/monthly-group");
const route = load("app/api/project-group/route");
const req = (body) =>
  new Request("http://localhost", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
async function call(action, props = {}, status = 200) {
  const r = await route.POST(req({ projectId: "p", action, ...props }));
  assert.equal(r.status, status, action + " " + r.status);
  return r.json();
}
(async () => {
  const db = await PGlite.create();
  // Generate only SQL, never read or write the configured database.
  const schema = require("node:child_process").execFileSync(
    process.execPath,
    [
      "node_modules/prisma/build/index.js",
      "migrate",
      "diff",
      "--from-empty",
      "--to-schema",
      "prisma/schema.prisma",
      "--script",
    ],
    { encoding: "utf8" },
  );
  await db.exec(schema);
  const server = new PGLiteSocketServer({ db, port: 55489, host: "127.0.0.1" });
  await server.start();
  prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: "postgresql://postgres@127.0.0.1:55489/postgres", max: 1 }),
  });
  await prisma.user.create({ data: { id: "u", email: "test@example.invalid" } });
  await prisma.workspace.create({ data: { id: "w", ownerId: "u", name: "Test" } });
  await prisma.project.create({ data: { id: "p", workspaceId: "w", name: "Viagem" } });
  const monthly = load("app/api/expenses/route");
  const one = load("app/api/expenses/[id]/route");
  const old = await monthly.POST(
    req({ name: "Casa", description: "private memo", amount: 240, projectIds: ["p"] }),
  );
  assert.equal(old.status, 201);
  await call("start", { names: ["Nuno", "Bruna", "Bernardo", "Catarina", "Bruno"] });
  const initial = await call("view"),
    ids = initial.people.map((p) => p.id),
    [me, bruna, bernardo, catarina, bruno] = ids;
  const base = { date: "2026-12-01", currency: "EUR", ids, payer: me };
  await call("link", {}, 409);
  await call("save", {
    ...base,
    name: "Casa",
    amount: 240,
    billId: initial.bills[0].id,
    version: initial.bills[0].version,
  });
  await call("save", { ...base, name: "Jantar", amount: 80, ids: ids.slice(0, 4), payer: bruna });
  await call("save", { ...base, name: "Gasolina", amount: 50, payer: bernardo });
  assert.equal(await prisma.expense.count(), 1);
  await call("link");
  let { token, bills } = await call("view");
  const fuel = bills.find((b) => b.name === "Gasolina"),
    dinner = bills.find((b) => b.name === "Jantar");
  assert.equal(fuel.shares[3].amount, 10);
  assert.equal(dinner.shares[3].amount, 20);
  assert.equal(bills.find((b) => b.name === "Casa").shares[0].amount, 48);
  const { profile } = mock["@/lib/project-group"];
  const balance = (list) => profile(list, catarina).balances.get("EUR");
  assert.equal(balance(bills), -7800);
  assert.equal(
    dinner.shares.some((s) => s.id === bruno),
    false,
  );
  assert.equal(mock["./split-utils"].effectiveEur(await prisma.expense.findFirst()), 48);
  const share = { billId: fuel.id, member: catarina, version: fuel.version };
  await call("pay", { ...share, token, paid: true }, 404);
  await call("note", { ...share, token, text: "paguei" });
  assert.equal((await call("view", { token })).notes.length, 0);
  assert.equal((await call("view")).notes.length, 1);
  assert.equal(balance((await call("view")).bills), -7800);
  user = "x";
  const protectedBill = { params: Promise.resolve({ id: initial.bills[0].id }) };
  assert.equal((await one.PUT(req({ amount: 1 }), protectedBill)).status, 404);
  assert.equal((await one.DELETE(req({}), protectedBill)).status, 404);
  assert.equal((await monthly.POST(req({ name: "Blocked", amount: 5, projectIds: ["p"] }))).status, 400);
  await call("pay", { ...share, paid: true }, 404);
  user = "u";
  await call("pay", { ...share, paid: true });
  assert.equal((await call("view", { token })).bills.find((b) => b.id === fuel.id).shares[3].paid, true);
  assert.equal(balance((await call("view")).bills), -6800);
  // Bernardo paid. The owner's check needs an explicit category and follows one stable ID.
  const categoryId = (await prisma.category.findFirst()).id;
  const getFuel = async () => (await call("view")).bills.find((b) => b.id === fuel.id);
  const record = async (bill, status = 200) =>
    call("record", { billId: bill.id, version: bill.version, categoryId }, status);
  const before = await getFuel();
  const ownerCheck = { billId: before.id, member: me, version: before.version, paid: true };
  await call("pay", ownerCheck, 409);
  await call("record", { ...ownerCheck, categoryId: "not-in-workspace" }, 409);
  await call("record", { ...ownerCheck, categoryId, token }, 404);
  assert.equal((await getFuel()).shares.find((r) => r.id === me).paid, false);
  const { expense: recorded } = await record(before);
  assert.equal(recorded.id, fuel.id);
  assert.equal(recorded.splitCount, 5);
  assert.equal(mock["./split-utils"].effectiveEur(recorded), 10);
  assert.equal(recorded.categoryId, categoryId);
  assert.equal(recorded.date.slice(0, 10), before.date);
  assert.equal(recorded.projects[0].id, "p");
  await record(before, 409);
  assert.equal(await prisma.expense.count(), 2);
  assert.equal(await prisma.guestBill.count(), 1);
  const fuelParams = { params: Promise.resolve({id:fuel.id}) };
  assert.equal((await one.PUT(req({name:"Fuel",amount:50,projectIds:["p"]}), fuelParams)).status,200);
  assert.equal((await getFuel()).name,"Fuel");
  const renamed = await getFuel();
  await call("save",{...base,name:"Gasolina",amount:50,payer:bernardo,billId:fuel.id,version:renamed.version});
  assert.equal((await prisma.expense.findUnique({where:{id:fuel.id}})).name,"Gasolina");
  const linked = await getFuel();
  assert.equal(mock["./project-group"].monthlyChoice("p",await call("view"),linked),undefined);
  assert.equal((await call("view",{token})).bills.find(b=>b.id===fuel.id).monthly,undefined);
  assert.equal(linked.payer, bernardo);
  assert.equal(linked.monthly, true);
  assert.ok(linked.shares.find((s) => s.id === me).paid);
  assert.ok(linked.shares.find((s) => s.id === catarina).paid);
  await call("pay", { ...ownerCheck, version: linked.version, paid: false, removeMonthly: false });
  assert.equal((await getFuel()).monthly, true);
  assert.equal((await getFuel()).shares.find((s) => s.id === me).paid, false);
  await call("pay", { ...ownerCheck, version: (await getFuel()).version });
  await call("pay", { ...ownerCheck, version: (await getFuel()).version, paid: false, removeMonthly: true });
  assert.equal((await getFuel()).monthly, false);
  assert.equal(await prisma.expense.count(), 1);
  const joined = await getFuel();
  assert.equal(mock["./project-group"].monthlyChoice("p", await call("view"), joined).share, 10);
  await record(joined);
  const remove = (query = "") =>
    monthly.DELETE(new Request("http://localhost/api/expenses?id=" + fuel.id + query, { method: "DELETE" }));
  assert.equal((await remove()).status, 409);
  assert.equal((await remove("&uncheck=false")).status, 200);
  assert.equal((await getFuel()).shares.find((s) => s.id === me).paid, true);
  await record(await getFuel());
  assert.equal((await remove("&uncheck=true")).status, 200);
  assert.equal((await getFuel()).shares.find((s) => s.id === me).paid, false);
  assert.equal((await getFuel()).shares.find((s) => s.id === catarina).paid, true);
  assert.equal((await getFuel()).payer, bernardo);
  console.log("OK owner payment, category, duplicate protection, both directions of removal");
  await call("toggle", { member: bruno });
  assert.equal((await call("view")).bills.find((b) => b.id === fuel.id).shares.length, 5);
  await prisma.project.create({ data: { id: "second", workspaceId: "w", name: "Second" } });
  await call("start", { projectId: "second", names: ["Nuno", "Bruna"] });
  assert.equal(
    (await monthly.POST(req({ name: "Two groups", amount: 5, projectIds: ["p", "second"] }))).status,
    400,
  );
  const made = await monthly.POST(req({ name: "Cafe", amount: 20, projectIds: ["p"] }));
  assert.equal(made.status, 201);
  const { expense } = await made.json();
  assert.equal(expense.splitCount, 4);
  const params = { params: Promise.resolve({ id: expense.id }) };
  assert.equal((await one.PUT(req({ amount: 40 }), params)).status, 200);
  assert.equal((await call("view")).bills.find((b) => b.id === expense.id).shares[0].amount, 10);
  assert.equal((await one.DELETE(req({}), params)).status, 200);
  const house = bills.find((b) => b.name === "Casa");
  const change = { ...base, amount: 240, name: "Casa", billId: house.id, version: house.version };
  await call("save", { ...change, payer: bruna });
  assert.equal(await prisma.expense.count(), 0);
  const publicView = await call("view", { token });
  assert.ok(!JSON.stringify(publicView).includes("private memo"));
  const moved = publicView.bills.find((b) => b.id === house.id);
  assert.equal(moved.payer, bruna);
  await call("save", { ...change, version: moved.version });
  assert.equal((await prisma.expense.findUnique({ where: { id: house.id } })).description, "private memo");
  await call("link");
  await call("view", { token }, 404);
  token = (await call("view")).token;
  await call("revoke");
  await call("view", { token }, 404);
  await prisma.$disconnect();
  await server.stop();
  await db.close();
  console.log(
    "OK schema, review, 3 bills, visitor permissions, payments, membership, monthly CRUD, rotation, revocation",
  );
  process.exit(0);
})().catch((e) => {
  console.error(e.message.slice(-600), e.stack.split("\n").slice(-4));
  process.exit(1);
});
