"use client";

import React, { useState } from "react";
import { Trash2, X } from "lucide-react";
import type { Countdown } from "@/lib/types";

const ICONS = ["🎂", "🎉", "🎁", "❤️", "✈️", "🏖️", "🎓", "⭐", "🏆", "🐶", "🏕️", "🎡"];
const field = "w-full rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-slate-800";

export type NewCountdown = Omit<Countdown, "id">;

/** Add or edit a date to count down to. Holidays are built in; this is for birthdays, trips and the like. */
export default function CountdownModal({ countdown, onSave, onDelete, onClose }: { countdown?: Countdown; onSave: (c: NewCountdown) => void; onDelete?: () => void; onClose: () => void }) {
  const [name, setName] = useState(countdown?.name ?? "");
  const [date, setDate] = useState(countdown?.date ?? "");
  const [yearly, setYearly] = useState(countdown?.yearly ?? true);
  const [icon, setIcon] = useState(countdown?.icon ?? "🎂");
  const [missing, setMissing] = useState(false);
  const [asking, setAsking] = useState(false);

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <form
        className="scroll-y max-h-full w-[28rem] max-w-full space-y-4 rounded-3xl border border-sky-100 bg-white p-6 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !date) return setMissing(true);
          onSave({ name: name.trim(), date, yearly, icon });
        }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-800">{countdown ? "Edit date" : "Add a date"}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 active:bg-sky-100">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>

        <input autoFocus placeholder="Name (e.g., Wesley's birthday)" value={name} onChange={(e) => { setName(e.target.value); setMissing(false); }} className={field} />
        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
          Date
          <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setMissing(false); }} className={`${field} mt-1.5`} />
        </label>
        {missing && <p className="-mt-2 text-sm font-semibold text-rose-600">Enter a name and a date.</p>}

        <button
          type="button"
          onClick={() => setYearly(!yearly)}
          className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm font-bold ${yearly ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}
        >
          <span>
            Repeats every year
            <span className="block text-xs font-medium opacity-80">{yearly ? "For birthdays and anniversaries" : "A one-time date, like a trip"}</span>
          </span>
          <span>{yearly ? "On" : "Off"}</span>
        </button>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Icon</p>
          <div className="grid grid-cols-6 gap-1.5">
            {ICONS.map((i) => (
              <button type="button" key={i} onClick={() => setIcon(i)} className={`rounded-xl py-2 text-3xl active:scale-90 ${icon === i ? "bg-indigo-100 ring-2 ring-indigo-400" : "bg-sky-50"}`}>
                {i}
              </button>
            ))}
          </div>
        </div>

        <button type="submit" className="w-full rounded-xl bg-indigo-500 py-3 text-sm font-bold text-white active:scale-95">{countdown ? "Save changes" : "Add date"}</button>

        {countdown && onDelete && (
          asking ? (
            <div className="rounded-xl bg-rose-50 p-3">
              <p className="text-sm text-rose-700">Delete this date?</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setAsking(false)} className="rounded-xl bg-white py-2.5 text-sm font-bold text-slate-600">Keep it</button>
                <button type="button" onClick={onDelete} className="rounded-xl bg-rose-500 py-2.5 text-sm font-bold text-white">Delete</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setAsking(true)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-50 py-3 text-sm font-bold text-rose-600 active:scale-95">
              <Trash2 className="h-4 w-4" /> Delete date
            </button>
          )
        )}
      </form>
    </div>
  );
}
