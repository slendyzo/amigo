"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronRight } from "lucide-react";
import { monthlyChoice, type MonthlyChoice, type GroupView } from "@/lib/project-group";
import { Modal, ModalFooter, ModalHeader } from "./ui/modal";

const button =
  "min-h-11 rounded-xl px-4 text-sm font-semibold transition-colors duration-300 ease-[var(--ease)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]";
const secondary = button + " bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--surface-3)]";

export function ProjectBillPicker({
  projectId,
  choose,
}: {
  projectId: string;
  choose: (item: MonthlyChoice) => void;
}) {
  const t = useTranslations("projectGroup");
  const locale = useLocale();
  const menu = useRef<HTMLDivElement>(null);
  const [choices, setChoices] = useState<MonthlyChoice[]>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    setError(false);
    fetch("/api/project-group", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "view", projectId }),
      signal: abort.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data: GroupView = await r.json();
        if (!abort.signal.aborted) setChoices(data.bills.flatMap((b) => monthlyChoice(projectId, data, b) ?? []));
      })
      .catch(() => {
        if (!abort.signal.aborted) setError(true);
      });
    return () => abort.abort();
  }, [projectId, attempt]);
  useEffect(() => {
    if (!choices?.length) return;
    menu.current?.scrollIntoView({
      block: "nearest",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }, [choices]);
  if (error)
    return (
      <button type="button" className={secondary} onClick={() => retry((i) => i + 1)}>
        {t("loadBills")}
      </button>
    );
  if (!choices?.length)
    return (
      <p role="status" className="text-xs text-[var(--ink-muted)]">
        {t(choices ? "noBills" : "loading")}
      </p>
    );
  return (
    <div ref={menu} className="grid scroll-my-4 gap-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-3">
      <strong className="text-sm text-[var(--ink)]">{t("pickBill")}</strong>
      <div className="grid max-h-56 gap-1 overflow-y-auto p-1">
        {choices.map((c) => (
          <button
            type="button"
            key={c.bill.id}
            className={secondary + " flex items-center gap-2 py-2 text-left"}
            onClick={() => choose(c)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">{c.bill.name}</span>
              <span className="block truncate text-xs font-normal text-[var(--ink-muted)]">
                {new Date(c.bill.date + "T12:00").toLocaleDateString(locale)} &middot; {c.payerName}
              </span>
            </span>
            <span className="tabular-nums">
              {new Intl.NumberFormat(locale, { style: "currency", currency: c.bill.currency }).format(c.share)}
            </span>
            <ChevronRight className="size-4 shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
}

export function PaymentSummary({ item }: { item: MonthlyChoice }) {
  const t = useTranslations("projectGroup");
  const e = useTranslations("expenses");
  const locale = useLocale();
  const { bill, project, payerName, share } = item;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: bill.currency });
  return (
    <div className="grid gap-3 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 text-sm text-[var(--ink)] shadow-[var(--shadow-card)]">
      <div className="text-xs text-[var(--ink-muted)]">
        {project} &middot; {new Date(bill.date + "T12:00").toLocaleDateString(locale)}
      </div>
      <div className="flex flex-wrap justify-between gap-2 text-lg font-semibold">
        <span className="break-all">{bill.name}</span>
        <span>{money.format(bill.amount)}</span>
      </div>
      <p className="text-[var(--ink-muted)]">
        {t("paidBy")} {payerName} &middot;{" "}
        {t("peopleCount", { count: bill.shares.filter((s) => s.id !== bill.payer || s.amount > 0).length })}
      </p>
      <div className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-3 font-semibold">
        {e("yourShare")}
        <span className="text-2xl tabular-nums text-[var(--accent)]">{money.format(share)}</span>
      </div>
    </div>
  );
}

type Decision = { source: "monthly" | "group" | "bulk"; resolve: (choice: boolean | undefined) => void };
export function usePaymentDecision() {
  const t = useTranslations("projectGroup");
  const [decision, set] = useState<Decision>();
  const [failed, fail] = useState(false);
  const ask = (source: Decision["source"]) =>
    new Promise<boolean | undefined>((resolve) => set({ source, resolve }));
  function finish(choice?: boolean) {
    decision?.resolve(choice);
    set(undefined);
    fail(false);
  }
  async function remove(id: string | string[] | {confirmText:string}) {
    const bulk = typeof id !== "string";
    const send = (uncheck?: boolean) =>
      bulk
        ? fetch("/api/expenses/bulk", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Array.isArray(id) ? { ids: id, uncheck } : { ...id, uncheck }),
          })
        : fetch(
            "/api/expenses?id=" + encodeURIComponent(id) + (uncheck === undefined ? "" : "&uncheck=" + uncheck),
            { method: "DELETE" },
          );
    try {
      let r = await send();
      if (r.status === 409 && (await r.clone().json()).error === "CHOOSE_PROJECT_PAYMENT") {
        const choice = await ask(bulk ? "bulk" : "monthly");
        if (choice === undefined) return null;
        r = await send(choice);
      }
      if (!r.ok) fail(true);
      return r;
    } catch {
      fail(true);
      return null;
    }
  }
  const group = decision?.source === "group";
  const dialog = (
    <Modal
      isOpen={!!decision || failed}
      onClose={() => finish()}
      variant="dialog"
      size="sm"
      zIndexClassName="z-[150]"
    >
      <ModalHeader
        title={t(
          failed
            ? "removeError"
            : group
              ? "uncheckMonthly"
              : decision?.source === "bulk"
                ? "uncheckMany"
                : "uncheckProject",
        )}
      />
      {!failed && (
        <ModalFooter className="flex-col">
          <button type="button" className={secondary} onClick={() => finish(false)}>
            {t(group ? "keepMonthly" : "keepPaid")}
          </button>
          <button
            type="button"
            className={button + " bg-[var(--surface-2)] text-[var(--negative)] hover:bg-[var(--surface-3)]"}
            onClick={() => finish(true)}
          >
            {t(group ? "removeMonthly" : "uncheck")}
          </button>
        </ModalFooter>
      )}
    </Modal>
  );
  return { ask, remove, dialog };
}
