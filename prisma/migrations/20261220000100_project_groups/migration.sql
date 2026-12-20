ALTER TABLE projects ADD COLUMN IF NOT EXISTS "ownerId" TEXT;
CREATE TABLE IF NOT EXISTS "ProjectGroup" (
  "projectId" TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "ownerId" TEXT NOT NULL, people TEXT NOT NULL, token TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectGroup_token_key" ON "ProjectGroup"(token);
CREATE TABLE IF NOT EXISTS "GuestBill" (
  "monthlyDetails" TEXT,
  id TEXT PRIMARY KEY, "groupId" TEXT NOT NULL REFERENCES "ProjectGroup"("projectId") ON DELETE CASCADE ON UPDATE CASCADE,
  name TEXT NOT NULL, amount DECIMAL(12,2) NOT NULL, currency TEXT NOT NULL, date TIMESTAMP(3) NOT NULL,
  "splitData" TEXT NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "GuestBill_groupId_idx" ON "GuestBill"("groupId");
CREATE TABLE IF NOT EXISTS "ProjectNote" (
  "groupId" TEXT NOT NULL REFERENCES "ProjectGroup"("projectId") ON DELETE CASCADE ON UPDATE CASCADE,
  "billId" TEXT NOT NULL, member TEXT NOT NULL, text TEXT NOT NULL, version TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("groupId","billId",member)
);
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS "groupId" TEXT REFERENCES "ProjectGroup"("projectId") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "expenses_groupId_idx" ON expenses("groupId");
