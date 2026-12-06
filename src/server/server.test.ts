import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb, schema, type Db } from "@/db";
import { createFamily, checkLogin } from "./accounts";
import { runAction } from "./actions";
import { claimPairingCode, createPairingCode, hashSecret, POLICIES, recordFailure, lockedFor, type Ctx, verifySecret } from "./auth";
import { buildAdmin, buildHub } from "./hub";
import { HttpError } from "./http";

// A throwaway database file for these tests (the real one is never touched).
process.env.TURSO_DATABASE_URL = `file:./data/test-${process.pid}.db`;

let db: Db;
const parentCtx = (familyId: string): Ctx => ({ familyId, level: "parent", userId: "u" });
const deviceCtx = (familyId: string): Ctx => ({ familyId, level: "device", deviceId: "d" });
const rejects = async (p: Promise<unknown>, status: number) => {
  await assert.rejects(p, (e: unknown) => e instanceof HttpError && e.status === status, `expected a ${status} error`);
};
let counter = 0;

/** A family with two kids and a parent member, ready to use. */
async function makeFamily() {
  counter += 1;
  const { familyId } = await createFamily(db, { email: `p${counter}@example.com`, password: "password123", name: "Mom", familyName: "Test", pin: "1234" });
  const P = parentCtx(familyId);
  const a = (await runAction(db, P, { action: "addMember", name: "Ann", color: "blue" })) as { id: string };
  const b = (await runAction(db, P, { action: "addMember", name: "Ben", color: "red" })) as { id: string };
  const mom = (await db.select().from(schema.members).where(eq(schema.members.familyId, familyId))).find((m) => m.kind === "parent")!;
  return { familyId, P, D: deviceCtx(familyId), ann: a.id, ben: b.id, mom: mom.id };
}
const stars = async (id: string) => (await db.select().from(schema.members).where(eq(schema.members.id, id)))[0].stars;
const newTask = async (f: { P: Ctx }, memberId: string, extra: Record<string, unknown> = {}) =>
  ((await runAction(db, f.P, { action: "createTask", title: "Make bed", memberId, points: 3, category: "chore", repeat: "daily", ...extra })) as { id: string }).id;

before(async () => {
  db = getDb();
  await migrate(db, { migrationsFolder: "./drizzle" });
});
after(async () => {
  getClient().close();
  const { rmSync } = await import("node:fs");
  rmSync(`./data/test-${process.pid}.db`, { force: true });
});

describe("accounts and sign-in", () => {
  it("creates a family and checks the password", async () => {
    await createFamily(db, { email: "Sam@Example.com ", password: "longenough", name: "Sam", familyName: "Sams", pin: "9999" });
    assert.ok(await checkLogin(db, "sam@example.com", "longenough"));
    assert.equal(await checkLogin(db, "sam@example.com", "wrong-password"), null);
    assert.equal(await checkLogin(db, "nobody@example.com", "longenough"), null);
  });
  it("rejects a duplicate email, short passwords, and bad PINs", async () => {
    await rejects(createFamily(db, { email: "sam@example.com", password: "longenough", name: "S", familyName: "F", pin: "1234" }), 409);
    await rejects(createFamily(db, { email: "x@example.com", password: "short", name: "S", familyName: "F", pin: "1234" }), 400);
    await rejects(createFamily(db, { email: "y@example.com", password: "longenough", name: "S", familyName: "F", pin: "12" }), 400);
  });
  it("hashes secrets so they can't be read back", async () => {
    const h = await hashSecret("1234");
    assert.ok(!h.includes("1234"));
    assert.ok(await verifySecret("1234", h));
    assert.ok(!(await verifySecret("1235", h)));
  });
  it("pairs a shared screen with a code that works once", async () => {
    const f = await makeFamily();
    const { code } = await createPairingCode(db, f.familyId);
    assert.equal(await claimPairingCode(db, "ZZZZZZ", "x"), null);
    const claimed = await claimPairingCode(db, code.toLowerCase(), "Kitchen");
    assert.ok(claimed);
    assert.equal(await claimPairingCode(db, code, "again"), null);
  });
  it("slows guessing down, more each time, without locking forever", async () => {
    const key = `test:${counter}`;
    for (let i = 0; i < 4; i++) assert.equal((await recordFailure(db, key, POLICIES.pin)).lockedMs, 0);
    const fifth = await recordFailure(db, key, POLICIES.pin);
    assert.equal(fifth.lockedMs, 60_000);
    assert.ok((await lockedFor(db, key)) > 0);
    for (let i = 0; i < 4; i++) await recordFailure(db, key, POLICIES.pin);
    assert.equal((await recordFailure(db, key, POLICIES.pin)).lockedMs, 120_000);
  });
});

describe("chores and stars", () => {
  it("gives stars on completion and takes them back on undo, and keeps the count and dates right", async () => {
    const f = await makeFamily();
    const t = await newTask(f, f.ann);
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true });
    assert.equal(await stars(f.ann), 3);
    let [row] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t));
    assert.equal(row.timesCompleted, 1);
    assert.ok(row.completed && row.completedBy === f.ann && row.lastCompletedDate);

    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true }); // tapping again changes nothing
    assert.equal(await stars(f.ann), 3);

    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: false });
    assert.equal(await stars(f.ann), 0);
    [row] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t));
    assert.equal(row.timesCompleted, 0);
    assert.ok(!row.completed);
    assert.equal(row.lastCompletedDate, null);
  });
  it("restores the previous completion date when a completion is undone", async () => {
    const f = await makeFamily();
    const t = await newTask(f, f.ann);
    await db.update(schema.tasks).set({ lastCompletedDate: "2020-01-01", timesCompleted: 5 }).where(eq(schema.tasks.id, t));
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true });
    let [row] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t));
    assert.equal(row.timesCompleted, 6);
    assert.equal(row.prevCompletedDate, "2020-01-01");
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: false });
    [row] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t));
    assert.equal(row.lastCompletedDate, "2020-01-01");
    assert.equal(row.timesCompleted, 5);
  });
  it("never gives a parent stars", async () => {
    const f = await makeFamily();
    const t = await newTask(f, f.mom, { points: undefined });
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true });
    assert.equal(await stars(f.mom), 0);
    const [t2] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t));
    assert.equal(t2.points, 0);
    assert.ok(t2.completed);
  });
  it("lets anyone grab an up-for-grabs chore, once", async () => {
    const f = await makeFamily();
    const t = ((await runAction(db, f.P, { action: "createTask", title: "Wash the car", grab: true, points: 5, category: "chore" })) as { id: string }).id;
    await rejects(runAction(db, f.D, { action: "completeTask", taskId: t, completed: true }), 400); // must say who
    await runAction(db, f.D, { action: "claimChore", taskId: t, kidId: f.ben });
    assert.equal(await stars(f.ben), 5);
    await rejects(runAction(db, f.D, { action: "claimChore", taskId: t, kidId: f.ann }), 409);
    const hub = await buildHub(db, f.D);
    const task = hub.tasks.find((x) => x.id === t)!;
    assert.ok(task.grab && task.completed && task.completedById === f.ben && task.assigneeId === "");
    // undoing it puts the chore back up for grabs and takes the stars back
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: false });
    assert.equal(await stars(f.ben), 0);
    await runAction(db, f.D, { action: "claimChore", taskId: t, kidId: f.ann });
    assert.equal(await stars(f.ann), 5);
  });
  it("starts a new day: repeating chores reset, finished one-offs stay done", async () => {
    const f = await makeFamily();
    const daily = await newTask(f, f.ann);
    const once = await newTask(f, f.ann, { repeat: "none" });
    await runAction(db, f.D, { action: "completeTask", taskId: daily, completed: true });
    await runAction(db, f.D, { action: "completeTask", taskId: once, completed: true });
    await db.update(schema.tasks).set({ lastCompletedDate: "2020-01-01" }).where(eq(schema.tasks.familyId, f.familyId));
    const hub = await buildHub(db, f.D);
    assert.equal(hub.tasks.find((t) => t.id === daily)!.completed, false);
    assert.equal(hub.tasks.find((t) => t.id === once)!.completed, true);
  });
  it("hides private reminders from shared screens until a parent unlocks", async () => {
    const f = await makeFamily();
    const t = await newTask(f, f.mom, { isPrivate: true, repeat: "none", title: "Buy a surprise gift" });
    assert.ok(!(await buildHub(db, f.D)).tasks.some((x) => x.id === t));
    assert.ok((await buildHub(db, f.P)).tasks.some((x) => x.id === t));
  });
});

describe("rewards", () => {
  async function setup(combinable: boolean, cost = 10) {
    const f = await makeFamily();
    await db.update(schema.members).set({ stars: 20 }).where(eq(schema.members.familyId, f.familyId));
    const r = ((await runAction(db, f.P, { action: "createReward", title: "Movie", cost, combinable })) as { id: string }).id;
    return { ...f, r };
  }
  it("pools stars into a shared jar and earns the reward when it fills", async () => {
    const f = await setup(true);
    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 6 });
    assert.equal(await stars(f.ann), 14);
    const done = (await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ben, amount: 4 })) as { claimed: boolean; redemptionId: string };
    assert.ok(done.claimed && done.redemptionId);
    assert.equal(await stars(f.ben), 16);
    const hub = await buildHub(db, f.D);
    assert.equal(hub.contributions.length, 0); // the jar was used up
    assert.equal(hub.redemptions.length, 1);
    assert.match(hub.redemptions[0].details, /Ann 6★/);
  });
  it("lets each kid earn their own copy of a solo reward", async () => {
    const f = await setup(false);
    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 5 });
    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ben, amount: 10 }); // Ben fills his own
    const hub = await buildHub(db, f.D);
    assert.equal(hub.redemptions.length, 1);
    assert.equal(hub.contributions.length, 1); // Ann's progress is untouched
  });
  it("rejects deposits that are too big or more than the kid has", async () => {
    const f = await setup(true);
    await rejects(runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 11 }), 409);
    await db.update(schema.members).set({ stars: 2 }).where(eq(schema.members.id, f.ann));
    await rejects(runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 3 }), 409);
  });
  it("gives stars back when they're taken out of a jar", async () => {
    const f = await setup(true);
    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 5 });
    const c = (await db.select().from(schema.contributions).where(eq(schema.contributions.familyId, f.familyId)))[0];
    await runAction(db, f.D, { action: "withdraw", contributionId: c.id });
    assert.equal(await stars(f.ann), 20);
  });
  it("revokes an earned reward, with or without a refund, but not one already given", async () => {
    const f = await setup(true);
    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 10 });
    let red = (await buildHub(db, f.D)).redemptions[0];
    await runAction(db, f.P, { action: "revokeRedemption", id: red.id, refund: true });
    assert.equal(await stars(f.ann), 20);
    assert.equal((await buildHub(db, f.D)).redemptions.length, 0);

    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 10 });
    red = (await buildHub(db, f.D)).redemptions[0];
    await runAction(db, f.P, { action: "revokeRedemption", id: red.id, refund: false });
    assert.equal(await stars(f.ann), 10);

    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 10 });
    red = (await buildHub(db, f.D)).redemptions[0];
    await runAction(db, f.P, { action: "fulfill", redemptionId: red.id });
    await rejects(runAction(db, f.P, { action: "revokeRedemption", id: red.id, refund: true }), 409);
  });
  it("lets a parent overwrite stars and jar amounts from the admin page", async () => {
    const f = await setup(true, 100);
    await runAction(db, f.P, { action: "setStars", memberId: f.ann, stars: 42 });
    assert.equal(await stars(f.ann), 42);
    await runAction(db, f.P, { action: "addContribution", rewardId: f.r, memberId: f.ann, amount: 30 });
    assert.equal(await stars(f.ann), 42); // a jar change doesn't touch the kid's own balance
    const admin = await buildAdmin(db, f.P);
    assert.equal(admin.jars.length, 1);
    await runAction(db, f.P, { action: "setContribution", id: admin.jars[0].id, amount: 55 });
    assert.equal((await buildAdmin(db, f.P)).jars[0].amount, 55);
    await runAction(db, f.P, { action: "setContribution", id: admin.jars[0].id, amount: 0 });
    assert.equal((await buildAdmin(db, f.P)).jars.length, 0);
    await runAction(db, f.P, { action: "addContribution", rewardId: f.r, memberId: f.ben, amount: 100 }); // fills it
    assert.equal((await buildAdmin(db, f.P)).toGive.length, 1);
  });
  it("won't change a reward's cost below what's saved, or delete one with stars in it", async () => {
    const f = await setup(true, 50);
    await runAction(db, f.D, { action: "deposit", rewardId: f.r, kidId: f.ann, amount: 20 });
    await rejects(runAction(db, f.P, { action: "updateReward", id: f.r, cost: 10 }), 409);
    await rejects(runAction(db, f.P, { action: "deleteReward", id: f.r }), 409);
  });
});

describe("recently completed chores (admin undo)", () => {
  it("lists recent completions and undoes one, taking back its stars", async () => {
    const f = await makeFamily();
    const t = await newTask(f, f.ann);
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true });
    const admin = await buildAdmin(db, f.P);
    assert.equal(admin.recent.length, 1);
    await runAction(db, f.P, { action: "undoCompletion", completionId: admin.recent[0].id });
    assert.equal(await stars(f.ann), 0);
    assert.equal((await buildAdmin(db, f.P)).recent.length, 0);
    const hub = await buildHub(db, f.D);
    assert.equal(hub.tasks.find((x) => x.id === t)!.completed, false); // it's open again
    await rejects(runAction(db, f.P, { action: "undoCompletion", completionId: admin.recent[0].id }), 404); // can't undo twice
  });
  it("undoes an older completion without reopening today's", async () => {
    const f = await makeFamily();
    const t = await newTask(f, f.ann);
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true });
    const [old] = await db.select().from(schema.taskCompletions).where(eq(schema.taskCompletions.taskId, t));
    // pretend that completion happened yesterday and the chore has since been done again today
    await db.update(schema.taskCompletions).set({ date: "2020-01-01" }).where(eq(schema.taskCompletions.id, old.id));
    await db.update(schema.tasks).set({ completed: false, completedBy: null }).where(eq(schema.tasks.id, t)); // the nightly reset
    await runAction(db, f.D, { action: "completeTask", taskId: t, completed: true });
    const before = await stars(f.ann);
    await runAction(db, f.P, { action: "undoCompletion", completionId: old.id });
    assert.equal(await stars(f.ann), before - 3);
    const [task] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, t));
    assert.ok(task.completed); // today's completion stands
  });
});

describe("families stay separate and permissions are enforced", () => {
  it("won't let one family touch another's data", async () => {
    const a = await makeFamily();
    const b = await makeFamily();
    const taskA = await newTask(a, a.ann);
    const rewardA = ((await runAction(db, a.P, { action: "createReward", title: "X", cost: 5, combinable: true })) as { id: string }).id;
    await rejects(runAction(db, b.D, { action: "completeTask", taskId: taskA, completed: true }), 404);
    await rejects(runAction(db, b.P, { action: "deleteTask", id: taskA }), 404);
    await rejects(runAction(db, b.P, { action: "updateTask", id: taskA, title: "hacked" }), 404);
    await rejects(runAction(db, b.D, { action: "deposit", rewardId: rewardA, kidId: b.ann, amount: 1 }), 404);
    await rejects(runAction(db, b.P, { action: "setStars", memberId: a.ann, stars: 99 }), 404);
    await rejects(runAction(db, b.P, { action: "createTask", title: "t", memberId: a.ann, points: 1 }), 404); // can't assign to their kid
    assert.equal(await stars(a.ann), 0);
    const hubB = await buildHub(db, b.D);
    assert.ok(!hubB.tasks.some((t) => t.id === taskA));
    assert.ok(!hubB.kids.some((k) => k.id === a.ann));
    assert.equal(hubB.rewards.length, 0);
  });
  it("only lets parents make parent-level changes", async () => {
    const f = await makeFamily();
    for (const action of ["createTask", "updateTask", "deleteTask", "createReward", "setStars", "revokeRedemption", "undoCompletion", "updateSettings", "addMember", "removeMember", "fulfill", "saveMeals"]) {
      await rejects(runAction(db, f.D, { action }), 403);
    }
    await rejects(runAction(db, f.D, { action: "nonsense" }), 400);
  });
  it("checks input", async () => {
    const f = await makeFamily();
    await rejects(runAction(db, f.P, { action: "createTask", title: "", memberId: f.ann, points: 1 }), 400);
    await rejects(runAction(db, f.P, { action: "createTask", title: "ok", memberId: f.ann, points: 0 }), 400);
    await rejects(runAction(db, f.P, { action: "createReward", title: "r", cost: -1 }), 400);
    await rejects(runAction(db, f.P, { action: "saveMeals", items: [{ date: "2026-13-45" }] }), 400);
    await rejects(runAction(db, f.P, { action: "createTask", title: "x", memberId: f.ann, points: 1, imageUrl: "https://evil.example.com/a.jpg" }), 400); // only Pixabay pictures
  });
  it("lets a parent change the PIN and settings", async () => {
    const f = await makeFamily();
    await runAction(db, f.P, { action: "updateSettings", pin: "5678", timezone: "America/New_York", weatherLat: 40.7, weatherLon: -74, icalUrls: ["webcal://example.com/c.ics"] });
    const [fam] = await db.select().from(schema.families).where(eq(schema.families.id, f.familyId));
    assert.ok(await verifySecret("5678", fam.pinHash));
    assert.deepEqual(JSON.parse(fam.icalUrls), ["https://example.com/c.ics"]);
    await rejects(runAction(db, f.P, { action: "updateSettings", timezone: "Not/AZone" }), 400);
    await rejects(runAction(db, f.P, { action: "updateSettings", pin: "12" }), 400);
    await rejects(runAction(db, f.P, { action: "updateSettings", icalUrls: ["http://insecure.example.com/c.ics"] }), 400);
  });
});

describe("meals, shopping and people", () => {
  it("saves, edits and clears meals by day", async () => {
    const f = await makeFamily();
    const r1 = (await runAction(db, f.P, { action: "saveMeals", items: [{ date: "2026-05-01", dinner: "Tacos" }] })) as { created: Record<string, string> };
    assert.ok(r1.created["2026-05-01"]);
    await runAction(db, f.P, { action: "saveMeals", items: [{ date: "2026-05-01", dinner: "Pizza", lunch: "Soup" }] });
    assert.equal((await buildHub(db, f.D)).meals[0].dinner, "Pizza");
    await runAction(db, f.P, { action: "saveMeals", items: [{ date: "2026-05-01" }] });
    assert.equal((await buildHub(db, f.D)).meals.length, 0);
  });
  it("tracks grocery items and the day they were checked", async () => {
    const f = await makeFamily();
    const { id } = (await runAction(db, f.D, { action: "addShopping", item: "Milk", category: "Costco" })) as { id: string };
    await runAction(db, f.D, { action: "updateShopping", id, item: "Milk", category: "Costco", quantity: 2, note: "whole" });
    await runAction(db, f.D, { action: "toggleShopping", id, checked: true });
    const item = (await buildHub(db, f.D)).shopping[0];
    assert.ok(item.checked && item.checkedDate && item.quantity === 2 && item.note === "whole");
  });
  it("won't remove a kid who has stars in a jar, and removes their tasks when they go", async () => {
    const f = await makeFamily();
    await db.update(schema.members).set({ stars: 10 }).where(eq(schema.members.id, f.ann));
    const r = ((await runAction(db, f.P, { action: "createReward", title: "R", cost: 50, combinable: true })) as { id: string }).id;
    await runAction(db, f.D, { action: "deposit", rewardId: r, kidId: f.ann, amount: 5 });
    await rejects(runAction(db, f.P, { action: "removeMember", id: f.ann }), 409);
    const t = await newTask(f, f.ben);
    await runAction(db, f.P, { action: "removeMember", id: f.ben });
    assert.ok(!(await buildHub(db, f.P)).tasks.some((x) => x.id === t));
  });
});
