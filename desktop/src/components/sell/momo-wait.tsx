"use client"

import { useEffect, useRef, useState } from "react"
import { Banknote, Loader2, Smartphone, WifiOff, X } from "lucide-react"
import { toast } from "sonner"

import type { PosResult } from "@/lib/contract"
import { formatRwf } from "@/lib/money"

import { Price } from "../atom/price"
import { useI18n } from "../internationalization/provider"
import { api } from "../sync/actions"
import { Button } from "../ui/button"

const POLL_MS = 3_000
/** After this, offer "send again" while a prompt is still out. */
const RESEND_AFTER_MS = 45_000

/** Waiting for the payer's PIN: polls the order, places itself when MTN confirms. Resend, cash instead, or cancel. */
export function MomoWait({ result, phone, onUpdate, onCancelled }: { result: PosResult; phone: string; onUpdate: (r: PosResult) => void; onCancelled: () => void }) {
  const { t, has, locale } = useI18n()
  const [busy, setBusy] = useState(false)
  const [cash, setCash] = useState("")
  const [lost, setLost] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const update = useRef(onUpdate)
  update.current = onUpdate

  useEffect(() => {
    let live = true
    const tick = async () => {
      const res = await api<PosResult>("GET", `/api/pos/orders/${result.orderId}?locale=${locale}`)
      if (!live) return
      setNow(Date.now())
      if (res.ok) {
        setLost(false)
        update.current(res.data)
      } else setLost(res.offline)
    }
    const id = window.setInterval(() => void tick(), POLL_MS)
    return () => {
      live = false
      window.clearInterval(id)
    }
  }, [result.orderId, locale])

  const attempt = result.attempt
  const waiting = attempt?.status === "PENDING"
  const canResend = !waiting || now - new Date(attempt.createdAt).getTime() > RESEND_AFTER_MS
  const pickup = result.fulfillment === "PICKUP"
  const fail = (code: string) => toast.error(t(`errors.${code}`) === `errors.${code}` ? t("errors.GENERIC") : t(`errors.${code}`))

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-amber-300 bg-amber-50 p-5 text-amber-950" data-testid="pos-momo-wait" data-attempt={attempt?.status ?? "NONE"}>
      <p className="text-sm font-medium">{t("track.title", { number: result.number })}</p>
      <p className="mt-1 text-3xl font-extrabold">
        <Price amount={result.total} />
      </p>
      {waiting ? (
        <div className="mt-4 flex items-start gap-3" role="status">
          <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin" />
          <div>
            <p className="font-semibold">{t("pos.waiting", { phone })}</p>
            <p className="text-sm text-amber-900">{t("pos.waitingHint")}</p>
          </div>
        </div>
      ) : (
        attempt && (
          <p className="mt-4 font-medium text-destructive" role="alert">
            {t(has(`track.momoFailed.${attempt.status}`) ? `track.momoFailed.${attempt.status}` : "track.momoFailed.FAILED")}
          </p>
        )
      )}
      {lost && (
        <p className="mt-3 flex items-center gap-2 text-sm font-semibold" role="status">
          <WifiOff className="size-4" />
          {t("desk.sell.connectionLost")}
        </p>
      )}

      <div className="mt-5 grid gap-2">
        {canResend && (
          <Button
            type="button"
            className="h-12 rounded-xl text-base"
            disabled={busy}
            onClick={() =>
              run(async () => {
                const res = await api<PosResult>("POST", `/api/pos/orders/${result.orderId}/momo/resend?locale=${locale}`, { phone: phone || undefined })
                if (res.ok) onUpdate(res.data)
                else fail(res.error)
              })
            }
            data-testid="pos-momo-resend"
          >
            <Smartphone />
            {t("pos.sendAgain")}
          </Button>
        )}
        {pickup && (
          <label className="flex items-center gap-3 rounded-xl border bg-background px-3">
            <span className="shrink-0 text-sm font-medium">{t("pos.received")}</span>
            <input
              value={cash}
              onChange={(e) => setCash(e.target.value.replace(/\D/g, "").slice(0, 8))}
              inputMode="numeric"
              dir="ltr"
              className="h-11 min-w-0 flex-1 bg-transparent text-end text-lg font-bold tabular-nums outline-none"
              placeholder={String(result.total)}
              aria-label={formatRwf(result.total)}
              data-testid="pos-momo-cash"
            />
          </label>
        )}
        <Button
          type="button"
          variant="outline"
          className="h-12 rounded-xl bg-background text-base"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const res = await api<PosResult>("POST", `/api/pos/orders/${result.orderId}/cash?locale=${locale}`, { tendered: pickup ? (cash === "" ? result.total : Number(cash)) : undefined })
              if (res.ok) onUpdate(res.data)
              else fail(res.error)
            })
          }
          data-testid="pos-momo-cash-instead"
        >
          <Banknote />
          {t("pos.switchToCash")}
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11 rounded-xl text-destructive"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const res = await api<null>("POST", `/api/pos/orders/${result.orderId}/cancel?locale=${locale}`)
              if (res.ok) onCancelled()
              else fail(res.error)
            })
          }
          data-testid="pos-momo-cancel"
        >
          <X />
          {t("pos.cancelPayment")}
        </Button>
      </div>
    </section>
  )
}
