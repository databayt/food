import Link from "next/link"

import { Price } from "@/components/atom/price"
import { PAGE_SIZE, type listCustomers } from "@/components/customers/queries"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { interpolate } from "@/components/internationalization/interpolate"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { FREQUENT_DAYS, FREQUENT_ORDERS, INACTIVE_DAYS, NEW_DAYS, SEGMENTS, type Segment } from "@/lib/customers"
import { formatLocalPhone } from "@/lib/order/phone"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

const DAYS: Partial<Record<Segment, number>> = { NEW: NEW_DAYS, FREQUENT: FREQUENT_DAYS, INACTIVE: INACTIVE_DAYS }

export function CustomersContent({
  lang,
  dict,
  filters,
  result,
}: {
  lang: Locale
  dict: Dictionary
  filters: { q: string; segment: Segment; page: number }
  result: Awaited<ReturnType<typeof listCustomers>>
}) {
  const t = dict.customers
  const fmt = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeZone: TIME_ZONE })
  const pages = Math.max(1, Math.ceil(result.total / PAGE_SIZE))
  const href = (next: Partial<typeof filters>) => {
    const f = { ...filters, page: 1, ...next }
    const sp = new URLSearchParams({ ...(f.q && { q: f.q }), ...(f.segment !== "ALL" && { segment: f.segment }), ...(f.page > 1 && { page: String(f.page) }) })
    return `/${lang}/admin/customers?${sp}`
  }

  return (
    <main id="main-content" className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t.title}</h1>
        <p className="text-sm">{t.hint}</p>
        {result.retention !== null && (
          <p className="text-sm font-medium text-foreground" data-testid="customers-retention">
            {interpolate(t.retention, { percent: result.retention })}
          </p>
        )}
      </div>
      <nav aria-label={t.title} className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
        {SEGMENTS.map((s) => (
          <Link
            key={s}
            href={href({ segment: s })}
            aria-current={s === filters.segment ? "page" : undefined}
            className={cn("flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium", s === filters.segment ? "border-foreground bg-foreground text-background" : "bg-background")}
            data-testid={`segment-${s}`}
          >
            {t.segments[s]}
            <span className="text-xs tabular-nums">{result.counts[s]}</span>
          </Link>
        ))}
      </nav>
      <p className="text-xs">{interpolate(t.segmentHint[filters.segment], { days: DAYS[filters.segment] ?? 0, orders: FREQUENT_ORDERS })}</p>
      <form method="get" className="flex gap-2 rounded-2xl border bg-background p-3">
        {filters.segment !== "ALL" && <input type="hidden" name="segment" value={filters.segment} />}
        <Input name="q" defaultValue={filters.q} placeholder={t.search} aria-label={t.search} />
        <Button type="submit" variant="black">
          {dict.admin.orders.filter}
        </Button>
      </form>

      <div className="overflow-x-auto rounded-2xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="text-start">{t.name}</TableHead>
              <TableHead className="text-start">{t.phone}</TableHead>
              <TableHead className="text-end">{t.orders}</TableHead>
              <TableHead className="text-end">{t.spent}</TableHead>
              <TableHead className="text-start">{t.last}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="py-10 text-center">
                  {t.empty}
                </TableCell>
              </TableRow>
            ) : (
              result.rows.map((c) => (
                <TableRow key={c.id} data-testid="customer-row">
                  <TableCell>
                    <Link href={`/${lang}/admin/customers/${c.id}`} className="font-semibold underline-offset-2 hover:underline">
                      <bdi>{c.name || t.unnamed}</bdi>
                    </Link>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <bdi dir="ltr">{formatLocalPhone(c.phone)}</bdi>
                  </TableCell>
                  <TableCell className="text-end tabular-nums">{c.orders}</TableCell>
                  <TableCell className="text-end">
                    <Price amount={c.spent} />
                  </TableCell>
                  <TableCell className="whitespace-nowrap">{c.last ? fmt.format(c.last) : "—"}</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {pages > 1 && (
        <nav className="flex items-center justify-between gap-3">
          <Button asChild={filters.page > 1} variant="outline" disabled={filters.page <= 1} className="rounded-full">
            {filters.page > 1 ? <Link href={href({ page: filters.page - 1 })}>{dict.admin.orders.previous}</Link> : <span>{dict.admin.orders.previous}</span>}
          </Button>
          <span className="text-sm">{interpolate(dict.admin.orders.page, { page: `${filters.page} / ${pages}` })}</span>
          <Button asChild={filters.page < pages} variant="outline" disabled={filters.page >= pages} className="rounded-full">
            {filters.page < pages ? <Link href={href({ page: filters.page + 1 })}>{dict.admin.orders.next}</Link> : <span>{dict.admin.orders.next}</span>}
          </Button>
        </nav>
      )}
    </main>
  )
}
