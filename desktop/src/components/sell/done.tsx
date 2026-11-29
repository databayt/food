"use client"

import { Check, CloudUpload, Printer, Wallet } from "lucide-react"
import { toast } from "sonner"

import { formatRwf } from "@/lib/money"

import { Price, Priced } from "../atom/price"
import { useI18n } from "../internationalization/provider"
import { printSale } from "../printer/print"
import type { Restaurant } from "../printer/receipt"
import { openDrawer } from "../printer/actions"
import { targetOf, usePrefs } from "../settings/prefs"
import { Button } from "../ui/button"
import type { Settled } from "./pure"

/** The ticket is in: change to give back, print, next ticket. An offline ticket says so, with its local number. */
export function Done({ settled, restaurant, onNext }: { settled: Settled; restaurant: Restaurant; onNext: () => void }) {
  const { t } = useI18n()
  const { prefs } = usePrefs()
  const target = targetOf(prefs)

  const print = async () => {
    const error = await printSale(settled, restaurant, prefs)
    if (error) toast.error(t("desk.sell.printFailed", { error }))
  }

  if (settled.kind === "offline") {
    const { sale } = settled
    return (
      <section className="rounded-2xl border bg-background p-5 text-center" data-testid="pos-done" data-offline-ticket={sale.ticket}>
        <span className="mx-auto grid size-14 place-items-center rounded-full bg-amber-500 text-white">
          <CloudUpload className="size-7" />
        </span>
        <p className="mt-3 text-sm font-semibold uppercase tracking-wide text-amber-700">{t("desk.receipt.offline", { ticket: "" }).trim()}</p>
        <p className="text-4xl font-extrabold tabular-nums" dir="ltr" data-testid="offline-ticket-number">
          {sale.ticket}
        </p>
        <p className="mt-2 text-sm text-muted-foreground">{t("desk.sell.offlineSaved")}</p>
        {sale.change > 0 && (
          <p className="mt-3 text-2xl font-extrabold text-emerald-700" data-testid="pos-change-due">
            <Priced template={t("pos.changeDue").replace("{amount}", "{price}")} amount={sale.change} />
          </p>
        )}
        <p className="mt-1 text-sm text-muted-foreground" dir="ltr">
          {formatRwf(sale.total)}
        </p>
        <Actions onNext={onNext} onPrint={print} onDrawer={target ? () => void openDrawer(target).catch((e) => toast.error(String(e))) : null} />
      </section>
    )
  }

  const { result } = settled
  const paidMomo = result.payment.status === "PAID" && result.payment.method === "MOMO"
  const collect = result.payment.status !== "PAID"
  return (
    <section className="rounded-2xl border bg-background p-5 text-center" data-testid="pos-done" data-number={result.number}>
      <span className="mx-auto grid size-14 place-items-center rounded-full bg-emerald-600 text-white">
        <Check className="size-7" />
      </span>
      <p className="mt-3 text-xl font-extrabold">{t(paidMomo ? "pos.paid" : "pos.placed", { number: result.number })}</p>
      {result.change != null && result.change > 0 && (
        <p className="mt-3 text-2xl font-extrabold text-emerald-700" data-testid="pos-change-due">
          <Priced template={t("pos.changeDue").replace("{amount}", "{price}")} amount={result.change} />
        </p>
      )}
      {collect && (
        <p className="mt-3 text-lg font-bold text-amber-700">
          <Priced template={t("pos.collectOnDelivery").replace("{amount}", "{price}")} amount={result.total} />
        </p>
      )}
      {result.payment.reference && (
        <p className="mt-2 text-sm" dir="ltr">
          {t("track.momoReceipt")} {result.payment.reference}
        </p>
      )}
      <p className="mt-1 text-sm text-muted-foreground">
        <Price amount={result.total} />
      </p>
      <Actions onNext={onNext} onPrint={result.receipt ? print : null} onDrawer={target ? () => void openDrawer(target).catch((e) => toast.error(String(e))) : null} />
    </section>
  )
}

function Actions({ onNext, onPrint, onDrawer }: { onNext: () => void; onPrint: (() => void) | null; onDrawer: (() => void) | null }) {
  const { t } = useI18n()
  return (
    <div className="mt-6 grid gap-2">
      <Button type="button" size="lg" className="h-14 rounded-2xl text-base" onClick={onNext} autoFocus data-testid="pos-next">
        {t("pos.newTicket")}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        {onPrint && (
          <Button type="button" variant="outline" className="h-12 rounded-2xl" onClick={onPrint} data-testid="pos-print">
            <Printer />
            {t("pos.print")}
          </Button>
        )}
        {onDrawer && (
          <Button type="button" variant="outline" className="h-12 rounded-2xl" onClick={onDrawer} data-testid="pos-drawer">
            <Wallet />
            {t("desk.sell.openDrawer")}
          </Button>
        )}
      </div>
    </div>
  )
}
