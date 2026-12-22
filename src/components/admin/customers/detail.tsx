import type { ReactNode } from "react"
import Link from "next/link"

import { Price } from "@/components/atom/price"
import { CustomerForm } from "@/components/customers/form"
import type { CustomerProfile } from "@/components/customers/queries"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { interpolate } from "@/components/internationalization/interpolate"
import { Button } from "@/components/ui/button"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatLocalPhone } from "@/lib/order/phone"
import { TIME_ZONE } from "@/lib/site"

export function CustomerDetail({ lang, dict, customer: c }: { lang: Locale; dict: Dictionary; customer: CustomerProfile }) {
  const t = dict.customers
  const o = dict.admin.orders
  const fmt = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeZone: TIME_ZONE })
  return (
    <main id="main-content" className="space-y-4">
      <Button asChild variant="ghost" size="sm" className="-ms-2 px-2">
        <Link href={`/${lang}/admin/customers`}>{t.title}</Link>
      </Button>
      <div>
        <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">
          <bdi>{c.name || t.unnamed}</bdi>
        </h1>
        <p className="text-sm">
          <a href={`tel:${c.phone}`}>
            <bdi dir="ltr">{formatLocalPhone(c.phone)}</bdi>
          </a>{" "}
          · {t.since} {fmt.format(c.createdAt)} · {t.id} <bdi dir="ltr">{c.id}</bdi>
        </p>
      </div>
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tile label={t.orders}>
          <span className="tabular-nums">{c.orders}</span>
        </Tile>
        <Tile label={t.spent}>
          <Price amount={c.spent} />
        </Tile>
        <Tile label={t.average}>{c.average === null ? "—" : <Price amount={c.average} />}</Tile>
        <Tile label={t.last}>{c.last ? fmt.format(c.last) : "—"}</Tile>
      </dl>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-3 rounded-2xl border bg-background p-4">
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{t.details}</h2>
          <CustomerForm customer={c} />
        </section>
        <section className="space-y-3 rounded-2xl border bg-background p-4 text-sm">
          {c.type && c.hour !== null && (
            <Fact label={t.usually}>{interpolate(t.usualTime, { type: dict.enums.fulfillment[c.type], hour: `${String(c.hour).padStart(2, "0")}:00` })}</Fact>
          )}
          {c.favourites.length > 0 && <Fact label={t.favourites}>{c.favourites.join(", ")}</Fact>}
          {c.addresses.length > 0 && (
            <Fact label={t.addresses}>
              {c.addresses.map((a) => (
                <span key={a} className="block">
                  {a}
                </span>
              ))}
            </Fact>
          )}
        </section>
      </div>

      <section className="overflow-x-auto rounded-2xl border bg-background p-4">
        <h2 className="mb-2 text-base font-semibold sm:text-base lg:text-base">{t.history}</h2>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-start">{o.number}</TableHead>
              <TableHead className="text-start">{o.invoice}</TableHead>
              <TableHead className="text-start">{o.date}</TableHead>
              <TableHead className="text-start">{o.status}</TableHead>
              <TableHead className="text-start">{o.payment}</TableHead>
              <TableHead className="text-end">{o.total}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {c.history.map((h) => (
              <TableRow key={h.id}>
                <TableCell>
                  <Link href={`/${lang}/admin/orders/${h.id}`} className="font-semibold tabular-nums underline-offset-2 hover:underline">
                    {/* i18n-exempt — order number token */}#{h.number}
                  </Link>
                </TableCell>
                <TableCell className="tabular-nums">{h.invoiceNumber ?? "—"}</TableCell>
                <TableCell className="whitespace-nowrap">{h.placedAt && fmt.format(h.placedAt)}</TableCell>
                <TableCell>{dict.enums.orderStatus[h.status]}</TableCell>
                <TableCell className="whitespace-nowrap">{h.payment ? `${dict.enums.paymentMethod[h.payment.method]} · ${dict.enums.paymentStatus[h.payment.status]}` : "—"}</TableCell>
                <TableCell className="text-end">
                  <Price amount={h.total} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    </main>
  )
}

function Tile({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-background p-3">
      <dt className="text-xs">{label}</dt>
      <dd className="text-lg font-bold text-foreground">{children}</dd>
    </div>
  )
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-xs">{label}</p>
      <p className="font-medium text-foreground">{children}</p>
    </div>
  )
}
