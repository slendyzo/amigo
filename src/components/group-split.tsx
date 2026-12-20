"use client";

import { useState, useEffect } from "react";
import { useTranslations } from "next-intl";
import { Check } from "lucide-react";
import { parseSplitData } from "@/lib/split-utils";
import type { Member } from "@/lib/project-group";
import type { Project } from "@/types/models";

export function Tick({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={
        "inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors duration-300 ease-[var(--ease)] " +
        (checked
          ? "bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-fg)]"
          : "border-[var(--ink-subtle)]")
      }
    >
      {checked && <Check size={14} strokeWidth={3} />}
    </span>
  );
}

export function GroupSplit({
  people,
  ids,
  change,
}: {
  people: Member[];
  ids: string[];
  change: (ids: string[]) => void;
}) {
  const t = useTranslations("projectGroup");
  return (
    <fieldset className="mt-4">
      <legend className="text-sm font-semibold">{t("split")}</legend>
      <div className="grid gap-x-3 sm:grid-cols-2">
        {people.map((p) => (
          <button
            key={p.id}
            type="button"
            role="checkbox"
            aria-checked={ids.includes(p.id)}
            className="flex items-center gap-2 min-h-11 rounded-xl text-sm text-left hover:text-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            onClick={() => change(ids.includes(p.id) ? ids.filter((id) => id !== p.id) : [...ids, p.id])}
          >
            <Tick checked={ids.includes(p.id)} />
            <span className="break-all">{p.name}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function useMonthlyGroup(
  projects: Project[],
  selected: string[],
  open: boolean,
  old?: string | null,
  oldGroup?: string | null,
) {
  const t = useTranslations("projectGroup");
  const groups = projects.filter((p) => selected.includes(p.id) && p.group);
  const group = groups[0]?.group;
  const [picked, setPicked] = useState<string[]>();
  useEffect(() => setPicked(undefined), [open, groups[0]?.id, old]);
  const rows = parseSplitData(old);
  const previous = rows && group && rows[0].id === group.people[0].id ? rows : null;
  const people = group?.people.filter((p) => p.active || previous?.some((r) => r.id === p.id)) ?? [];
  const ids =
    picked ??
    previous?.filter((p, i) => i || p.amount > 0).map((p) => p.id!) ??
    (oldGroup && oldGroup === groups[0]?.id ? [people[0].id] : people.filter((p) => p.active).map((p) => p.id));
  const error = groups.length > 1 ? t("one") : group && (!group.owner || !ids.length) ? t("error") : "";
  return {
    ids: group ? ids : undefined,
    error,
    field: group && (
      <div className="rounded-2xl bg-[var(--surface-2)] p-4 text-sm text-[var(--ink)]">
        <strong>{groups[0].name}</strong>
        <p className="text-[var(--ink-muted)]">{t("monthly")}</p>
        <GroupSplit people={people} ids={ids} change={setPicked} />
        {error && <p role="alert">{error}</p>}
      </div>
    ),
  };
}
