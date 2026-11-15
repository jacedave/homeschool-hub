"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const SLIDE_SECONDS = 12;

/** While a full-screen overlay is up, make the page itself dark so no light strip can show at the screen edge (home-screen app). */
function useDarkBackdrop() {
  useEffect(() => {
    const els = [document.documentElement, document.body];
    const prev = els.map((el) => el.style.backgroundColor);
    els.forEach((el) => (el.style.backgroundColor = "#020617"));
    return () => els.forEach((el, i) => (el.style.backgroundColor = prev[i]));
  }, []);
}

interface PhotoProps {
  photos: string[];
  time: string;
  date: string;
  temp: string;
  /** Plain dark background behind photos that don't fill the screen, instead of a blurred copy. */
  plain?: boolean;
  onClose: () => void;
}

/** Everything the device reports about its screen, to help track down layout problems. */
function collectDiagnostics(overlay: HTMLElement | null, photo: { src?: string; w?: number; h?: number; fill: boolean }): string[] {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
  document.body.appendChild(probe);
  const cs = getComputedStyle(probe);
  const insets = `top ${cs.paddingTop}, bottom ${cs.paddingBottom}, left ${cs.paddingLeft}, right ${cs.paddingRight}`;
  probe.remove();
  const vv = window.visualViewport;
  const r = overlay?.getBoundingClientRect();
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
  return [
    `window (inner): ${window.innerWidth} x ${window.innerHeight}`,
    `window (outer): ${window.outerWidth} x ${window.outerHeight}`,
    `screen: ${screen.width} x ${screen.height}  (available ${screen.availWidth} x ${screen.availHeight})`,
    `visual viewport: ${vv ? `${Math.round(vv.width)} x ${Math.round(vv.height)}, scale ${vv.scale}, offset ${Math.round(vv.offsetLeft)},${Math.round(vv.offsetTop)}` : "n/a"}`,
    `page (html): ${document.documentElement.clientWidth} x ${document.documentElement.clientHeight}`,
    `this screen's box: top ${Math.round(r?.top ?? 0)}, bottom ${Math.round(r?.bottom ?? 0)}, height ${Math.round(r?.height ?? 0)}`,
    `gap below the box: ${Math.round(window.innerHeight - (r?.bottom ?? 0))} px`,
    `safe-area insets: ${insets}`,
    `pixel ratio: ${window.devicePixelRatio}`,
    `home-screen app: ${standalone ? "yes" : "no (Safari)"}`,
    `photo: ${photo.w ? `${photo.w} x ${photo.h}` : "n/a"}, shown ${photo.fill ? "filling the screen" : "fitted whole"}`,
  ];
}

/** Photo-frame screensaver. Skips photos that fail to load and falls back to a clock. */
export function PhotoFrame({ photos, time, date, temp, plain, onClose }: PhotoProps) {
  useDarkBackdrop();
  const overlayRef = useRef<HTMLDivElement>(null);
  const [diag, setDiag] = useState<string[] | null>(null);
  const holdTimer = useRef<number | undefined>(undefined);
  // Start on a random photo each time the slideshow opens, then play in order.
  const [index, setIndex] = useState(() => (photos.length ? Math.floor(Math.random() * photos.length) : 0));
  const [failed, setFailed] = useState<Set<string>>(new Set());

  // Photos close to the screen's shape fill it edge to edge (no bars). Others are fitted whole,
  // so a portrait photo on a landscape screen is never zoomed into.
  const [shape, setShape] = useState<{ src: string; aspect: number; w: number; h: number } | null>(null);
  const [view, setView] = useState(() => (typeof window === "undefined" ? 1.33 : window.innerWidth / window.innerHeight));
  useEffect(() => {
    const onResize = () => setView(window.innerWidth / window.innerHeight);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);

  const usable = photos.filter((p) => !failed.has(p));
  const current = usable.length ? usable[index % usable.length] : undefined;

  const fill = !!shape && shape.src === current && shape.aspect / view >= 0.8 && shape.aspect / view <= 1.3;

  // Depending on `index` restarts the timer whenever a photo changes, including manual taps.
  useEffect(() => {
    if (usable.length < 2) return;
    const t = setTimeout(() => setIndex((i) => i + 1), SLIDE_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [usable.length, index]);

  const step = (dir: 1 | -1) => setIndex((i) => (i + dir + usable.length * 1000) % Math.max(usable.length, 1));
  const arrow = (dir: 1 | -1) => (
    <button
      aria-label={dir === 1 ? "Next photo" : "Previous photo"}
      onClick={(e) => {
        e.stopPropagation();
        step(dir);
      }}
      onTouchStart={(e) => e.stopPropagation()}
      className={`absolute top-1/2 z-20 -mt-8 flex h-16 w-16 items-center justify-center rounded-full border border-white/20 bg-black/45 text-white active:bg-black/70 ${dir === 1 ? "right-6" : "left-6"}`}
    >
      {dir === 1 ? <ChevronRight className="h-9 w-9" /> : <ChevronLeft className="h-9 w-9" />}
    </button>
  );

  return (
    <div
      ref={overlayRef}
      onClick={(e) => {
        e.stopPropagation();
        if (diag) return; // the info panel handles its own taps
        onClose();
      }}
      className="overlay-full fixed z-50 flex cursor-pointer items-end justify-between bg-slate-950 p-10"
    >
      {current && (
        <>
          {/* Backdrop for photos that don't fill the screen: a blurred copy, or plain dark if that's switched on.
              The blur is an ordinary, modestly sized layer (older iPads can fail to draw a huge scaled-up one). */}
          {!plain && (
            <div aria-hidden className="absolute inset-0 overflow-hidden">
              <div
                key={`bg-${current}`}
                style={{
                  position: "absolute",
                  top: "-5%",
                  left: "-5%",
                  right: "-5%",
                  bottom: "-5%",
                  backgroundImage: `url("${current}")`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                  WebkitFilter: "blur(16px)",
                  filter: "blur(16px)",
                }}
              />
            </div>
          )}
          <div className="absolute inset-0 bg-black/25" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={current}
            src={current}
            alt=""
            referrerPolicy="no-referrer"
            onLoad={(e) => setShape({ src: current, aspect: e.currentTarget.naturalWidth / e.currentTarget.naturalHeight, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            onError={() => setFailed((f) => new Set(f).add(current))}
            className={`absolute inset-0 h-full w-full ${fill ? "object-cover" : "object-contain"}`}
          />
        </>
      )}
      {usable.length > 1 && (
        <>
          {arrow(-1)}
          {arrow(1)}
        </>
      )}
      <div
        className="relative z-10 rounded-2xl border border-white/15 bg-black/55 px-6 py-4"
        onPointerDown={() => {
          // Press and hold the clock for 2 seconds to see the screen details.
          window.clearTimeout(holdTimer.current);
          holdTimer.current = window.setTimeout(() => setDiag(collectDiagnostics(overlayRef.current, { src: current, w: shape?.w, h: shape?.h, fill })), 2000);
        }}
        onPointerUp={() => window.clearTimeout(holdTimer.current)}
        onPointerLeave={() => window.clearTimeout(holdTimer.current)}
        onPointerCancel={() => window.clearTimeout(holdTimer.current)}
      >
        <div className="text-5xl font-bold tracking-tight text-white">{time}</div>
        <div className="mt-1 text-lg text-slate-200">
          {date}
          {temp && ` • ${temp}`}
        </div>
      </div>
      <div className="relative z-10 rounded-2xl border border-white/15 bg-black/55 px-5 py-3 text-sm text-slate-300">
        {photos.length && !current ? "Couldn't load photos · " : ""}Tap anywhere to open Family Hub
      </div>
      {diag && (
        <div
          className="absolute inset-x-10 top-10 z-30 rounded-2xl border border-white/20 bg-black/85 p-5 text-left font-mono text-sm leading-relaxed text-slate-100"
          onClick={(e) => e.stopPropagation()}
        >
          <p className="mb-2 font-sans text-base font-bold text-white">Screen details (take a screenshot of this)</p>
          {diag.map((l) => (
            <p key={l}>{l}</p>
          ))}
          <button onClick={() => setDiag(null)} className="mt-3 rounded-xl bg-white/15 px-5 py-2.5 font-sans text-sm font-bold text-white active:bg-white/25">
            Close
          </button>
        </div>
      )}
    </div>
  );
}

/** Pure black screen for overnight. Tap to wake for a while. */
export function SleepScreen({ onWake }: { onWake: () => void }) {
  useDarkBackdrop();
  return <div onClick={(e) => { e.stopPropagation(); onWake(); }} className="overlay-full fixed z-[80] cursor-pointer bg-black" aria-label="Sleeping. Tap to wake." />;
}
