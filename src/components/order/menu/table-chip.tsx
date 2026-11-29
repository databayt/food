"use client"

import { useEffect, useState } from "react"
import { UtensilsCrossed, X } from "lucide-react"

import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { cn } from "@/lib/utils"

import { useCart, useCartHydrated } from "../cart/use-cart"

/** Remembers the table from `?t=` (resolved on the server), and tells the guest when the code didn't work. */
export function TableSync({ table, invalid }: { table: { code: string; label: string } | null; invalid: boolean }) {
  const dict = useDictionary()
  const hydrated = useCartHydrated()
  const setTable = useCart((s) => s.setTable)
  const [notice, setNotice] = useState(invalid)

  useEffect(() => {
    if (!hydrated || !table) return
    setTable(table)
    // The code has done its job: keep the address clean so "switch to takeaway" sticks on reload.
    window.history.replaceState(null, "", window.location.pathname)
  }, [hydrated, table, setTable])

  useEffect(() => {
    if (invalid) window.history.replaceState(null, "", window.location.pathname)
  }, [invalid])

  if (!notice) return null
  return (
    <div role="status" className="mx-auto flex max-w-5xl items-start gap-2 px-4 pt-3 text-sm" data-testid="table-invalid">
      <p className="flex-1 rounded-xl bg-amber-50 px-3 py-2 font-medium text-amber-900">{dict?.order?.tableInvalid}</p>
      <button type="button" className="mt-1 text-muted-foreground" aria-label={dict?.common?.back} onClick={() => setNotice(false)}>
        <X className="size-4" />
      </button>
    </div>
  )
}

/** "Table 4 ✕" — the ✕ switches this visit back to takeaway. */
export function TableChip({ className }: { className?: string }) {
  const dict = useDictionary()
  const hydrated = useCartHydrated()
  const table = useCart((s) => s.table)
  const clearTable = useCart((s) => s.clearTable)
  if (!hydrated || !table) return null
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 rounded-full bg-foreground py-1 ps-3 pe-1 text-sm font-semibold text-background", className)}
      data-testid="table-chip"
    >
      <UtensilsCrossed className="size-4" />
      <span>{interpolate(dict?.order?.tableChip ?? "Table {label}", { label: table.label })}</span>
      <button
        type="button"
        onClick={clearTable}
        aria-label={dict?.order?.tableSwitch}
        title={dict?.order?.tableSwitch}
        className="grid size-6 place-items-center rounded-full hover:bg-background/20"
        data-testid="table-clear"
      >
        <X className="size-4" />
      </button>
    </span>
  )
}
