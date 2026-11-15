"use client";

import React, { useState } from "react";
import { CheckCircle2, Circle, Cloud, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Pencil, Plus, Sun } from "lucide-react";
import { daysBetween, label } from "@/lib/dates";
import type { CountdownItem } from "@/lib/holidays";
import { CONDITION_LABEL, dominantCondition, type Condition } from "@/lib/weather";
import type { CalendarEvent, Countdown, ShoppingItem, WeatherData } from "@/lib/types";

const panel = "rounded-3xl border border-sky-100 bg-white shadow-sm p-5";

const CONDITION_ICON: Record<Condition, { icon: React.ComponentType<{ className?: string }>; color: string }> = {
  sunny: { icon: Sun, color: "text-amber-500" },
  partly: { icon: CloudSun, color: "text-amber-500" },
  cloudy: { icon: Cloud, color: "text-slate-500" },
  fog: { icon: CloudFog, color: "text-slate-400" },
  rain: { icon: CloudRain, color: "text-sky-500" },
  snow: { icon: CloudSnow, color: "text-sky-400" },
  storm: { icon: CloudLightning, color: "text-indigo-500" },
};

interface CalendarProps {
  events: CalendarEvent[];
  weather: WeatherData | null;
  countdowns: CountdownItem[];
  parentMode: boolean;
  onAddCountdown: () => void;
  onEditCountdown: (c: Countdown) => void;
}

export function CalendarTab({ events, weather, countdowns, parentMode, onAddCountdown, onEditCountdown }: CalendarProps) {
  return (
    <div className="grid h-full grid-cols-3 gap-4">
      <div className={`${panel} scroll-y col-span-2`}>
        <h2 className="mb-3 text-xl font-bold text-slate-800">Upcoming</h2>
        <div className="space-y-2.5">
          {events.length === 0 ? (
            <p className="text-sm text-slate-500">No upcoming events found.</p>
          ) : (
            events.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between rounded-2xl bg-sky-50 p-3.5">
                <div className="min-w-0">
                  <p className="truncate text-base font-bold text-slate-800">{ev.title}</p>
                  {ev.location && <p className="mt-0.5 truncate text-xs text-slate-500">{ev.location}</p>}
                </div>
                <span className="ml-3 shrink-0 rounded-lg bg-indigo-500/20 px-2.5 py-1 text-xs font-semibold text-indigo-600">
                  {new Date(ev.start).toLocaleDateString(
                    "en-US",
                    ev.allDay
                      ? { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" }
                      : { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }
                  )}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="flex min-h-0 flex-col gap-4">
        <div className={`${panel} shrink-0`}>
          <h2 className="mb-3 text-xl font-bold text-slate-800">Forecast</h2>
          <div className="space-y-2.5">
            {weather?.daily?.time?.slice(0, 3).map((dayStr, idx) => {
              const cond = dominantCondition(weather, dayStr, idx);
              const Icon = cond ? CONDITION_ICON[cond].icon : null;
              return (
                <div key={dayStr} className="flex items-center gap-3 rounded-2xl bg-sky-50 px-3.5 py-3">
                  {Icon && cond ? <Icon className={`h-9 w-9 shrink-0 ${CONDITION_ICON[cond].color}`} aria-label={CONDITION_LABEL[cond]} /> : <span className="h-9 w-9 shrink-0" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-700">{idx === 0 ? "Today" : new Date(dayStr + "T12:00:00").toLocaleDateString("en-US", { weekday: "long" })}</p>
                    {cond && <p className="text-xs text-slate-500">{CONDITION_LABEL[cond]}</p>}
                  </div>
                  <span className="text-sm font-bold text-sky-600">
                    {Math.round(weather.daily?.temperature_2m_max[idx] ?? 70)}°{" "}
                    <span className="text-slate-500">/ {Math.round(weather.daily?.temperature_2m_min[idx] ?? 50)}°</span>
                  </span>
                </div>
              );
            })}
            {!weather?.daily && <p className="text-sm text-slate-500">Forecast isn&apos;t available right now.</p>}
          </div>
        </div>

        <div className={`${panel} flex min-h-0 flex-1 flex-col`}>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-xl font-bold text-slate-800">Countdowns</h2>
            <button onClick={onAddCountdown} aria-label="Add a date" className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-500 text-white shadow active:scale-90">
              <Plus className="h-5 w-5" />
            </button>
          </div>
          <div className="scroll-y min-h-0 flex-1 space-y-2.5">
            {countdowns.length === 0 && <p className="text-sm text-slate-500">Tap + to add a birthday or special date.</p>}
            {countdowns.map((c) => {
              const soon = c.days <= 7;
              return (
                <div key={c.key} className={`flex items-center gap-3 rounded-2xl px-3 py-2.5 ${soon ? "bg-amber-50 ring-1 ring-amber-200" : "bg-sky-50"}`}>
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-3xl leading-none shadow-sm">{c.icon}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-slate-800">{c.name}</p>
                    <p className="text-xs text-slate-500">{label(c.date, { weekday: "short", month: "short", day: "numeric" })}</p>
                  </div>
                  <div className={`shrink-0 text-right ${soon ? "text-amber-700" : "text-indigo-600"}`}>
                    {c.days === 0 ? (
                      <span className="text-base font-extrabold">Today!</span>
                    ) : c.days === 1 ? (
                      <span className="text-base font-extrabold">Tomorrow</span>
                    ) : (
                      <>
                        <span className="block text-2xl font-extrabold leading-none tabular-nums">{c.days}</span>
                        <span className="text-[11px] font-semibold uppercase tracking-wider">days</span>
                      </>
                    )}
                  </div>
                  {parentMode && c.custom && (
                    <button onClick={() => onEditCountdown(c.custom as Countdown)} aria-label={`Edit ${c.name}`} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-indigo-600 shadow active:scale-90">
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface ShoppingProps {
  items: ShoppingItem[];
  newItem: string;
  setNewItem: (v: string) => void;
  /** Adds the typed item under the chosen store or type. */
  onAdd: (category: string) => void;
  onToggle: (item: ShoppingItem) => void;
  onEdit: (item: ShoppingItem) => void;
  today: string;
}

/** Checked-off groceries stay on the list for this many days. Older ones are still in Airtable. */
const GROCERY_DAYS = 7;

/** Stores or types in use, most-used first. "Grocery" is always offered, so there's a default to go back to. */
export function shoppingCategories(items: ShoppingItem[]): string[] {
  const counts = new Map<string, number>();
  items.forEach((i) => i.category && counts.set(i.category, (counts.get(i.category) ?? 0) + 1));
  const used = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([c]) => c);
  return used.includes("Grocery") ? used : [...used, "Grocery"];
}

export function ShoppingTab({ items: allItems, newItem, setNewItem, onAdd, onToggle, onEdit, today }: ShoppingProps) {
  const [chosen, setChosen] = useState("");
  // Unchecked items always show. Checked ones show for a week after they were checked.
  const items = allItems.filter((i) => !i.checked || !i.checkedDate || !today || daysBetween(i.checkedDate, today) <= GROCERY_DAYS);

  const categories = shoppingCategories(allItems);
  const category = chosen && categories.includes(chosen) ? chosen : categories[0] ?? "Grocery";

  // One section per store or type, with what's still to get shown before what's checked off.
  const groups = new Map<string, ShoppingItem[]>();
  items.forEach((i) => groups.set(i.category || "Other", [...(groups.get(i.category || "Other") ?? []), i]));
  const sections = Array.from(groups.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, list]) => ({ name, list: [...list.filter((i) => !i.checked), ...list.filter((i) => i.checked)], left: list.filter((i) => !i.checked).length }));

  return (
    <div className="grid h-full grid-cols-3 gap-4">
      <div className={`${panel} scroll-y col-span-2`}>
        <h2 className="mb-3 text-xl font-bold text-slate-800">Shopping List</h2>
        {sections.length === 0 && <p className="text-sm text-slate-500">Nothing on the list. Add something on the right.</p>}
        <div className="space-y-5">
          {sections.map((sec) => (
            <section key={sec.name}>
              <h3 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                {sec.name}
                <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[11px] text-sky-700">{sec.left} to get</span>
              </h3>
              <div className="grid grid-cols-2 gap-2.5">
                {sec.list.map((item) => (
                  <div key={item.id} className={`flex items-stretch rounded-2xl bg-sky-50 ${item.checked ? "opacity-55" : ""}`}>
                    <button onClick={() => onToggle(item)} className="flex min-w-0 flex-1 items-center gap-3 rounded-l-2xl p-3.5 text-left active:scale-[0.98]">
                      {item.checked ? <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-500" /> : <Circle className="h-6 w-6 shrink-0 text-slate-400" />}
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className={`truncate text-sm font-semibold text-slate-800 ${item.checked ? "line-through" : ""}`}>{item.item}</span>
                          {item.quantity && item.quantity > 1 && (
                            <span className="shrink-0 rounded-full bg-indigo-500 px-2 py-0.5 text-xs font-bold text-white">×{item.quantity}</span>
                          )}
                        </span>
                        {item.note && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500">{item.note}</span>}
                      </span>
                    </button>
                    <button onClick={() => onEdit(item)} aria-label={`Details for ${item.item}`} className="flex w-12 shrink-0 items-center justify-center rounded-r-2xl text-slate-400 active:bg-sky-100 active:text-indigo-600">
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          onAdd(category);
        }}
        className={`${panel} flex flex-col gap-3`}
      >
        <h3 className="text-base font-bold text-slate-800">Add to list</h3>
        <input
          type="text"
          value={newItem}
          onChange={(e) => setNewItem(e.target.value)}
          placeholder="Eggs, butter, apples…"
          className="w-full rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-slate-800"
        />
        {categories.length > 1 && (
          <div>
            <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Store or type</p>
            <div className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <button
                  type="button"
                  key={c}
                  onClick={() => setChosen(c)}
                  className={`rounded-full px-3.5 py-2 text-sm font-bold active:scale-95 ${category === c ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        )}
        <button type="submit" className="w-full rounded-xl bg-emerald-500 py-3 text-sm font-bold text-slate-950 active:scale-95">
          + Add item
        </button>
        <p className="text-xs text-slate-500">Tap the pencil on an item to add how many, a note, or move it to another store.</p>
      </form>
    </div>
  );
}
