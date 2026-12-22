"use client"

import { Price } from "@/components/atom/price"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Elapsed } from "@/components/staff/elapsed"

import type { CashierOrder } from "./types"

/** MoMo orders whose customer hasn't entered the PIN yet. Read only: MTN's answer moves them. */
export function Awaiting({ orders, now }: { orders: CashierOrder[]; now: number }) {
  const dict = useDictionary()
  if (orders.length === 0) return null
  return (
    <section className="mb-4 rounded-2xl border border-dashed bg-background p-3 text-sm" data-testid="awaiting-payment">
      <h2 className="text-sm font-semibold sm:text-sm lg:text-sm">{dict?.cashier?.awaiting ?? "Waiting for MoMo payment"}</h2>
      <p className="text-xs">{dict?.cashier?.awaitingHint}</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {orders.map((o) => (
          <li key={o.id} className="flex items-center gap-2 rounded-full bg-muted px-3 py-1" data-number={o.number}>
            {/* i18n-exempt — order number token */}
            <span className="font-semibold tabular-nums text-foreground">#{o.number}</span>
            <bdi>{o.customerName || dict?.cashier?.walkIn}</bdi>
            <span>{dict?.enums?.fulfillment?.[o.fulfillment]}</span>
            <Price amount={o.total} className="text-foreground" />
            <Elapsed since={o.createdAt} now={now} className="text-xs" />
          </li>
        ))}
      </ul>
    </section>
  )
}
