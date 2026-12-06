import { and, asc, desc, eq, gte, isNull, lt, ne } from "drizzle-orm";
import { databaseLabel, type Db, schema } from "@/db";
import { addDays } from "@/lib/dates";
import { isDueOn, parseRepeatDays, todayIn } from "@/lib/rules";
import type { Contribution, Countdown, HubPayload, Kid, MealItem, Redemption, RewardItem, ShoppingItem, TaskItem } from "@/lib/types";
import type { Ctx } from "./auth";
import { HttpError } from "./http";
import { imageUrl } from "./pictures";

export async function getFamily(db: Db, familyId: string) {
  const [fam] = await db.select().from(schema.families).where(eq(schema.families.id, familyId)).limit(1);
  if (!fam) throw new HttpError(401, "This family no longer exists.", { reason: "signed-out" });
  return fam;
}

const toKid = (m: typeof schema.members.$inferSelect): Kid => ({
  id: m.id,
  name: m.name,
  stars: m.stars,
  color: m.color,
  photo: m.photo ?? undefined,
  kind: m.kind,
});

/**
 * Everything the screens need, for one family. As a side effect it starts the new day: repeating chores that were
 * finished on an earlier day become "to do" again.
 */
export async function buildHub(db: Db, ctx: Ctx): Promise<HubPayload> {
  const fam = await getFamily(db, ctx.familyId);
  const { date: today, dayIndex } = todayIn(fam.timezone);
  const fid = ctx.familyId;

  // Keep the dates tidy, then reset repeating chores completed before today.
  await db
    .update(schema.tasks)
    .set({ lastCompletedDate: today })
    .where(and(eq(schema.tasks.familyId, fid), eq(schema.tasks.completed, true), isNull(schema.tasks.lastCompletedDate)));
  await db
    .update(schema.tasks)
    .set({ completed: false, completedBy: null })
    .where(and(eq(schema.tasks.familyId, fid), ne(schema.tasks.repeat, "none"), eq(schema.tasks.completed, true), lt(schema.tasks.lastCompletedDate, today)));

  const [members, tasks, rewards, contribs, redemptions, meals, shopping, countdowns, frame] = await Promise.all([
    db.select().from(schema.members).where(eq(schema.members.familyId, fid)).orderBy(asc(schema.members.sortOrder), asc(schema.members.createdAt)),
    db.select().from(schema.tasks).where(eq(schema.tasks.familyId, fid)).orderBy(asc(schema.tasks.createdAt)),
    db.select().from(schema.rewards).where(eq(schema.rewards.familyId, fid)).orderBy(asc(schema.rewards.createdAt)),
    db.select().from(schema.contributions).where(and(eq(schema.contributions.familyId, fid), eq(schema.contributions.claimed, false))),
    db
      .select()
      .from(schema.redemptions)
      .where(and(eq(schema.redemptions.familyId, fid), isNull(schema.redemptions.revokedAt)))
      .orderBy(desc(schema.redemptions.date), desc(schema.redemptions.createdAt)),
    db.select().from(schema.meals).where(eq(schema.meals.familyId, fid)),
    db.select().from(schema.shoppingItems).where(eq(schema.shoppingItems.familyId, fid)).orderBy(desc(schema.shoppingItems.createdAt)),
    db.select().from(schema.countdowns).where(eq(schema.countdowns.familyId, fid)),
    db
      .select({ id: schema.images.id })
      .from(schema.images)
      .where(and(eq(schema.images.familyId, fid), eq(schema.images.kind, "frame")))
      .orderBy(asc(schema.images.createdAt)),
  ]);

  const byId = new Map(members.map((m) => [m.id, m]));
  const isParent = ctx.level === "parent";

  const taskItems: TaskItem[] = tasks
    .filter((t) => isParent || !t.isPrivate) // private items aren't sent to shared screens
    .map((t) => {
      const repeatDays = parseRepeatDays(t.repeatDays);
      const owner = t.memberId ? byId.get(t.memberId) : undefined;
      let dueToday = true;
      if (t.repeat !== "none") dueToday = isDueOn(t.repeat, repeatDays, dayIndex);
      else if (t.dueDate && t.dueDate > today) dueToday = false;
      return {
        id: t.id,
        title: t.title,
        assigneeId: t.memberId ?? "",
        assignee: owner?.name ?? "",
        grab: t.grab || undefined,
        completedById: t.completedBy ?? undefined,
        category: t.category,
        points: t.points,
        completed: t.completed,
        repeat: t.repeat,
        repeatDays,
        lastCompletedDate: t.lastCompletedDate ?? undefined,
        imageUrl: imageUrl(t.imageId),
        icon: t.icon ?? undefined,
        priority: t.priority ?? undefined,
        dueDate: t.dueDate ?? undefined,
        isPrivate: t.isPrivate || undefined,
        dueToday,
      };
    });

  const rewardItems: RewardItem[] = rewards.map((r) => ({
    id: r.id,
    title: r.title,
    cost: r.cost,
    icon: r.icon,
    imageUrl: imageUrl(r.imageId),
    combinable: r.combinable,
  }));

  const contributions: Contribution[] = contribs.map((c) => ({ id: c.id, rewardId: c.rewardId, kidId: c.memberId, amount: c.amount }));

  const redemptionItems: Redemption[] = redemptions.map((r) => ({
    id: r.id,
    reward: r.rewardTitle,
    kids: r.kidNames,
    details: r.details,
    cost: r.cost,
    date: r.date,
    fulfilled: r.fulfilled,
    fulfilledDate: r.fulfilledDate ?? undefined,
  }));

  const mealItems: MealItem[] = meals.map((m) => ({
    id: m.id,
    date: m.date ?? "",
    day: m.day ?? "",
    breakfast: m.breakfast,
    lunch: m.lunch,
    dinner: m.dinner,
  }));

  const shoppingItemsOut: ShoppingItem[] = shopping.map((s) => ({
    id: s.id,
    item: s.item,
    category: s.category,
    checked: s.checked,
    checkedDate: s.checkedDate ?? undefined,
    quantity: s.quantity ?? undefined,
    note: s.note ?? undefined,
  }));

  const countdownItems: Countdown[] = countdowns.map((c) => ({ id: c.id, name: c.name, date: c.date, yearly: c.yearly, icon: c.icon }));

  return {
    mode: "live",
    level: ctx.level,
    parentUntil: ctx.level === "parent" && ctx.deviceId ? ctx.parentUntil ?? null : null,
    signedIn: !!ctx.userId,
    familyName: fam.name,
    today,
    timeZone: fam.timezone,
    kids: members.filter((m) => m.kind === "kid").map(toKid),
    parents: members.filter((m) => m.kind === "parent").map(toKid),
    tasks: taskItems,
    rewards: rewardItems,
    contributions,
    redemptions: redemptionItems,
    meals: mealItems,
    shopping: shoppingItemsOut,
    countdowns: countdownItems,
    frame: frame.map((f) => f.id),
  };
}

/** What the Admin page shows: settings, devices, the reward jars, rewards waiting to be given, and recent chores. */
export async function buildAdmin(db: Db, ctx: Ctx) {
  const fam = await getFamily(db, ctx.familyId);
  const fid = ctx.familyId;
  const { date: today } = todayIn(fam.timezone);
  const since = addDays(today, -2); // today and the two days before

  const [members, devices, users, jars, toGive, recent, frame] = await Promise.all([
    db.select().from(schema.members).where(eq(schema.members.familyId, fid)).orderBy(asc(schema.members.sortOrder), asc(schema.members.createdAt)),
    db.select().from(schema.devices).where(eq(schema.devices.familyId, fid)).orderBy(asc(schema.devices.createdAt)),
    db.select({ id: schema.users.id, name: schema.users.name, email: schema.users.email }).from(schema.users).where(eq(schema.users.familyId, fid)),
    db
      .select({
        id: schema.contributions.id,
        rewardId: schema.contributions.rewardId,
        rewardTitle: schema.rewards.title,
        rewardCost: schema.rewards.cost,
        memberId: schema.contributions.memberId,
        amount: schema.contributions.amount,
      })
      .from(schema.contributions)
      .innerJoin(schema.rewards, eq(schema.rewards.id, schema.contributions.rewardId))
      .where(and(eq(schema.contributions.familyId, fid), eq(schema.contributions.claimed, false))),
    db
      .select()
      .from(schema.redemptions)
      .where(and(eq(schema.redemptions.familyId, fid), isNull(schema.redemptions.revokedAt), eq(schema.redemptions.fulfilled, false)))
      .orderBy(desc(schema.redemptions.createdAt)),
    db
      .select({
        id: schema.taskCompletions.id,
        taskTitle: schema.taskCompletions.taskTitle,
        memberId: schema.taskCompletions.memberId,
        points: schema.taskCompletions.points,
        date: schema.taskCompletions.date,
        completedAt: schema.taskCompletions.completedAt,
      })
      .from(schema.taskCompletions)
      .where(and(eq(schema.taskCompletions.familyId, fid), isNull(schema.taskCompletions.undoneAt), gte(schema.taskCompletions.date, since)))
      .orderBy(desc(schema.taskCompletions.completedAt)),
    db
      .select({ id: schema.images.id, source: schema.images.source, bytes: schema.images.bytes })
      .from(schema.images)
      .where(and(eq(schema.images.familyId, fid), eq(schema.images.kind, "frame")))
      .orderBy(asc(schema.images.createdAt)),
  ]);

  return {
    today,
    family: {
      name: fam.name,
      timezone: fam.timezone,
      weatherLat: fam.weatherLat,
      weatherLon: fam.weatherLon,
      icalUrls: JSON.parse(fam.icalUrls || "[]") as string[],
    },
    members: members.map((m) => ({ id: m.id, name: m.name, kind: m.kind, color: m.color, stars: m.stars, photo: m.photo ?? undefined })),
    devices: devices.map((d) => ({ id: d.id, name: d.name, lastSeenAt: d.lastSeenAt })),
    parents: users,
    jars,
    toGive: toGive.map((r) => ({ id: r.id, reward: r.rewardTitle, kids: r.kidNames, details: r.details, date: r.date })),
    recent,
    frame,
    database: databaseLabel(),
    googleConfigured: !!process.env.GOOGLE_CLIENT_ID && !!process.env.GOOGLE_CLIENT_SECRET,
  };
}
