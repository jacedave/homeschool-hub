"use client";

import React, { useEffect, useState } from "react";
import { ArrowLeft, KeyRound, LogIn, Sparkles, Tv, UserPlus } from "lucide-react";

type View = "home" | "connect" | "signin" | "signup";

const field = "w-full rounded-2xl border border-sky-100 bg-sky-50 px-4 py-3.5 text-lg text-slate-800";
const primary = "w-full rounded-2xl bg-indigo-500 py-4 text-lg font-bold text-white shadow active:scale-95 disabled:opacity-50";

async function post(url: string, body: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    return res.ok ? { ok: true } : { ok: false, error: data.error || "Something went wrong. Try again." };
  } catch {
    return { ok: false, error: "Couldn't reach the server. Check the connection and try again." };
  }
}

/** Shown when nobody is signed in and this screen isn't connected to a family yet. */
export default function Welcome({ onSignedIn, onDemo }: { onSignedIn: () => void; onDemo: () => void }) {
  const [view, setView] = useState<View>("home");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [signupCodeRequired, setSignupCodeRequired] = useState(false);

  const [code, setCode] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [familyName, setFamilyName] = useState("");
  const [pin, setPin] = useState("");
  const [signupCode, setSignupCode] = useState("");

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then((c) => setSignupCodeRequired(!!c.signupCodeRequired))
      .catch(() => {});
  }, []);

  const go = (v: View) => {
    setView(v);
    setError("");
  };

  const submit = async (url: string, body: Record<string, unknown>) => {
    setBusy(true);
    setError("");
    const r = await post(url, body);
    setBusy(false);
    if (r.ok) onSignedIn();
    else setError(r.error ?? "");
  };

  const back = (
    <button type="button" onClick={() => go("home")} className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-500 active:text-indigo-600">
      <ArrowLeft className="h-4 w-4" /> Back
    </button>
  );

  return (
    <div className="scroll-y flex h-full w-full items-center justify-center bg-gradient-to-br from-sky-100 via-white to-indigo-100 p-4">
      <div className="w-[30rem] max-w-full space-y-5 rounded-[2rem] border border-sky-100 bg-white p-8 shadow-xl">
        <div className="text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl bg-indigo-500 text-3xl shadow">🏡</div>
          <h1 className="text-3xl font-extrabold text-slate-800">Family Hub</h1>
          <p className="mt-1 text-slate-500">Chores, rewards, meals and the family calendar on one screen.</p>
        </div>

        {view === "home" && (
          <div className="space-y-3">
            <button onClick={() => go("connect")} className={primary}>
              <span className="flex items-center justify-center gap-2.5"><Tv className="h-5 w-5" /> Connect this screen</span>
            </button>
            <p className="-mt-1 text-center text-xs text-slate-500">For the kitchen iPad. A parent makes a code for it.</p>
            <button onClick={() => go("signin")} className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-sky-50 py-4 text-lg font-bold text-indigo-600 active:scale-95">
              <LogIn className="h-5 w-5" /> Parent sign in
            </button>
            <button onClick={() => go("signup")} className="flex w-full items-center justify-center gap-2.5 rounded-2xl bg-sky-50 py-4 text-lg font-bold text-indigo-600 active:scale-95">
              <UserPlus className="h-5 w-5" /> Create a family
            </button>
            <button onClick={onDemo} className="flex w-full items-center justify-center gap-2 py-2 text-sm font-bold text-slate-500 active:text-indigo-600">
              <Sparkles className="h-4 w-4" /> Just look around (demo)
            </button>
          </div>
        )}

        {view === "connect" && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit("/api/devices/claim", { code, name: deviceName }); }}>
            {back}
            <h2 className="flex items-center gap-2 text-xl font-bold text-slate-800"><KeyRound className="h-5 w-5 text-indigo-500" /> Enter the code</h2>
            <p className="text-sm text-slate-500">On a parent&apos;s phone or computer: Admin → Screens → Make a code.</p>
            <input autoFocus value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} placeholder="ABC123" autoCapitalize="characters" autoComplete="off" className={`${field} text-center text-3xl font-extrabold tracking-[0.4em]`} />
            <input value={deviceName} onChange={(e) => setDeviceName(e.target.value)} placeholder="Name this screen (e.g., Kitchen iPad)" className={field} />
            <button type="submit" disabled={busy || code.length !== 6} className={primary}>{busy ? "Connecting…" : "Connect"}</button>
          </form>
        )}

        {view === "signin" && (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); submit("/api/auth/login", { email, password }); }}>
            {back}
            <h2 className="text-xl font-bold text-slate-800">Parent sign in</h2>
            <input autoFocus type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" autoComplete="email" className={field} />
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" autoComplete="current-password" className={field} />
            <button type="submit" disabled={busy || !email || !password} className={primary}>{busy ? "Signing in…" : "Sign in"}</button>
          </form>
        )}

        {view === "signup" && (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              submit("/api/auth/signup", { name, familyName, email, password, pin, signupCode, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
            }}
          >
            {back}
            <h2 className="text-xl font-bold text-slate-800">Create your family</h2>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name (e.g., Mom)" className={field} />
            <input value={familyName} onChange={(e) => setFamilyName(e.target.value)} placeholder="Family name (e.g., The Smiths)" className={field} />
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" autoComplete="email" className={field} />
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password (8+ characters)" autoComplete="new-password" className={field} />
            <div>
              <input inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="Family PIN (4–8 digits)" autoComplete="off" className={field} />
              <p className="mt-1 px-1 text-xs text-slate-500">Kids don&apos;t know this. It unlocks the parent screens on the shared iPad.</p>
            </div>
            {signupCodeRequired && <input value={signupCode} onChange={(e) => setSignupCode(e.target.value)} placeholder="Invite code" className={field} />}
            <button type="submit" disabled={busy || !name || !familyName || !email || password.length < 8 || pin.length < 4} className={primary}>{busy ? "Creating…" : "Create family"}</button>
          </form>
        )}

        {error && <p className="rounded-2xl bg-rose-50 p-3 text-center text-sm font-semibold text-rose-700">{error}</p>}
      </div>
    </div>
  );
}
