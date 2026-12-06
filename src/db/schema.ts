import { sql } from "drizzle-orm";
import { blob, index, integer, real, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

/**
 * The whole database, one shared set of tables for every family. Every family-owned row carries `family_id`,
 * and the data layer always filters by it, so one family can never see another's data.
 *
 * Dates are text "YYYY-MM-DD" (in the family's own timezone); moments in time are integer milliseconds.
 */

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const familyRef = () => text("family_id").notNull().references(() => families.id, { onDelete: "cascade" });
const bool = (name: string, def = false) => integer(name, { mode: "boolean" }).notNull().default(def);
const createdAt = () => integer("created_at").notNull().$defaultFn(() => Date.now());

/* ---------------- Accounts ---------------- */

export const families = sqliteTable("families", {
  id: id(),
  name: text("name").notNull(),
  timezone: text("timezone").notNull().default("America/Denver"),
  /** Hashed family PIN: unlocks the parent screens on a shared device. */
  pinHash: text("pin_hash").notNull(),
  weatherLat: real("weather_lat"),
  weatherLon: real("weather_lon"),
  /** JSON array of calendar (.ics) links. */
  icalUrls: text("ical_urls").notNull().default("[]"),
  createdAt: createdAt(),
});

/** A parent who can sign in with an email and password. */
export const users = sqliteTable(
  "users",
  {
    id: id(),
    familyId: familyRef(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_idx").on(t.email), index("users_family_idx").on(t.familyId)]
);

/** Signed-in browser sessions. Only a hash of the cookie's token is stored. */
export const sessions = sqliteTable(
  "sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    familyId: familyRef(),
    expiresAt: integer("expires_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)]
);

/** Shared devices (like the kitchen iPad) connected with a pairing code. They never hold a parent's password. */
export const devices = sqliteTable(
  "devices",
  {
    id: id(),
    familyId: familyRef(),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: createdAt(),
    lastSeenAt: integer("last_seen_at"),
  },
  (t) => [uniqueIndex("devices_token_idx").on(t.tokenHash), index("devices_family_idx").on(t.familyId)]
);

export const pairingCodes = sqliteTable("pairing_codes", {
  codeHash: text("code_hash").primaryKey(),
  familyId: familyRef(),
  expiresAt: integer("expires_at").notNull(),
  createdAt: createdAt(),
});

/** Counts wrong tries (logins, PINs, pairing codes) so guessing can be slowed down. */
export const throttle = sqliteTable("throttle", {
  key: text("key").primaryKey(),
  count: integer("count").notNull().default(0),
  lockedUntil: integer("locked_until").notNull().default(0),
  updatedAt: integer("updated_at").notNull(),
});

/* ---------------- Family members ---------------- */

/** Kids earn stars. Parents appear on the board with their own reminders and chores, but never earn stars. */
export const members = sqliteTable(
  "members",
  {
    id: id(),
    familyId: familyRef(),
    kind: text("kind", { enum: ["kid", "parent"] }).notNull().default("kid"),
    name: text("name").notNull(),
    color: text("color").notNull().default("blue"),
    /** Small profile picture as a data URL. */
    photo: text("photo"),
    stars: integer("stars").notNull().default(0),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("members_family_idx").on(t.familyId)]
);

/* ---------------- Chores and tasks ---------------- */

export const tasks = sqliteTable(
  "tasks",
  {
    id: id(),
    familyId: familyRef(),
    /** Who it belongs to. Empty for chores that are up for grabs. */
    memberId: text("member_id").references(() => members.id, { onDelete: "cascade" }),
    /** An "up for grabs" chore: anyone can pick it, which assigns it to them and completes it. */
    grab: bool("grab"),
    title: text("title").notNull(),
    category: text("category", { enum: ["school", "chore"] }).notNull().default("school"),
    points: integer("points").notNull().default(1),
    completed: bool("completed"),
    /** Who completed it (matters for up-for-grabs chores). */
    completedBy: text("completed_by").references(() => members.id, { onDelete: "set null" }),
    lastCompletedDate: text("last_completed_date"),
    prevCompletedDate: text("prev_completed_date"),
    timesCompleted: integer("times_completed").notNull().default(0),
    repeat: text("repeat", { enum: ["none", "daily", "weekdays", "custom"] }).notNull().default("none"),
    /** Comma-separated day names for custom repeats, e.g. "Mon,Wed". */
    repeatDays: text("repeat_days").notNull().default(""),
    priority: integer("priority"),
    /** A picture (see the images table). */
    imageId: text("image_id"),
    icon: text("icon"),
    /** For reminders: shows on this day, and stays until done. */
    dueDate: text("due_date"),
    /** Hidden from shared devices until a parent unlocks. */
    isPrivate: bool("is_private"),
    createdAt: createdAt(),
  },
  (t) => [index("tasks_family_idx").on(t.familyId), index("tasks_member_idx").on(t.memberId)]
);

/** One row each time a chore is completed, so recent activity can be reviewed and undone. */
export const taskCompletions = sqliteTable(
  "task_completions",
  {
    id: id(),
    familyId: familyRef(),
    taskId: text("task_id").references(() => tasks.id, { onDelete: "set null" }),
    memberId: text("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
    taskTitle: text("task_title").notNull(),
    /** Stars given for this completion (0 for parents). */
    points: integer("points").notNull().default(0),
    date: text("date").notNull(),
    completedAt: integer("completed_at").notNull(),
    undoneAt: integer("undone_at"),
  },
  (t) => [index("completions_family_date_idx").on(t.familyId, t.date), index("completions_task_idx").on(t.taskId)]
);

/* ---------------- Rewards ---------------- */

export const rewards = sqliteTable(
  "rewards",
  {
    id: id(),
    familyId: familyRef(),
    title: text("title").notNull(),
    cost: integer("cost").notNull(),
    icon: text("icon").notNull().default("🎁"),
    imageId: text("image_id"),
    /** Shared: kids pool stars into one jar. Otherwise each kid earns their own. */
    combinable: bool("combinable", true),
    createdAt: createdAt(),
  },
  (t) => [index("rewards_family_idx").on(t.familyId)]
);

/** Stars a kid has put toward a reward. Claimed ones are history. */
export const contributions = sqliteTable(
  "contributions",
  {
    id: id(),
    familyId: familyRef(),
    rewardId: text("reward_id").notNull().references(() => rewards.id, { onDelete: "cascade" }),
    memberId: text("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull(),
    claimed: bool("claimed"),
    /** The reward earned with this contribution, once the jar filled. */
    redemptionId: text("redemption_id"),
    createdAt: createdAt(),
  },
  (t) => [index("contributions_family_idx").on(t.familyId), index("contributions_reward_idx").on(t.rewardId)]
);

/** A reward that was earned. It stays here until a parent gives it out (or revokes it). */
export const redemptions = sqliteTable(
  "redemptions",
  {
    id: id(),
    familyId: familyRef(),
    rewardId: text("reward_id").references(() => rewards.id, { onDelete: "set null" }),
    rewardTitle: text("reward_title").notNull(),
    /** Readable copies of who earned it and what each put in. */
    kidNames: text("kid_names").notNull().default(""),
    details: text("details").notNull().default(""),
    cost: integer("cost").notNull().default(0),
    date: text("date").notNull(),
    fulfilled: bool("fulfilled"),
    fulfilledDate: text("fulfilled_date"),
    revokedAt: integer("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [index("redemptions_family_idx").on(t.familyId)]
);

/** Every change to a kid's stars, so a balance can always be explained. */
export const starEvents = sqliteTable(
  "star_events",
  {
    id: id(),
    familyId: familyRef(),
    memberId: text("member_id").notNull().references(() => members.id, { onDelete: "cascade" }),
    delta: integer("delta").notNull(),
    reason: text("reason").notNull(),
    refId: text("ref_id"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("star_events_member_idx").on(t.memberId)]
);

/* ---------------- Household lists ---------------- */

export const meals = sqliteTable(
  "meals",
  {
    id: id(),
    familyId: familyRef(),
    /** A specific day. Empty for an old weekday-only default. */
    date: text("date"),
    day: text("day"),
    breakfast: text("breakfast").notNull().default(""),
    lunch: text("lunch").notNull().default(""),
    dinner: text("dinner").notNull().default(""),
  },
  (t) => [index("meals_family_date_idx").on(t.familyId, t.date)]
);

export const shoppingItems = sqliteTable(
  "shopping_items",
  {
    id: id(),
    familyId: familyRef(),
    item: text("item").notNull(),
    category: text("category").notNull().default("Grocery"),
    checked: bool("checked"),
    checkedDate: text("checked_date"),
    quantity: integer("quantity"),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("shopping_family_idx").on(t.familyId)]
);

export const countdowns = sqliteTable(
  "countdowns",
  {
    id: id(),
    familyId: familyRef(),
    name: text("name").notNull(),
    date: text("date").notNull(),
    yearly: bool("yearly"),
    icon: text("icon").notNull().default("📅"),
  },
  (t) => [index("countdowns_family_idx").on(t.familyId)]
);

/* ---------------- Pictures ---------------- */

/**
 * Pictures stored in the database: photos for the photo frame, and the pictures chosen for tasks and rewards.
 * Photos are shrunk before they're saved. (If the amount of photos ever gets large, these can move to file storage.)
 */
export const images = sqliteTable(
  "images",
  {
    id: id(),
    familyId: familyRef(),
    kind: text("kind", { enum: ["frame", "picture"] }).notNull(),
    source: text("source", { enum: ["upload", "google", "pixabay"] }).notNull(),
    mime: text("mime").notNull(),
    data: blob("data", { mode: "buffer" }).notNull(),
    bytes: integer("bytes").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("images_family_kind_idx").on(t.familyId, t.kind)]
);

/** A short-lived "pick photos from Google Photos" session. The access token only lasts about an hour. */
export const googleImports = sqliteTable("google_imports", {
  id: id(),
  familyId: familyRef(),
  accessToken: text("access_token").notNull(),
  pickerSessionId: text("picker_session_id"),
  pickerUri: text("picker_uri"),
  status: text("status", { enum: ["authorized", "picking", "importing", "done", "failed"] }).notNull().default("authorized"),
  /** The photos the person picked (JSON: id, address, type), copied over a few at a time. */
  itemsJson: text("items_json"),
  /** How many of the picked photos have been handled so far. */
  cursor: integer("cursor").notNull().default(0),
  imported: integer("imported").notNull().default(0),
  message: text("message"),
  expiresAt: integer("expires_at").notNull(),
  createdAt: createdAt(),
});

export const nowMs = sql`(unixepoch() * 1000)`;
