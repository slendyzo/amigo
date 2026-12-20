/**
 * Shared type definitions for the Amigo application.
 * These types are used across multiple components and should be imported from this file.
 */

export type Category = {
  id: string;
  name: string;
  parentId?: string | null;
  icon?: string | null;
  color?: string | null;
  parent?: { id: string; name: string } | null;
};

export type BankAccount = {
  id: string;
  name: string;
};

export type Project = {
  group?: { owner: boolean; people: import("@/lib/project-group").Member[] } | null;
  id: string;
  name: string;
  isActive?: boolean;
};

export type ExpenseType = "SURVIVAL_FIXED" | "SURVIVAL_VARIABLE" | "LIFESTYLE" | "PROJECT" | "INVESTMENT";

export type ExpenseStatus = "PAID" | "PENDING";

export type Expense = {
  groupId?: string | null;
  guestPayerId?: string | null;
  ownerPaid?: boolean;
  id: string;
  name: string;
  amount: number;
  currency?: string;
  amountExpression?: string | null;
  amountEur?: number;
  exchangeRate?: number;
  type: ExpenseType;
  date: string;
  isRecurring?: boolean;
  recurringTemplateId?: string | null;
  installmentNumber?: number | null;
  recurringTemplate?: { installmentMonths: number | null } | null;
  category: Category | null;
  bankAccount: BankAccount | null;
  projects: Project[];
  fullyReimbursed?: boolean;
  projectTotalMode?: import("@/lib/project-expense-totals").ProjectTotalMode;
  excludeFromBudget?: boolean;
  description?: string;
  rawInput?: string;
  merchant?: string;
  status?: ExpenseStatus;
  dueDate?: string;
  paidAt?: string;
  imageUrls?: string | null;
  splitCount?: number | null;
  splitData?: string | null;
  importLogId?: string;
  realAssetId?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type IncomeType = "SALARY" | "FREELANCE" | "INVESTMENT" | "SALE" | "GIFT" | "REFUND" | "OTHER";

export type Income = {
  id: string;
  name: string;
  description?: string;
  type: IncomeType;
  amount: number;
  currency: string;
  date: string;
  bankAccount: BankAccount | null;
};
