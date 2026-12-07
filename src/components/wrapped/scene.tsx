"use client";

import { useState, type CSSProperties } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useCategoryTranslation } from "@/hooks/use-category-translation";
import { resolveCategoryEmoji } from "@/lib/category-emoji";
import { dashboardMoney } from "@/lib/currencies";
import type { Story, WrappedCategory, WrappedSummary } from "@/lib/amigo-wrapped";
import styles from "./wrapped.module.css";

function MonthChart({ summary, money, onInspect }: { summary: WrappedSummary; money: (n: number) => string; onInspect: () => void }) {
  const locale = useLocale();
  const t = useTranslations("wrapped");
  const [selected, setSelected] = useState(summary.peaks[0] ?? 0);
  const { months, edition } = summary;
  const monthName = (index: number, short = false) => new Date(Date.UTC(edition.year, index, 1))
    .toLocaleDateString(locale, { month: short ? "short" : "long", timeZone: "UTC" });
  const min = Math.min(0, ...months.map(m => m.total));
  const max = Math.max(0, ...months.map(m => m.total));
  const range = max - min || 1;
  const baseline = -min / range * 100;
  const state = (i: number) => edition.currentMonth !== null && i > edition.currentMonth ? "future" : !months[i].count ? "none" : null;
  const label = (i: number) => {
    const status = state(i);
    return status ? t(status) : money(months[i].total);
  };
  return <div className={styles.chart}>
    <div className={styles.columns} aria-hidden="true">
      {months.map(({ index, total }) => <div key={index} className={styles.column}
        data-current={edition.currentMonth === index} data-selected={selected === index}
        data-peak={summary.peaks.includes(index)} data-status={state(index)} title={monthName(index) + " · " + label(index)}>
        <div className={styles.track}><i style={{
          bottom: (total < 0 ? baseline + total / range * 100 : baseline) + "%",
          height: Math.abs(total) / range * 100 + "%",
          animationDelay: index * 45 + "ms",
          transformOrigin: total < 0 ? "top" : "bottom",
        }} /></div>
        <span>{monthName(index, true).replace(".", "").slice(0, 3)}</span>
      </div>)}
    </div>
    <div className={styles.monthReadout}>
      <select aria-label={t("inspect")} value={selected} onFocus={onInspect}
        onChange={event => { onInspect(); setSelected(Number(event.target.value)); }}>
        {months.map(({ index }) => <option key={index} value={index}>{monthName(index)}{index === edition.currentMonth ? " · " + t("current") : ""}</option>)}
      </select>
      <strong>{label(selected)}</strong>
    </div>
    <div className={styles.legend}>
      {months.some(m => state(m.index) === "none") && <span>— {t("none")}</span>}
      {months.some(m => state(m.index) === "future") && <span>··· {t("future")}</span>}
      {edition.currentMonth !== null && <span>● {t("current")}</span>}
    </div>
  </div>;
}

export function Scene({ summary, story, onInspect }: { summary: WrappedSummary; story: Story; onInspect: () => void }) {
  const t = useTranslations("wrapped");
  const locale = useLocale();
  const { translateCategory } = useCategoryTranslation();
  const { edition, total, count, podium, months, detail, peaks } = summary;
  const year = edition.year;
  const name = (category: WrappedCategory | null) => category ? translateCategory(category.name) : t("other");
  const money = (value: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "EUR",
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2, maximumFractionDigits: 2 }).format(value);
  const day = (date: Date) => locale === "pt-PT"
    ? date.getUTCDate() + " " + date.toLocaleDateString(locale, { month: "short", timeZone: "UTC" }).replace(".", "").toLowerCase()
    : date.toLocaleDateString(locale, { day: "numeric", month: "short", timeZone: "UTC" });
  const period = t("period", { start: day(new Date(Date.UTC(year, 0, 1))), end: day(new Date(edition.end)) });
  const monthName = (index: number) => new Date(Date.UTC(year, index, 1)).toLocaleDateString(locale, { month: "long", timeZone: "UTC" });
  const icon = (category: WrappedCategory | null) => category?.icon || resolveCategoryEmoji(category?.name) || "•";
  const yearPrint = <div className={styles.yearPrint} aria-hidden="true"><div className={styles.orbits} />{String(year).split("").map((digit, i) =>
    <b key={i} style={{ animationDelay: i * 65 + "ms" }}>{digit}</b>)}</div>;

  if (story === "opening" || story === "empty") return <div className={styles.spread}>
    <div className={styles.copy}><p className={styles.kicker}>{period}</p>
      <h2>{story === "empty" ? t("empty") : t("title", { year })}</h2>
      <p>{t(story === "empty" ? "emptyBody" : "opening")}</p></div>
    {yearPrint}
  </div>;

  if (story === "total") {
    const amount = dashboardMoney(total, locale);
    return <div className={styles.totalScene}>
      <h2 className={styles.kicker}>{t("total")}</h2>
      <div className={styles.amount} title={money(total)} style={{ "--characters": Array.from(amount).length } as CSSProperties}>{amount}</div>
      <p>{amount === money(total) ? t("recorded", { count }) : t("recordedExact", { count, amount: money(total) })}</p>
    </div>;
  }

  if (story === "categories") return <div className={styles.spread}>
    <div className={styles.copy}><h2>{t("categories")}</h2><p>{podium[1]?.amount === podium[0].amount
      ? t("tiedCategories") : t("winner", { name: name(podium[0].category) })}</p></div>
    <ul className={styles.podium}>{podium.map(({ category, amount, share }, i) => <li key={category?.id ?? ""}>
      <div className={styles.categoryLine}><span aria-hidden="true" className={styles.emoji}>{icon(category)}</span>
        <strong>{name(category)}</strong><span>{new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(share)}</span></div>
      <div className={styles.bar}><i style={{ width: share * 100 + "%", background: category?.color || "var(--accent)", animationDelay: i * 100 + "ms" }} /></div>
      <span className={styles.categoryValue}>{money(amount)}</span>
    </li>)}</ul>
  </div>;

  if (story === "months") return <div className={styles.spread}>
    <div className={styles.copy}><h2>{t("months")}</h2><p className={styles.monthCaption}>{peaks.length === 1
      ? t("peak", { month: monthName(peaks[0]) }) : t("tiedMonths", { count: peaks.length })}</p></div>
    <MonthChart summary={summary} money={money} onInspect={onInspect} />
  </div>;

  if (story === "detail" && detail) return <div className={styles.spread}>
    <div className={styles.copy}><p className={styles.kicker}>{t("detail")}</p><h2>{name(detail.category)}</h2>
      <p>{t(detail.kind, { value: detail.value })}</p></div>
    <div className={styles.detailPrint} aria-hidden="true"><div className={styles.orbits} />
      <span>{icon(detail.category)}</span><b>×{detail.value}</b></div>
  </div>;

  return <div className={styles.spread}>
    <div className={styles.copy}><p className={styles.kicker}>{period}</p><h2>{t("closing")}</h2></div>
    <div className={styles.ticket}><div className={styles.ticketYear}>{year}</div>
      <dl><div><dt>{t("net")}</dt><dd title={money(total)}>{dashboardMoney(total, locale)}</dd></div>
        <div><dt>{t("entries")}</dt><dd>{count}</dd></div>
        {months.filter(m => m.count).length > 1 && <div><dt>{t("activeMonths")}</dt><dd>{months.filter(m => m.count).length}</dd></div>}</dl>
    </div>
  </div>;
}
