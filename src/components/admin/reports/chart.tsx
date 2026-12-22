import { Price } from "@/components/atom/price"

export type Column = { key: string; label: string; tick: string; amount: number }

/** A round number at or above the tallest column: 1, 2 or 5 times a power of ten. */
export function niceTop(max: number): number {
  if (max <= 0) return 1000
  const power = 10 ** Math.floor(Math.log10(max))
  return [1, 2, 5, 10].map((n) => n * power).find((n) => n >= max)!
}

/**
 * Sales over time as plain columns: no chart library, no client code. Each
 * column's slot is the hover target; the table below holds every number.
 */
export function SalesChart({ title, columns }: { title: string; columns: Column[] }) {
  const top = niceTop(Math.max(0, ...columns.map((c) => c.amount)))
  const every = Math.ceil(columns.length / 8)
  return (
    <figure aria-label={title} className="flex gap-2" data-testid="sales-chart">
      <div className="flex h-44 flex-col justify-between text-end text-xs text-muted-foreground" aria-hidden="true">
        {[top, top / 2, 0].map((n) => (
          <Price key={n} amount={n} className="-my-2 justify-end" />
        ))}
      </div>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-44 items-end border-b border-border">
          <span className="absolute inset-x-0 top-0 border-t border-border" />
          <span className="absolute inset-x-0 top-1/2 border-t border-border" />
          {columns.map((c, i) => (
            <div key={c.key} className="group relative flex h-full min-w-0 flex-1 items-end justify-center px-px" data-bucket={c.key} data-amount={c.amount}>
              <span className="w-full max-w-6 rounded-t bg-primary group-hover:opacity-80" style={{ height: c.amount > 0 ? `max(2px, ${(c.amount / top) * 100}%)` : 0 }} />
              <span
                className={`pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-md border bg-background px-2 py-1 text-xs text-foreground shadow-sm group-hover:block ${i < columns.length / 2 ? "start-0" : "end-0"}`}
              >
                {c.label} · <Price amount={c.amount} className="font-semibold" />
              </span>
            </div>
          ))}
        </div>
        <div className="flex pt-1 text-xs text-muted-foreground" aria-hidden="true">
          {columns.map((c, i) => (
            <span key={c.key} className="relative h-4 min-w-0 flex-1">
              {i % every === 0 && <span className="absolute inset-x-0 flex justify-center whitespace-nowrap">{c.tick}</span>}
            </span>
          ))}
        </div>
      </div>
    </figure>
  )
}
