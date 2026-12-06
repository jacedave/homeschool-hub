"use client";

import React, { useState } from "react";
import { Trash2, X } from "lucide-react";
import Avatar from "./Avatar";
import ImagePicker from "./ImagePicker";
import { kidColor } from "@/lib/colors";
import { DAY_ABBRS, Kid, RepeatMode, RewardItem, TaskCategory, TaskItem } from "@/lib/types";

const input = "w-full rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-slate-800";

function Shell({ title, onClose, children, width = "w-[28rem]" }: { title: string; onClose: () => void; children: React.ReactNode; width?: string }) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <div className={`scroll-y max-h-full ${width} max-w-full space-y-4 rounded-3xl border border-sky-100 bg-white shadow-sm p-6`}>
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-800">{title}</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 active:bg-sky-100">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Two-step delete button so a stray tap can't remove something. */
function DeleteButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <button type="button" onClick={() => setAsking(true)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-50 py-3 text-sm font-bold text-rose-600 active:scale-95">
        <Trash2 className="h-4 w-4" /> {label}
      </button>
    );
  return (
    <div className="rounded-xl bg-rose-50 p-3">
      <p className="text-sm text-rose-700">Are you sure? This can&apos;t be undone.</p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setAsking(false)} className="rounded-xl bg-white py-2.5 text-sm font-bold text-slate-600">Keep it</button>
        <button type="button" onClick={onConfirm} className="rounded-xl bg-rose-500 py-2.5 text-sm font-bold text-white">Delete</button>
      </div>
    </div>
  );
}

/**
 * Whole-number field. It is a text box that only accepts digits, so backspace can empty it
 * (a real number input turns an empty box into 0). Leave it empty and the form asks for a value.
 */
function NumberField({ label, value, onChange, placeholder, invalid, tone }: { label: string; value: string; onChange: (v: string) => void; placeholder: string; invalid: boolean; tone: string }) {
  return (
    <label className={`flex items-center justify-between rounded-xl border px-3.5 py-2 ${invalid ? "border-rose-400 bg-rose-50" : "border-sky-100 bg-sky-50"}`}>
      <span className="text-sm text-slate-600">{label}</span>
      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 4))}
        placeholder={placeholder}
        className={`w-24 bg-transparent text-right text-lg font-bold placeholder:font-normal placeholder:text-slate-300 ${tone}`}
      />
    </label>
  );
}

/** The "person" for a chore that anyone can pick. */
export const GRAB = "__grab__";

export interface NewTask {
  title: string;
  category: TaskCategory;
  points: number;
  repeat: RepeatMode;
  repeatDays: string[];
  imageUrl?: string;
  icon?: string;
  /** Shows on this day and stays until done. */
  dueDate?: string;
  /** Parents' own items only: hidden on shared screens. */
  isPrivate?: boolean;
}

/**
 * Add a task, or edit one when `task` is given. A task can be for kids (earning stars), for a parent (a reminder
 * or chore with no stars), or "up for grabs" for anyone. When adding, several people can be picked at once.
 */
export function TaskModal({
  kids,
  parents,
  task,
  defaultTarget,
  onSave,
  onDelete,
  onClose,
}: {
  kids: Kid[];
  parents: Kid[];
  task?: TaskItem;
  defaultTarget?: string;
  onSave: (t: NewTask, imageChanged: boolean, targets: string[]) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task?.title ?? "");
  const [targets, setTargets] = useState<string[]>(task ? [task.grab ? GRAB : task.assigneeId] : defaultTarget ? [defaultTarget] : kids[0] ? [kids[0].id] : parents[0] ? [parents[0].id] : [GRAB]);
  const [noTarget, setNoTarget] = useState(false);
  const [category, setCategory] = useState<TaskCategory>(task?.category ?? "school");
  const [points, setPoints] = useState(task && task.points > 0 ? String(task.points) : "");
  const [pointsMissing, setPointsMissing] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>(task?.repeat ?? "none");
  const [days, setDays] = useState<string[]>(task?.repeatDays ?? []);
  const [dueDate, setDueDate] = useState(task?.dueDate ?? "");
  const [isPrivate, setIsPrivate] = useState(task?.isPrivate ?? false);
  const [imageUrl, setImageUrl] = useState(task?.imageUrl ?? "");
  const [icon, setIcon] = useState(task?.icon ?? "");
  const [imageChanged, setImageChanged] = useState(false);

  const earnsStars = targets.some((t) => t === GRAB || kids.some((k) => k.id === t));
  const onlyParents = targets.length > 0 && targets.every((t) => parents.some((p) => p.id === t));

  const repeatOptions: [RepeatMode, string][] = [
    ["none", "Once"],
    ["daily", "Every day"],
    ["weekdays", "Weekdays"],
    ["custom", "Pick days"],
  ];

  const pick = (id: string) => {
    setNoTarget(false);
    setPointsMissing(false);
    // When editing there is just one person; when adding, any number can be picked.
    setTargets((cur) => (task ? [id] : cur.includes(id) ? cur.filter((x) => x !== id) : id === GRAB ? [GRAB] : [...cur.filter((x) => x !== GRAB), id]));
  };

  const chip = (id: string, person: Kid | null) => {
    const on = targets.includes(id);
    const st = kidColor(person?.color ?? "purple");
    return (
      <button
        type="button"
        key={id}
        onClick={() => pick(id)}
        className={`flex items-center gap-2 rounded-full border-2 py-1.5 pl-1.5 pr-4 text-sm font-bold active:scale-95 ${on ? `${st.solid} border-transparent text-white` : `${st.border} ${st.bg} ${st.text}`}`}
      >
        {person ? <Avatar kid={person} size={30} /> : <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-white/80 text-base">🙋</span>}
        {person ? person.name : "Anyone (up for grabs)"}
      </button>
    );
  };

  return (
    <Shell title={task ? "Edit Task" : onlyParents ? "Add a Reminder or Chore" : "Add Schoolwork or Chore"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          if (targets.length === 0) return setNoTarget(true);
          const stars = parseInt(points, 10);
          if (earnsStars && (!stars || stars < 1)) return setPointsMissing(true);
          onSave(
            {
              title: title.trim(),
              category,
              points: earnsStars ? stars : 0,
              repeat,
              repeatDays: repeat === "custom" ? days : [],
              imageUrl: imageUrl || undefined,
              icon: !imageUrl && icon ? icon : undefined,
              dueDate: repeat === "none" && dueDate ? dueDate : undefined,
              isPrivate: onlyParents && isPrivate,
            },
            imageChanged,
            targets
          );
        }}
      >
        <input required autoFocus placeholder={onlyParents ? "e.g., Call the dentist" : "Task title (e.g., Practice Piano)"} value={title} onChange={(e) => setTitle(e.target.value)} className={input} />

        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">Who is it for?</p>
          {kids.length > 0 && <div className="flex flex-wrap gap-2">{kids.map((k) => chip(k.id, k))}</div>}
          {kids.length > 1 && !task && (
            <button type="button" onClick={() => { setNoTarget(false); setTargets(kids.map((k) => k.id)); }} className="rounded-full bg-sky-50 px-4 py-2 text-sm font-bold text-indigo-600 active:scale-95">
              All the kids
            </button>
          )}
          {parents.length > 0 && (
            <>
              <p className="pt-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Parents (no stars)</p>
              <div className="flex flex-wrap gap-2">{parents.map((p) => chip(p.id, p))}</div>
            </>
          )}
          <div className="pt-1">{chip(GRAB, null)}</div>
          {noTarget && <p className="text-sm font-semibold text-rose-600">Choose who it is for.</p>}
          {targets.length > 1 && <p className="text-xs text-slate-500">A copy will be added for each person.</p>}
          {targets.includes(GRAB) && <p className="text-xs text-slate-500">Anyone can pick this one. Whoever does gets the stars.</p>}
        </div>

        <select value={category} onChange={(e) => setCategory(e.target.value as TaskCategory)} className={input}>
          <option value="school">Schoolwork</option>
          <option value="chore">Chore</option>
        </select>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Repeat</p>
          <div className="grid grid-cols-4 gap-1.5">
            {repeatOptions.map(([value, text]) => (
              <button type="button" key={value} onClick={() => setRepeat(value)} className={`rounded-xl py-2.5 text-xs font-bold ${repeat === value ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}>
                {text}
              </button>
            ))}
          </div>
          {repeat === "custom" && (
            <div className="mt-2 grid grid-cols-7 gap-1">
              {DAY_ABBRS.map((d) => {
                const on = days.includes(d);
                return (
                  <button type="button" key={d} onClick={() => setDays((cur) => (on ? cur.filter((x) => x !== d) : [...cur, d]))} className={`rounded-lg py-2 text-xs font-bold ${on ? "bg-sky-500 text-white" : "bg-sky-50 text-slate-500"}`}>
                    {d}
                  </button>
                );
              })}
            </div>
          )}
          {repeat !== "none" && <p className="mt-1.5 text-xs text-slate-500">Resets automatically each day after it&apos;s completed.</p>}
        </div>

        {repeat === "none" && (
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
            Show it starting on (optional)
            <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className={`${input} mt-1.5`} />
            <span className="mt-1 block text-[11px] font-medium normal-case tracking-normal text-slate-400">It appears that day and stays until it&apos;s done. Leave empty to show it now.</span>
          </label>
        )}

        {earnsStars && <NumberField label="Star points" value={points} onChange={(v) => { setPoints(v); setPointsMissing(false); }} placeholder="How many?" invalid={pointsMissing} tone="text-amber-600" />}
        {pointsMissing && <p className="-mt-2 text-sm font-semibold text-rose-600">Enter how many stars this is worth.</p>}

        {onlyParents && (
          <button type="button" onClick={() => setIsPrivate(!isPrivate)} className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-left text-sm font-bold ${isPrivate ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}>
            <span>
              Keep it private
              <span className="block text-xs font-medium opacity-80">Hidden on the shared screen. Shows when a parent unlocks.</span>
            </span>
            <span>{isPrivate ? "On" : "Off"}</span>
          </button>
        )}

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Picture or emoji (optional)</p>
          <ImagePicker imageUrl={imageUrl} emoji={icon} onPickImage={(u) => { setImageUrl(u); setIcon(""); setImageChanged(true); }} onPickEmoji={(e) => { setIcon(e); setImageUrl(""); setImageChanged(true); }} onClear={() => { setImageUrl(""); setIcon(""); setImageChanged(true); }} />
        </div>

        <button type="submit" className="w-full rounded-xl bg-indigo-500 py-3 text-sm font-bold text-white active:scale-95">{task ? "Save changes" : "Save Task"}</button>
        {task && onDelete && <DeleteButton label="Delete task" onConfirm={onDelete} />}
      </form>
    </Shell>
  );
}

export type NewReward = Omit<RewardItem, "id">;

/** Add a reward, or edit one when `reward` is given. */
export function RewardModal({ reward, onSave, onDelete, onClose }: { reward?: RewardItem; onSave: (r: NewReward, imageChanged: boolean) => void; onDelete?: () => void; onClose: () => void }) {
  const [title, setTitle] = useState(reward?.title ?? "");
  const [cost, setCost] = useState(reward ? String(reward.cost) : "");
  const [costMissing, setCostMissing] = useState(false);
  const [icon, setIcon] = useState(reward?.icon ?? "🎁");
  const [imageUrl, setImageUrl] = useState(reward?.imageUrl ?? "");
  const [combinable, setCombinable] = useState(reward?.combinable ?? true);
  const [imageChanged, setImageChanged] = useState(false);

  return (
    <Shell title={reward ? "Edit Reward" : "New Reward"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          const stars = parseInt(cost, 10);
          if (!stars || stars < 1) return setCostMissing(true);
          onSave({ title: title.trim(), cost: stars, icon: icon || "🎁", imageUrl: imageUrl || undefined, combinable }, imageChanged);
        }}
      >
        <input required autoFocus placeholder="Reward (e.g., Trip to the Trampoline Park)" value={title} onChange={(e) => setTitle(e.target.value)} className={input} />
        <NumberField label="Cost (stars)" value={cost} onChange={(v) => { setCost(v); setCostMissing(false); }} placeholder="How many?" invalid={costMissing} tone="text-amber-600" />
        {costMissing && <p className="-mt-2 text-sm font-semibold text-rose-600">Enter how many stars this costs.</p>}
        <ImagePicker
          imageUrl={imageUrl}
          emoji={icon}
          onPickImage={(u) => {
            setImageUrl(u);
            setImageChanged(true);
          }}
          onPickEmoji={(e) => {
            setIcon(e);
            setImageUrl("");
            setImageChanged(true);
          }}
          onClear={() => {
            setImageUrl("");
            setIcon("🎁");
            setImageChanged(true);
          }}
        />

        <div className="grid grid-cols-2 gap-2">
          {[
            { v: true, label: "Shared", hint: "Kids pool stars into one jar" },
            { v: false, label: "Solo", hint: "Each kid earns their own" },
          ].map((o) => (
            <button
              type="button"
              key={o.label}
              onClick={() => setCombinable(o.v)}
              className={`rounded-xl p-3 text-left ${combinable === o.v ? "bg-sky-500 text-white" : "bg-sky-50 text-slate-600"}`}
            >
              <span className="block text-sm font-bold">{o.label}</span>
              <span className="block text-xs opacity-80">{o.hint}</span>
            </button>
          ))}
        </div>

        <button type="submit" className="w-full rounded-xl bg-amber-400 py-3 text-sm font-bold text-slate-900 active:scale-95">{reward ? "Save changes" : "Save Reward"}</button>
        {reward && onDelete && <DeleteButton label="Delete reward" onConfirm={onDelete} />}
      </form>
    </Shell>
  );
}

/**
 * Asks for the family PIN before a parent-only action. `onSubmit` checks it with the server and returns
 * null when it's right, or a message to show when it isn't.
 */
export function ParentPinModal({ expectedLength, onSubmit, onClose }: { expectedLength: number; onSubmit: (pin: string) => Promise<string | null>; onClose: () => void }) {
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const attempt = async (value: string) => {
    if (busy || !value) return;
    setBusy(true);
    const problem = await onSubmit(value);
    setBusy(false);
    if (problem) {
      setMessage(problem);
      setPin("");
    }
  };

  return (
    <div className="fixed inset-0 z-[58] flex items-center justify-center bg-slate-900/50 p-4">
      <form
        className="w-80 max-w-full space-y-4 rounded-3xl bg-white p-6 shadow-xl"
        onSubmit={(e) => {
          e.preventDefault();
          attempt(pin);
        }}
      >
        <div className="flex items-start justify-between">
          <div>
            <h3 className="text-lg font-bold text-slate-800">Parents only</h3>
            <p className="text-sm text-slate-500">Enter the family PIN to continue.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 active:bg-sky-100">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          autoComplete="off"
          value={pin}
          disabled={busy}
          onChange={(e) => {
            setMessage("");
            setPin(e.target.value);
            // When the PIN's length is known, unlock as soon as the last digit is typed.
            if (expectedLength && e.target.value.length >= expectedLength) attempt(e.target.value);
          }}
          placeholder="PIN"
          className={`${input} text-center text-2xl tracking-[0.5em] ${message ? "border-rose-400 bg-rose-50" : ""}`}
        />
        {message && <p className="text-center text-sm font-semibold text-rose-600">{message}</p>}
        <button type="submit" disabled={busy} className="w-full rounded-xl bg-indigo-500 py-3 text-sm font-bold text-white active:scale-95 disabled:opacity-50">
          {busy ? "Checking…" : "Unlock"}
        </button>
      </form>
    </div>
  );
}
