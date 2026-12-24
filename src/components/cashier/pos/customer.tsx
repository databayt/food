"use client"

import { useRef, useState } from "react"
import { Pencil } from "lucide-react"

import { lookupCustomer } from "@/components/customers/actions"
import { CustomerForm } from "@/components/customers/form"
import type { KnownCustomer } from "@/components/customers/types"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { parseCustomerSearch, type Suggestion } from "@/lib/customers"
import { formatLocalPhone, normalizeRwandaPhone } from "@/lib/order/phone"
import { TIME_ZONE } from "@/lib/site"

import { useTicket } from "./use-ticket"

export type Found = { phone: string; customer: KnownCustomer | null }

/**
 * Recognise the caller. A complete number is looked up as it is typed;
 * the answer is used only if that number is still in the field.
 */
export function useCustomerLookup(lang: Locale) {
  const [found, setFound] = useState<Found | null>(null)
  /** The name we filled in, so another number replaces it but never one the cashier typed. */
  const filled = useRef<string | null>(null)
  const current = () => normalizeRwandaPhone(useTicket.getState().phone)

  const lookup = async (raw: string, force = false) => {
    const phone = normalizeRwandaPhone(raw)
    if (!force) {
      // Never answer from the last ticket: that sale may have been this customer's first.
      setFound(null)
      if (filled.current !== null && useTicket.getState().name === filled.current) useTicket.getState().setField("name", "")
      filled.current = null
    }
    if (!phone) return
    try {
      const res = await lookupCustomer({ phone, locale: lang })
      if (!res.success || current() !== phone) return
      setFound({ phone, customer: res.data })
      const ticket = useTicket.getState()
      // Being charged: a change now would drop the key that stops a retry charging twice.
      if (!res.data?.name || ticket.chargeKey || (ticket.name && ticket.name !== filled.current)) return
      ticket.setField("name", res.data.name)
      filled.current = res.data.name
    } catch {
      // Offline: selling goes on without the card.
    }
  }
  /** Chosen from the list: both boxes at once, over whatever was half typed. */
  const pick = (c: Suggestion) => {
    const ticket = useTicket.getState()
    ticket.setField("phone", formatLocalPhone(c.phone))
    // No name on file: keep one the cashier typed, but not digits typed there to find them.
    if (c.name || parseCustomerSearch(ticket.name)?.by === "phone") ticket.setField("name", c.name)
    filled.current = c.name || null
    setFound(null)
    void lookup(c.phone, true)
  }
  return { found, lookup, pick }
}

export function CustomerCard({ lang, found, onEdited }: { lang: Locale; found: Found | null; onEdited: () => void }) {
  const dict = useDictionary()
  const t = dict?.pos?.known
  const ticket = useTicket()
  const [editing, setEditing] = useState(false)
  if (!found || found.phone !== normalizeRwandaPhone(ticket.phone)) return null
  const c = found.customer
  if (!c) return <p className="text-xs font-medium text-emerald-700" data-testid="pos-customer-new">{t?.new ?? "New customer"}</p>

  const last = c.lastOrderAt && new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeZone: TIME_ZONE }).format(new Date(c.lastOrderAt))
  return (
    <section className="space-y-1 rounded-xl bg-muted px-3 py-2 text-xs" data-testid="pos-customer">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0">
          <bdi className="font-semibold text-foreground">{c.name || dict?.customers?.unnamed}</bdi>
          <span className="block">
            {interpolate(t?.orders ?? "{count} paid orders", { count: c.orders })}
            {last && ` · ${interpolate(t?.last ?? "Last order {date}", { date: last })}`}
          </span>
        </p>
        <Button type="button" variant="ghost" size="icon" className="size-9 shrink-0 rounded-full px-0" onClick={() => setEditing(true)} aria-label={t?.edit ?? "Edit details"} data-testid="pos-customer-edit">
          <Pencil />
        </Button>
      </div>
      {c.favourites.length > 0 && <p>{interpolate(t?.favourites ?? "Usually orders: {items}", { items: c.favourites.join(", ") })}</p>}
      {c.preferences && <p className="whitespace-pre-line font-medium text-foreground">{c.preferences}</p>}
      {c.comments && <p className="whitespace-pre-line text-amber-900">{c.comments}</p>}
      {ticket.fulfillment === "DELIVERY" && c.addresses.length > 0 && (
        <div className="space-y-1 pt-1">
          <p>{t?.addresses ?? "Delivered before to"}</p>
          {c.addresses.map((a) => (
            <Button key={a} type="button" variant="outline" size="sm" className="h-auto min-h-9 w-full justify-start whitespace-normal py-1.5 text-start text-xs" onClick={() => ticket.setField("address", a)} data-testid="pos-customer-address">
              {a}
            </Button>
          ))}
        </div>
      )}
      <Sheet open={editing} onOpenChange={setEditing}>
        <SheetContent side="bottom" className="mx-auto max-w-lg rounded-t-[2rem] p-4">
          <SheetHeader className="p-0">
            <SheetTitle>{t?.edit ?? "Edit details"}</SheetTitle>
            <SheetDescription dir="ltr" className="text-start">
              {ticket.phone}
            </SheetDescription>
          </SheetHeader>
          <CustomerForm
            customer={c}
            onSaved={() => {
              setEditing(false)
              onEdited()
            }}
          />
        </SheetContent>
      </Sheet>
    </section>
  )
}
