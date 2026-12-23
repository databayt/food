"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Armchair, Bike, Check, CircleX, Copy, MapPin, Navigation, Radio, WifiOff } from "lucide-react"

import { Price, Priced } from "@/components/atom/price"
import type { Locale } from "@/components/internationalization/config"
import { localeConfig } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { useVisiblePoll } from "@/hooks/use-visible-poll"
import { mapsSearchUrl } from "@/lib/order/location"
import { ORDER_FLOW, isTerminal } from "@/lib/order/status"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import { PaymentClaim } from "@/components/order/payment/claim"
import { MomoPanel } from "@/components/order/payment/momo-panel"

import { getOrderStatus } from "./actions"
import type { TrackedOrder } from "./types"

const POLL_MS = 10_000
/** While a MoMo PIN prompt is out, check faster so "Paid" lands right after the PIN. */
const MOMO_POLL_MS = 4_000

type Step = (typeof ORDER_FLOW)[number] | "ON_THE_WAY"
const DELIVERY_STEPS: Step[] = ["NEW", "CONFIRMED", "PREPARING", "READY", "ON_THE_WAY", "COMPLETED"]
/** Moments worth a buzz when the page is open in a pocket. */
const ALERT_KEYS = new Set(["READY_PICKUP", "ON_THE_WAY"])

export function TrackContent({
  lang,
  token,
  initial,
  isNew,
  help,
  momoCode,
  momoApi,
  cashEnabled,
  pickup,
}: {
  lang: Locale
  token: string
  initial: TrackedOrder
  isNew: boolean
  help: React.ReactNode
  momoCode: string | null
  /** MTN Request-to-Pay is configured: send the PIN prompt instead of a code. */
  momoApi: boolean
  /** Cash is on: an order still waiting for its MoMo PIN can switch to cash. */
  cashEnabled: boolean
  pickup: { name: string; address: string | null }
}) {
  const dict = useDictionary()
  const [order, setOrder] = useState(initial)
  const [offline, setOffline] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const momoWaiting = order.payment?.status === "PENDING" && order.payment.attempt?.status === "PENDING"
  // Pay-then-place: nothing is placed until MTN confirms the PIN.
  const awaitingPayment = order.status === "AWAITING_PAYMENT"
  const [justPaid, setJustPaid] = useState(false)
  const lastStatus = useRef(initial.status)

  const refresh = async () => {
    try {
      const res = await getOrderStatus(token, lang)
      if (res.success) {
        // MTN just confirmed: the wait screen becomes the placed order.
        if (lastStatus.current === "AWAITING_PAYMENT" && res.data.status !== "AWAITING_PAYMENT" && res.data.payment?.status === "PAID") {
          setJustPaid(true)
          if ("vibrate" in navigator) navigator.vibrate?.([200, 100, 200])
        }
        lastStatus.current = res.data.status
        setOrder(res.data)
      }
      setOffline(false)
    } catch {
      setOffline(true)
    } finally {
      setNow(Date.now())
    }
  }
  useVisiblePoll(refresh, momoWaiting || awaitingPayment ? MOMO_POLL_MS : POLL_MS, !isTerminal(order.status) || momoWaiting)

  const cancelled = order.status === "CANCELLED"
  const isDelivery = order.fulfillment === "DELIVERY"
  const onTheWay = isDelivery && order.status === "READY" && !!order.dispatchedAt
  const steps: Step[] = isDelivery ? DELIVERY_STEPS : [...ORDER_FLOW]
  const currentIndex = steps.indexOf(onTheWay ? "ON_THE_WAY" : (order.status as Step))
  const hintKey = onTheWay
    ? "ON_THE_WAY"
    : cancelled && !order.placed
      ? "UNPAID"
      : order.status === "READY"
      ? isDelivery
        ? "READY_DELIVERY"
        : "READY_PICKUP"
      : order.status
  const hint = (dict?.track?.statusHint as Record<string, string> | undefined)?.[hintKey]
  const stepLabel = (step: Step) => (step === "ON_THE_WAY" ? dict?.track?.onTheWay : dict?.enums?.orderStatus?.[step]) ?? step
  const isMomo = order.payment?.method === "MOMO"
  const momoPush =
    !awaitingPayment && isMomo && (order.payment?.status === "PAID" || (momoApi && !cancelled && order.payment?.status === "PENDING"))
  // Never the manual merchant code while awaiting payment: money sent that way
  // can't place an order no staff screen shows.
  const payWithMomo = !awaitingPayment && !momoPush && !cancelled && !!momoCode && isMomo && order.payment?.status === "PENDING"
  const [copied, setCopied] = useState(false)

  // Buzz and retitle the tab when the food is ready or on its way.
  const lastKey = useRef(hintKey)
  useEffect(() => {
    if (lastKey.current === hintKey) return
    lastKey.current = hintKey
    if (!ALERT_KEYS.has(hintKey) || !hint) return
    if ("vibrate" in navigator) navigator.vibrate?.([300, 100, 300])
    document.title = hint
  }, [hintKey, hint])

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(momoCode ?? "")
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard blocked: the code is on screen to read
    }
  }
  const time = new Intl.DateTimeFormat(localeConfig[lang].intl, { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE }).format(
    new Date(order.createdAt)
  )

  const manualPay = (
    <>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm text-amber-900">{dict?.track?.payCode}</p>
          <p dir="ltr" className="text-start text-2xl font-extrabold tabular-nums tracking-wider text-amber-950" data-testid="momo-code">
            {momoCode}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" className="rounded-full bg-background" onClick={copyCode}>
          {copied ? <Check /> : <Copy />}
          {copied ? dict?.track?.copied : dict?.track?.copy}
        </Button>
      </div>
      <p className="mt-2 font-semibold text-amber-950">
        <Priced template={dict?.track?.payAmount ?? "Amount: {price}"} amount={order.total} />
      </p>
      <p className="mt-1 text-sm text-amber-900">{dict?.track?.payHint}</p>
      {order.payment && <PaymentClaim token={token} claim={order.payment.claim} onChanged={refresh} />}
    </>
  )

  return (
    <main id="main-content" className="mx-auto max-w-lg px-4 pb-16 pt-6">
      {(isNew || justPaid) && !cancelled && !awaitingPayment && (
        <div className="mb-6 rounded-2xl bg-emerald-50 p-4 text-emerald-900" role="status" data-testid="order-received">
          <p className="flex items-center gap-2 text-lg font-bold text-emerald-900">
            <span className="grid size-7 place-items-center rounded-full bg-emerald-600 text-white">
              <Check className="size-4" />
            </span>
            {justPaid || (isMomo && order.payment?.status === "PAID")
              ? (dict?.track?.paidPlaced ?? "Paid — your order is placed!")
              : (dict?.track?.received ?? "Order received!")}
          </p>
          <p className="mt-1 text-sm text-emerald-800">{dict?.track?.receivedHint}</p>
        </div>
      )}

      <div className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tabular-nums sm:text-4xl lg:text-4xl" data-testid="order-number">
            {interpolate(dict?.track?.title ?? "Order #{number}", { number: order.number })}
          </h1>
          {order.fulfillment === "DINE_IN" && order.tableLabel && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-semibold text-foreground" data-testid="track-table">
              <Armchair className="size-4" />
              {interpolate(dict?.track?.table ?? "Table {label}", { label: order.tableLabel })}
            </p>
          )}
          {!awaitingPayment && <p className="mt-1 text-sm">{interpolate(dict?.track?.placedAt ?? "Placed at {time}", { time })}</p>}
        </div>
        {!isTerminal(order.status) && (
          <span className="mt-2 inline-flex shrink-0 items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
            {offline ? <WifiOff className="size-3.5" /> : <Radio className="size-3.5 text-emerald-600" />}
            {offline ? (dict?.staff?.reconnecting ?? "Reconnecting…") : (dict?.track?.live ?? "Live updates")}
          </span>
        )}
      </div>

      {awaitingPayment && order.payment && (
        <div aria-live="polite" data-testid="order-status" data-status={order.status}>
          <MomoPanel
            token={token}
            total={order.total}
            payment={order.payment}
            now={now}
            onChanged={refresh}
            manual={null}
            awaiting
            canPayCash={cashEnabled}
          />
        </div>
      )}

      {!awaitingPayment && (
        <section className="mt-6 rounded-2xl border p-4" aria-live="polite" data-testid="order-status" data-status={order.status}>
          <p className="text-lg font-semibold text-foreground">{hint}</p>
          {onTheWay && order.riderFirstName && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-sm font-medium text-foreground" data-testid="track-rider">
              <Bike className="size-4" />
              {interpolate(dict?.track?.withRider ?? "On the way with {name}", { name: order.riderFirstName })}
            </p>
          )}
          {cancelled ? (
            <p className="mt-3 flex items-center gap-2 font-medium text-destructive">
              <CircleX className="size-5" />
              {dict?.enums?.orderStatus?.CANCELLED ?? "Cancelled"}
            </p>
          ) : (
            <ol className="ms-0 mb-0 mt-4 list-none space-y-3">
              {steps.map((status, index) => {
                const done = index < currentIndex || order.status === "COMPLETED"
                const current = index === currentIndex && order.status !== "COMPLETED"
                return (
                  <li key={status} className="flex items-center gap-3" data-step={status} data-current={current || undefined}>
                    <span
                      className={cn(
                        "grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-bold",
                        done && "border-emerald-600 bg-emerald-600 text-white",
                        current && "border-primary bg-primary text-primary-foreground",
                        !done && !current && "border-border text-muted-foreground"
                      )}
                    >
                      {done ? <Check className="size-4" /> : index + 1}
                    </span>
                    <span className={cn("font-medium", current ? "text-foreground" : done ? "text-foreground/80" : "text-muted-foreground")}>
                      {stepLabel(status)}
                    </span>
                  </li>
                )
              })}
            </ol>
          )}
        </section>
      )}

      {payWithMomo && (
        <section className="mt-6 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950" data-testid="momo-pay">
          <h2 className="text-lg font-semibold text-amber-950 sm:text-lg lg:text-lg">{dict?.track?.payTitle}</h2>
          {manualPay}
        </section>
      )}
      {momoPush && order.payment && (
        <MomoPanel
          token={token}
          total={order.total}
          payment={order.payment}
          now={now}
          onChanged={refresh}
          manual={momoCode ? <div data-testid="momo-pay">{manualPay}</div> : null}
        />
      )}

      {!isDelivery && !cancelled && pickup.address && (
        <section className="mt-6 flex items-center gap-3 rounded-2xl border p-4" data-testid="pickup-place">
          <MapPin className="size-5 shrink-0 text-foreground" />
          <div className="min-w-0 flex-1">
            <p className="text-sm">{dict?.track?.pickupAt}</p>
            <p className="font-semibold text-foreground">
              {pickup.name} · {pickup.address}
            </p>
          </div>
          <a
            href={mapsSearchUrl(`${pickup.name}, ${pickup.address}`)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-medium"
          >
            <Navigation className="size-4" />
            {dict?.track?.directions}
          </a>
        </section>
      )}

      {offline && (
        <p className="mt-3 flex items-center gap-2 text-sm">
          <WifiOff className="size-4" />
          {dict?.track?.offline}
        </p>
      )}

      <section className="mt-6 rounded-2xl border p-4">
        <h2 className="mb-2 text-lg font-semibold sm:text-lg lg:text-lg">{dict?.track?.items ?? "Items"}</h2>
        <ul className="divide-y">
          {order.items.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="font-medium text-foreground">
                  <span className="tabular-nums">{item.quantity}× </span>
                  <bdi>{item.name}</bdi>
                </p>
                {item.modifiers.length > 0 && <p className="text-sm">{item.modifiers.join(", ")}</p>}
                {item.note && <p className="text-sm italic">{item.note}</p>}
              </div>
              <Price amount={item.lineTotal} className="shrink-0" />
            </li>
          ))}
        </ul>
        <dl className="mt-2 space-y-1 border-t pt-3 text-sm">
          {order.deliveryFee > 0 && (
            <div className="flex justify-between">
              <dt>{dict?.cart?.deliveryFee ?? "Delivery fee"}</dt>
              <dd>
                <Price amount={order.deliveryFee} />
              </dd>
            </div>
          )}
          <div className="flex justify-between text-base font-bold text-foreground">
            <dt>{dict?.cart?.total ?? "Total"}</dt>
            <dd>
              <Price amount={order.total} />
            </dd>
          </div>
        </dl>
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <span className="rounded-full bg-muted px-3 py-1">{dict?.enums?.fulfillment?.[order.fulfillment]}</span>
          {order.payment && (
            <>
              <span className="rounded-full bg-muted px-3 py-1">{dict?.enums?.paymentMethod?.[order.payment.method]}</span>
              <span className="rounded-full bg-muted px-3 py-1">{dict?.enums?.paymentStatus?.[order.payment.status]}</span>
            </>
          )}
        </div>
      </section>

      <div className="mt-8 space-y-6">
        {help}
        <Button asChild variant="black" className="h-12 w-full rounded-full text-base">
          <Link href={`/${lang}/order`}>{dict?.common?.backToMenu ?? "Back to menu"}</Link>
        </Button>
      </div>
    </main>
  )
}
