import type { Locale } from "@/components/internationalization/config"
import { localeConfig } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { interpolate } from "@/components/internationalization/interpolate"
import type { StockUnit } from "@/generated/prisma/client"
import { snapshotName } from "@/lib/order/localize"
import { shownQuantity } from "@/lib/stock/rules"

import { isKind } from "./topics"

export type Stored = { kind: string; subject: string; data: unknown }
export type Line = { title: string; body: string; href: string }

const grouping = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 })
const money = (n: number) => `${n < 0 ? "−" : ""}${grouping.format(Math.abs(n))} RWF`
/** Left to right inside an Arabic sentence, in plain text too. */
const ltr = (s: string) => `\u2066${s}\u2069`

const PAGES = { REPORT_DAY: "day", REPORT_MONTH: "month", REPORT_YEAR: "year" } as const
const isReport = (kind: string): kind is keyof typeof PAGES => Object.hasOwn(PAGES, kind)

/**
 * A notification in words. `amounts: false` leaves every franc out: it is for
 * messages that somebody else could read on the way.
 */
export function describe(n: Stored, dict: Dictionary, locale: Locale, { amounts }: { amounts: boolean }): Line | null {
  if (!isKind(n.kind)) return null
  const t = dict.notifications
  const d = (n.data ?? {}) as Record<string, unknown>
  const str = (key: string) => (typeof d[key] === "string" ? (d[key] as string) : "")
  const num = (key: string) => (typeof d[key] === "number" ? (d[key] as number) : 0)
  const id = n.subject.slice(n.subject.indexOf(":") + 1)
  const admin = `/${locale}/admin`
  const text = t.kinds[n.kind]
  const rwf = (key: string) => ltr(money(num(key)))
  const bits = (parts: (string | false)[]) => parts.filter(Boolean).join(" · ")

  if (isReport(n.kind)) {
    const kind = PAGES[n.kind]
    const options: Intl.DateTimeFormatOptions = kind === "day" ? { dateStyle: "medium" } : { month: "long", year: "numeric" }
    const when = kind === "year" ? id : new Intl.DateTimeFormat(localeConfig[locale].intl, { ...options, timeZone: "UTC", numberingSystem: "latn" }).format(new Date(`${id}${kind === "month" ? "-01" : ""}T00:00:00Z`))
    const top = snapshotName(d.top, locale)
    return {
      title: interpolate(text.title, { when }),
      body: amounts
        ? bits([
            interpolate(t.figures.net, { amount: rwf("net") }),
            interpolate(t.figures.orders, { count: num("orders") }),
            num("refunds") > 0 && interpolate(t.figures.refunds, { amount: rwf("refunds") }),
            num("cancelled") > 0 && interpolate(t.figures.cancelled, { count: num("cancelled") }),
            num("difference") !== 0 && interpolate(t.figures.difference, { amount: rwf("difference") }),
            top !== "" && interpolate(t.figures.top, { name: top }),
          ])
        : t.openToSee,
      href: `${admin}/reports?period=${kind}&date=${id}`,
    }
  }

  const params: Record<string, string | number> = {
    number: num("number"),
    name: str("name"),
    reason: str("reason"),
    count: num("count"),
    amount: rwf("amount"),
    difference: rwf("difference"),
    date: str("date"),
  }
  if (typeof d.quantity === "number") {
    const shown = shownQuantity(d.quantity, str("unit") as StockUnit)
    params.quantity = `${ltr(grouping.format(shown.value))} ${dict.enums.stockUnit[shown.unit]}`
  }
  const title = interpolate(text.title, params)
  switch (n.kind) {
    case "CANCEL_REQUESTED":
      return { title, body: bits([interpolate(text.body, params), str("reason")]), href: `${admin}/approvals` }
    case "REFUND_DUE":
      return { title, body: amounts ? interpolate(text.body, params) : t.openToSee, href: `${admin}/orders/${id}` }
    case "PAYMENT_DUPLICATE":
      return { title, body: text.body, href: `${admin}/orders/${str("orderId")}` }
    case "SHIFT_CLOSED":
      return { title, body: !amounts ? t.openToSee : num("difference") === 0 ? t.figures.exact : interpolate(text.body, params), href: `${admin}/shifts` }
    case "STOCK_OUT": {
      const dishes = (Array.isArray(d.dishes) ? d.dishes : []).map((names) => snapshotName(names, locale)).filter(Boolean)
      const more = num("count") - dishes.length
      const list = `${dishes.join(dict.notifications.comma)}${more > 0 ? ` +${more}` : ""}`
      return { title, body: dishes.length > 0 ? interpolate(t.offMenu, { list }) : text.body, href: `${admin}/stock/${id}` }
    }
    case "STOCK_LOW":
    case "STOCK_EXPIRED":
    case "STOCK_EXPIRING":
    case "STOCK_MISMATCH":
    case "STOCK_UNUSUAL":
      return { title, body: interpolate(text.body, params), href: `${admin}/stock/${id}` }
    case "STOCK_STUCK":
      return { title, body: interpolate(text.body, params), href: `${admin}/stock` }
    case "PAYMENTS_JOB_DOWN":
      return { title, body: text.body, href: `/${locale}/cashier` }
    case "WHATSAPP_DOWN":
      return { title, body: text.body, href: `/${locale}/cashier/inbox` }
  }
}

/** One WhatsApp message for everything that waits for one person. */
export function digest(lines: Line[], heading: string, base: string): string {
  return [`*${heading}*`, ...lines.map((l) => `${l.title}${l.body ? `\n${l.body}` : ""}\n${base}${l.href}`)].join("\n\n")
}
