import "server-only"

import { getCashierQueue } from "@/components/cashier/queries"
import type { CashierOrder } from "@/components/cashier/types"
import type { Locale } from "@/components/internationalization/config"
import { refreshRecentPendingAttempts } from "@/components/order/payment/settle"
import { ok, type ActionResponse } from "@/lib/action-response"

/**
 * The cashier's live queue: active orders + today's finished ones. Also
 * settles MoMo prompts the guest answered after closing their tab — not
 * awaited, so an MTN hiccup never slows the poll; the next poll shows it.
 */
export async function fetchQueue(locale: Locale, options?: Parameters<typeof getCashierQueue>[1]): Promise<ActionResponse<CashierOrder[]>> {
  void refreshRecentPendingAttempts().catch((error) => console.error("[cashier] momo refresh failed", error))
  return ok(await getCashierQueue(locale, options))
}
