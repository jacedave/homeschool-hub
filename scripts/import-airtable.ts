/**
 * Moves your data out of Airtable into the new database.
 *
 *   1. In Airtable, open each table and use  (view menu) > Download CSV.  No API calls are used.
 *   2. Put the files in one folder (the names can be "Tasks.csv" or "Tasks-Grid view.csv").
 *   3. Create your account in the app first, then run:
 *        npm run import:airtable -- --dir ./airtable-export --email you@example.com
 *      Add --dry-run to see what would happen without saving anything.
 *
 * Airtable's CSV files don't include record IDs, so rows are matched by the readable names kept beside the IDs
 * (kid names, reward names). Pictures aren't copied: re-pick them in the app if you want them back.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { eq } from "drizzle-orm";
import { databaseLabel, getDb, getClient, schema, type Db } from "../src/db";

type Row = Record<string, string>;

/** A small CSV reader (quotes, commas and line breaks inside quotes, and a leading byte-order mark). */
export function parseCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      field = "";
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    if (row.some((f) => f !== "")) rows.push(row);
  }
  const [head, ...body] = rows;
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const checked = (v: string | undefined) => /^(checked|true|yes|1)$/i.test((v ?? "").trim());
const num = (v: string | undefined, fallback = 0) => {
  const n = Number((v ?? "").replace(/,/g, ""));
  return Number.isFinite(n) && (v ?? "").trim() !== "" ? n : fallback;
};
const looksLikeAirtableId = (v: string) => /^rec[A-Za-z0-9]{10,}$/.test(v);

/** Dates as Airtable shows them (like 11/15/2026 or 2026-11-15) to YYYY-MM-DD. */
export function isoDate(v: string | undefined): string | null {
  const s = (v ?? "").trim();
  if (!s) return null;
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // US order, month first
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  return null;
}

function readTables(dir: string): Record<string, Row[]> {
  const files = readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".csv"));
  const out: Record<string, Row[]> = {};
  for (const name of ["Kids", "Tasks", "Rewards", "Contributions", "Redemptions", "Meals", "Shopping", "Countdowns"]) {
    const file = files.find((f) => f.toLowerCase().startsWith(name.toLowerCase()));
    out[name] = file ? parseCsv(readFileSync(join(dir, file), "utf8")) : [];
  }
  return out;
}

export interface ImportResult {
  counts: Record<string, number>;
  warnings: string[];
}

export async function importAirtable(db: Db, familyId: string, dir: string, opts: { dryRun?: boolean; force?: boolean } = {}): Promise<ImportResult> {
  const t = readTables(dir);
  const warnings: string[] = [];
  const counts: Record<string, number> = {};

  const existing = await db.select().from(schema.members).where(eq(schema.members.familyId, familyId));
  if (existing.some((m) => m.kind === "kid") && !opts.force) {
    throw new Error("This family already has kids. Importing again would duplicate everything. Use --force if you really want that.");
  }

  const run = async (tx: Pick<Db, "insert" | "select">) => {
    // ---- kids ----
    const kidIdByName = new Map<string, string>();
    const kidRows = [...t.Kids].sort((a, b) => num(a.Order, 999) - num(b.Order, 999));
    let order = existing.length;
    for (const k of kidRows) {
      if (!k.Name) continue;
      const [m] = await tx
        .insert(schema.members)
        .values({ familyId, kind: "kid", name: k.Name, color: (k.Color || "blue").toLowerCase(), photo: k.Photo || null, stars: Math.round(num(k.Stars)), sortOrder: order++ })
        .returning({ id: schema.members.id });
      kidIdByName.set(k.Name.toLowerCase(), m.id);
    }
    counts.kids = kidIdByName.size;
    const kidId = (name: string | undefined) => (name ? kidIdByName.get(name.trim().toLowerCase()) : undefined);

    // ---- tasks ----
    let imported = 0;
    for (const r of t.Tasks) {
      const who = kidId(r.Assignee || r.Asignee);
      if (!r.Title) continue;
      if (!who) {
        warnings.push(`Task "${r.Title}" skipped: no kid named "${r.Assignee || r.Asignee || ""}" was found.`);
        continue;
      }
      const repeat = (r.Repeat || "none").toLowerCase();
      await tx.insert(schema.tasks).values({
        familyId,
        memberId: who,
        title: r.Title,
        category: (r.Category || "").toLowerCase() === "chore" ? "chore" : "school",
        points: Math.max(1, Math.round(num(r.Points, 1))),
        completed: checked(r.Completed),
        completedBy: checked(r.Completed) ? who : null,
        lastCompletedDate: isoDate(r.LastCompletedDate),
        prevCompletedDate: isoDate(r.PrevCompletedDate),
        timesCompleted: Math.max(0, Math.round(num(r.TimesCompleted))),
        repeat: (["daily", "weekdays", "custom"].includes(repeat) ? repeat : "none") as "none",
        repeatDays: r.RepeatDays || "",
        priority: r.Priority ? Math.round(num(r.Priority)) : null,
        icon: r.Icon || null,
      });
      imported++;
    }
    counts.tasks = imported;

    // ---- rewards ----
    const rewardIdByTitle = new Map<string, string>();
    for (const r of t.Rewards) {
      if (!r.Title) continue;
      const [row] = await tx
        .insert(schema.rewards)
        .values({ familyId, title: r.Title, cost: Math.max(1, Math.round(num(r.Cost, 10))), icon: r.Icon || "🎁", combinable: checked(r.Combinable) })
        .returning({ id: schema.rewards.id });
      rewardIdByTitle.set(r.Title.toLowerCase(), row.id);
    }
    counts.rewards = rewardIdByTitle.size;

    // ---- stars in reward jars (and the history of claimed ones) ----
    let jars = 0;
    for (const c of t.Contributions) {
      const rewardName = c.RewardName || (looksLikeAirtableId(c.Reward ?? "") ? "" : c.Reward);
      const kidName = c.KidName || (looksLikeAirtableId(c.Kid ?? "") ? "" : c.Kid);
      const rid = rewardIdByTitle.get((rewardName || "").toLowerCase());
      const kid = kidId(kidName);
      if (!rid || !kid) {
        if (!checked(c.Claimed)) warnings.push(`Saved stars skipped (${c.Amount || "?"}★): couldn't match reward "${rewardName || c.Reward}" and kid "${kidName || c.Kid}".`);
        continue;
      }
      await tx.insert(schema.contributions).values({ familyId, rewardId: rid, memberId: kid, amount: Math.max(1, Math.round(num(c.Amount, 1))), claimed: checked(c.Claimed) });
      jars++;
    }
    counts.contributions = jars;

    // ---- rewards earned ----
    let earned = 0;
    for (const r of t.Redemptions) {
      if (!r.Reward) continue;
      await tx.insert(schema.redemptions).values({
        familyId,
        rewardId: rewardIdByTitle.get(r.Reward.toLowerCase()) ?? null,
        rewardTitle: r.Reward,
        kidNames: r.Kids || "",
        details: r.Details || "",
        cost: Math.round(num(r.Cost)),
        date: isoDate(r.Date) ?? new Date().toISOString().slice(0, 10),
        fulfilled: checked(r.Fulfilled),
        fulfilledDate: isoDate(r.FulfilledDate),
      });
      earned++;
    }
    counts.redemptions = earned;

    // ---- meals, groceries, countdowns ----
    let meals = 0;
    for (const m of t.Meals) {
      if (!m.Breakfast && !m.Lunch && !m.Dinner) continue;
      await tx.insert(schema.meals).values({ familyId, date: isoDate(m.Date), day: isoDate(m.Date) ? null : m.Day || null, breakfast: m.Breakfast || "", lunch: m.Lunch || "", dinner: m.Dinner || "" });
      meals++;
    }
    counts.meals = meals;
    let items = 0;
    for (const s of t.Shopping) {
      if (!s.Item) continue;
      await tx.insert(schema.shoppingItems).values({
        familyId,
        item: s.Item,
        category: s.Category || "Grocery",
        checked: checked(s.Checked),
        checkedDate: isoDate(s.CheckedDate),
        quantity: s.Quantity && num(s.Quantity) > 0 ? Math.round(num(s.Quantity)) : null,
        note: s.Description || null,
      });
      items++;
    }
    counts.shopping = items;
    let cds = 0;
    for (const c of t.Countdowns) {
      const date = isoDate(c.Date);
      if (!c.Name || !date) continue;
      await tx.insert(schema.countdowns).values({ familyId, name: c.Name, date, yearly: checked(c.Repeats), icon: c.Icon || "📅" });
      cds++;
    }
    counts.countdowns = cds;
  };

  if (opts.dryRun) {
    // Run it for real inside a transaction, then roll it back, so the counts and warnings are accurate.
    try {
      await db.transaction(async (tx) => {
        await run(tx);
        throw new Error("__dry_run__");
      });
    } catch (e) {
      if (!(e instanceof Error) || e.message !== "__dry_run__") throw e;
    }
  } else {
    await db.transaction(async (tx) => run(tx));
  }
  return { counts, warnings };
}

async function main() {
  const args = process.argv.slice(2);
  const get = (flag: string) => {
    const i = args.indexOf(flag);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const dir = get("--dir");
  const email = get("--email")?.trim().toLowerCase();
  if (!dir || !email) {
    console.error("Usage: npm run import:airtable -- --dir <folder with the CSV files> --email <your account email> [--dry-run] [--force]");
    process.exit(1);
  }
  const db = getDb();
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (!user) {
    console.error(`No account was found for ${email}. Create your account in the app first, then run this again.`);
    process.exit(1);
  }
  const dry = args.includes("--dry-run");
  const result = await importAirtable(db, user.familyId, dir, { dryRun: dry, force: args.includes("--force") });
  console.log(`Database: ${databaseLabel()}`);
  console.log(dry ? "Dry run (nothing was saved):" : "Imported:");
  for (const [k, v] of Object.entries(result.counts)) console.log(`  ${k}: ${v}`);
  if (result.warnings.length) {
    console.log(`\n${result.warnings.length} thing(s) to check:`);
    result.warnings.forEach((w) => console.log("  - " + w));
  }
  getClient().close();
}

// Only run when called from the command line (not when the tests import this file).
if (process.argv[1] && /import-airtable/.test(process.argv[1])) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

