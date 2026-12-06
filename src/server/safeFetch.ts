import { lookup } from "dns/promises";
import { isIP } from "net";
import { HttpError } from "./http";

/**
 * Fetching a web address a family typed in (like a calendar link) from our own server could be abused to reach
 * things on our private network. These checks make sure it's an ordinary public https address.
 */

function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::" || v.startsWith("fe80") || v.startsWith("fc") || v.startsWith("fd")) return true;
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  const [a, b] = ip.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, "That isn't a valid web address.");
  }
  if (url.protocol !== "https:") throw new HttpError(400, "Only https:// addresses can be used.");
  const host = url.hostname;
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") || isIP(host)) throw new HttpError(400, "That address can't be used.");
  const addresses = await lookup(host, { all: true }).catch(() => []);
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) throw new HttpError(400, "That address can't be used.");
  return url;
}

/** Downloads text from a public https address, following a few redirects and re-checking each one. */
export async function fetchPublicText(raw: string, opts: { timeoutMs?: number; maxBytes?: number } = {}): Promise<string> {
  const { timeoutMs = 8000, maxBytes = 5 * 1024 * 1024 } = opts;
  let url = await assertPublicHttpsUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const res = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = await assertPublicHttpsUrl(new URL(res.headers.get("location") as string, url).toString());
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    if (text.length > maxBytes) throw new Error("Response too large");
    return text;
  }
  throw new Error("Too many redirects");
}
