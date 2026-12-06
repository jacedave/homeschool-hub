"use client";

import React, { useState } from "react";
import { LogOut, ShieldCheck, Users, X } from "lucide-react";
import type { SleepSettings } from "@/lib/types";

export default function SettingsModal({ value, onSave, onClose, onManageKids, onAdmin, onSignOut }: { value: SleepSettings; onSave: (s: SleepSettings) => void; onClose: () => void; onManageKids: () => void; onAdmin: () => void; onSignOut?: () => void }) {
  const [s, setS] = useState(value);
  const field = "w-full rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-slate-800";
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(s);
        }}
        className="w-[26rem] max-w-full space-y-4 rounded-3xl border border-sky-100 bg-white shadow-sm p-6"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-800">Sleep &amp; Wake Schedule</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 active:bg-sky-100">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>
        <button type="button" onClick={onAdmin} className="flex w-full items-center gap-3 rounded-xl bg-indigo-500 px-4 py-3 text-left text-sm font-bold text-white active:scale-95">
          <ShieldCheck className="h-5 w-5" />
          <span>
            Admin
            <span className="block text-xs font-medium opacity-80">Stars, reward jars, recent chores, photos, screens and settings</span>
          </span>
        </button>
        <button type="button" onClick={onManageKids} className="flex w-full items-center gap-3 rounded-xl bg-sky-50 px-4 py-3 text-left text-sm font-bold text-slate-700 active:scale-95">
          <Users className="h-5 w-5 text-indigo-500" /> Family members, photos &amp; order
        </button>
        <p className="text-sm text-slate-500">The screen goes completely black overnight and wakes itself in the morning. Tap it to wake it for 5 minutes. This setting is saved on this device.</p>

        <button
          type="button"
          onClick={() => setS({ ...s, enabled: !s.enabled })}
          className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-sm font-bold ${s.enabled ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}
        >
          Sleep schedule
          <span>{s.enabled ? "On" : "Off"}</span>
        </button>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Sleep at
            <input type="time" value={s.sleepAt} onChange={(e) => setS({ ...s, sleepAt: e.target.value })} className={`${field} mt-1.5`} />
          </label>
          <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Wake at
            <input type="time" value={s.wakeAt} onChange={(e) => setS({ ...s, wakeAt: e.target.value })} className={`${field} mt-1.5`} />
          </label>
        </div>

        <button
          type="button"
          onClick={() => setS({ ...s, plainFrame: !s.plainFrame })}
          className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm font-bold ${s.plainFrame ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}
        >
          <span>
            Photo frame: plain background
            <span className="block text-xs font-medium opacity-80">Use if the photo screen shows a stray bar. Photos that don&apos;t fill the screen get a plain dark background instead of a blurred copy.</span>
          </span>
          <span>{s.plainFrame ? "On" : "Off"}</span>
        </button>

        <button type="submit" className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 active:scale-95">Save</button>
        {onSignOut && (
          <button type="button" onClick={onSignOut} className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-50 py-3 text-sm font-bold text-slate-600 active:scale-95">
            <LogOut className="h-4 w-4" /> Sign out on this device
          </button>
        )}
      </form>
    </div>
  );
}
