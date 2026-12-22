// The receipt as data: a `ReceiptDoc` for the ESC/POS builder, or for the 80 mm browser fallback.
// Printed in English whatever the screen language is: a thermal printer has no Arabic shaping.
import type { PosResult } from "@/lib/contract"
import { formatRwf } from "@/lib/money"

import { translate } from "../internationalization/dictionary"
import type { OfflineSale, Settled } from "../sell/pure"
import type { ReceiptDoc } from "./types"

export type Restaurant = { name: string; address: string | null; phone: string | null }

const t = (path: string, params?: Record<string, string | number>) => translate("en", path, params)

/** `29/11/26 10:15`, Kigali time (the till and the kitchen share one clock). */
export function receiptTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Kigali", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ""
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`
}

function header(r: Restaurant): string[] {
  return [r.address ?? "", r.phone ?? ""].filter(Boolean)
}

export function docFromResult(result: PosResult, r: Restaurant): ReceiptDoc | null {
  const rc = result.receipt
  if (!rc) return null
  const paid = result.payment.status === "PAID"
  const rows: ReceiptDoc["rows"] = []
  if (rc.deliveryFee > 0) rows.push({ label: t("cart.deliveryFee"), value: formatRwf(rc.deliveryFee), bold: false })
  rows.push({ label: t("cart.total"), value: formatRwf(rc.total), bold: true })
  rows.push({ label: t(`enums.paymentMethod.${result.payment.method}`), value: paid ? t("pos.receiptPaid") : t("pos.receiptUnpaid"), bold: false })
  if (result.payment.reference) rows.push({ label: t("track.momoReceipt"), value: result.payment.reference, bold: false })
  if (result.change != null && result.change > 0) rows.push({ label: t("pos.changeLabel"), value: formatRwf(result.change), bold: false })
  return {
    restaurant: r.name,
    headerLines: header(r),
    numberLabel: t("track.title", { number: rc.number }),
    metaLeft: t(`enums.fulfillment.${rc.fulfillment}`),
    metaRight: receiptTime(rc.placedAt),
    infoLines: [rc.invoiceNumber ? `Invoice no. ${rc.invoiceNumber}` : "", rc.tableLabel ? `Table ${rc.tableLabel}` : "", rc.customerName].filter(Boolean),
    lines: rc.items.map((i) => ({ quantity: i.quantity, name: i.name, total: formatRwf(i.lineTotal), modifiers: i.modifiers, note: null })),
    rows,
    footerLines: [t("pos.receiptThanks")],
  }
}

export function docFromOffline(sale: OfflineSale, r: Restaurant): ReceiptDoc {
  return {
    restaurant: r.name,
    headerLines: header(r),
    numberLabel: t("desk.receipt.offline", { ticket: sale.ticket }),
    metaLeft: t("enums.fulfillment.PICKUP"),
    metaRight: receiptTime(sale.at),
    infoLines: [sale.customerName].filter(Boolean),
    lines: sale.lines.map((l) => ({ quantity: l.quantity, name: l.name, total: formatRwf(l.lineTotal), modifiers: l.modifiers, note: l.note || null })),
    rows: [
      { label: t("cart.total"), value: formatRwf(sale.total), bold: true },
      { label: t("enums.paymentMethod.CASH"), value: t("pos.receiptPaid"), bold: false },
      { label: t("desk.receipt.cashGiven"), value: formatRwf(sale.tendered), bold: false },
      ...(sale.change > 0 ? [{ label: t("pos.changeLabel"), value: formatRwf(sale.change), bold: false }] : []),
    ],
    footerLines: [t("pos.receiptThanks"), t("desk.receipt.syncNote")],
  }
}

export function docFor(settled: Settled, r: Restaurant): ReceiptDoc | null {
  return settled.kind === "server" ? docFromResult(settled.result, r) : docFromOffline(settled.sale, r)
}

/** True when cash changed hands (the drawer opens for it). */
export function isCashSale(settled: Settled): boolean {
  return settled.kind === "offline" || settled.result.payment.method === "CASH" || settled.result.payment.status === "PAID"
}
