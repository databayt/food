"use client"

import type { ReactNode } from "react"

import { Price } from "@/components/atom/price"
import type { Locale } from "@/components/internationalization/config"
import { localeConfig } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { formatLocalPhone } from "@/lib/order/phone"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import type { ReceiptCopy } from "./receipt-copy"
import type { PosResult } from "./types"

export type ReceiptRestaurant = { name: string; address: string | null; phone: string | null }

/**
 * 80 mm till receipt in three copies: the customer's, the kitchen's (what to
 * cook: no phone, address or money, like the kitchen screen) and an internal
 * one. Printed with window.print(); the print stylesheet
 * hides everything but `.pos-receipt`, so it works on any thermal printer
 * the tablet's browser can reach. Transitions are off in print — shadcn
 * buttons animate `visibility` and would otherwise print mid-fade — and the
 * text is pure black (grey comes out faint on thermal paper).
 */
export function Receipt({
  lang,
  result,
  restaurant,
  copy = "customer",
  preview = false,
}: {
  lang: Locale
  result: PosResult
  restaurant: ReceiptRestaurant
  copy?: ReceiptCopy
  /** Also show it on the screen. */
  preview?: boolean
}) {
  const dict = useDictionary()
  const t = dict?.receipt
  const r = result.receipt
  if (!r) return null
  const when = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "short", timeStyle: "short", timeZone: TIME_ZONE }).format(new Date(r.placedAt))
  const { payment } = result
  const paymentText =
    payment.status === "PAID"
      ? dict?.pos?.receiptPaid
      : payment.status === "PENDING"
        ? r.fulfillment === "DELIVERY"
          ? dict?.pos?.receiptUnpaid
          : t?.toPay
        : dict?.enums?.paymentStatus?.[payment.status]
  const kitchen = copy === "kitchen"
  const internal = copy === "internal"

  return (
    <div
      className={cn("pos-receipt text-start text-[12px] leading-snug text-black [&_*]:text-black", preview ? "block" : "hidden print:block")}
      aria-hidden={preview ? undefined : true}
      data-testid="receipt"
      data-copy={copy}
    >
      {/* i18n-exempt — print stylesheet, not copy */}
      <style>{`@media print { @page { size: 80mm auto; margin: 4mm } * { transition: none !important; animation: none !important } body * { visibility: hidden } .pos-receipt, .pos-receipt * { visibility: visible; color: #000 !important } .pos-receipt { position: absolute; inset: 0 auto auto 0; width: 72mm } }`}</style>
      {!kitchen && (
        <>
          <p className="text-center text-[15px] font-bold">{restaurant.name}</p>
          {restaurant.address && <p className="text-center">{restaurant.address}</p>}
          {restaurant.phone && (
            <p className="text-center" dir="ltr">
              {formatLocalPhone(restaurant.phone)}
            </p>
          )}
        </>
      )}
      {copy !== "customer" && <p className="text-center font-bold">{t?.copies?.[copy]}</p>}
      {result.status === "CANCELLED" && <p className="my-1 border-2 border-black text-center text-[15px] font-bold">{t?.cancelled ?? "CANCELLED"}</p>}
      <p className={cn("mt-2 flex justify-between gap-2 border-t border-dashed border-black pt-1 font-bold", kitchen && "text-[18px]")}>
        <span>{interpolate(dict?.track?.title ?? "Order #{number}", { number: r.number })}</span>
        <bdi className="text-[12px]">{when}</bdi>
      </p>
      {!kitchen && r.invoiceNumber !== null && <p data-testid="receipt-invoice">{interpolate(t?.invoice ?? "Invoice no. {number}", { number: r.invoiceNumber })}</p>}
      {r.tableLabel && <p className="text-[15px] font-bold">{interpolate(dict?.order?.tableChip ?? "Table {label}", { label: r.tableLabel })}</p>}
      <p className={cn("font-bold", kitchen ? "text-[18px]" : "text-[15px]")} data-testid="receipt-service">
        {t?.service?.[r.fulfillment]}
      </p>
      {!kitchen && (
        <>
          {/* Always printed: a dash says nobody asked, a missing line says nothing. */}
          <Row label={t?.customer}>
            <bdi className="font-bold">{r.customerName || "—"}</bdi>
          </Row>
          <Row label={t?.phone}>
            <bdi dir="ltr" className="font-bold">{r.customerPhone ? formatLocalPhone(r.customerPhone) : "—"}</bdi>
          </Row>
          {r.deliveryAddress && <Row label={t?.address}>{r.deliveryAddress}</Row>}
          {r.cashierName && <Row label={t?.cashier}>{<bdi>{r.cashierName}</bdi>}</Row>}
          {internal && <Row label={t?.status}>{dict?.enums?.orderStatus?.[result.status]}</Row>}
        </>
      )}
      <ul className={cn("my-1 border-y border-dashed border-black py-1", kitchen && "space-y-1 text-[15px]")}>
        {r.items.map((i) => (
          <li key={i.id}>
            <div className={cn("flex justify-between gap-2", kitchen && "font-bold")}>
              <span>
                {i.quantity}× <bdi>{i.name}</bdi>
                {!kitchen && i.quantity > 1 && (
                  <>
                    {" "}
                    (<Price amount={i.lineTotal / i.quantity} />)
                  </>
                )}
              </span>
              {!kitchen && <Price amount={i.lineTotal} className="shrink-0" />}
            </div>
            {i.modifiers.length > 0 && <div className="ps-3">+ {i.modifiers.join(", ")}</div>}
            {i.note && <div className="ps-3 italic">{i.note}</div>}
          </li>
        ))}
      </ul>
      {r.note && (
        <p className={cn(kitchen && "text-[15px] font-bold")}>
          {t?.note}: {r.note}
        </p>
      )}
      {!kitchen && (
        <>
          <Row label={t?.subtotal}>
            <Price amount={r.subtotal} />
          </Row>
          {r.deliveryFee > 0 && (
            <Row label={dict?.cart?.deliveryFee}>
              <Price amount={r.deliveryFee} />
            </Row>
          )}
          <Row label={dict?.cart?.total} className="text-[14px] font-bold">
            <Price amount={r.total} />
          </Row>
          <Row label={dict?.enums?.paymentMethod?.[payment.method]}>{paymentText}</Row>
          {payment.reference && (
            <Row label={dict?.track?.momoReceipt}>
              <span dir="ltr">{payment.reference}</span>
            </Row>
          )}
          {r.tendered !== null && (
            <Row label={t?.received}>
              <Price amount={r.tendered} />
            </Row>
          )}
          {result.change != null && result.change > 0 && (
            <Row label={dict?.pos?.changeLabel ?? "Change"}>
              <Price amount={result.change} />
            </Row>
          )}
          {copy === "customer" && <p className="mt-2 text-center font-bold">{dict?.pos?.receiptThanks}</p>}
        </>
      )}
    </div>
  )
}

function Row({ label, className, children }: { label?: string; className?: string; children: ReactNode }) {
  return (
    <p className={cn("flex justify-between gap-2", className)}>
      <span className="shrink-0">{label}</span>
      <span className="text-end">{children}</span>
    </p>
  )
}
