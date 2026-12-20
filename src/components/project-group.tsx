"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { AnimatePresence, motion } from "framer-motion";
import { Users, Plus, Link2, ChevronDown } from "lucide-react";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "./ui/modal";
import { GroupSplit, Tick } from "./group-split";
import AddExpenseModal from "./add-expense-modal";
import { usePaymentDecision } from "./project-payment";
import { monthlyChoice, type MonthlyChoice, type GroupView, type Bill, profile } from "@/lib/project-group";
import { getTodayDateString } from "@/lib/utils";
import styles from "./project-group.module.css";

type Draft = Pick<Bill, "name" | "payer" | "date" | "currency"> & {
  bill?: Bill;
  ids: string[];
  amount: string;
};

export default function ProjectGroup({
  projectId,
  refresh,
  changed,
}: {
  projectId?: string;
  refresh?: unknown;
  changed?: () => void;
}) {
  const t = useTranslations("projectGroup");
  const locale = useLocale();
  const [data, setData] = useState<GroupView>();
  const [selected, select] = useState("");
  const [payment, setPayment] = useState<MonthlyChoice>();
  const decision = usePaymentDecision();
  const [draft, edit] = useState<Draft>();
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const [message, notify] = useState("");
  const [manage, toggle] = useState(false);
  const [sharing, share] = useState(false);
  const [name, rename] = useState("");
  const [note, compose] = useState("");
  const [text, write] = useState("");

  const request = useCallback(
    async (action: string, fields = {}) => {
      const identity = projectId ? { projectId } : { token: window.location.hash.slice(1) };
      const response = await fetch("/api/project-group", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...identity, action, ...fields }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      return result;
    },
    [projectId],
  );

  useEffect(() => {
    let current = true;
    const load = () =>
      request("view")
        .then((result) => {
          if (current) setData(result);
        })
        .catch(() => {
          if (current) {
            setData(undefined);
            fail(t("unavailable"));
          }
        });
    load();
    window.addEventListener("focus", load);
    window.addEventListener("hashchange", load);
    return () => {
      current = false;
      window.removeEventListener("focus", load);
      window.removeEventListener("hashchange", load);
    };
  }, [request, refresh, t]);

  async function run(action: string, fields = {}) {
    if (busy) return;
    setBusy(true);
    fail("");
    notify("");
    try {
      await request(action, fields);
      edit(undefined);
      rename("");
      compose("");
      write("");
      if (action === "note") notify(t("sent"));
      if (action === "start") toggle(false);
      if (["save", "delete", "pay", "start", "toggle", "add"].includes(action)) changed?.();
      setData(await request("view"));
    } catch (e) {
      const reason = e instanceof Error ? e.message : "";
      fail(t(reason === "REPAYMENT_PROTECTED" ? "protected" : reason === "CONFLICT" ? "conflict" : "error"));
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return (
      <p className="p-4 text-sm text-[var(--ink-muted)]" role="status">
        {error || t("loading")}
      </p>
    );
  const { people, bills, owner, token, notes } = data;
  const me = people[0]?.id;
  const pay = async (bill: Bill, member: string, paid: boolean) => {
    let removeMonthly: boolean | undefined;
    if (member === me && projectId) {
      if (paid && !bill.monthly) {
        const choice = monthlyChoice(projectId, data, bill);
        if (choice) setPayment(choice);
        else fail(t("recordError"));
        return;
      }
      if (!paid && bill.monthly) {
        removeMonthly = await decision.ask("group");
        if (removeMonthly === undefined) return;
      }
    }
    await run("pay", { billId: bill.id, member, paid, version: bill.version, removeMonthly });
  };
  const who = (id: string) => people.find((p) => p.id === id)?.name;
  const money = (amount: number, currency: string) =>
    new Intl.NumberFormat(locale, { style: "currency", currency }).format(amount);
  const summary = profile(bills, selected);
  const pending = bills.filter((b) => b.review);
  const url = token ? window.location.origin + "/share#" + token : "";
  function open(bill?: Bill) {
    fail("");
    edit({
      bill,
      name: bill?.name ?? "",
      payer: bill?.payer ?? me,
      currency: bill?.currency ?? "EUR",
      date: bill?.date ?? getTodayDateString(),
      amount: bill ? String(bill.amount) : "",
      ids:
        bill && !bill.review
          ? bill.shares.filter((s) => s.id !== bill.payer || s.amount > 0).map((s) => s.id)
          : people.filter((p) => p.active).map((p) => p.id),
    });
  }
  if (!me && !owner) return null;
  return (
    <section className={styles.group} aria-busy={busy}>
      {!projectId && (
        <>
          <span className={styles.brand}>Amigo</span>
          <h1>{data.name}</h1>
        </>
      )}
      <div className={styles.row}>
        <h2>{me ? t("title") : t("participants")}</h2>
        {owner && (
          <button onClick={() => toggle(!manage)} aria-expanded={manage}>
            <Users size={16} />
            {me ? t("participants") : t("start")}
            <ChevronDown size={16} />
          </button>
        )}
      </div>
      {!draft && error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <AnimatePresence>
        {manage && owner && (
          <motion.div
            key="manage"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            className={styles.box}
          >
            {people.map((p) => (
              <div key={p.id} className={styles.row}>
                <span>{p.name}</span>
                {p.id !== me && (
                  <button disabled={busy} onClick={() => run("toggle", { member: p.id })}>
                    {p.active ? t("remove") : t("restore")}
                  </button>
                )}
              </div>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (me) run("add", { name });
                else run("start", { names: name.split(",") });
              }}
            >
              <label>
                {me ? t("person") : t("names")}
                <input value={name} onChange={(e) => rename(e.target.value)} required />
              </label>
              <button disabled={busy} className={styles.primary}>
                {me ? t("add") : t("start")}
              </button>
            </form>
            {me && <p>{t("history")}</p>}
          </motion.div>
        )}
      </AnimatePresence>
      {me && (
        <>
          {owner && (
            <div className={styles.actions}>
              <button className={styles.primary} onClick={() => open()}>
                <Plus size={16} />
                {t("new")}
              </button>
              <button aria-expanded={sharing} onClick={() => share(!sharing)}>
                <Link2 size={16} />
                {t("share")}
              </button>
            </div>
          )}
          {owner && sharing && (
            <div className={styles.box}>
              <p>{t("public")}</p>
              {url && <input readOnly aria-label={t("share")} value={url} onFocus={(e) => e.target.select()} />}
              <div className={styles.actions}>
                {url && (
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(url);
                        notify(t("copied"));
                      } catch {
                        fail(t("error"));
                      }
                    }}
                  >
                    {t("copy")}
                  </button>
                )}
                <button className={styles.primary} disabled={busy || !!pending.length} onClick={() => run("link")}>
                  {token ? t("renew") : t("share")}
                </button>
                {url && (
                  <button disabled={busy} onClick={() => run("revoke")}>
                    {t("revoke")}
                  </button>
                )}
              </div>
            </div>
          )}
          {owner && pending.length > 0 && (
            <div className={styles.box}>
              <strong>{t("before")}</strong>
              {pending.map((b) => (
                <div key={b.id} className={styles.row}>
                  {b.name} &middot; {money(b.amount, b.currency)}
                  <button onClick={() => open(b)}>{t("review")}</button>
                </div>
              ))}
            </div>
          )}
          {notes.length > 0 && (
            <div className={styles.box}>
              <h3>{t("notes")}</h3>
              {notes.map((n) => {
                const bill = bills.find((b) => b.id === n.billId);
                return (
                  <div key={n.billId + n.member}>
                    <strong>
                      {who(n.member)} &middot; {bill?.name}
                    </strong>
                    <p>{n.text}</p>
                    {n.stale && <p>{t("stale")}</p>}
                    <div className={styles.actions}>
                      {bill && !n.stale && (
                        <button disabled={busy} onClick={() => pay(bill, n.member, true)}>
                          {t("confirm")}
                        </button>
                      )}
                      <button
                        disabled={busy}
                        onClick={() => run("dismiss", { billId: n.billId, member: n.member })}
                      >
                        {t("dismiss")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <select
            aria-label={t("profile")}
            value={selected}
            onChange={(e) => {
              select(e.target.value);
              compose("");
              write("");
            }}
          >
            <option value="">{t("profile")}</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          {selected && (
            <div className={styles.box}>
              <div className={styles.row}>
                <h3>
                  {t("balance")} &middot; {who(selected)}
                </h3>
                <strong>
                  {Array.from(summary.balances, ([currency, cents]) => money(cents / 100, currency)).join(" / ") ||
                    money(0, "EUR")}
                </strong>
              </div>
              {summary.entries.map(({ bill: b, paid, mine, owing }) => (
                <div key={b.id} className={styles.entry}>
                  <strong>{b.name}</strong>
                  {paid && (
                    <p>
                      {t("advanced")} &middot; {money(b.amount, b.currency)}
                    </p>
                  )}
                  {!paid && mine?.paid && (
                    <p>
                      {t("settled")} {money(mine.amount, b.currency)} {t("to")} {who(b.payer)}
                    </p>
                  )}
                  {owing.map((s) => (
                    <p key={s.id}>
                      {who(s.id)} {t("owes")} {money(s.amount, b.currency)} {t("to")} {who(b.payer)}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          )}
          {!bills.length && <p>{t("empty")}</p>}
          {bills
            .filter((b) => !b.review)
            .map((b) => (
              <article key={b.id} className={styles.bill}>
                <div className={styles.row}>
                  <div>
                    <h3>{b.name}</h3>
                    <p>
                      {new Date(b.date + "T12:00").toLocaleDateString(locale)} &middot; {t("paidBy")}{" "}
                      {who(b.payer)}
                    </p>
                  </div>
                  <strong>{money(b.amount, b.currency)}</strong>
                </div>
                {b.shares
                  .filter((s) => s.id !== b.payer || s.amount > 0)
                  .map((s) => (
                    <button
                      key={s.id}
                      role="checkbox"
                      aria-checked={s.paid}
                      className={styles.share}
                      disabled={!owner || s.id === b.payer || busy}
                      onClick={() => pay(b, s.id, !s.paid)}
                    >
                      <Tick checked={s.paid} />
                      <span>{who(s.id)}</span>
                      <span>{money(s.amount, b.currency)}</span>
                    </button>
                  ))}
                {owner && <button onClick={() => open(b)}>{t("edit")}</button>}
                {!projectId &&
                  b.shares.some((s) => s.id === selected && !s.paid) &&
                  (note === b.id ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run("note", { billId: b.id, member: selected, text, version: b.version });
                      }}
                    >
                      <label>
                        {t("note")}
                        <input value={text} required maxLength={400} onChange={(e) => write(e.target.value)} />
                      </label>
                      <button disabled={busy} className={styles.primary}>
                        {t("send")}
                      </button>
                    </form>
                  ) : (
                    <button
                      onClick={() => {
                        compose(b.id);
                        write("");
                      }}
                    >
                      {t("note")}
                    </button>
                  ))}
              </article>
            ))}
        </>
      )}
      {decision.dialog}
      {payment && owner && (
        <AddExpenseModal
          isOpen
          projectPayment={payment}
          onClose={() => setPayment(undefined)}
          onExpenseCreated={() => {
            changed?.();
            request("view")
              .then(setData)
              .catch(() => fail(t("unavailable")));
          }}
        />
      )}
      <Modal
        ariaLabel={draft?.bill ? t(draft.bill.review ? "review" : "edit") : t("new")}
        isOpen={!!draft}
        onClose={() => edit(undefined)}
        as="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!draft) return;
          if (draft.bill?.payer === me && draft.payer !== me && !window.confirm(t("move"))) return;
          run("save", {
            ...draft,
            bill: undefined,
            billId: draft.bill?.id,
            version: draft.bill?.version,
            amount: Number(draft.amount.replace(",", ".")),
          });
        }}
      >
        <ModalHeader title={draft?.bill ? t(draft.bill.review ? "review" : "edit") : t("new")} />
        <ModalBody>
          {draft && (
            <div className={styles.editor}>
              <label>
                {t("expense")}
                <input
                  value={draft.name}
                  required
                  maxLength={255}
                  onChange={(e) => edit({ ...draft, name: e.target.value })}
                />
              </label>
              <label>
                {t("amount")} &middot; {draft.currency}
                <input
                  inputMode="decimal"
                  pattern="[0-9]+([.,][0-9]{1,2})?"
                  required
                  value={draft.amount}
                  onChange={(e) => edit({ ...draft, amount: e.target.value })}
                />
              </label>
              <label>
                {t("date")}
                <input
                  type="date"
                  required
                  value={draft.date}
                  onChange={(e) => edit({ ...draft, date: e.target.value })}
                />
              </label>
              <label>
                {t("paidBy")}
                <select value={draft.payer} onChange={(e) => edit({ ...draft, payer: e.target.value })}>
                  {people
                    .filter((p) => p.active || draft.bill?.payer === p.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <GroupSplit
                people={people.filter((p) => p.active || draft.bill?.shares.some((s) => s.id === p.id))}
                ids={draft.ids}
                change={(ids) => edit({ ...draft, ids })}
              />
              {error && <p role="alert">{error}</p>}
            </div>
          )}
        </ModalBody>
        <ModalFooter className="[&>button]:flex-1">
          {draft?.bill && !draft.bill.review && (
            <button
              type="button"
              className={styles.danger}
              disabled={busy}
              onClick={() => {
                if (window.confirm(t("delete") + "?"))
                  run("delete", { billId: draft.bill!.id, version: draft.bill!.version });
              }}
            >
              {t("delete")}
            </button>
          )}
          <button className={styles.primary} disabled={busy || !draft?.ids.length}>
            {t(draft?.bill?.review ? "confirm" : "save")}
          </button>
        </ModalFooter>
      </Modal>
    </section>
  );
}
