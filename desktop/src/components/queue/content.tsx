"use client"

import { useEffect, useState } from "react"
import { Bike, BellOff, BellRing, Loader2, Phone, Store } from "lucide-react"
import { toast } from "sonner"

import type { QueueOrder } from "@/lib/contract"
import { cn } from "@/lib/utils"

import { Price } from "../atom/price"
import { useI18n } from "../internationalization/provider"
import { usePrefs } from "../settings/prefs"
import { api } from "../sync/actions"
import { useSync } from "../sync/provider"
import { minutesSince } from "../sync/pure"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog"
import { Button } from "../ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog"
import { Input } from "../ui/input"

type Column = { key: string; statuses: QueueOrder["status"][] }
const COLUMNS: Column[] = [
  { key: "NEW", statuses: ["NEW"] },
  { key: "CONFIRMED", statuses: ["CONFIRMED"] },
  { key: "PREPARING", statuses: ["PREPARING"] },
  { key: "READY", statuses: ["READY"] },
  { key: "DONE", statuses: ["COMPLETED", "CANCELLED"] },
]

const NEXT: Partial<Record<QueueOrder["status"], "CONFIRMED" | "PREPARING" | "READY" | "COMPLETED">> = {
  NEW: "CONFIRMED",
  CONFIRMED: "PREPARING",
  PREPARING: "READY",
  READY: "COMPLETED",
}

type Rider = { id: string; name: string }

/**
 * The live queue (polled by Rust every 5 s): confirm → preparing → ready → done, cancel, and hand a
 * ready delivery to a rider. New orders ring (natively, see `alert`) every 30 s until someone confirms them.
 */
export function QueueContent() {
  const { t } = useI18n()
  const { queue, online, status } = useSync()
  const { prefs, update } = usePrefs()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 15_000)
    return () => window.clearInterval(id)
  }, [])

  const label = (key: string) => (key === "DONE" ? t("cashier.done") : t(`enums.orderStatus.${key}`))
  const inColumn = (c: Column) =>
    (queue ?? [])
      .filter((o) => c.statuses.includes(o.status))
      .sort((a, b) => (c.key === "DONE" ? b.number - a.number : a.placedAt.localeCompare(b.placedAt) || a.number - b.number))

  return (
    <main className="flex h-full flex-col p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">{t("cashier.title")}</h1>
        <div className="flex items-center gap-2">
          {!online && <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">{t("desk.queue.offline")}</span>}
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={() => update({ muted: !prefs.muted })} aria-pressed={prefs.muted} data-testid="queue-mute">
            {prefs.muted ? <BellOff /> : <BellRing />}
            {prefs.muted ? t("staff.soundOff") : t("staff.soundOn")}
          </Button>
        </div>
      </div>
      {queue === null ? (
        <p className="grid flex-1 place-items-center text-muted-foreground">{status?.online === false ? t("desk.queue.needsConnection") : t("common.loading")}</p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-5 gap-3">
          {COLUMNS.map((col) => {
            const list = inColumn(col)
            return (
              <section key={col.key} className="flex min-h-0 flex-col gap-3" aria-label={label(col.key)}>
                <h2 className="flex shrink-0 items-center justify-between text-sm font-semibold">
                  {label(col.key)}
                  <span className={cn("rounded-full px-2 py-0.5 text-xs tabular-nums", col.key === "NEW" && list.length > 0 ? "bg-primary text-primary-foreground" : "bg-background")}>{list.length}</span>
                </h2>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
                  {list.length === 0 ? <p className="rounded-2xl border border-dashed px-3 py-8 text-center text-sm text-muted-foreground">{t("cashier.empty")}</p> : list.map((o) => <OrderCard key={o.id} order={o} now={now} />)}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </main>
  )
}

function OrderCard({ order, now }: { order: QueueOrder; now: number }) {
  const { t, locale } = useI18n()
  const { online, kick, offlineTickets } = useSync()
  const [busy, setBusy] = useState(false)
  const [reason, setReason] = useState("")
  const [riders, setRiders] = useState<Rider[] | null>(null)
  const [pickRider, setPickRider] = useState(false)

  const next = NEXT[order.status]
  const active = order.status !== "COMPLETED" && order.status !== "CANCELLED"
  const isDelivery = order.fulfillment === "DELIVERY"
  const awaitingRider = isDelivery && order.status === "READY" && !order.dispatchedAt
  const minutes = minutesSince(order.placedAt, now)
  const offlineTicket = offlineTickets.get(order.id)
  const errorText = (code: string) => (t(`errors.${code}`) === `errors.${code}` ? t("errors.GENERIC") : t(`errors.${code}`))

  const run = async (action: () => Promise<{ ok: boolean; error?: string }>, success?: string) => {
    setBusy(true)
    try {
      const res = await action()
      if (res.ok) success && toast.success(success)
      else toast.error(errorText(res.error ?? "GENERIC"))
    } finally {
      setBusy(false)
      kick() // refresh the queue now instead of at the next 5 s poll
    }
  }

  const transition = (to: string) =>
    run(async () => {
      const res = await api<{ status: string }>("POST", `/api/pos/orders/${order.id}/status?locale=${locale}`, { to, expectedStatus: order.status })
      return res.ok ? { ok: true } : { ok: false, error: res.error }
    }, t("cashier.updated", { number: order.number }))

  // A till can't cancel: it asks, and a manager decides in the web app.
  const requestCancel = () =>
    run(async () => {
      const res = await api<{ id: string }>("POST", `/api/pos/orders/${order.id}/cancel-request`, { reason })
      return res.ok ? { ok: true } : { ok: false, error: res.error }
    }, t("cashier.cancelRequested"))

  const loadRiders = async () => {
    setPickRider(true)
    if (riders) return
    const res = await api<Rider[]>("GET", "/api/pos/riders")
    if (res.ok) setRiders(res.data)
    else toast.error(errorText(res.error))
  }

  const dispatch = (rider: Rider) =>
    run(async () => {
      const res = await api<{ riderName: string; sent: boolean; fallbackUrl: string | null }>("POST", `/api/pos/orders/${order.id}/dispatch`, { riderId: rider.id, expectedStatus: order.status, lang: locale })
      if (!res.ok) return { ok: false, error: res.error }
      setPickRider(false)
      if (!res.data.sent && res.data.fallbackUrl) {
        const url = res.data.fallbackUrl
        toast.warning(t("desk.queue.notSent", { name: res.data.riderName }), { description: url, duration: 20_000, action: { label: t("desk.queue.copy"), onClick: () => void navigator.clipboard?.writeText(url) } })
      }
      return { ok: true }
    }, t("cashier.dispatched", { number: order.number }))

  const nextLabel = next === "COMPLETED" ? t(isDelivery ? "cashier.delivered" : "cashier.pickedUp") : t(`cashier.actions.${next ?? ""}`)

  return (
    <article className={cn("rounded-2xl border bg-card p-3 shadow-xs", order.status === "NEW" && "ring-2 ring-primary", order.status === "CANCELLED" && "opacity-70")} data-testid="cashier-order" data-number={order.number} data-status={order.status}>
      <header className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-xl font-extrabold tabular-nums">#{order.number}</h3>
          {offlineTicket && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-900" dir="ltr" data-testid="offline-ticket-tag">
              {offlineTicket}
            </span>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 text-xs">
          <span className={cn("tabular-nums", minutes >= 30 ? "font-semibold text-destructive" : minutes >= 15 ? "font-semibold text-amber-600" : "text-muted-foreground")}>{minutes < 1 ? t("staff.justNow") : t("staff.minutesAgo", { minutes })}</span>
          {order.payment && (
            <span className={cn("whitespace-nowrap rounded-full px-2 py-0.5 font-medium", order.payment.status === "PAID" ? "bg-emerald-50 text-emerald-700" : "bg-muted")}>
              {t(`enums.paymentMethod.${order.payment.method}`)} · {t(`enums.paymentStatus.${order.payment.status}`)}
            </span>
          )}
        </div>
      </header>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-semibold">{order.customerName || t("cashier.walkIn")}</span>
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
          {isDelivery ? <Bike className="size-3.5" /> : <Store className="size-3.5" />}
          {t(`enums.fulfillment.${order.fulfillment}`)}
        </span>
        {order.customerPhone && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground" dir="ltr">
            <Phone className="size-3" />
            {order.customerPhone}
          </span>
        )}
      </div>
      {order.deliveryAddress && <p className="mt-1 text-xs text-muted-foreground">{order.deliveryAddress}</p>}
      {order.dispatchedAt && order.status === "READY" && <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-xs font-semibold text-sky-900"><Bike className="size-3.5" />{t("cashier.onTheWay")}</p>}

      <ul className="mt-2 space-y-1.5 border-t pt-2">
        {order.items.map((i) => (
          <li key={i.id} className="flex gap-2 text-sm">
            <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded bg-foreground px-1 text-xs font-bold tabular-nums text-background">{i.quantity}</span>
            <div className="min-w-0">
              <p dir="auto" className="font-semibold leading-tight">{i.name}</p>
              {i.modifiers.length > 0 && <p className="text-xs text-muted-foreground">+ {i.modifiers.join(", ")}</p>}
              {i.note && <p className="rounded bg-amber-50 px-1 text-xs font-medium text-amber-900">{i.note}</p>}
            </div>
          </li>
        ))}
      </ul>
      {order.note && <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900"><span className="font-semibold">{t("cashier.note")}:</span> {order.note}</p>}
      {order.cancelReason && <p className="mt-1 text-xs text-destructive">{order.cancelReason}</p>}

      <div className="mt-2 flex items-center justify-between border-t pt-2">
        <span className="text-xs">{t("cart.total")}</span>
        <Price amount={order.total} className="font-bold" />
      </div>

      {active && (
        <div className="mt-2 space-y-1.5">
          {awaitingRider ? (
            <Button size="lg" className="h-11 w-full rounded-xl" disabled={busy || !online} onClick={() => void loadRiders()} data-testid="dispatch-order">
              {busy ? <Loader2 className="animate-spin" /> : <Bike />}
              {t("desk.queue.sendToRider")}
            </Button>
          ) : (
            next && (
              <Button size="lg" className="h-11 w-full rounded-xl" disabled={busy || !online} onClick={() => void transition(next)} data-testid="next-action">
                {busy && <Loader2 className="animate-spin" />}
                {nextLabel}
              </Button>
            )
          )}
        </div>
      )}

      {order.cancelRequest ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-900" data-testid="cancel-request">
          <span className="font-semibold">{t("cashier.cancelWaiting")}:</span> {order.cancelRequest.reason}
        </p>
      ) : (
        order.status !== "CANCELLED" && <AlertDialogCancelOrder order={order} reason={reason} setReason={setReason} disabled={busy || !online} onConfirm={() => void requestCancel()} />
      )}

      <Dialog open={pickRider} onOpenChange={setPickRider}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("desk.queue.pickRider")}</DialogTitle>
            <DialogDescription>#{order.number}</DialogDescription>
          </DialogHeader>
          {riders === null ? (
            <Loader2 className="mx-auto animate-spin" />
          ) : riders.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("desk.queue.noRiders")}</p>
          ) : (
            <ul className="grid gap-2">
              {riders.map((r) => (
                <li key={r.id}>
                  <Button variant="outline" className="h-12 w-full justify-start rounded-xl text-base" disabled={busy} onClick={() => void dispatch(r)} data-testid="rider-option">
                    <Bike />
                    {r.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>
    </article>
  )
}

function AlertDialogCancelOrder({ order, reason, setReason, disabled, onConfirm }: { order: QueueOrder; reason: string; setReason: (v: string) => void; disabled: boolean; onConfirm: () => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="ghost" size="sm" className="w-full rounded-full text-destructive" disabled={disabled} onClick={() => setOpen(true)} data-testid="cancel-order">
        {t("cashier.requestCancel")}
      </Button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("cashier.cancelTitle", { number: order.number })}</AlertDialogTitle>
            <AlertDialogDescription>{t("cashier.requestCancelBody")}</AlertDialogDescription>
          </AlertDialogHeader>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} placeholder={t("cashier.cancelReason")} />
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cashier.keepOrder")}</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" disabled={reason.trim().length < 3} onClick={onConfirm} data-testid="confirm-cancel">
              {t("cashier.requestCancel")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
