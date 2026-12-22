"use client"

import { useState } from "react"

import type { StockUnit } from "@/generated/prisma/client"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { bigUnit, round3, shownQuantity, type ShownUnit } from "@/lib/stock/rules"
import { cn } from "@/lib/utils"

const format = new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 })

/** "1.5 kg", "20 g", "12 pcs". */
export function Quantity({ value, unit, signed = false, className }: { value: number; unit: StockUnit; signed?: boolean; className?: string }) {
  const dict = useDictionary()
  const shown = shownQuantity(value, unit)
  return (
    <span className={cn("inline-block whitespace-nowrap tabular-nums", className)} data-value={value}>
      <bdi dir="ltr">
        {value < 0 ? "−" : signed && value > 0 ? "+" : ""}
        {format.format(Math.abs(shown.value))}
      </bdi>{" "}
      {dict?.enums?.stockUnit?.[shown.unit] ?? shown.unit}
    </span>
  )
}

/** Typed in grams or kilos, handed over in the item's own unit. Null = empty, NaN = not a number. */
export function QuantityField({
  id,
  label,
  unit,
  value,
  onChange,
  error,
  className,
  testId = id,
}: {
  id: string
  label?: string
  unit: StockUnit
  value: number | null
  onChange: (value: number | null) => void
  error?: string
  className?: string
  testId?: string
}) {
  const dict = useDictionary()
  const start = value === null || Number.isNaN(value) ? { value: "", unit } : shownQuantity(value, unit)
  const [amount, setAmount] = useState(String(start.value))
  const [shown, setShown] = useState<ShownUnit>(start.unit)
  const big = bigUnit(unit)
  const emit = (text: string, as: ShownUnit) => onChange(text.trim() === "" ? null : round3(Number(text.replace(",", ".")) * (as === unit ? 1 : 1000)))
  const name = (u: ShownUnit) => dict?.enums?.stockUnit?.[u] ?? u
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && <Label htmlFor={id}>{label}</Label>}
      <div className="flex items-center gap-1.5" dir="ltr">
        <Input
          id={id}
          inputMode="decimal"
          className="min-w-20 bg-background"
          aria-label={label ? undefined : dict?.admin?.stock?.quantity}
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            emit(e.target.value, shown)
          }}
          data-testid={testId}
        />
        {big ? (
          <select
            value={shown}
            aria-label={dict?.admin?.stock?.unit}
            onChange={(e) => {
              const next = e.target.value as ShownUnit
              setShown(next)
              emit(amount, next)
            }}
            className="h-9 rounded-md border bg-background px-2 text-sm"
          >
            {[unit, big].map((u) => (
              <option key={u} value={u}>
                {name(u)}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-sm">{name(unit)}</span>
        )}
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}
