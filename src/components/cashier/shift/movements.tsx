"use client"

import type { CashMovementKind } from "@/generated/prisma/client"

import { Price } from "@/components/atom/price"
import { useDictionary } from "@/components/internationalization/use-dictionary"

export type MovementRow = { id: string; kind: CashMovementKind; amount: number; note: string; createdByName: string }

export function Movements({ rows }: { rows: MovementRow[] }) {
  const dict = useDictionary()
  if (rows.length === 0) return null
  return (
    <ul className="divide-y text-sm" data-testid="movements">
      {rows.map((m) => (
        <li key={m.id} className="flex items-baseline justify-between gap-3 py-2">
          <span>
            <span className="font-medium text-foreground">{dict?.enums?.cashMovementKind?.[m.kind] ?? m.kind}</span> · <bdi>{m.note}</bdi> · <bdi>{m.createdByName}</bdi>
          </span>
          <Money amount={m.amount} />
        </li>
      ))}
    </ul>
  )
}

/** Price with a real minus sign that stays on the left in Arabic too. */
export function Money({ amount }: { amount: number }) {
  return (
    <span className="whitespace-nowrap tabular-nums" dir="ltr">
      {amount < 0 && "−"}
      <Price amount={Math.abs(amount)} />
    </span>
  )
}
