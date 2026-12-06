"use client";

import React, { useState } from "react";
import { CheckCircle2, HandHelping, Pencil, Plus, Repeat, Star, X } from "lucide-react";
import Avatar from "./Avatar";
import { kidColor } from "@/lib/colors";
import { isVisibleToday } from "@/lib/rules";
import type { Kid, TaskItem } from "@/lib/types";

interface Props {
  tasks: TaskItem[];
  /** Everyone who can pick a chore: the kids, and the parents too. */
  people: Kid[];
  today: string;
  parentMode: boolean;
  onClaim: (task: TaskItem, personId: string) => void;
  onUndo: (task: TaskItem) => void;
  onAdd: () => void;
  onEdit: (task: TaskItem) => void;
}

/** Chores that nobody owns: whoever picks one gets it, and it counts as done right away. */
export default function GrabTab({ tasks, people, today, parentMode, onClaim, onUndo, onAdd, onEdit }: Props) {
  const [picking, setPicking] = useState<TaskItem | null>(null);
  const chores = tasks.filter((t) => t.grab && isVisibleToday(t, today));
  const open = chores.filter((t) => !t.completed);
  const done = chores.filter((t) => t.completed);

  const card = (t: TaskItem) => {
    const doneBy = t.completedById ? people.find((p) => p.id === t.completedById) : undefined;
    return (
      <div key={t.id} className={`relative flex items-center gap-4 rounded-3xl border p-4 shadow-sm ${t.completed ? "border-transparent bg-sky-50 opacity-70" : "border-indigo-100 bg-white"}`}>
        <button
          disabled={t.completed}
          onClick={() => setPicking(t)}
          className="flex min-w-0 flex-1 items-center gap-4 text-left active:scale-[0.98] disabled:active:scale-100"
        >
          {t.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={t.imageUrl} alt="" referrerPolicy="no-referrer" className="h-24 w-24 shrink-0 rounded-2xl bg-white object-cover shadow-sm" />
          ) : (
            <span className="flex h-24 w-24 shrink-0 items-center justify-center rounded-2xl bg-amber-50 text-6xl leading-none shadow-sm">{t.icon || "🧹"}</span>
          )}
          <span className="min-w-0 flex-1">
            <span className={`block text-xl font-bold leading-snug ${t.completed ? "text-slate-500 line-through" : "text-slate-800"}`}>{t.title}</span>
            <span className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-3 py-1 text-base font-extrabold text-amber-700">
                <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> +{t.points}
              </span>
              {t.repeat !== "none" && <Repeat className="h-4 w-4 text-sky-500" aria-label="Comes back" />}
              {t.completed && doneBy && (
                <span className="inline-flex items-center gap-1.5 text-sm font-bold text-emerald-700">
                  <CheckCircle2 className="h-5 w-5" /> Done by {doneBy.name}
                </span>
              )}
              {!t.completed && <span className="text-sm font-semibold text-indigo-600">Tap to pick it!</span>}
            </span>
          </span>
        </button>
        {parentMode && (
          <div className="flex shrink-0 flex-col gap-1.5">
            <button onClick={() => onEdit(t)} aria-label={`Edit ${t.title}`} className="flex h-10 w-10 items-center justify-center rounded-full bg-sky-50 text-indigo-600 active:scale-90">
              <Pencil className="h-4 w-4" />
            </button>
            {t.completed && (
              <button onClick={() => onUndo(t)} className="rounded-full bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-600 active:scale-90">
                Undo
              </button>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="scroll-y h-full rounded-3xl border border-sky-100 bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-2xl font-extrabold text-slate-800"><HandHelping className="h-7 w-7 text-indigo-500" /> Up for grabs</h2>
          <p className="text-sm text-slate-500">Extra chores for anyone. Pick one, do it, and earn the stars!</p>
        </div>
        {parentMode && (
          <button onClick={onAdd} className="flex items-center gap-1.5 rounded-2xl bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 shadow active:scale-95">
            <Plus className="h-4 w-4" /> New chore
          </button>
        )}
      </div>

      {chores.length === 0 && <p className="py-10 text-center text-slate-500">No extra chores right now. {parentMode ? "Add one with the button above." : "Check back later!"}</p>}
      <div className="grid grid-cols-2 gap-4">{[...open, ...done].map(card)}</div>

      {picking && (
        <div className="fixed inset-0 z-[57] flex items-center justify-center bg-slate-900/50 p-4" onClick={() => setPicking(null)}>
          <div className="w-[30rem] max-w-full space-y-4 rounded-3xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">Who&apos;s doing it?</p>
                <h3 className="text-xl font-bold text-slate-800">{picking.title}</h3>
              </div>
              <button onClick={() => setPicking(null)} aria-label="Close" className="rounded-full p-1.5 active:bg-sky-100">
                <X className="h-5 w-5 text-slate-500" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {people.map((p) => {
                const st = kidColor(p.color);
                return (
                  <button
                    key={p.id}
                    onClick={() => {
                      onClaim(picking, p.id);
                      setPicking(null);
                    }}
                    className={`flex min-h-[4.5rem] items-center gap-3 rounded-2xl border-2 ${st.border} ${st.bg} px-3 py-2 text-left active:scale-95`}
                  >
                    <Avatar kid={p} size={48} />
                    <span className="truncate text-lg font-extrabold text-slate-800">{p.name}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-center text-xs text-slate-500">It counts as done as soon as you pick.</p>
          </div>
        </div>
      )}
    </div>
  );
}
