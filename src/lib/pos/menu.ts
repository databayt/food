import "server-only"

import type { Locale } from "@/components/internationalization/config"
import { getMenu } from "@/components/order/menu/queries"
import { getRestaurant } from "@/components/restaurant/queries"
import { isMomoApiConfigured } from "@/lib/momo/config"

import type { MenuData } from "./contract"
import { hashDeviceToken } from "./device-auth"

/**
 * What the desktop POS downloads: the same menu the web POS grid gets
 * (`getMenu`: active categories, non-archived items, sold-out kept and
 * flagged) plus the few settings the counter needs. `version` is a stable
 * hash of the payload, so the app can skip an unchanged download.
 */
export async function loadPosMenu(locale: Locale): Promise<MenuData> {
  const [menu, r] = await Promise.all([getMenu(locale), getRestaurant()])
  const settings = {
    restaurant: { name: r.name, address: r.address, phone: r.phone },
    cashEnabled: r.cashEnabled,
    momoEnabled: r.momoEnabled && isMomoApiConfigured(),
    deliveryEnabled: r.deliveryEnabled,
    deliveryFee: r.deliveryFee,
  }
  // Same SHA-256 helper as the device tokens; 32 hex chars is plenty for change detection.
  const version = (await hashDeviceToken(JSON.stringify({ menu, settings }))).slice(0, 32)
  return { version, menu, settings }
}

/** `If-None-Match` carries one or more (possibly weak) quoted versions. */
export function matchesVersion(header: string | null, version: string): boolean {
  if (!header) return false
  return header
    .split(",")
    .map((v) => v.trim().replace(/^W\//, "").replace(/^"|"$/g, ""))
    .some((v) => v === version || v === "*")
}
