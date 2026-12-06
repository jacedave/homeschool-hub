import { NextResponse } from "next/server";
import * as ical from "node-ical";
import { getDb } from "@/db";
import { fetchJsonCached } from "@/lib/cachedFetch";
import { zonedStartOfDay } from "@/lib/rules";
import { expandEvents, type ExpandedEvent } from "@/lib/icalExpand";
import { getCtx } from "@/server/auth";
import { route } from "@/server/http";
import { getFamily } from "@/server/hub";
import { fetchPublicText } from "@/server/safeFetch";

/** Calendars are refreshed every few minutes, not on every screen refresh. If one is down, the last answer is used. */
const calendarCache = new Map<string, { at: number; events: ExpandedEvent[] }>();
const CALENDAR_TTL_MS = 5 * 60 * 1000;

async function eventsFor(url: string, from: Date, to: Date): Promise<ExpandedEvent[]> {
  const key = `${url}|${from.toISOString()}`;
  const hit = calendarCache.get(key);
  if (hit && Date.now() - hit.at < CALENDAR_TTL_MS) return hit.events;
  try {
    const text = await fetchPublicText(url);
    const events = expandEvents(ical.sync.parseICS(text), from, to);
    calendarCache.set(key, { at: Date.now(), events });
    if (calendarCache.size > 200) calendarCache.delete(calendarCache.keys().next().value as string);
    return events;
  } catch (e) {
    console.warn(`Calendar fetch failed (${new URL(url).hostname}): ${e instanceof Error ? e.message : e}`);
    return hit?.events ?? [];
  }
}

export const GET = route(async (req) => {
  const db = getDb();
  const ctx = await getCtx(db, req);

  // Not signed in: a little sample data so the demo has something to show.
  if (!ctx) {
    return NextResponse.json({
      weather: null,
      events: [
        { id: "d1", title: "Homeschool Co-op", start: new Date().toISOString(), allDay: false },
        { id: "d2", title: "Music Practice", start: new Date(Date.now() + 86400000).toISOString(), allDay: false },
        { id: "d3", title: "Park Day & Disc Golf", start: new Date(Date.now() + 172800000).toISOString(), allDay: false },
      ],
    });
  }

  const fam = await getFamily(db, ctx.familyId);

  // Weather is refreshed every 30 minutes. If the service is slow or down, the page still loads.
  let weather: unknown = null;
  if (fam.weatherLat !== null && fam.weatherLon !== null) {
    try {
      weather = await fetchJsonCached(
        `https://api.open-meteo.com/v1/forecast?latitude=${fam.weatherLat}&longitude=${fam.weatherLon}&current_weather=true&daily=temperature_2m_max,temperature_2m_min,weathercode&hourly=weathercode&forecast_days=4&temperature_unit=fahrenheit&timezone=${encodeURIComponent(fam.timezone)}`,
        { ttlMs: 30 * 60 * 1000, timeoutMs: 4000 }
      );
    } catch {
      // already logged; carry on without weather
    }
  }

  const urls = JSON.parse(fam.icalUrls || "[]") as string[];
  const from = zonedStartOfDay(fam.timezone);
  const to = new Date(from.getTime() + 14 * 24 * 60 * 60 * 1000);
  const lists = await Promise.all(urls.map((u) => eventsFor(u, from, to)));
  const events = lists.flat().sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime()).slice(0, 40);

  return NextResponse.json({ weather, events });
});

export const dynamic = "force-dynamic";
