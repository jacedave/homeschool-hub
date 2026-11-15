"use client";

import React, { useState } from "react";
import { Trash2, X } from "lucide-react";
import type { ShoppingItem } from "@/lib/types";

const field = "w-full rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-slate-800";

export interface ShoppingDetails {
  item: string;
  category: string;
  quantity?: number;
  note?: string;
}

/** Edit the details of a grocery item: name, how many, which store, and a note. */
export default function ShoppingModal({ item, categories, onSave, onDelete, onClose }: { item: ShoppingItem; categories: string[]; onSave: (d: ShoppingDetails) => void; onDelete: () => void; onClose: () => void }) {
  const [name, setName] = useState(item.item);
  const [quantity, setQuantity] = useState(item.quantity ? String(item.quantity) : "");
  const [category, setCategory] = useState(item.category);
  const [other, setOther] = useState("");
  const [note, setNote] = useState(item.note ?? "");
  const [missing, setMissing] = useState(false);
  const [asking, setAsking] = useState(false);

  // The store buttons are the categories already in use, plus this item's own and a way to type a new one.
  const options = Array.from(new Set([...categories, item.category])).filter(Boolean);
  const finalCategory = (other.trim() || category).trim();

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <form
        className="scroll-y max-h-full w-[28rem] max-w-full space-y-4 rounded-3xl border border-sky-100 bg-white p-6 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return setMissing(true);
          const qty = parseInt(quantity, 10);
          onSave({ item: name.trim(), category: finalCategory || "Grocery", quantity: qty > 0 ? qty : undefined, note: note.trim() || undefined });
        }}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold text-slate-800">Item details</h3>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 active:bg-sky-100">
            <X className="h-5 w-5 text-slate-500" />
          </button>
        </div>

        <input
          autoFocus
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setMissing(false);
          }}
          placeholder="Item"
          className={`${field} ${missing ? "border-rose-400 bg-rose-50" : ""}`}
        />
        {missing && <p className="-mt-2 text-sm font-semibold text-rose-600">Enter a name for the item.</p>}

        {/* Digits only, so backspace can empty the box. Empty means no quantity. */}
        <label className="flex items-center justify-between rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-2">
          <span className="text-sm text-slate-600">How many (optional)</span>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value.replace(/\D/g, "").slice(0, 3))}
            placeholder="—"
            className="w-20 bg-transparent text-right text-lg font-bold text-indigo-600 placeholder:font-normal placeholder:text-slate-300"
          />
        </label>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Store or type</p>
          <div className="flex flex-wrap gap-2">
            {options.map((c) => (
              <button
                type="button"
                key={c}
                onClick={() => {
                  setCategory(c);
                  setOther("");
                }}
                className={`rounded-full px-4 py-2.5 text-sm font-bold active:scale-95 ${!other.trim() && category === c ? "bg-indigo-500 text-white" : "bg-sky-50 text-slate-600"}`}
              >
                {c}
              </button>
            ))}
          </div>
          <input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Or type a new one (e.g., Costco)" className={`${field} mt-2`} />
        </div>

        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500">
          Note (optional)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Brand, size, anything to remember" className={`${field} mt-1.5 text-base normal-case tracking-normal`} />
        </label>

        <button type="submit" className="w-full rounded-xl bg-indigo-500 py-3 text-sm font-bold text-white active:scale-95">Save</button>

        {asking ? (
          <div className="rounded-xl bg-rose-50 p-3">
            <p className="text-sm text-rose-700">Remove this item from the list?</p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setAsking(false)} className="rounded-xl bg-white py-2.5 text-sm font-bold text-slate-600">Keep it</button>
              <button type="button" onClick={onDelete} className="rounded-xl bg-rose-500 py-2.5 text-sm font-bold text-white">Remove</button>
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setAsking(true)} className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-50 py-3 text-sm font-bold text-rose-600 active:scale-95">
            <Trash2 className="h-4 w-4" /> Remove item
          </button>
        )}
      </form>
    </div>
  );
}
