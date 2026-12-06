import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/libsql/migrator";
import { getClient, getDb, schema, type Db } from "@/db";
import { importAirtable, isoDate, parseCsv } from "../../scripts/import-airtable";
import { createFamily } from "./accounts";
import { buildHub } from "./hub";

process.env.TURSO_DATABASE_URL = `file:./data/test-import-${process.pid}.db`;
let db: Db;

before(async () => {
  db = getDb();
  await migrate(db, { migrationsFolder: "./drizzle" });
});
after(async () => {
  getClient().close();
  rmSync(`./data/test-import-${process.pid}.db`, { force: true });
});

describe("Airtable CSV import", () => {
  it("reads quotes, commas, line breaks and a byte-order mark", () => {
    const rows = parseCsv('﻿Item,Description\r\n"Eggs, large","line one\nline two"\r\nMilk,\r\n');
    assert.deepEqual(rows, [
      { Item: "Eggs, large", Description: "line one\nline two" },
      { Item: "Milk", Description: "" },
    ]);
  });
  it("understands Airtable date formats", () => {
    assert.equal(isoDate("11/15/2026"), "2026-11-15");
    assert.equal(isoDate("2026-11-15"), "2026-11-15");
    assert.equal(isoDate("1/2/2027"), "2027-01-02");
    assert.equal(isoDate(""), null);
  });

  it("brings over kids, chores, jars, rewards, meals, groceries and dates, matching by name", async () => {
    const dir = mkdtempSync(join(tmpdir(), "airtable-"));
    const w = (name: string, text: string) => writeFileSync(join(dir, name), text);
    w("Kids-Grid view.csv", "Name,Stars,Color,Photo,Order\nDavid,14,blue,,1\nWesley,5,red,data:image/jpeg;base64,AAAA,2\n");
    w("Tasks-Grid view.csv", [
      "Title,Assignee,AssigneeId,Category,Points,Completed,Repeat,RepeatDays,LastCompletedDate,PrevCompletedDate,TimesCompleted,Priority,Icon,ImageURL",
      "Make bed,David,recAAAAAAAAAAAA,chore,2,checked,Daily,,11/15/2026,11/14/2026,12,3,🛏️,",
      "Math,wesley ,recBBBBBBBBBBBB,task,1,,None,,,,0,,,pic.jpg (https://x/y.jpg)",
      "Orphan,Nobody,,chore,1,,None,,,,0,,,",
    ].join("\n"));
    w("Rewards-Grid view.csv", "Title,Cost,Icon,Combinable,ImageURL\nExcavator,200,🚜,checked,\nCandy,1,🍬,,\n");
    w("Contributions-Grid view.csv", [
      "Reward,RewardName,Kid,KidName,Amount,Claimed",
      "recQQQQQQQQQQQ,Excavator,recAAAAAAAAAAAA,David,10,",
      "recQQQQQQQQQQQ copy,Excavator,recBBBBBBBBBBBB,Wesley,24,", // a duplicated row: matched by its readable names
      "Excavator,,David,,9,", // typed by hand with names only
      "recZZZZZZZZZZZ,Candy,recAAAAAAAAAAAA,David,1,checked",
      "recGone,Deleted reward,recAAAAAAAAAAAA,David,5,",
    ].join("\n"));
    w("Redemptions-Grid view.csv", "Reward,Kids,Details,Cost,Date,Fulfilled,FulfilledDate\nCandy,David,David 1★,1,11/13/2026,checked,11/14/2026\nWatch tv,Wesley,Wesley 5★,5,11/12/2026,,\n");
    w("Meals-Grid view.csv", "Day,Breakfast,Lunch,Dinner,Date\n,Eggs,,Tacos,11/16/2026\nMonday,,,Pizza,\n,,,,\n");
    w("Shopping-Grid view.csv", 'Item,Category,Checked,Description,Quantity,CheckedDate\nAir Filter,Home Depot,,"Same size, last time",2,\nMilk,Grocery,checked,,,11/15/2026\n');
    w("Countdowns-Grid view.csv", "Name,Date,Repeats,Icon\nWesley birthday,12/02/2019,checked,🎂\nBad row,,,\n");

    const { familyId } = await createFamily(db, { email: "imp@example.com", password: "password123", name: "Mom", familyName: "Imp", pin: "1234" });

    // a dry run changes nothing
    const dry = await importAirtable(db, familyId, dir, { dryRun: true });
    assert.equal(dry.counts.kids, 2);
    assert.equal((await db.select().from(schema.tasks).where(eq(schema.tasks.familyId, familyId))).length, 0);

    const res = await importAirtable(db, familyId, dir);
    assert.deepEqual(res.counts, { kids: 2, tasks: 2, rewards: 2, contributions: 4, redemptions: 2, meals: 2, shopping: 2, countdowns: 1 });
    assert.equal(res.warnings.length, 2); // the orphan chore and the deleted reward's jar
    assert.ok(res.warnings.some((x) => x.includes("Orphan")));

    const hub = await buildHub(db, { familyId, level: "parent", userId: "u" });
    assert.deepEqual(hub.kids.map((k) => [k.name, k.stars]), [["David", 14], ["Wesley", 5]]);
    const bed = hub.tasks.find((t) => t.title === "Make bed")!;
    // It was done on an old date, so the daily reset has (correctly) made it "to do" again today.
    assert.ok(!bed.completed && bed.repeat === "daily" && bed.priority === 3 && bed.category === "chore" && bed.icon === "🛏️");
    const [bedRow] = await db.select().from(schema.tasks).where(eq(schema.tasks.id, bed.id));
    assert.equal(bedRow.timesCompleted, 12); // the running total carried over
    assert.equal(bedRow.prevCompletedDate, "2026-11-14");
    assert.equal(hub.tasks.find((t) => t.title === "Math")!.assignee, "Wesley"); // "wesley " matched by name
    assert.equal(hub.contributions.reduce((s, c) => s + c.amount, 0), 10 + 24 + 9); // the copy row and the typed row both count
    assert.equal(hub.redemptions.find((r) => r.reward === "Candy")!.fulfilledDate, "2026-11-14");
    assert.equal(hub.meals.find((m) => m.date === "2026-11-16")!.dinner, "Tacos");
    assert.equal(hub.meals.find((m) => m.day === "Monday")!.dinner, "Pizza");
    assert.equal(hub.shopping.find((s) => s.item === "Air Filter")!.quantity, 2);
    assert.equal(hub.shopping.find((s) => s.item === "Milk")!.checkedDate, "2026-11-15");
    assert.equal(hub.countdowns[0].date, "2019-12-02");

    // importing twice would double everything, so it refuses
    await assert.rejects(importAirtable(db, familyId, dir), /already has kids/);
    rmSync(dir, { recursive: true, force: true });
    void and;
  });
});
