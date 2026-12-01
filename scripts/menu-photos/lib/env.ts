/**
 * Per-restaurant production values from the macOS Keychain (same names as
 * scripts/cf-keychain-env.sh): `cf-food-<VAR>` for charles, `cf-food-<restaurant>-<VAR>`
 * for the rest. Values are never printed.
 */
import { execFileSync } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

export const keychainPrefix = (restaurant: string) =>
  restaurant === "charles" ? "cf-food-" : `cf-food-${restaurant}-`;

export function keychain(restaurant: string, name: string): string | undefined {
  try {
    const v = execFileSync("security", ["find-generic-password", "-s", keychainPrefix(restaurant) + name, "-w"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).replace(/\s+$/, "");
    return v || undefined;
  } catch {
    return undefined;
  }
}

export const S3_PREFIX = (restaurant: string) => (restaurant === "charles" ? "charles-burgers/menu" : `${restaurant}/menu`);
export const packDir = (restaurant: string) => join(homedir(), "media", "food", restaurant, "pack");
export const expandHome = (p: string) => (p.startsWith("~") ? join(homedir(), p.slice(1)) : p);

export function assertRestaurant(r: string | undefined): string {
  if (!r || !/^[a-z0-9-]+$/.test(r)) throw new Error("restaurant must be lowercase letters, digits or hyphens");
  return r;
}

/** Point process.env at the restaurant's database, then import `db`. Read-only unless the caller writes. */
export async function loadDb(restaurant: string) {
  const url = keychain(restaurant, "DATABASE_URL");
  if (!url) throw new Error(`no Keychain entry ${keychainPrefix(restaurant)}DATABASE_URL`);
  process.env.DATABASE_URL = url;
  process.env.DATABASE_URL_ADAPTER = "neon";
  return (await import("../../../src/lib/db")).db;
}
