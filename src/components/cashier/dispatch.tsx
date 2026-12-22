"use client"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { LiveBadge } from "@/components/staff/elapsed"
import { useLiveQueue } from "@/components/staff/live-queue"
import { SoundToggle } from "@/components/staff/sound"
import type { UserRole } from "@/generated/prisma/client"
import { useNow } from "@/hooks/use-now"
import { isTerminal } from "@/lib/order/status"

import { fetchDispatchQueue } from "./actions"
import { OrderCard } from "./order-card"
import { OrderViews } from "./order-views"
import type { CashierOrder, RiderOption } from "./types"

type Lane = "awaiting" | "onTheWay" | "coming" | "done"

export function dispatchLane(o: Pick<CashierOrder, "status" | "dispatchedAt">): Lane {
  if (isTerminal(o.status)) return "done"
  if (o.status !== "READY") return "coming"
  return o.dispatchedAt ? "onTheWay" : "awaiting"
}

const LANES: Lane[] = ["awaiting", "onTheWay", "coming", "done"]

/** Deliveries only: what can leave now, what is out, what is coming. */
export function DispatchContent({ lang, initial, riders, role }: { lang: Locale; initial: CashierOrder[]; riders: RiderOption[]; role: UserRole }) {
  const dict = useDictionary()
  const t = dict?.cashier?.dispatchView
  const now = useNow()
  const { orders, offline, fresh, acknowledge, refresh } = useLiveQueue(initial, () => fetchDispatchQueue(lang), {
    waiting: (list) => list.filter((o) => dispatchLane(o) === "awaiting").length,
  })

  return (
    <main id="main-content" className="mx-auto max-w-7xl px-4 py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title ?? "Dispatch"}</h1>
        <div className="flex items-center gap-2">
          <SoundToggle />
          <LiveBadge offline={offline} />
        </div>
      </div>
      <OrderViews lang={lang} role={role} active="dispatch" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {LANES.map((lane) => {
          const list = orders.filter((o) => dispatchLane(o) === lane)
          if (lane === "done") list.reverse()
          return (
            <section key={lane} className="space-y-3" aria-label={t?.[lane]} data-testid={`dispatch-${lane}`}>
              <h2 className="flex items-center justify-between text-sm font-semibold sm:text-sm lg:text-sm">
                {t?.[lane]}
                <span className="rounded-full bg-background px-2 py-0.5 text-xs tabular-nums">{list.length}</span>
              </h2>
              {list.length === 0 && <p className="rounded-2xl border border-dashed bg-background/60 px-4 py-6 text-center text-sm">{t?.empty}</p>}
              {list.map((order) => (
                <div key={order.id} onPointerDown={() => acknowledge(order.id)}>
                  <OrderCard order={order} now={now} isFresh={fresh.has(order.id)} onChanged={refresh} riders={riders} lang={lang} role={role} />
                </div>
              ))}
            </section>
          )
        })}
      </div>
    </main>
  )
}
