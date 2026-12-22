import type { ReactNode } from "react"
import Link from "next/link"

import { Quantity } from "@/components/admin/stock/quantity"
import { Money } from "@/components/cashier/shift/movements"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import type { Dictionary } from "@/components/internationalization/dictionaries"
import { interpolate } from "@/components/internationalization/interpolate"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { bucketKeys, hoursBetween, neighbour, PERIODS, type Period, type PeriodKind, type Step } from "@/lib/sales/period"
import { SHIFT_ROWS, type GoodsCost, type Report, type ReportFilters } from "@/lib/sales/queries"
import { average, growth, noTotals, total, totalsBy, type Totals } from "@/lib/sales/summary"
import { TIME_ZONE } from "@/lib/site"
import { cn } from "@/lib/utils"

import { SalesChart } from "./chart"

type Props = { lang: Locale; dict: Dictionary; period: Period; filters: ReportFilters; report: Report }

const TOP = 10
const SELECT = "h-9 w-full min-w-0 rounded-md border bg-background px-3 text-sm"
const count = new Intl.NumberFormat("en-US")

/** The date part of a period's URL. */
function when(p: Period): Record<string, string> {
  if (p.kind === "range") return { period: "range", from: p.first, to: p.last }
  return { period: p.kind, date: p.first.slice(0, { day: 10, month: 7, year: 4 }[p.kind]) }
}

const set = (f: ReportFilters) => Object.fromEntries(Object.entries(f).filter(([, v]) => v)) as Record<string, string>

export function ReportsContent({ lang, dict, period, filters, report }: Props) {
  const t = dict.admin.reports
  const { totals } = report
  const intl = localeConfig[lang].intl
  const day = (options: Intl.DateTimeFormatOptions) => {
    const f = new Intl.DateTimeFormat(intl, { ...options, timeZone: "UTC", numberingSystem: "latn" })
    return (date: string) => f.format(new Date(`${date}T00:00:00Z`))
  }
  const longDay = day({ dateStyle: "medium" })
  const shortDay = day({ day: "numeric", month: "short" })
  const longMonth = day({ month: "long", year: "numeric" })
  const shortMonth = day({ month: "short" })
  const time = new Intl.DateTimeFormat(intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE, numberingSystem: "latn" })

  const name = (p: Period) => ({ day: longDay(p.first), month: longMonth(p.first), year: p.first.slice(0, 4), range: `${longDay(p.first)} – ${longDay(p.last)}` })[p.kind]
  const href = (query: Record<string, string>) => `/${lang}/admin/reports?${new URLSearchParams(query)}`

  // One shift is shown whole, hour by hour, even across midnight.
  const step: Step = filters.shift ? "hour" : period.step
  const keys = filters.shift ? (report.rows.length ? hoursBetween(report.rows[0]!.bucket, report.rows.at(-1)!.bucket) : []) : bucketKeys(period)
  const byBucket = totalsBy(report.rows, (r) => r.bucket)
  const label = (key: string) => (step === "hour" ? `${key.slice(11)}:00` : step === "day" ? shortDay(key) : longMonth(`${key}-01`))
  const tick = (key: string) => (step === "hour" ? key.slice(11) : step === "day" ? key.slice(8) : shortMonth(`${key}-01`))

  const before = report.before ? total(report.before) : null
  const lastYear = period.kind === "year" && report.before ? totalsBy(report.before, (r) => r.bucket) : null
  const change = before ? growth(totals.net, before.net) : null
  const person = (id: string) => report.choices.people.find((p) => p.id === id)?.name ?? id
  const shift = filters.shift ? report.shifts?.rows[0] : undefined
  const filtered = Object.values(filters).some(Boolean)

  return (
    <main id="main-content" className="space-y-4">
      <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t.title}</h1>

      <nav aria-label={t.period} className="flex flex-wrap gap-2">
        {PERIODS.map((kind) => (
          <Link
            key={kind}
            href={href({ period: kind, ...set({ ...filters, shift: "" }) })}
            aria-current={!filters.shift && kind === period.kind ? "page" : undefined}
            className={cn("rounded-full border px-4 py-2 text-sm font-medium", !filters.shift && kind === period.kind ? "bg-foreground text-background" : "bg-background")}
          >
            {t.periods[kind]}
          </Link>
        ))}
      </nav>

      <Filters lang={lang} dict={dict} period={period} filters={filters} choices={report.choices} clear={filtered ? href(when(period)) : null} />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold sm:text-lg lg:text-xl" data-testid="report-period">
          {!filters.shift && name(period)}
          {filters.shift && (shift ? interpolate(t.shiftOf, { name: shift.userName, time: time.format(shift.openedAt) }) : t.oneShift)}
        </h2>
        {!filters.shift && (
          <div className="flex gap-2">
            {([-1, 1] as const).map((direction) => (
              <Button key={direction} asChild variant="outline" size="sm" className="rounded-full px-4">
                <Link href={href({ ...when(neighbour(period, direction)), ...set(filters) })} data-testid={direction < 0 ? "earlier" : "later"}>
                  {direction < 0 ? t.earlier : t.later}
                </Link>
              </Button>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label={t.net} testId="net">
          <Money amount={totals.net} />
          {before && (
            <p className="mt-1 text-xs font-normal text-muted-foreground" data-testid="growth">
              {change === null ? t.noComparison : interpolate(report.partial ? t.changeSoFar : t.change, { percent: `\u200e${change > 0 ? "+" : ""}${change}%\u200e`, period: name(neighbour(period, -1)) })}
            </p>
          )}
        </Tile>
        <Tile label={t.orders} testId="orders">
          {count.format(totals.orders)}
        </Tile>
        <Tile label={t.average} testId="average">
          <Money amount={average(totals)} />
        </Tile>
        <Tile label={t.refunds} testId="refunds">
          <Money amount={totals.refunds} />
        </Tile>
      </div>

      <Card title={t.overTime} hint={step === "hour" ? t.byHour : undefined}>
        {totals.orders === 0 && totals.refundCount === 0 ? (
          <p className="py-8 text-center text-sm">{t.empty}</p>
        ) : (
          <>
            <SalesChart title={t.overTime} columns={keys.map((key) => ({ key, label: label(key), tick: tick(key), amount: byBucket.get(key)?.gross ?? 0 }))} />
            <details>
              <summary className="min-h-10 cursor-pointer py-2 text-sm font-medium">{t.showTable}</summary>
              <Rows
                head={[t.when, t.orders, t.gross, t.refunds, t.net, ...(lastYear ? [report.partial ? t.lastYearSoFar : t.lastYear] : [])]}
                rows={keys
                  .filter((key) => byBucket.has(key) || lastYear)
                  .map((key) => {
                    const b = byBucket.get(key) ?? noTotals()
                    const old = lastYear?.get(`${Number(key.slice(0, 4)) - 1}${key.slice(4)}`)?.net ?? 0
                    return [label(key), count.format(b.orders), <Money key="g" amount={b.gross} />, <Money key="r" amount={b.refunds} />, <Money key="n" amount={b.net} />, ...(lastYear ? [<Money key="l" amount={old} />] : [])]
                  })}
              />
            </details>
          </>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Statement dict={dict} totals={totals} goods={report.goods} expenses={report.expenses} items={!!(filters.item || filters.category)} />
        <Attention dict={dict} report={report} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Split title={t.byMethod} dict={dict} totals={totalsBy(report.rows, (r) => r.method)} name={(m) => dict.enums.paymentMethod[m]} />
        <Split title={t.byType} dict={dict} totals={totalsBy(report.rows, (r) => r.fulfillment)} name={(f) => dict.enums.fulfillment[f]} />
      </div>
      <Split title={t.byCashier} hint={t.byCashierHint} dict={dict} totals={totalsBy(report.rows, (r) => r.cashierId ?? "")} name={(id) => (id ? person(id) : t.noCashier)} />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={t.best} hint={t.productsHint}>
          <Rows
            empty={t.empty}
            head={[t.item, t.sold, t.sales]}
            rows={report.products.slice(0, TOP).map((p) => [p.name, count.format(p.quantity), <Money key="a" amount={p.amount} />])}
          />
        </Card>
        <Card title={t.slowest} hint={t.slowestHint}>
          <Rows empty={t.empty} head={[t.item, t.sold, t.sales]} rows={report.slowest.slice(0, TOP).map((p) => [p.name, count.format(p.quantity), <Money key="a" amount={p.amount} />])} />
        </Card>
        <Card title={t.byCategory} hint={t.byCategoryHint}>
          <Rows empty={t.empty} head={[t.category, t.sold, t.sales]} rows={report.categories.map((c) => [c.name ?? t.deletedItems, count.format(c.quantity), <Money key="a" amount={c.amount} />])} />
        </Card>
        {report.customers && (
          <Card title={t.customers} hint={t.customersHint}>
            <Lines
              rows={[
                [t.newCustomers, count.format(report.customers.fresh), "new-customers"],
                [t.returning, count.format(report.customers.returning), "returning"],
                [t.noPhone, count.format(report.customers.walkIns), "walk-ins"],
                [t.cameBack, interpolate(t.of, { part: count.format(report.customers.cameBack), whole: count.format(report.customers.before) }), "came-back"],
              ]}
            />
          </Card>
        )}
      </div>

      {report.stock && report.stock.length > 0 && (
        <Card title={t.stock} hint={t.stockHint}>
          <Rows
            head={[t.item, t.used, t.cost, t.lost, t.cost, t.countDifference, t.cost]}
            rows={report.stock.map((s) => [
              <bdi key="n">{s.name}</bdi>,
              <Quantity key="u" value={s.used} unit={s.unit} />,
              <Money key="uc" amount={s.usedCost} />,
              <Quantity key="l" value={s.lost} unit={s.unit} />,
              <Money key="lc" amount={s.lostCost} />,
              <Quantity key="c" value={s.counted} unit={s.unit} signed />,
              <Money key="cc" amount={s.countedCost} />,
            ])}
          />
        </Card>
      )}

      {report.shifts && (
        <Card title={t.shifts} hint={report.shifts.count > SHIFT_ROWS ? interpolate(t.shiftsLatest, { shown: SHIFT_ROWS, total: report.shifts.count }) : t.shiftsHint}>
          <Rows
            empty={t.noShifts}
            head={[t.cashier, t.when, t.orders, dict.enums.paymentMethod.CASH, dict.enums.paymentMethod.MOMO, t.refunds, t.expenses, t.difference]}
            rows={report.shifts.rows.map((s) => [
              <Link key="s" href={href({ period: "day", shift: s.id })} className="font-medium underline-offset-2 hover:underline">
                <bdi>{s.userName}</bdi>
              </Link>,
              time.format(s.openedAt),
              count.format(s.orders),
              <Money key="c" amount={s.cash} />,
              <Money key="m" amount={s.momo} />,
              <Money key="r" amount={s.refunds} />,
              <Money key="e" amount={s.expenses} />,
              s.difference === null ? dict.enums.shiftStatus[s.status] : <Money key="d" amount={s.difference} />,
            ])}
          />
        </Card>
      )}
    </main>
  )
}

function Filters({ lang, dict, period, filters, choices, clear }: { lang: Locale; dict: Dictionary; period: Period; filters: ReportFilters; choices: Report["choices"]; clear: string | null }) {
  const t = dict.admin.reports
  const o = dict.admin.orders
  const pick = (key: keyof ReportFilters, all: string, options: { id: string; name: string }[]) => (
    <select key={key} name={key} defaultValue={filters[key]} aria-label={all} className={SELECT}>
      <option value="">{all}</option>
      {options.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
    </select>
  )
  const names = (map: Record<string, string>) => Object.entries(map).map(([id, name]) => ({ id, name }))
  const date: Record<Exclude<PeriodKind, "range">, React.ComponentProps<typeof Input>> = { day: { type: "date" }, month: { type: "month" }, year: { type: "number", min: 2000, max: 2100 } }
  return (
    // A new form per period: the browser keeps no stale date in it.
    <form key={`${period.kind}${period.first}${filters.shift}`} action={`/${lang}/admin/reports`} method="get" className="grid grid-cols-2 gap-2 rounded-2xl border bg-background p-3 sm:grid-cols-3 lg:grid-cols-4">
      <input type="hidden" name="period" value={period.kind} />
      {filters.shift && <input type="hidden" name="shift" value={filters.shift} />}
      {!filters.shift &&
        (period.kind === "range" ? (
          <>
            <Input type="date" name="from" defaultValue={period.first} aria-label={o.from} dir="ltr" />
            <Input type="date" name="to" defaultValue={period.last} aria-label={o.to} dir="ltr" />
          </>
        ) : (
          <Input {...date[period.kind]} name="date" defaultValue={when(period).date} aria-label={t.when} dir="ltr" />
        ))}
      {pick("cashier", t.allCashiers, choices.people)}
      {pick("category", t.allCategories, choices.categories)}
      {pick("item", t.allItems, choices.items)}
      {pick("type", t.allTypes, names(dict.enums.fulfillment))}
      {pick("method", t.allMethods, names(dict.enums.paymentMethod))}
      <Button type="submit" variant="black" data-testid="apply-filters">
        {o.filter}
      </Button>
      {clear && (
        <Button asChild variant="ghost">
          <Link href={clear}>{t.clear}</Link>
        </Button>
      )}
    </form>
  )
}

/** Gross to net, then what the system does and doesn't know about cost. Never called profit. */
function Statement({ dict, totals, goods, expenses, items }: { dict: Dictionary; totals: Totals; goods: GoodsCost; expenses: number | null; items: boolean }) {
  const t = dict.admin.reports
  // Some dishes without a recipe or a price would make profit look too good, so it is only shown for the part we know.
  const known = goods.costed > 0
  const complete = known && goods.costed >= goods.sold
  return (
    <Card title={t.statement} hint={items ? t.statementItems : t.statementHint}>
      <Lines
        rows={[
          [t.gross, <Money key="v" amount={totals.gross} />, "gross"],
          ...(items ? [] : [[t.fees, <Money key="v" amount={totals.fees} />, "fees"] as Line]),
          [t.discounts, <Money key="v" amount={0} />, "discounts"],
          [t.refunds, <Money key="v" amount={-totals.refunds} />, "refunds-line"],
          [t.net, <Money key="v" amount={totals.net} />, "net-line", true],
          ...(expenses === null
            ? []
            : ([
                [t.drawerExpenses, <Money key="v" amount={-expenses} />, "expenses"],
                [t.afterExpenses, <Money key="v" amount={totals.net - expenses} />, "after-expenses", true],
              ] as Line[])),
          [t.cogs, known ? <Money key="v" amount={-goods.cost} /> : t.notRecorded, "cogs"],
          ...(known && !complete
            ? ([[interpolate(t.marginKnown, { percent: Math.floor((goods.costed / goods.sold) * 100) }), <Money key="v" amount={goods.costed - goods.costedCost} />, "margin-known"]] as Line[])
            : []),
          [t.grossProfit, complete ? <Money key="v" amount={totals.net - goods.cost} /> : known ? t.costsMissing : t.notRecorded, "gross-profit", complete],
          [t.operatingProfit, t.notRecorded, "operating-profit"],
        ]}
      />
      <p className="text-sm text-muted-foreground">{t.profitHint}</p>
    </Card>
  )
}

/** Money that is not in net sales, and orders that never became a sale. */
function Attention({ dict, report }: { dict: Dictionary; report: Report }) {
  const t = dict.admin.reports
  const { facts, shifts } = report
  const both = (n: number, amount: number) => (
    <>
      {count.format(n)} · <Money amount={amount} />
    </>
  )
  const rows: Line[] = [
    ...(facts
      ? ([
          [t.cancelled, both(facts.cancelled, facts.cancelledValue), "cancelled"],
          [t.owed, both(facts.owed, facts.owedValue), "owed"],
          [t.unpaid, both(facts.unpaid, facts.unpaidValue), "unpaid"],
        ] as Line[])
      : []),
    ...(shifts ? ([[t.drawerDifference, <Money key="v" amount={shifts.difference} />, "drawer-difference"]] as Line[]) : []),
  ]
  if (rows.length === 0) return null
  return (
    <Card title={t.attention} hint={t.attentionHint}>
      <Lines rows={rows} />
    </Card>
  )
}

function Split<K extends string>({ title, hint, dict, totals, name }: { title: string; hint?: string; dict: Dictionary; totals: Map<K, Totals>; name: (key: K) => string }) {
  const t = dict.admin.reports
  return (
    <Card title={title} hint={hint}>
      <Rows
        empty={t.empty}
        head={["", t.orders, t.gross, t.refunds, t.net]}
        rows={[...totals]
          .sort(([, a], [, b]) => b.net - a.net)
          .map(([key, v]) => [name(key), count.format(v.orders), <Money key="g" amount={v.gross} />, <Money key="r" amount={v.refunds} />, <Money key="n" amount={v.net} />])}
      />
    </Card>
  )
}

function Tile({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="rounded-2xl border bg-background p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <div className="mt-1 text-xl font-bold text-foreground sm:text-2xl" data-testid={testId}>
        {children}
      </div>
    </div>
  )
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border bg-background p-4">
      <div>
        <h3 className="text-base font-semibold sm:text-base lg:text-base">{title}</h3>
        {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      </div>
      {children}
    </section>
  )
}

type Line = [label: string, value: ReactNode, testId: string, strong?: boolean]
function Lines({ rows }: { rows: Line[] }) {
  return (
    <dl className="space-y-1.5 text-sm">
      {rows.map(([label, value, testId, strong]) => (
        <div key={testId} className={cn("flex items-baseline justify-between gap-3", strong && "border-t pt-1.5 font-semibold text-foreground")}>
          <dt>{label}</dt>
          <dd className="text-end" data-testid={testId}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** First column names the row, the rest are numbers. */
function Rows({ head, rows, empty }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <p className="py-4 text-center text-sm">{empty}</p>
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            {head.map((h, i) => (
              <TableHead key={i} className={i === 0 ? "text-start" : "text-end"}>
                {h}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((cells, r) => (
            <TableRow key={r}>
              {cells.map((cell, i) => (
                <TableCell key={i} className={i === 0 ? "text-start" : "whitespace-nowrap text-end tabular-nums"}>
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
