import "server-only"

import { toLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { db } from "@/lib/db"

import { runAfter } from "./after"
import { orderUpdateText, trackUrl, type OrderUpdateKind } from "./messages"
import { sendWhatsApp } from "./outbox"

/**
 * Tell the guest where their order stands. Best-effort: no phone, no message;
 * a failed send is only logged. Dine-in guests are at the table, so READY is
 * silent for them (and for delivery, whose next message is "on the way").
 */
export async function notifyOrder(orderId: string, kind: OrderUpdateKind): Promise<void> {
  const order = await db.order.findUnique({
    where: { id: orderId },
    select: {
      number: true,
      locale: true,
      publicToken: true,
      customerName: true,
      customerPhone: true,
      fulfillment: true,
      rider: { select: { name: true } },
    },
  })
  if (!order?.customerPhone) return
  if (kind === "ready_pickup" && order.fulfillment !== "PICKUP") return

  const locale = toLocale(order.locale)
  const dict = await getDictionary(locale)
  const text = orderUpdateText(dict.whatsapp, kind, {
    name: order.customerName,
    number: order.number,
    url: trackUrl(locale, order.publicToken),
    rider: order.rider?.name,
  })
  await sendWhatsApp({ phone: order.customerPhone, text, kind: "order_update", orderId })
}

/** Fire-and-forget from a server action or the MoMo settle transaction. */
export function notifyOrderLater(orderId: string, kind: OrderUpdateKind): void {
  runAfter(() => notifyOrder(orderId, kind))
}

/** The update (if any) that entering `status` deserves. */
export function updateForStatus(status: string): OrderUpdateKind | null {
  if (status === "CONFIRMED") return "confirmed"
  if (status === "READY") return "ready_pickup"
  if (status === "COMPLETED") return "completed"
  return null
}
