import { and, asc, count, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { type Db, schema } from "@/db";
import { todayIn, validateDeposit } from "@/lib/rules";
import { DAY_ABBRS } from "@/lib/types";
import { createPairingCode, hashSecret, requireParent, type Ctx, type Level, validPin } from "./auth";
import { getFamily } from "./hub";
import { HttpError } from "./http";
import { dropPictureIfUnused, savePixabayPicture } from "./pictures";
import { bool, dateStr, int, oneOf, optStr, str, validTimezone } from "./validate";

/**
 * Every change the app can make. Each action says who may do it: anyone on a family's shared screen ("device"),
 * or only a parent. Every lookup includes the family, so one family's data can never be touched by another.
 */

type Q = Pick<Db, "select" | "insert" | "update" | "delete">;
type Member = typeof schema.members.$inferSelect;
type Reward = typeof schema.rewards.$inferSelect;

const notFound = (what: string) => new HttpError(404, `${what} wasn't found.`);

async function today(db: Q, familyId: string) {
  const [fam] = await db.select({ tz: schema.families.timezone }).from(schema.families).where(eq(schema.families.id, familyId)).limit(1);
  return todayIn(fam?.tz ?? "America/Denver").date;
}

async function getMember(db: Q, fid: string, id: string): Promise<Member> {
  const [m] = await db.select().from(schema.members).where(and(eq(schema.members.id, id), eq(schema.members.familyId, fid))).limit(1);
  if (!m) throw notFound("That person");
  return m;
}

async function getTask(db: Q, fid: string, id: string) {
  const [t] = await db.select().from(schema.tasks).where(and(eq(schema.tasks.id, id), eq(schema.tasks.familyId, fid))).limit(1);
  if (!t) throw notFound("That task");
  return t;
}

async function getReward(db: Q, fid: string, id: string): Promise<Reward> {
  const [r] = await db.select().from(schema.rewards).where(and(eq(schema.rewards.id, id), eq(schema.rewards.familyId, fid))).limit(1);
  if (!r) throw notFound("That reward");
  return r;
}

/** Changes a kid's stars and writes down why. */
async function addStars(db: Q, fid: string, memberId: string, delta: number, reason: string, refId?: string, note?: string) {
  if (delta === 0) return;
  await db.update(schema.members).set({ stars: sql`${schema.members.stars} + ${delta}` }).where(and(eq(schema.members.id, memberId), eq(schema.members.familyId, fid)));
  await db.insert(schema.starEvents).values({ familyId: fid, memberId, delta, reason, refId, note });
}

const ok = { ok: true } as const;
const cleanDays = (v: unknown): string => (Array.isArray(v) ? v.filter((d): d is string => typeof d === "string" && (DAY_ABBRS as readonly string[]).includes(d)).join(",") : "");

/* ------------------------------------------------------------------ */
/* Chores                                                              */
/* ------------------------------------------------------------------ */

async function completeTask(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const taskId = str(b.taskId, "Task", { max: 64 });
  const completed = bool(b.completed);
  await db.transaction(async (tx) => {
    const task = await getTask(tx, ctx.familyId, taskId);
    if (task.completed === completed) return;
    const day = await today(tx, ctx.familyId);

    if (completed) {
      if (task.grab) throw new HttpError(400, "Pick who is doing this chore.");
      if (!task.memberId) throw new HttpError(400, "This task isn't assigned to anyone.");
      const member = await getMember(tx, ctx.familyId, task.memberId);
      await finishTask(tx, ctx.familyId, task, member, day);
    } else {
      const [last] = await tx
        .select()
        .from(schema.taskCompletions)
        .where(and(eq(schema.taskCompletions.taskId, task.id), eq(schema.taskCompletions.familyId, ctx.familyId), isNull(schema.taskCompletions.undoneAt)))
        .orderBy(desc(schema.taskCompletions.completedAt))
        .limit(1);
      await reopenTask(tx, ctx.familyId, task, last);
    }
  });
  return ok;
}

/** Marks a task done by a person and gives the stars. */
async function finishTask(tx: Q, fid: string, task: typeof schema.tasks.$inferSelect, member: Member, day: string) {
  const stars = member.kind === "kid" ? task.points : 0;
  const [completion] = await tx
    .insert(schema.taskCompletions)
    .values({ familyId: fid, taskId: task.id, memberId: member.id, taskTitle: task.title, points: stars, date: day, completedAt: Date.now() })
    .returning({ id: schema.taskCompletions.id });
  await tx
    .update(schema.tasks)
    .set({
      completed: true,
      completedBy: member.id,
      lastCompletedDate: day,
      // Remember the earlier completion so undoing this one can put it back.
      prevCompletedDate: task.lastCompletedDate && task.lastCompletedDate !== day ? task.lastCompletedDate : task.prevCompletedDate,
      timesCompleted: task.timesCompleted + 1,
    })
    .where(eq(schema.tasks.id, task.id));
  await addStars(tx, fid, member.id, stars, "task", completion.id, task.title);
}

/** Reverses a completion: takes back the stars and the count, and re-opens the task if that was the current one. */
async function reopenTask(tx: Q, fid: string, task: typeof schema.tasks.$inferSelect, completion: typeof schema.taskCompletions.$inferSelect | undefined) {
  if (completion) {
    await tx.update(schema.taskCompletions).set({ undoneAt: Date.now() }).where(eq(schema.taskCompletions.id, completion.id));
    await addStars(tx, fid, completion.memberId, -completion.points, "undo", completion.id, task.title);
  }
  const wasCurrent = !completion || (task.completed && task.lastCompletedDate === completion.date && task.completedBy === completion.memberId);
  await tx
    .update(schema.tasks)
    .set({
      timesCompleted: Math.max(0, task.timesCompleted - (completion ? 1 : 0)),
      ...(wasCurrent ? { completed: false, completedBy: null, lastCompletedDate: task.prevCompletedDate ?? null } : {}),
    })
    .where(eq(schema.tasks.id, task.id));
}

async function claimChore(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const taskId = str(b.taskId, "Chore", { max: 64 });
  const personId = str(b.kidId, "Person", { max: 64 });
  await db.transaction(async (tx) => {
    const task = await getTask(tx, ctx.familyId, taskId);
    if (!task.grab) throw new HttpError(400, "That chore isn't up for grabs.");
    if (task.completed) throw new HttpError(409, "Someone already did that one.");
    const member = await getMember(tx, ctx.familyId, personId);
    await finishTask(tx, ctx.familyId, task, member, await today(tx, ctx.familyId));
  });
  return ok;
}

interface TaskInput {
  title: string;
  memberId: string | null;
  grab: boolean;
  category: "school" | "chore";
  points: number;
  repeat: "none" | "daily" | "weekdays" | "custom";
  repeatDays: string;
  icon: string | null;
  dueDate: string | null;
  isPrivate: boolean;
  priority: number | null;
}

async function readTaskInput(db: Q, fid: string, b: Record<string, unknown>): Promise<TaskInput> {
  const grab = bool(b.grab);
  let member: Member | null = null;
  if (!grab) member = await getMember(db, fid, str(b.memberId, "Person", { max: 64 }));
  const earnsStars = grab || member?.kind === "kid";
  const repeat = oneOf(b.repeat ?? "none", ["none", "daily", "weekdays", "custom"] as const, "Repeat");
  return {
    title: str(b.title, "Title", { max: 120 }),
    memberId: member?.id ?? null,
    grab,
    category: oneOf(b.category ?? "school", ["school", "chore"] as const, "Category"),
    points: earnsStars ? int(b.points, "Stars", { min: 1, max: 1000 }) : 0, // a parent's items never earn stars
    repeat,
    repeatDays: repeat === "custom" ? cleanDays(b.repeatDays) : "",
    icon: optStr(b.icon, "Icon", 16),
    dueDate: b.dueDate ? dateStr(b.dueDate, "Due date") : null,
    isPrivate: bool(b.isPrivate) && member?.kind === "parent", // only a parent's own items can be private
    priority: b.priority === undefined || b.priority === null ? null : int(b.priority, "Priority", { min: -1_000_000, max: 1_000_000 }),
  };
}

async function createTask(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const input = await readTaskInput(db, ctx.familyId, b);
  const imageId = typeof b.imageUrl === "string" && b.imageUrl ? await savePixabayPicture(db, ctx.familyId, b.imageUrl) : null;
  const [row] = await db.insert(schema.tasks).values({ familyId: ctx.familyId, ...input, imageId }).returning({ id: schema.tasks.id });
  return { id: row.id };
}

async function updateTask(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const task = await getTask(db, ctx.familyId, str(b.id, "Task", { max: 64 }));
  // Merge the changes onto what's there, then check the whole thing the same way as a new task.
  const input = await readTaskInput(db, ctx.familyId, {
    title: b.title ?? task.title,
    grab: b.grab ?? task.grab,
    memberId: b.memberId ?? task.memberId,
    category: b.category ?? task.category,
    points: b.points ?? (task.points || 1),
    repeat: b.repeat ?? task.repeat,
    repeatDays: b.repeatDays ?? task.repeatDays.split(",").filter(Boolean),
    icon: "icon" in b ? b.icon : task.icon,
    dueDate: "dueDate" in b ? b.dueDate : task.dueDate,
    isPrivate: "isPrivate" in b ? b.isPrivate : task.isPrivate,
    priority: "priority" in b ? b.priority : task.priority,
  });
  let imageId = task.imageId;
  if ("imageUrl" in b) {
    imageId = typeof b.imageUrl === "string" && b.imageUrl ? await savePixabayPicture(db, ctx.familyId, b.imageUrl) : null;
  }
  await db
    .update(schema.tasks)
    .set({ ...input, imageId, ...(input.grab && !task.grab ? { completed: false, completedBy: null } : {}) })
    .where(eq(schema.tasks.id, task.id));
  if (imageId !== task.imageId) await dropPictureIfUnused(db, ctx.familyId, task.imageId);
  return ok;
}

async function deleteTask(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const task = await getTask(db, ctx.familyId, str(b.id, "Task", { max: 64 }));
  await db.delete(schema.tasks).where(eq(schema.tasks.id, task.id));
  await dropPictureIfUnused(db, ctx.familyId, task.imageId);
  return ok;
}

async function reorderTasks(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const items = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  if (items.length > 300) throw new HttpError(400, "Too many tasks at once.");
  await db.transaction(async (tx) => {
    for (const it of items) {
      const task = await getTask(tx, ctx.familyId, str(it.id, "Task", { max: 64 }));
      const priority = int(it.priority, "Priority", { min: -1_000_000, max: 1_000_000 });
      let memberId: string | null | undefined;
      if (it.memberId) {
        const member = await getMember(tx, ctx.familyId, str(it.memberId, "Person", { max: 64 }));
        memberId = member.id;
      }
      await tx.update(schema.tasks).set({ priority, ...(memberId ? { memberId, grab: false } : {}) }).where(eq(schema.tasks.id, task.id));
    }
  });
  return ok;
}

/* ------------------------------------------------------------------ */
/* Rewards                                                             */
/* ------------------------------------------------------------------ */

async function createReward(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const imageId = typeof b.imageUrl === "string" && b.imageUrl ? await savePixabayPicture(db, ctx.familyId, b.imageUrl) : null;
  const [row] = await db
    .insert(schema.rewards)
    .values({
      familyId: ctx.familyId,
      title: str(b.title, "Title", { max: 120 }),
      cost: int(b.cost, "Cost", { min: 1, max: 100000 }),
      icon: optStr(b.icon, "Icon", 16) ?? "🎁",
      imageId,
      combinable: bool(b.combinable),
    })
    .returning({ id: schema.rewards.id });
  return { id: row.id };
}

async function updateReward(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const reward = await getReward(db, ctx.familyId, str(b.id, "Reward", { max: 64 }));
  const cost = "cost" in b ? int(b.cost, "Cost", { min: 1, max: 100000 }) : reward.cost;
  const combinable = "combinable" in b ? bool(b.combinable) : reward.combinable;

  const jar = await db.select().from(schema.contributions).where(and(eq(schema.contributions.rewardId, reward.id), eq(schema.contributions.claimed, false)));
  if (jar.length) {
    if (combinable !== reward.combinable) throw new HttpError(409, "Take back the stars saved toward this reward before switching between Shared and Solo.");
    const perKid = new Map<string, number>();
    jar.forEach((c) => perKid.set(c.memberId, (perKid.get(c.memberId) ?? 0) + c.amount));
    const most = combinable ? jar.reduce((s, c) => s + c.amount, 0) : Math.max(...perKid.values());
    if (most > cost) throw new HttpError(409, `${most} stars are already saved toward this. Take some back before lowering the cost.`);
  }

  let imageId = reward.imageId;
  if ("imageUrl" in b) imageId = typeof b.imageUrl === "string" && b.imageUrl ? await savePixabayPicture(db, ctx.familyId, b.imageUrl) : null;
  await db
    .update(schema.rewards)
    .set({
      title: "title" in b ? str(b.title, "Title", { max: 120 }) : reward.title,
      cost,
      combinable,
      icon: "icon" in b ? optStr(b.icon, "Icon", 16) ?? "🎁" : reward.icon,
      imageId,
    })
    .where(eq(schema.rewards.id, reward.id));
  if (imageId !== reward.imageId) await dropPictureIfUnused(db, ctx.familyId, reward.imageId);
  return ok;
}

async function deleteReward(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const reward = await getReward(db, ctx.familyId, str(b.id, "Reward", { max: 64 }));
  const [saved] = await db
    .select({ n: count() })
    .from(schema.contributions)
    .where(and(eq(schema.contributions.rewardId, reward.id), eq(schema.contributions.claimed, false)));
  if (saved.n > 0) throw new HttpError(409, "Someone has stars saved toward this reward. Take those back before deleting it.");
  await db.delete(schema.rewards).where(eq(schema.rewards.id, reward.id));
  await dropPictureIfUnused(db, ctx.familyId, reward.imageId);
  return ok;
}

/**
 * If the jar for a reward is full, turns it into an earned reward (waiting to be given out) and marks the jar's
 * contributions as used. For solo rewards the jar is just that kid's. Returns the new redemption's ID.
 */
async function claimIfFull(tx: Q, fid: string, reward: Reward, soloKidId: string | null, day: string): Promise<string | null> {
  const rows = await tx
    .select()
    .from(schema.contributions)
    .where(and(eq(schema.contributions.familyId, fid), eq(schema.contributions.rewardId, reward.id), eq(schema.contributions.claimed, false)))
    .orderBy(asc(schema.contributions.createdAt));
  const jar = rows.filter((c) => reward.combinable || c.memberId === soloKidId);
  if (jar.reduce((s, c) => s + c.amount, 0) < reward.cost) return null;

  const perKid = new Map<string, number>();
  jar.forEach((c) => perKid.set(c.memberId, (perKid.get(c.memberId) ?? 0) + c.amount));
  const people = await tx.select().from(schema.members).where(inArray(schema.members.id, [...perKid.keys()]));
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "?";
  const [red] = await tx
    .insert(schema.redemptions)
    .values({
      familyId: fid,
      rewardId: reward.id,
      rewardTitle: reward.title,
      kidNames: [...perKid.keys()].map(nameOf).join(", "),
      details: [...perKid].map(([id, amt]) => `${nameOf(id)} ${amt}★`).join(", "),
      cost: reward.cost,
      date: day,
    })
    .returning({ id: schema.redemptions.id });
  await tx.update(schema.contributions).set({ claimed: true, redemptionId: red.id }).where(inArray(schema.contributions.id, jar.map((c) => c.id)));
  return red.id;
}

async function deposit(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const rewardId = str(b.rewardId, "Reward", { max: 64 });
  const kidId = str(b.kidId, "Kid", { max: 64 });
  const amount = int(b.amount, "Amount", { min: 1, max: 100000 });
  return db.transaction(async (tx) => {
    const reward = await getReward(tx, ctx.familyId, rewardId);
    const kid = await getMember(tx, ctx.familyId, kidId);
    if (kid.kind !== "kid") throw new HttpError(400, "Only kids can save stars toward rewards.");
    const contribs = await tx
      .select()
      .from(schema.contributions)
      .where(and(eq(schema.contributions.familyId, ctx.familyId), eq(schema.contributions.rewardId, reward.id), eq(schema.contributions.claimed, false)));

    const error = validateDeposit(
      { id: kid.id, name: kid.name, stars: kid.stars, color: kid.color },
      { id: reward.id, title: reward.title, cost: reward.cost, icon: reward.icon, combinable: reward.combinable },
      contribs.map((c) => ({ id: c.id, rewardId: c.rewardId, kidId: c.memberId, amount: c.amount })),
      amount
    );
    if (error) throw new HttpError(409, error);

    await addStars(tx, ctx.familyId, kid.id, -amount, "deposit", reward.id, reward.title);
    const [c] = await tx
      .insert(schema.contributions)
      .values({ familyId: ctx.familyId, rewardId: reward.id, memberId: kid.id, amount })
      .returning({ id: schema.contributions.id });
    const redemptionId = await claimIfFull(tx, ctx.familyId, reward, kid.id, await today(tx, ctx.familyId));
    return { contributionId: c.id, redemptionId: redemptionId ?? undefined, claimed: !!redemptionId };
  });
}

async function withdraw(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const id = str(b.contributionId, "Contribution", { max: 64 });
  await db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.contributions)
      .where(and(eq(schema.contributions.id, id), eq(schema.contributions.familyId, ctx.familyId)))
      .limit(1);
    if (!c) throw notFound("That contribution");
    if (c.claimed) throw new HttpError(409, "That reward was already earned.");
    await addStars(tx, ctx.familyId, c.memberId, c.amount, "withdraw", c.rewardId);
    await tx.delete(schema.contributions).where(eq(schema.contributions.id, c.id));
  });
  return ok;
}

async function fulfill(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const id = str(b.redemptionId, "Reward", { max: 64 });
  const day = await today(db, ctx.familyId);
  const res = await db
    .update(schema.redemptions)
    .set({ fulfilled: true, fulfilledDate: day })
    .where(and(eq(schema.redemptions.id, id), eq(schema.redemptions.familyId, ctx.familyId), isNull(schema.redemptions.revokedAt)))
    .returning({ id: schema.redemptions.id });
  if (!res.length) throw notFound("That reward");
  return ok;
}

/* ------------------------------------------------------------------ */
/* Meals, countdowns and shopping                                      */
/* ------------------------------------------------------------------ */

async function saveMeals(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const items = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  if (items.length > 400) throw new HttpError(400, "Too many days at once.");
  const created: Record<string, string> = {};
  await db.transaction(async (tx) => {
    for (const it of items) {
      const date = dateStr(it.date, "Date");
      const breakfast = optStr(it.breakfast, "Breakfast", 200) ?? "";
      const lunch = optStr(it.lunch, "Lunch", 200) ?? "";
      const dinner = optStr(it.dinner, "Dinner", 200) ?? "";
      const [existing] = await tx
        .select({ id: schema.meals.id })
        .from(schema.meals)
        .where(and(eq(schema.meals.familyId, ctx.familyId), eq(schema.meals.date, date)))
        .limit(1);
      if (!breakfast && !lunch && !dinner) {
        if (existing) await tx.delete(schema.meals).where(eq(schema.meals.id, existing.id));
      } else if (existing) {
        await tx.update(schema.meals).set({ breakfast, lunch, dinner }).where(eq(schema.meals.id, existing.id));
      } else {
        const [row] = await tx.insert(schema.meals).values({ familyId: ctx.familyId, date, breakfast, lunch, dinner }).returning({ id: schema.meals.id });
        created[date] = row.id;
      }
    }
  });
  return { ok: true, created };
}

const countdownFields = (b: Record<string, unknown>) => ({
  name: str(b.name, "Name", { max: 100 }),
  date: dateStr(b.date, "Date"),
  yearly: bool(b.yearly),
  icon: optStr(b.icon, "Icon", 16) ?? "📅",
});

async function createCountdown(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const [row] = await db.insert(schema.countdowns).values({ familyId: ctx.familyId, ...countdownFields(b) }).returning({ id: schema.countdowns.id });
  return { id: row.id };
}

async function updateCountdown(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const res = await db
    .update(schema.countdowns)
    .set(countdownFields(b))
    .where(and(eq(schema.countdowns.id, str(b.id, "Date", { max: 64 })), eq(schema.countdowns.familyId, ctx.familyId)))
    .returning({ id: schema.countdowns.id });
  if (!res.length) throw notFound("That date");
  return ok;
}

async function deleteCountdown(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  await db.delete(schema.countdowns).where(and(eq(schema.countdowns.id, str(b.id, "Date", { max: 64 })), eq(schema.countdowns.familyId, ctx.familyId)));
  return ok;
}

async function addShopping(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const [row] = await db
    .insert(schema.shoppingItems)
    .values({ familyId: ctx.familyId, item: str(b.item, "Item", { max: 120 }), category: optStr(b.category, "Store", 60) ?? "Grocery" })
    .returning({ id: schema.shoppingItems.id });
  return { id: row.id };
}

async function toggleShopping(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const checked = bool(b.checked);
  const day = await today(db, ctx.familyId);
  const res = await db
    .update(schema.shoppingItems)
    .set({ checked, checkedDate: checked ? day : null })
    .where(and(eq(schema.shoppingItems.id, str(b.id, "Item", { max: 64 })), eq(schema.shoppingItems.familyId, ctx.familyId)))
    .returning({ id: schema.shoppingItems.id });
  if (!res.length) throw notFound("That item");
  return ok;
}

async function updateShopping(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const qty = b.quantity === undefined || b.quantity === null ? null : int(b.quantity, "Quantity", { min: 1, max: 999 });
  const res = await db
    .update(schema.shoppingItems)
    .set({ item: str(b.item, "Item", { max: 120 }), category: optStr(b.category, "Store", 60) ?? "Grocery", quantity: qty, note: optStr(b.note, "Note", 500) })
    .where(and(eq(schema.shoppingItems.id, str(b.id, "Item", { max: 64 })), eq(schema.shoppingItems.familyId, ctx.familyId)))
    .returning({ id: schema.shoppingItems.id });
  if (!res.length) throw notFound("That item");
  return ok;
}

async function deleteShopping(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  await db.delete(schema.shoppingItems).where(and(eq(schema.shoppingItems.id, str(b.id, "Item", { max: 64 })), eq(schema.shoppingItems.familyId, ctx.familyId)));
  return ok;
}

/* ------------------------------------------------------------------ */
/* People                                                              */
/* ------------------------------------------------------------------ */

async function addMember(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const kind = oneOf(b.kind ?? "kid", ["kid", "parent"] as const, "Kind");
  const [n] = await db.select({ n: count() }).from(schema.members).where(eq(schema.members.familyId, ctx.familyId));
  if (n.n >= 20) throw new HttpError(409, "That's the most people a family can have.");
  const [last] = await db.select({ o: schema.members.sortOrder }).from(schema.members).where(eq(schema.members.familyId, ctx.familyId)).orderBy(desc(schema.members.sortOrder)).limit(1);
  const photo = optStr(b.photo, "Photo", 120_000);
  const [row] = await db
    .insert(schema.members)
    .values({ familyId: ctx.familyId, kind, name: str(b.name, "Name", { max: 40 }), color: optStr(b.color, "Color", 20) ?? "blue", photo, sortOrder: (last?.o ?? -1) + 1 })
    .returning({ id: schema.members.id });
  return { id: row.id };
}

async function updateMember(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const m = await getMember(db, ctx.familyId, str(b.id, "Person", { max: 64 }));
  await db
    .update(schema.members)
    .set({
      name: "name" in b ? str(b.name, "Name", { max: 40 }) : m.name,
      color: "color" in b ? str(b.color, "Color", { max: 20 }) : m.color,
      photo: "photo" in b ? optStr(b.photo, "Photo", 120_000) : m.photo,
    })
    .where(eq(schema.members.id, m.id));
  return ok;
}

async function reorderMembers(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const ids = Array.isArray(b.ids) ? (b.ids as unknown[]).filter((x): x is string => typeof x === "string") : [];
  await db.transaction(async (tx) => {
    for (const [i, id] of ids.entries()) {
      await tx.update(schema.members).set({ sortOrder: i }).where(and(eq(schema.members.id, id), eq(schema.members.familyId, ctx.familyId)));
    }
  });
  return ok;
}

async function removeMember(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const m = await getMember(db, ctx.familyId, str(b.id, "Person", { max: 64 }));
  const [saved] = await db
    .select({ n: count() })
    .from(schema.contributions)
    .where(and(eq(schema.contributions.memberId, m.id), eq(schema.contributions.claimed, false)));
  if (saved.n > 0) throw new HttpError(409, `${m.name} has stars saved in a reward jar. Take those back on the Rewards tab first.`);
  await db.delete(schema.members).where(eq(schema.members.id, m.id));
  return ok;
}

/* ------------------------------------------------------------------ */
/* Admin                                                               */
/* ------------------------------------------------------------------ */

async function setStars(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const m = await getMember(db, ctx.familyId, str(b.memberId, "Person", { max: 64 }));
  if (m.kind !== "kid") throw new HttpError(400, "Only kids have stars.");
  const stars = int(b.stars, "Stars", { min: 0, max: 100000 });
  await db.transaction(async (tx) => {
    await tx.update(schema.members).set({ stars }).where(eq(schema.members.id, m.id));
    await tx.insert(schema.starEvents).values({ familyId: ctx.familyId, memberId: m.id, delta: stars - m.stars, reason: "override", note: `Set from ${m.stars} to ${stars}` });
  });
  return ok;
}

/** Changes how many stars a kid has put toward a reward, without touching the kid's own balance. */
async function setContribution(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const id = str(b.id, "Contribution", { max: 64 });
  const amount = int(b.amount, "Amount", { min: 0, max: 100000 });
  await db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.contributions)
      .where(and(eq(schema.contributions.id, id), eq(schema.contributions.familyId, ctx.familyId), eq(schema.contributions.claimed, false)))
      .limit(1);
    if (!c) throw notFound("That contribution");
    if (amount === 0) await tx.delete(schema.contributions).where(eq(schema.contributions.id, c.id));
    else await tx.update(schema.contributions).set({ amount }).where(eq(schema.contributions.id, c.id));
  });
  return ok;
}

async function addContribution(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const amount = int(b.amount, "Amount", { min: 1, max: 100000 });
  return db.transaction(async (tx) => {
    const reward = await getReward(tx, ctx.familyId, str(b.rewardId, "Reward", { max: 64 }));
    const kid = await getMember(tx, ctx.familyId, str(b.memberId, "Kid", { max: 64 }));
    if (kid.kind !== "kid") throw new HttpError(400, "Only kids can have stars in a reward jar.");
    await tx.insert(schema.contributions).values({ familyId: ctx.familyId, rewardId: reward.id, memberId: kid.id, amount });
    const redemptionId = await claimIfFull(tx, ctx.familyId, reward, kid.id, await today(tx, ctx.familyId));
    return { ok: true, claimed: !!redemptionId };
  });
}

/** Takes back a reward that was earned but not given out yet. Optionally gives the stars back. */
async function revokeRedemption(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const id = str(b.id, "Reward", { max: 64 });
  const refund = bool(b.refund);
  await db.transaction(async (tx) => {
    const [r] = await tx
      .select()
      .from(schema.redemptions)
      .where(and(eq(schema.redemptions.id, id), eq(schema.redemptions.familyId, ctx.familyId), isNull(schema.redemptions.revokedAt)))
      .limit(1);
    if (!r) throw notFound("That reward");
    if (r.fulfilled) throw new HttpError(409, "That reward was already given out.");
    const used = await tx.select().from(schema.contributions).where(and(eq(schema.contributions.redemptionId, r.id), eq(schema.contributions.familyId, ctx.familyId)));
    if (refund) {
      const perKid = new Map<string, number>();
      used.forEach((c) => perKid.set(c.memberId, (perKid.get(c.memberId) ?? 0) + c.amount));
      for (const [memberId, amt] of perKid) await addStars(tx, ctx.familyId, memberId, amt, "refund", r.id, r.rewardTitle);
    }
    if (used.length) await tx.delete(schema.contributions).where(inArray(schema.contributions.id, used.map((c) => c.id)));
    await tx.update(schema.redemptions).set({ revokedAt: Date.now() }).where(eq(schema.redemptions.id, r.id));
  });
  return ok;
}

/** Undoes a chore that was marked done but wasn't really finished. */
async function undoCompletion(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const id = str(b.completionId, "Chore", { max: 64 });
  await db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(schema.taskCompletions)
      .where(and(eq(schema.taskCompletions.id, id), eq(schema.taskCompletions.familyId, ctx.familyId), isNull(schema.taskCompletions.undoneAt)))
      .limit(1);
    if (!c) throw notFound("That completed chore");
    if (c.taskId) {
      const task = await getTask(tx, ctx.familyId, c.taskId).catch(() => null);
      if (task) return void (await reopenTask(tx, ctx.familyId, task, c));
    }
    // The chore itself is gone: just take back the stars.
    await tx.update(schema.taskCompletions).set({ undoneAt: Date.now() }).where(eq(schema.taskCompletions.id, c.id));
    await addStars(tx, ctx.familyId, c.memberId, -c.points, "undo", c.id, c.taskTitle);
  });
  return ok;
}

async function updateSettings(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  const fam = await getFamily(db, ctx.familyId);
  const set: Partial<typeof schema.families.$inferInsert> = {};
  if ("name" in b) set.name = str(b.name, "Family name", { max: 60 });
  if ("timezone" in b) {
    const tz = str(b.timezone, "Timezone", { max: 60 });
    if (!validTimezone(tz)) throw new HttpError(400, "That timezone isn't valid.");
    set.timezone = tz;
  }
  for (const [key, field, lo, hi] of [["weatherLat", "weatherLat", -90, 90], ["weatherLon", "weatherLon", -180, 180]] as const) {
    if (key in b) {
      if (b[key] === null || b[key] === "") set[field] = null;
      else {
        const n = Number(b[key]);
        if (!Number.isFinite(n) || n < lo || n > hi) throw new HttpError(400, "That location isn't valid.");
        set[field] = n;
      }
    }
  }
  if ("icalUrls" in b) {
    const list = Array.isArray(b.icalUrls) ? b.icalUrls : [];
    if (list.length > 10) throw new HttpError(400, "Up to 10 calendars can be added.");
    const urls = list
      .map((u) => (typeof u === "string" ? u.trim().replace(/^webcal:\/\//i, "https://") : ""))
      .filter(Boolean)
      .map((u) => {
        if (!/^https:\/\/\S+$/i.test(u) || u.length > 800) throw new HttpError(400, "Calendar links must be web addresses starting with https://");
        return u;
      });
    set.icalUrls = JSON.stringify(urls);
  }
  if ("pin" in b) {
    const pin = typeof b.pin === "string" ? b.pin : "";
    if (!validPin(pin)) throw new HttpError(400, "The PIN must be 4 to 8 digits.");
    set.pinHash = await hashSecret(pin);
  }
  if (Object.keys(set).length) await db.update(schema.families).set(set).where(eq(schema.families.id, fam.id));
  return ok;
}

async function deleteImage(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  await db
    .delete(schema.images)
    .where(and(eq(schema.images.id, str(b.id, "Photo", { max: 64 })), eq(schema.images.familyId, ctx.familyId), eq(schema.images.kind, "frame")));
  return ok;
}

async function makePairingCode(db: Db, ctx: Ctx) {
  return createPairingCode(db, ctx.familyId);
}

async function revokeDevice(db: Db, ctx: Ctx, b: Record<string, unknown>) {
  await db.delete(schema.devices).where(and(eq(schema.devices.id, str(b.id, "Device", { max: 64 })), eq(schema.devices.familyId, ctx.familyId)));
  return ok;
}

/* ------------------------------------------------------------------ */
/* Who may do what                                                     */
/* ------------------------------------------------------------------ */

type Handler = (db: Db, ctx: Ctx, body: Record<string, unknown>) => Promise<unknown>;

const ACTIONS: Record<string, { level: Level; run: Handler }> = {
  // Anyone on a family's screen
  completeTask: { level: "device", run: completeTask },
  claimChore: { level: "device", run: claimChore },
  deposit: { level: "device", run: deposit },
  withdraw: { level: "device", run: withdraw },
  addShopping: { level: "device", run: addShopping },
  toggleShopping: { level: "device", run: toggleShopping },
  updateShopping: { level: "device", run: updateShopping },
  deleteShopping: { level: "device", run: deleteShopping },
  // Parents only
  createTask: { level: "parent", run: createTask },
  updateTask: { level: "parent", run: updateTask },
  deleteTask: { level: "parent", run: deleteTask },
  reorderTasks: { level: "parent", run: reorderTasks },
  createReward: { level: "parent", run: createReward },
  updateReward: { level: "parent", run: updateReward },
  deleteReward: { level: "parent", run: deleteReward },
  fulfill: { level: "parent", run: fulfill },
  saveMeals: { level: "parent", run: saveMeals },
  createCountdown: { level: "parent", run: createCountdown },
  updateCountdown: { level: "parent", run: updateCountdown },
  deleteCountdown: { level: "parent", run: deleteCountdown },
  addMember: { level: "parent", run: addMember },
  updateMember: { level: "parent", run: updateMember },
  reorderMembers: { level: "parent", run: reorderMembers },
  removeMember: { level: "parent", run: removeMember },
  setStars: { level: "parent", run: setStars },
  setContribution: { level: "parent", run: setContribution },
  addContribution: { level: "parent", run: addContribution },
  revokeRedemption: { level: "parent", run: revokeRedemption },
  undoCompletion: { level: "parent", run: undoCompletion },
  updateSettings: { level: "parent", run: updateSettings },
  deleteImage: { level: "parent", run: deleteImage },
  createPairingCode: { level: "parent", run: makePairingCode },
  revokeDevice: { level: "parent", run: revokeDevice },
};

export async function runAction(db: Db, ctx: Ctx, body: Record<string, unknown>) {
  const action = typeof body.action === "string" ? ACTIONS[body.action] : undefined;
  if (!action) throw new HttpError(400, "Unknown action.");
  if (action.level === "parent") requireParent(ctx);
  return action.run(db, ctx, body);
}
