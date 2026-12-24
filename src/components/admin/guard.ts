import "server-only"

import { revalidatePath, revalidateTag } from "next/cache"

import { getStaffSession, type StaffSession } from "@/lib/auth"
import { MENU_TAG, RESTAURANT_TAG } from "@/lib/cache-tags"
import { rolesWith, type Permission } from "@/lib/permissions"
import { assertRateLimit, RateLimitError, type RateLimitTier } from "@/lib/rate-limit"

/** Admin action preamble: a role with `permission` + per-user rate limit. */
export async function adminGuard(permission: Permission, tier: RateLimitTier = "mutation"): Promise<{ session: StaffSession } | { error: "FORBIDDEN" | "RATE_LIMITED" }> {
  const session = await getStaffSession(rolesWith(permission))
  if (!session) return { error: "FORBIDDEN" }
  try {
    await assertRateLimit(tier, session.user.id)
  } catch (error) {
    if (error instanceof RateLimitError) return { error: "RATE_LIMITED" }
    throw error
  }
  return { session }
}

/**
 * Menu and settings feed every customer page — refresh the whole tree. The
 * cached menu and settings expire at once ({ expire: 0 }: never served stale),
 * so a sold-out toggle reaches the next guest, not one five minutes later.
 */
export function revalidateAll() {
  revalidateTag(MENU_TAG, { expire: 0 })
  revalidateTag(RESTAURANT_TAG, { expire: 0 })
  revalidatePath("/", "layout")
}
