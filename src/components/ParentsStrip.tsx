"use client";

import React from "react";
import { CheckCircle2, Circle, Lock, Pencil, Plus, Repeat } from "lucide-react";
import Avatar from "./Avatar";
import { label } from "@/lib/dates";
import { kidColor } from "@/lib/colors";
import { isVisibleToday } from "@/lib/rules";
import type { Kid, TaskItem } from "@/lib/types";

interface Props {
  parents: Kid[];
  tasks: TaskItem[];
  today: string;
  parentMode: boolean;
  onToggle: (task: TaskItem) => void;
  onAdd: (parentId: string) => void;
  onEdit: (task: TaskItem) => void;
}

/** The parents' own reminders and chores. They never earn stars. */
export default function ParentsStrip({ parents, tasks, today, parentMode, onToggle, onAdd, onEdit }: Props) {
  const lists = parents.map((p) => ({
    parent: p,
    items: tasks
      .filter((t) => t.assigneeId === p.id && isVisibleToday(t, today))
      .sort((a, b) => Number(a.completed) - Number(b.completed) || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")),
  }));
  // Nothing to show and no way to add: keep the board uncluttered.
  if (!parentMode && lists.every((l) => l.items.length === 0)) return null;

  return (
    <div className="mb-3 grid shrink-0 gap-3" style={{ gridTemplateColumns: `repeat(${Math.min(Math.max(parents.length, 1), 3)}, minmax(0, 1fr))` }}>
      {lists.map(({ parent, items }) => {
        const st = kidColor(parent.color);
        return (
          <section key={parent.id} className={`flex max-h-44 flex-col rounded-3xl border ${st.border} bg-white px-4 py-3 shadow-sm`}>
            <header className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Avatar kid={parent} size={34} />
                <h3 className="text-base font-bold text-slate-800">{parent.name}</h3>
                <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500">Reminders</span>
              </div>
              {parentMode && (
                <button onClick={() => onAdd(parent.id)} aria-label={`Add a reminder for ${parent.name}`} className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500 text-white shadow active:scale-90">
                  <Plus className="h-4 w-4" />
                </button>
              )}
            </header>
            <div className="scroll-y min-h-0 flex-1 space-y-1.5">
              {items.length === 0 && <p className="text-sm text-slate-400">Nothing today.</p>}
              {items.map((t) => {
                const overdue = !!t.dueDate && t.dueDate < today && !t.completed;
                return (
                  <div key={t.id} className={`flex items-center rounded-xl ${overdue ? "bg-rose-50" : st.bg}`}>
                    <button onClick={() => onToggle(t)} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left active:scale-[0.98]">
                      {t.completed ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-500" /> : <Circle className="h-6 w-6 shrink-0 text-slate-400" />}
                      <span className={`min-w-0 flex-1 truncate text-sm font-semibold ${t.completed ? "text-slate-400 line-through" : "text-slate-800"}`}>
                        {t.icon && <span className="mr-1">{t.icon}</span>}
                        {t.title}
                      </span>
                      {t.isPrivate && <Lock className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="Private" />}
                      {t.repeat !== "none" && <Repeat className="h-3.5 w-3.5 shrink-0 text-sky-500" aria-label="Repeats" />}
                      {overdue && t.dueDate && <span className="shrink-0 rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-600">Due {label(t.dueDate, { month: "short", day: "numeric" })}</span>}
                    </button>
                    {parentMode && (
                      <button onClick={() => onEdit(t)} aria-label={`Edit ${t.title}`} className="mr-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 active:bg-white active:text-indigo-600">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
