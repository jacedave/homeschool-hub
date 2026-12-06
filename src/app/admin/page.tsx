"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";

interface Member { id: string; name: string; kind: "kid" | "parent"; color: string; stars: number; photo?: string }
interface Jar { id: string; rewardId: string; rewardTitle: string; rewardCost: number; memberId: string; amount: number }
interface ToGive { id: string; reward: string; kids: string; details: string; date: string }
interface Recent { id: string; taskTitle: string; memberId: string; points: number; date: string; completedAt: number }
interface Device { id: string; name: string; lastSeenAt: number | null }
interface AdminData {
  today: string;
  family: { name: string; timezone: string; weatherLat: number | null; weatherLon: number | null; icalUrls: string[] };
  members: Member[];
  devices: Device[];
  parents: { id: string; name: string; email: string }[];
  jars: Jar[];
  toGive: ToGive[];
  recent: Recent[];
  frame: { id: string; source: string; bytes: number }[];
  googleConfigured: boolean;
  database: string;
}

type Gate = "loading" | "signIn" | "pin" | "ready";

const card = "rounded-2xl bg-white p-5 shadow-sm";
const btn = "rounded-xl px-4 py-2 text-sm font-bold active:scale-95 disabled:opacity-50";
const input = "rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm";

/** Shrinks a photo in the browser before upload so it stays small and loads fast on the frame. */
async function resizeImage(file: File, max = 1600): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't read that photo."))), "image/jpeg", 0.85));
}

export default function AdminPage() {
  const [gate, setGate] = useState<Gate>("loading");
  const [data, setData] = useState<AdminData | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState("");

  const flash = useCallback((m: string) => {
    setMsg(m);
    window.setTimeout(() => setMsg(""), 6000);
  }, []);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin", { cache: "no-store" });
    if (res.ok) {
      setData(await res.json());
      setGate("ready");
      return;
    }
    const body = await res.json().catch(() => ({}));
    setGate(body.reason === "signed-out" ? "signIn" : "pin");
  }, []);

  useEffect(() => {
    load().catch(() => setGate("signIn"));
  }, [load]);

  /** Sends one admin change and reloads the page data. Returns true on success. */
  const act = useCallback(
    async (body: Record<string, unknown>, ok?: string): Promise<{ ok: boolean; res?: Record<string, unknown> }> => {
      setBusy(true);
      try {
        const res = await fetch("/api/hub", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) {
          flash(out.error || "Something went wrong.");
          if (res.status === 401 || res.status === 403) setGate("pin");
          return { ok: false };
        }
        if (ok) flash(ok);
        await load();
        return { ok: true, res: out };
      } catch {
        flash("Couldn't reach the server.");
        return { ok: false };
      } finally {
        setBusy(false);
      }
    },
    [flash, load]
  );

  const unlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError("");
    const res = await fetch("/api/parent/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pin }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) return setPinError(out.error || "That PIN isn't right.");
    setPin("");
    load();
  };

  if (gate === "loading") return <Shell><p className="p-8 text-center text-slate-500">Loading…</p></Shell>;

  if (gate === "signIn")
    return (
      <Shell>
        <div className={`${card} mx-auto mt-16 max-w-sm text-center`}>
          <p className="mb-4 font-semibold">Sign in on the hub first, then come back here.</p>
          <a href="/" className={`${btn} inline-block bg-indigo-500 text-white`}>Go to the hub</a>
        </div>
      </Shell>
    );

  if (gate === "pin")
    return (
      <Shell>
        <form onSubmit={unlock} className={`${card} mx-auto mt-16 max-w-sm text-center`}>
          <p className="mb-1 text-lg font-bold">Parents only</p>
          <p className="mb-4 text-sm text-slate-500">Enter the family PIN to open the Admin page.</p>
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" type="password" autoFocus maxLength={8} className={`${input} w-full text-center text-xl tracking-widest`} />
          {pinError && <p className="mt-2 text-sm font-semibold text-red-600">{pinError}</p>}
          <button className={`${btn} mt-4 w-full bg-indigo-500 text-white`}>Unlock</button>
          <a href="/" className="mt-3 block text-sm text-slate-500 underline">Back to the hub</a>
        </form>
      </Shell>
    );

  const d = data!;
  const kids = d.members.filter((m) => m.kind === "kid");
  const nameOf = (id: string) => d.members.find((m) => m.id === id)?.name ?? "Someone";

  return (
    <Shell>
      <header className="mb-4 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-extrabold">Admin</h1>
          <p className="text-sm text-slate-500">{d.family.name}</p>
        </div>
        <a href="/" className={`${btn} bg-indigo-500 text-white`}>← Back to the hub</a>
      </header>

      {msg && <div className="sticky top-2 z-10 mb-3 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-lg">{msg}</div>}

      <div className="grid gap-4 lg:grid-cols-2">
        <Stars kids={kids} busy={busy} act={act} />
        <Jars jars={d.jars} kids={kids} nameOf={nameOf} busy={busy} act={act} />
        <ToGiveList list={d.toGive} busy={busy} act={act} />
        <RecentList recent={d.recent} members={d.members} today={d.today} busy={busy} act={act} />
        <Frame d={d} act={act} flash={flash} reload={load} />
        <Screens d={d} act={act} />
        <Settings d={d} act={act} />
        <Account d={d} />
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  // The hub locks page scrolling for kiosk use, so this page scrolls inside its own fixed container.
  return (
    <div className="fixed inset-0 overflow-y-auto bg-sky-50 px-4 py-5 pb-16 text-slate-800" style={{ WebkitOverflowScrolling: "touch" }}>
      <div className="mx-auto max-w-6xl">{children}</div>
    </div>
  );
}

type Act = (body: Record<string, unknown>, ok?: string) => Promise<{ ok: boolean; res?: Record<string, unknown> }>;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className={card}>
      <h2 className="text-lg font-bold">{title}</h2>
      {hint && <p className="mb-3 text-sm text-slate-500">{hint}</p>}
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-500">{children}</p>;
}

/** A number box with a Save button that only appears once the number changed. */
function NumberEdit({ value, onSave, busy, min = 0 }: { value: number; onSave: (n: number) => void; busy: boolean; min?: number }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const n = Number(v);
  const changed = v !== "" && Number.isInteger(n) && n >= min && n !== value;
  return (
    <span className="flex items-center gap-2">
      <input value={v} onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} inputMode="numeric" className={`${input} w-20 text-center`} />
      {changed && <button disabled={busy} onClick={() => onSave(n)} className={`${btn} bg-emerald-500 text-white`}>Save</button>}
    </span>
  );
}

function Stars({ kids, busy, act }: { kids: Member[]; busy: boolean; act: Act }) {
  return (
    <Section title="Stars" hint="Set how many stars each kid has. This replaces their balance.">
      {kids.length === 0 ? <Empty>No kids yet.</Empty> : (
        <ul className="space-y-2">
          {kids.map((k) => (
            <li key={k.id} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 font-semibold"><Avatar kid={k} size={32} />{k.name}</span>
              <NumberEdit value={k.stars} busy={busy} onSave={(n) => act({ action: "setStars", memberId: k.id, stars: n }, `${k.name} now has ${n}★.`)} />
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function Jars({ jars, kids, nameOf, busy, act }: { jars: Jar[]; kids: Member[]; nameOf: (id: string) => string; busy: boolean; act: Act }) {
  const byReward = new Map<string, Jar[]>();
  jars.forEach((j) => byReward.set(j.rewardId, [...(byReward.get(j.rewardId) ?? []), j]));
  return (
    <Section title="Reward jars" hint="Stars kids have put toward rewards. Changing these doesn't change anyone's own balance. Set to 0 to remove.">
      {byReward.size === 0 ? <Empty>Nothing is saved toward a reward right now.</Empty> : (
        <div className="space-y-4">
          {[...byReward.entries()].map(([rewardId, list]) => (
            <div key={rewardId}>
              <p className="mb-1 font-semibold">{list[0].rewardTitle} <span className="font-normal text-slate-500">· costs {list[0].rewardCost}★</span></p>
              <ul className="space-y-1.5">
                {list.map((j) => (
                  <li key={j.id} className="flex items-center justify-between gap-3">
                    <span className="text-sm">{nameOf(j.memberId)}</span>
                    <NumberEdit value={j.amount} busy={busy} onSave={(n) => act({ action: "setContribution", id: j.id, amount: n }, "Saved.")} />
                  </li>
                ))}
              </ul>
              <AddToJar rewardId={rewardId} kids={kids} busy={busy} act={act} />
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function AddToJar({ rewardId, kids, busy, act }: { rewardId: string; kids: Member[]; busy: boolean; act: Act }) {
  const [kid, setKid] = useState("");
  const [amount, setAmount] = useState("");
  const n = Number(amount);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <select value={kid} onChange={(e) => setKid(e.target.value)} className={input}>
        <option value="">Add stars for…</option>
        {kids.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
      </select>
      <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))} inputMode="numeric" placeholder="★" className={`${input} w-20 text-center`} />
      <button
        disabled={busy || !kid || !n}
        onClick={async () => {
          const r = await act({ action: "addContribution", rewardId, memberId: kid, amount: n }, "Added to the jar.");
          if (r.ok) { setAmount(""); setKid(""); }
        }}
        className={`${btn} bg-slate-100`}
      >Add</button>
    </div>
  );
}

function ToGiveList({ list, busy, act }: { list: ToGive[]; busy: boolean; act: Act }) {
  return (
    <Section title="Earned, not given yet" hint="Revoking takes the reward back. You can also give the stars back to the kids.">
      {list.length === 0 ? <Empty>No rewards waiting to be given.</Empty> : (
        <ul className="space-y-3">
          {list.map((r) => (
            <li key={r.id} className="rounded-xl bg-slate-50 p-3">
              <p className="font-semibold">{r.reward}</p>
              <p className="text-sm text-slate-500">{r.kids} · {r.details} · earned {r.date}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => act({ action: "fulfill", redemptionId: r.id }, "Marked as given.")} className={`${btn} bg-emerald-500 text-white`}>Mark given</button>
                <button disabled={busy} onClick={() => confirm("Take this reward back and give the stars back?") && act({ action: "revokeRedemption", id: r.id, refund: true }, "Revoked. Stars returned.")} className={`${btn} bg-amber-100 text-amber-800`}>Revoke + refund</button>
                <button disabled={busy} onClick={() => confirm("Take this reward back WITHOUT returning the stars?") && act({ action: "revokeRedemption", id: r.id, refund: false }, "Revoked.")} className={`${btn} bg-red-100 text-red-700`}>Revoke</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function RecentList({ recent, members, today, busy, act }: { recent: Recent[]; members: Member[]; today: string; busy: boolean; act: Act }) {
  const groups = members
    .map((m) => ({ m, items: recent.filter((r) => r.memberId === m.id) }))
    .filter((g) => g.items.length);
  const label = (date: string) => {
    if (date === today) return "Today";
    const diff = Math.round((Date.parse(today) - Date.parse(date)) / 86400000);
    return diff === 1 ? "Yesterday" : date;
  };
  return (
    <Section title="Recently completed" hint="The last 3 days. Undo anything that wasn't really done; stars are taken back.">
      {groups.length === 0 ? <Empty>Nothing completed in the last 3 days.</Empty> : (
        <div className="space-y-4">
          {groups.map(({ m, items }) => (
            <div key={m.id}>
              <p className="mb-1 flex items-center gap-2 font-semibold"><Avatar kid={m} size={24} />{m.name}</p>
              <ul className="space-y-1.5">
                {items.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 text-sm">
                    <span>{c.taskTitle} <span className="text-slate-500">· {label(c.date)}{c.points ? ` · ${c.points}★` : ""}</span></span>
                    <button disabled={busy} onClick={() => act({ action: "undoCompletion", completionId: c.id }, "Undone.")} className={`${btn} bg-slate-100 py-1`}>Undo</button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function Frame({ d, act, flash, reload }: { d: AdminData; act: Act; flash: (m: string) => void; reload: () => Promise<void> }) {
  const [uploading, setUploading] = useState(false);
  const [importing, setImporting] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const started = useRef(false);

  const upload = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploading(true);
    let failed = 0;
    for (const f of Array.from(files)) {
      try {
        const blob = await resizeImage(f);
        const form = new FormData();
        form.append("file", blob, "photo.jpg");
        const res = await fetch("/api/photos", { method: "POST", body: form });
        if (!res.ok) {
          failed++;
          const out = await res.json().catch(() => ({}));
          flash(out.error || "A photo couldn't be added.");
        }
      } catch {
        failed++;
      }
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
    if (!failed) flash("Photos added.");
    await reload();
  };

  /** Finishes a Google Photos import: wait for the picking, then copy photos over in small batches. */
  const runImport = useCallback(async (id: string) => {
    setImporting("Waiting for you to pick photos in Google Photos…");
    let opened = false;
    for (let i = 0; i < 600; i++) {
      const res = await fetch(`/api/google/status?id=${encodeURIComponent(id)}`);
      const s = await res.json().catch(() => ({}));
      if (!res.ok) return setImporting(""), flash(s.error || "The import stopped.");
      if (s.status === "picking") {
        if (!opened && s.pickerUri) {
          opened = true;
          window.open(s.pickerUri, "_blank");
        }
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      if (s.status === "importing") {
        setImporting(`Copying photos… ${s.done}/${s.total}`);
        const r2 = await fetch("/api/google/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
        const o = await r2.json().catch(() => ({}));
        if (!r2.ok) return setImporting(""), flash(o.error || "The import stopped.");
        if (o.status === "done") { setImporting(""); flash(o.message || `Added ${o.imported} photos.`); return void (await reload()); }
        continue;
      }
      setImporting("");
      flash(s.message || (s.status === "done" ? `Added ${s.imported} photos.` : "The import didn't finish."));
      return void (await reload());
    }
    setImporting("");
  }, [flash, reload]);

  useEffect(() => {
    if (started.current) return;
    const p = new URLSearchParams(window.location.search);
    const id = p.get("googleImport");
    const err = p.get("googleError");
    if (id || err) window.history.replaceState({}, "", "/admin");
    if (err) { started.current = true; flash(err); }
    else if (id) { started.current = true; runImport(id); }
  }, [runImport, flash]);

  return (
    <Section title="Photo frame" hint="Pictures shown when the screen is idle. Upload your own or pick from Google Photos.">
      <div className="mb-3 flex flex-wrap gap-2">
        <label className={`${btn} cursor-pointer bg-indigo-500 text-white`}>
          {uploading ? "Uploading…" : "Upload photos"}
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" disabled={uploading} onChange={(e) => upload(e.target.files)} />
        </label>
        {d.googleConfigured ? (
          <a href="/api/google/start" className={`${btn} bg-slate-100`}>Add from Google Photos</a>
        ) : (
          <span className="self-center text-xs text-slate-500">Google Photos isn&apos;t set up on this server (see the README).</span>
        )}
      </div>
      {importing && <p className="mb-3 rounded-xl bg-sky-50 p-3 text-sm font-semibold text-sky-800">{importing}</p>}
      {d.frame.length === 0 ? <Empty>No photos yet. The frame shows the clock until you add some.</Empty> : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {d.frame.map((p) => (
            <div key={p.id} className="relative aspect-square overflow-hidden rounded-xl bg-slate-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/photos/${p.id}`} alt="" className="h-full w-full object-cover" loading="lazy" />
              <button
                onClick={() => confirm("Remove this photo?") && act({ action: "deleteImage", id: p.id })}
                aria-label="Remove photo"
                className="absolute right-1 top-1 rounded-full bg-black/60 px-2 py-0.5 text-xs font-bold text-white"
              >✕</button>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

function Screens({ d, act }: { d: AdminData; act: Act }) {
  const [code, setCode] = useState<{ code: string; expiresAt: number } | null>(null);
  const [people, setPeople] = useState({ name: "", color: "blue", kind: "kid" });
  return (
    <Section title="Screens & people" hint="Connect a shared screen (like the kitchen iPad) with a one-time code, and manage who is on the board.">
      <button
        onClick={async () => {
          const r = await act({ action: "createPairingCode" });
          if (r.ok && r.res) setCode(r.res as { code: string; expiresAt: number });
        }}
        className={`${btn} bg-indigo-500 text-white`}
      >Connect a new screen</button>
      {code && (
        <div className="mt-3 rounded-xl bg-amber-50 p-3 text-center">
          <p className="text-3xl font-extrabold tracking-[0.3em]">{code.code}</p>
          <p className="text-xs text-slate-600">On the new screen choose &quot;Connect this screen&quot; and enter this code. It works once and expires in 15 minutes.</p>
        </div>
      )}
      <h3 className="mb-1 mt-4 text-sm font-bold text-slate-600">Connected screens</h3>
      {d.devices.length === 0 ? <Empty>No shared screens connected.</Empty> : (
        <ul className="space-y-1.5">
          {d.devices.map((v) => (
            <li key={v.id} className="flex items-center justify-between text-sm">
              <span>{v.name}{v.lastSeenAt ? <span className="text-slate-500"> · seen {new Date(v.lastSeenAt).toLocaleDateString()}</span> : null}</span>
              <button onClick={() => confirm(`Disconnect ${v.name}?`) && act({ action: "revokeDevice", id: v.id }, "Disconnected.")} className={`${btn} bg-red-100 py-1 text-red-700`}>Disconnect</button>
            </li>
          ))}
        </ul>
      )}
      <h3 className="mb-1 mt-4 text-sm font-bold text-slate-600">Add a person</h3>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!people.name.trim()) return;
          const r = await act({ action: "addMember", name: people.name.trim(), color: people.color, kind: people.kind }, "Added.");
          if (r.ok) setPeople({ ...people, name: "" });
        }}
      >
        <input value={people.name} onChange={(e) => setPeople({ ...people, name: e.target.value })} placeholder="Name" className={`${input} w-36`} />
        <select value={people.kind} onChange={(e) => setPeople({ ...people, kind: e.target.value })} className={input}>
          <option value="kid">Kid</option>
          <option value="parent">Parent</option>
        </select>
        <select value={people.color} onChange={(e) => setPeople({ ...people, color: e.target.value })} className={input}>
          {["blue", "emerald", "amber", "purple", "pink", "red", "teal", "orange"].map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button className={`${btn} bg-slate-100`}>Add</button>
      </form>
    </Section>
  );
}

function Settings({ d, act }: { d: AdminData; act: Act }) {
  const [name, setName] = useState(d.family.name);
  const [tz, setTz] = useState(d.family.timezone);
  const [lat, setLat] = useState(d.family.weatherLat?.toString() ?? "");
  const [lon, setLon] = useState(d.family.weatherLon?.toString() ?? "");
  const [cals, setCals] = useState(d.family.icalUrls.join("\n"));
  const [pin, setPin] = useState("");

  const useMyLocation = () =>
    navigator.geolocation?.getCurrentPosition((p) => {
      setLat(p.coords.latitude.toFixed(3));
      setLon(p.coords.longitude.toFixed(3));
    });

  return (
    <Section title="Family settings">
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          act(
            {
              action: "updateSettings",
              name,
              timezone: tz,
              weatherLat: lat === "" ? null : Number(lat),
              weatherLon: lon === "" ? null : Number(lon),
              icalUrls: cals.split("\n").map((s) => s.trim()).filter(Boolean),
            },
            "Settings saved."
          );
        }}
      >
        <label className="block text-sm font-semibold">Family name<input value={name} onChange={(e) => setName(e.target.value)} className={`${input} mt-1 w-full`} /></label>
        <label className="block text-sm font-semibold">Timezone<input value={tz} onChange={(e) => setTz(e.target.value)} placeholder="America/Chicago" className={`${input} mt-1 w-full`} /></label>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-semibold">Weather latitude<input value={lat} onChange={(e) => setLat(e.target.value)} className={`${input} mt-1 block w-32`} /></label>
          <label className="text-sm font-semibold">Longitude<input value={lon} onChange={(e) => setLon(e.target.value)} className={`${input} mt-1 block w-32`} /></label>
          <button type="button" onClick={useMyLocation} className={`${btn} bg-slate-100`}>Use my location</button>
        </div>
        <label className="block text-sm font-semibold">Calendar links (one per line, up to 10)
          <textarea value={cals} onChange={(e) => setCals(e.target.value)} rows={3} placeholder="https://… .ics" className={`${input} mt-1 w-full`} />
        </label>
        <button className={`${btn} bg-emerald-500 text-white`}>Save settings</button>
      </form>
      <form
        className="mt-5 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-4"
        onSubmit={async (e) => {
          e.preventDefault();
          const r = await act({ action: "updateSettings", pin }, "PIN changed.");
          if (r.ok) setPin("");
        }}
      >
        <label className="text-sm font-semibold">New family PIN (4–8 digits)
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" type="password" maxLength={8} className={`${input} mt-1 block w-40`} />
        </label>
        <button disabled={pin.length < 4} className={`${btn} bg-slate-100`}>Change PIN</button>
      </form>
    </Section>
  );
}

function Account({ d }: { d: AdminData }) {
  return (
    <Section title="Account">
      <ul className="mb-3 text-sm text-slate-600">
        {d.parents.map((p) => <li key={p.id}>{p.name} · {p.email}</li>)}
      </ul>
      <p className="mb-3 text-xs text-slate-400">Database: {d.database}</p>
      <button
        onClick={async () => {
          await fetch("/api/auth/logout", { method: "POST" });
          window.location.href = "/";
        }}
        className={`${btn} bg-red-100 text-red-700`}
      >Sign out</button>
    </Section>
  );
}
