"use client"

import { useMemo, useState } from "react"
import { SlidersHorizontal } from "lucide-react"
import { toast } from "sonner"

import { PosOrderRequestSchema, type PosResult } from "@/lib/contract"
import { cn } from "@/lib/utils"

import { Price } from "../atom/price"
import { useI18n } from "../internationalization/provider"
import { printSale } from "../printer/print"
import { usePrefs } from "../settings/prefs"
import { nextOfflineTicket, outboxAdd } from "../store/actions"
import { api } from "../sync/actions"
import { useSync } from "../sync/provider"
import { Done } from "./done"
import { ItemSheet } from "./item-sheet"
import { MomoWait } from "./momo-wait"
import { buildOrderRequest, cartCount, indexMenu, needsChoice, offlineBlock, offlineSale, resolveCart, subtotal, type MenuItemView, type Settled } from "./pure"
import { TicketPanel } from "./ticket-panel"
import { useTicket } from "./ticket"

type Phase = { kind: "ticket" } | { kind: "momo"; result: PosResult; phone: string } | { kind: "done"; settled: Settled }

/**
 * The till: category tabs, tap to add, the ticket on the right, Charge → cash or MoMo.
 * Offline, a cash pickup is saved in the outbox, printed with a local number (OFFLINE D1-0007) and
 * synced later; MoMo and delivery wait for a connection and say why.
 */
export function SellContent() {
  const { t, locale } = useI18n()
  const { menu, menuLoaded, online, kick } = useSync()
  const { prefs } = usePrefs()
  const ticket = useTicket()
  const [categoryId, setCategoryId] = useState("")
  const [sheetItem, setSheetItem] = useState<MenuItemView | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>({ kind: "ticket" })
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const items = useMemo(() => (menu ? indexMenu(menu.menu) : new Map<string, MenuItemView>()), [menu])
  const resolved = useMemo(() => resolveCart(ticket.lines, items), [ticket.lines, items])

  if (!menu) {
    return <p className="grid h-full place-items-center p-8 text-center text-muted-foreground">{menuLoaded ? t("desk.sell.noMenu") : t("common.loading")}</p>
  }

  const settings = menu.settings
  const restaurant = settings.restaurant
  const isDelivery = ticket.fulfillment === "DELIVERY"
  const total = subtotal(resolved) + (isDelivery ? settings.deliveryFee : 0)
  const count = cartCount(ticket.lines)
  const tendered = ticket.cash === "" ? 0 : Number(ticket.cash)
  const cashNow = ticket.method === "CASH" && !isDelivery
  const block = offlineBlock({ method: ticket.method, fulfillment: ticket.fulfillment, tendered, total })
  const hasBlocking = resolved.some((r) => r.unavailable)
  const canCharge = count > 0 && !hasBlocking && !pending && (!cashNow || tendered >= total) && (online || block === null)
  const category = menu.menu.categories.find((c) => c.id === categoryId) ?? menu.menu.categories[0]

  const openSheet = (item: MenuItemView) => {
    setSheetItem(item)
    setSheetOpen(true)
  }
  /** One tap adds a plain item; a required choice (which drink) opens the sheet. */
  const tap = (item: MenuItemView) => {
    if (!item.isAvailable) return
    if (needsChoice(item)) return openSheet(item)
    ticket.add({ itemId: item.id, optionIds: [], quantity: 1, note: "" })
  }

  const errorText = (code: string) => (t(`errors.${code}`) === `errors.${code}` ? t("errors.GENERIC") : t(`errors.${code}`))

  const finish = (settled: Settled) => {
    setPhase({ kind: "done", settled })
    ticket.clear()
    setErrors({})
    if (prefs.autoPrint) {
      void printSale(settled, restaurant, prefs).then((error) => error && toast.error(t("desk.sell.printFailed", { error })))
    }
  }

  const settle = (result: PosResult) => {
    if (result.status === "AWAITING_PAYMENT") return setPhase({ kind: "momo", result, phone: ticket.phone })
    if (result.status === "CANCELLED") {
      // Expired or dropped while waiting: the ticket is still here to retry.
      ticket.dropChargeKey()
      setPhase({ kind: "ticket" })
      return void toast.error(t("track.statusHint.UNPAID"))
    }
    finish({ kind: "server", result })
  }

  /** No connection (or no answer): save the cash pickup locally, print it with its own number, sync later. */
  const queueOffline = async (req: ReturnType<typeof buildOrderRequest>) => {
    const createdAtLocal = new Date().toISOString()
    // Validate with the server's own schema BEFORE saving: a ticket the server would refuse must not be sold blind.
    const check = PosOrderRequestSchema.safeParse({ ...req, offlineTicket: "D0-0000", createdAtLocal })
    if (!check.success) return void toast.error(errorText("VALIDATION"))
    const offlineTicket = await nextOfflineTicket()
    await outboxAdd(req.idempotencyKey, JSON.stringify({ ...check.data, offlineTicket }), offlineTicket)
    kick()
    finish({ kind: "offline", sale: offlineSale({ ticket: offlineTicket, idempotencyKey: req.idempotencyKey, at: new Date(createdAtLocal), resolved, fields: ticket, tendered }) })
  }

  const charge = async () => {
    if (!canCharge) return
    setPending(true)
    setErrors({})
    try {
      const req = buildOrderRequest({
        idempotencyKey: ticket.takeChargeKey(),
        locale,
        lines: ticket.lines,
        fulfillment: ticket.fulfillment,
        fields: ticket,
        method: ticket.method,
        tendered: cashNow ? tendered : undefined,
      })
      if (!online) return await queueOffline(req)
      const res = await api<PosResult>("POST", "/api/pos/orders", req)
      if (res.ok) return settle(res.data)
      if (res.offline) {
        // No answer: the order may or may not have reached the server. A cash pickup is saved under the
        // same idempotency key, so if it did arrive the sync loop gets the stored order back, not a second one.
        if (block === null) return await queueOffline(req)
        return void toast.error(t("desk.sell.noAnswer"))
      }
      setErrors(res.errors ?? {})
      toast.error(errorText(res.error))
    } catch (e) {
      toast.error(typeof e === "string" ? e : t("errors.GENERIC"))
    } finally {
      setPending(false)
    }
  }

  if (phase.kind === "momo") {
    return (
      <main className="mx-auto max-w-lg px-4 py-6">
        <MomoWait
          result={phase.result}
          phone={phase.phone}
          onUpdate={(r) => (r.status === "AWAITING_PAYMENT" ? setPhase({ ...phase, result: r }) : settle(r))}
          onCancelled={() => {
            ticket.dropChargeKey()
            setPhase({ kind: "ticket" })
          }}
        />
      </main>
    )
  }

  if (phase.kind === "done") {
    return (
      <main className="mx-auto max-w-lg px-4 py-6">
        <Done settled={phase.settled} restaurant={restaurant} onNext={() => setPhase({ kind: "ticket" })} />
      </main>
    )
  }

  return (
    <main className="grid h-full gap-4 p-4 [grid-template-columns:minmax(0,1fr)_400px]">
      <section aria-label={t("pos.title")} className="flex min-h-0 min-w-0 flex-col">
        <div role="tablist" className="mb-3 flex shrink-0 gap-2 overflow-x-auto [scrollbar-width:none]">
          {menu.menu.categories.map((c) => (
            <button
              key={c.id}
              role="tab"
              type="button"
              aria-selected={c.id === category?.id}
              onClick={() => setCategoryId(c.id)}
              className={cn("shrink-0 rounded-full border px-4 py-2 text-sm font-medium", c.id === category?.id ? "border-foreground bg-foreground text-background" : "bg-background")}
              data-testid={`pos-category-${c.slug}`}
            >
              {c.name}
            </button>
          ))}
        </div>
        <ul className="grid min-h-0 flex-1 grid-cols-3 content-start gap-2.5 overflow-y-auto xl:grid-cols-4">
          {category?.items.map((item) => (
            <li key={item.id} className="relative">
              <button
                type="button"
                onClick={() => tap(item)}
                disabled={!item.isAvailable}
                className="flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-card text-start shadow-xs transition-transform active:scale-[0.98] disabled:opacity-50"
                data-pos-item={item.slug}
              >
                <span className="relative block aspect-[4/3] w-full bg-muted/60">
                  {/* Images come from the CDN; with no connection they simply stay empty. */}
                  {item.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.imageUrl} alt="" loading="lazy" className="absolute inset-0 size-full object-contain p-2" onError={(e) => (e.currentTarget.style.display = "none")} />
                  )}
                </span>
                <span className="flex flex-1 flex-col gap-0.5 p-2.5">
                  <span className="line-clamp-2 text-sm font-semibold">{item.name}</span>
                  {item.isAvailable ? <Price amount={item.price} className="text-sm" /> : <span className="text-sm font-medium text-destructive">{t("order.soldOut")}</span>}
                </span>
              </button>
              {item.isAvailable && item.modifierGroups.length > 0 && (
                <button
                  type="button"
                  onClick={() => openSheet(item)}
                  className="absolute end-1.5 top-1.5 grid size-9 place-items-center rounded-full border bg-background/90 shadow-xs"
                  aria-label={`${t("pos.options")} · ${item.name}`}
                  data-testid="pos-item-options"
                >
                  <SlidersHorizontal className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <aside className="min-h-0 overflow-y-auto rounded-2xl border bg-background p-4">
        <TicketPanel
          settings={settings}
          online={online}
          resolved={resolved}
          total={total}
          change={tendered - total}
          cashNow={cashNow}
          canCharge={canCharge}
          pending={pending}
          offlineBlocked={block}
          errors={errors}
          onCharge={() => void charge()}
        />
      </aside>

      <ItemSheet item={sheetItem} open={sheetOpen} onOpenChange={setSheetOpen} onAdd={(line) => ticket.add(line)} />
    </main>
  )
}
