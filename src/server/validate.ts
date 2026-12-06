import { HttpError } from "./http";

/** Small checks for input from the browser. Anything that doesn't fit is a clear 400 error. */

export function str(v: unknown, name: string, opts: { min?: number; max?: number } = {}): string {
  const { min = 1, max = 200 } = opts;
  if (typeof v !== "string") throw new HttpError(400, `${name} is required.`);
  const s = v.trim();
  if (s.length < min) throw new HttpError(400, `${name} is required.`);
  if (s.length > max) throw new HttpError(400, `${name} is too long (up to ${max} characters).`);
  return s;
}

export function optStr(v: unknown, name: string, max = 500): string | null {
  if (v === undefined || v === null || v === "") return null;
  return str(v, name, { min: 0, max }) || null;
}

export function int(v: unknown, name: string, opts: { min?: number; max?: number } = {}): number {
  const { min = 0, max = 100000 } = opts;
  const n = typeof v === "string" && v.trim() !== "" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n)) throw new HttpError(400, `${name} must be a whole number.`);
  if (n < min || n > max) throw new HttpError(400, `${name} must be between ${min} and ${max}.`);
  return n;
}

export const bool = (v: unknown) => v === true || v === 1 || v === "true";

export function oneOf<T extends string>(v: unknown, list: readonly T[], name: string): T {
  if (typeof v !== "string" || !list.includes(v as T)) throw new HttpError(400, `${name} isn't valid.`);
  return v as T;
}

/** A real calendar date written as YYYY-MM-DD. */
export function dateStr(v: unknown, name: string): string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new HttpError(400, `${name} must be a date.`);
  const d = new Date(`${v}T12:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw new HttpError(400, `${name} must be a real date.`);
  return v;
}

export function validTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
