"use client"

import { useEffect, useId, useState } from "react"

import { searchCustomers } from "@/components/customers/actions"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Input } from "@/components/ui/input"
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover"
import { matchesSearch, parseCustomerSearch, type Suggestion } from "@/lib/customers"
import { formatLocalPhone, normalizeRwandaPhone } from "@/lib/order/phone"
import { cn } from "@/lib/utils"

import { useTicket } from "./use-ticket"

const DEBOUNCE_MS = 120

/**
 * Name and phone, both optional. Typing in either lists the customers it could
 * be, from the first character; choosing one fills both. What is on screen
 * narrows at once and the server's answer replaces it.
 */
export function CustomerFields({
  lookup,
  pick,
  phoneNeeded,
  nameError,
  phoneError,
}: {
  lookup: (phone: string) => Promise<void>
  pick: (customer: Suggestion) => void
  phoneNeeded: boolean
  nameError?: string
  phoneError?: string
}) {
  const dict = useDictionary()
  const t = dict?.pos
  const ticket = useTicket()
  const listId = useId()
  const [field, setField] = useState<"name" | "phone" | null>(null)
  const [rows, setRows] = useState<Suggestion[]>([])
  const [active, setActive] = useState(-1)

  const typed = field ? ticket[field] : ""
  const search = parseCustomerSearch(typed)
  const matches = search ? rows.filter((c) => matchesSearch(search, c)) : []
  // A whole number is looked up by itself: nothing left to choose.
  const settled = field === "phone" && normalizeRwandaPhone(typed) !== null
  const open = matches.length > 0 && !settled
  const chosen = open ? matches[active] : undefined

  useEffect(() => {
    if (!field || !typed.trim() || settled) return
    let stale = false
    const id = window.setTimeout(async () => {
      // Offline: selling goes on without the list.
      const res = await searchCustomers(typed).catch(() => null)
      if (!stale && res?.success) setRows(res.data)
    }, DEBOUNCE_MS)
    return () => {
      stale = true
      window.clearTimeout(id)
    }
  }, [field, typed, settled])

  const close = () => {
    setField(null)
    setActive(-1)
  }
  const choose = (c: Suggestion) => {
    pick(c)
    close()
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault()
      const step = e.key === "ArrowDown" ? 1 : -1
      setActive(active < 0 && step < 0 ? matches.length - 1 : (active + step + matches.length) % matches.length)
    } else if (e.key === "Enter" && chosen) {
      e.preventDefault()
      choose(chosen)
    }
  }
  const change = (key: "name" | "phone", value: string) => {
    ticket.setField(key, value)
    setField(key)
    setActive(-1)
    if (key === "phone") void lookup(value)
  }
  const combobox = (key: "name" | "phone") => ({
    role: "combobox",
    "aria-autocomplete": "list" as const,
    "aria-expanded": open && field === key,
    "aria-controls": open && field === key ? listId : undefined,
    "aria-activedescendant": chosen && field === key ? `${listId}-${chosen.id}` : undefined,
    // The browser's own list would cover ours.
    autoComplete: "off",
    onKeyDown,
    onBlur: close,
    className: "h-11",
  })

  return (
    <Popover open={open} onOpenChange={(next) => !next && close()}>
      <PopoverAnchor className="grid gap-2 sm:grid-cols-2">
        <Field error={nameError}>
          <Input
            {...combobox("name")}
            value={ticket.name}
            onChange={(e) => change("name", e.target.value)}
            maxLength={60}
            placeholder={t?.name ?? "Name (optional)"}
            aria-label={t?.name ?? "Name (optional)"}
            data-testid="pos-name"
          />
        </Field>
        <Field error={phoneError}>
          <Input
            {...combobox("phone")}
            value={ticket.phone}
            onChange={(e) => change("phone", e.target.value)}
            type="tel"
            inputMode="tel"
            dir="ltr"
            maxLength={20}
            placeholder={phoneNeeded ? (t?.phone ?? "Phone") : (t?.phoneOptional ?? "Phone (optional)")}
            aria-label={t?.phone ?? "Phone"}
            data-testid="pos-phone"
          />
        </Field>
      </PopoverAnchor>
      {/* Floats over the ticket, whose edge would cut it off. The field keeps the focus; its blur closes the list. */}
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) rounded-xl p-1"
        onOpenAutoFocus={(e) => e.preventDefault()}
        onCloseAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onMouseDown={(e) => e.preventDefault()}
      >
        <ul id={listId} role="listbox" aria-label={dict?.customers?.title ?? "Customers"} data-testid="pos-suggestions">
          {matches.map((c, i) => (
            <li
              key={c.id}
              id={`${listId}-${c.id}`}
              role="option"
              aria-selected={i === active}
              onClick={() => choose(c)}
              className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-sm hover:bg-muted", i === active && "bg-muted")}
              data-testid="pos-suggestion"
            >
              <bdi className="min-w-0 truncate font-semibold text-foreground">{c.name || dict?.customers?.unnamed}</bdi>
              <span dir="ltr" className="shrink-0 tabular-nums">
                {formatLocalPhone(c.phone)}
              </span>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  )
}

export function Field({ error, children }: { error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      {children}
      {error && (
        <p className="text-xs font-medium text-destructive" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
