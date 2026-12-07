"use client";

import { lazy, Suspense, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useTranslations } from "next-intl";
import type { WrappedSummary } from "@/lib/amigo-wrapped";
import styles from "./wrapped.module.css";

const Player = lazy(() => import("./player"));

export default function WrappedEntry({ summary, onAdd }: { summary: WrappedSummary; onAdd: () => void }) {
  const t = useTranslations("wrapped");
  const trigger = useRef<HTMLButtonElement>(null);
  const [snapshot, setSnapshot] = useState<WrappedSummary | null>(null);
  const year = summary.edition.year;
  return <>
    <section className={styles.entry}>
      <div className={styles.entryCopy}>
        <span className={styles.imprint}>Amigo Wrapped</span>
        <h2>{t("title", { year })}</h2>
        <button ref={trigger} aria-haspopup="dialog" className={styles.pill} onClick={() => setSnapshot(summary)}>
          {t("open")} <ArrowUpRight size={17} aria-hidden />
        </button>
      </div>
      <div className={styles.entryPrint} aria-hidden="true">
        <span>{String(year).slice(0, 2)}</span><span>{String(year).slice(2)}</span>
      </div>
    </section>
    {snapshot && <Suspense fallback={null}><Player summary={snapshot} onClose={(add) => {
      setSnapshot(null);
      if (add) onAdd();
      else trigger.current?.focus({ preventScroll: true });
    }} /></Suspense>}
  </>;
}
