import { eq } from "drizzle-orm";
import { type Db, schema } from "@/db";
import { hashSecret, normalizeEmail, validEmail, validPin, verifySecret } from "./auth";
import { HttpError } from "./http";
import { str, validTimezone } from "./validate";

/**
 * Creates a family with its first parent. The parent also appears on the board as a person (so they can have
 * their own reminders and chores), but doesn't earn stars.
 */
export async function createFamily(
  db: Db,
  input: { email: string; password: string; name: string; familyName: string; pin: string; timezone?: string }
) {
  const email = normalizeEmail(input.email);
  if (!validEmail(email)) throw new HttpError(400, "Enter a valid email address.");
  if (typeof input.password !== "string" || input.password.length < 8 || input.password.length > 200) {
    throw new HttpError(400, "The password must be at least 8 characters.");
  }
  if (!validPin(input.pin)) throw new HttpError(400, "The family PIN must be 4 to 8 digits.");
  const name = str(input.name, "Your name", { max: 40 });
  const familyName = str(input.familyName, "Family name", { max: 60 });
  const timezone = input.timezone && validTimezone(input.timezone) ? input.timezone : "America/Denver";

  const [existing] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, email)).limit(1);
  if (existing) throw new HttpError(409, "There's already an account with that email. Try signing in.");

  const [passwordHash, pinHash] = await Promise.all([hashSecret(input.password), hashSecret(input.pin)]);
  return db.transaction(async (tx) => {
    const [family] = await tx.insert(schema.families).values({ name: familyName, timezone, pinHash }).returning({ id: schema.families.id });
    const [user] = await tx.insert(schema.users).values({ familyId: family.id, email, name, passwordHash }).returning({ id: schema.users.id });
    await tx.insert(schema.members).values({ familyId: family.id, kind: "parent", name, color: "purple", sortOrder: 0 });
    return { familyId: family.id, userId: user.id };
  });
}

/** Checks an email and password. Always takes about the same time, so it doesn't reveal which emails have accounts. */
export async function checkLogin(db: Db, emailRaw: string, password: string) {
  const email = normalizeEmail(emailRaw);
  const [user] = await db.select().from(schema.users).where(eq(schema.users.email, email)).limit(1);
  // Compare against a dummy hash when there's no such user, so the timing is the same.
  const stored = user?.passwordHash ?? "scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";
  const good = await verifySecret(typeof password === "string" ? password : "", stored);
  return good && user ? user : null;
}
