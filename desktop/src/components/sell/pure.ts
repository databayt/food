// The ticket's arithmetic and the order payload — pure, no imports at runtime, tested with node --test.
// The server prices every line again; this is what the cashier sees and what an offline receipt prints.
import type { MenuData, PosOrderRequest, PosResult } from "../../lib/contract.ts"

export type MenuView = MenuData["menu"]
export type MenuItemView = MenuView["categories"][number]["items"][number]
export type MenuOption = MenuItemView["modifierGroups"][number]["options"][number]

export const MAX_QUANTITY = 20
export const MAX_LINES = 30

export type CartLine = { key: string; itemId: string; optionIds: string[]; quantity: number; note: string }

export type ResolvedLine = {
  line: CartLine
  item: MenuItemView | null
  options: MenuOption[]
  unitPrice: number
  lineTotal: number
  /** Item missing, sold out, or an option no longer valid. */
  unavailable: boolean
}

export function indexMenu(menu: MenuView): Map<string, MenuItemView> {
  const map = new Map<string, MenuItemView>()
  for (const c of menu.categories) for (const i of c.items) map.set(i.id, i)
  return map
}

/** (unit price + options) × quantity, whole francs — the web app's computeLine. */
export function computeLine(unitPrice: number, quantity: number, modifierPrices: number[]): number {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) throw new RangeError(`Invalid quantity: ${quantity}`)
  return (unitPrice + modifierPrices.reduce((s, p) => s + p, 0)) * quantity
}

export function groupsOk(item: MenuItemView, optionIds: string[]): boolean {
  return item.modifierGroups.every((g) => {
    const picked = g.options.filter((o) => optionIds.includes(o.id)).length
    return picked >= g.minSelect && picked <= g.maxSelect
  })
}

export function resolveCart(lines: CartLine[], items: Map<string, MenuItemView>): ResolvedLine[] {
  return lines.map((line) => {
    const item = items.get(line.itemId) ?? null
    const all = item?.modifierGroups.flatMap((g) => g.options) ?? []
    const options = line.optionIds.map((id) => all.find((o) => o.id === id)).filter((o): o is MenuOption => !!o)
    const unavailable = !item || !item.isAvailable || options.length !== line.optionIds.length || options.some((o) => !o.isAvailable) || !groupsOk(item, line.optionIds)
    const quantity = Math.min(Math.max(line.quantity, 1), MAX_QUANTITY)
    const lineTotal = item ? computeLine(item.price, quantity, options.map((o) => o.price)) : 0
    return { line, item, options, unitPrice: item?.price ?? 0, lineTotal, unavailable }
  })
}

export const subtotal = (resolved: ResolvedLine[]): number => resolved.filter((r) => !r.unavailable).reduce((s, r) => s + r.lineTotal, 0)
export const cartCount = (lines: CartLine[]): number => lines.reduce((s, l) => s + l.quantity, 0)

/** Identity of a line's contents: identical adds merge into one line. */
export const lineSignature = (l: Pick<CartLine, "itemId" | "optionIds" | "note">): string => `${l.itemId}|${[...l.optionIds].sort().join(",")}|${l.note.trim()}`

/** Does tapping this item need a choice first (e.g. which drink)? */
export const needsChoice = (item: MenuItemView): boolean => item.modifierGroups.some((g) => g.minSelect > 0)

export type Method = "CASH" | "MOMO"
export type Fulfillment = "PICKUP" | "DELIVERY"

/** Why a ticket cannot be rung up with no connection, or null when it can (cash pickup only). */
export type OfflineBlock = "MOMO" | "DELIVERY" | "TENDER" | null

export function offlineBlock(a: { method: Method; fulfillment: Fulfillment; tendered: number; total: number }): OfflineBlock {
  if (a.method === "MOMO") return "MOMO"
  if (a.fulfillment === "DELIVERY") return "DELIVERY"
  if (a.tendered < a.total) return "TENDER"
  return null
}

export type TicketFields = { name: string; phone: string; address: string; note: string }

/** The `POST /api/pos/orders` body. Names and prices are never sent: the server reads them from its database. */
export function buildOrderRequest(a: {
  idempotencyKey: string
  locale: PosOrderRequest["locale"]
  lines: CartLine[]
  fulfillment: Fulfillment
  fields: TicketFields
  method: Method
  tendered: number | undefined
}): PosOrderRequest {
  const clean = (v: string) => v.trim() || undefined
  return {
    idempotencyKey: a.idempotencyKey,
    locale: a.locale,
    lines: a.lines.map(({ itemId, optionIds, quantity, note }) => ({ itemId, optionIds, quantity, note })),
    fulfillment: a.fulfillment,
    name: clean(a.fields.name),
    phone: clean(a.fields.phone),
    address: a.fulfillment === "DELIVERY" ? clean(a.fields.address) : undefined,
    note: clean(a.fields.note),
    method: a.method,
    tendered: a.method === "CASH" ? a.tendered : undefined,
  }
}

/** A ticket rung up with no connection: all the receipt needs, kept until it syncs. */
export type OfflineSale = {
  ticket: string
  idempotencyKey: string
  at: string
  fulfillment: Fulfillment
  customerName: string
  lines: { quantity: number; name: string; modifiers: string[]; note: string; lineTotal: number }[]
  total: number
  tendered: number
  change: number
}

export function offlineSale(a: { ticket: string; idempotencyKey: string; at: Date; resolved: ResolvedLine[]; fields: TicketFields; tendered: number }): OfflineSale {
  const total = subtotal(a.resolved)
  return {
    ticket: a.ticket,
    idempotencyKey: a.idempotencyKey,
    at: a.at.toISOString(),
    fulfillment: "PICKUP",
    customerName: a.fields.name.trim(),
    lines: a.resolved
      .filter((r) => !r.unavailable && r.item)
      .map((r) => ({ quantity: r.line.quantity, name: r.item?.name ?? "", modifiers: r.options.map((o) => o.name), note: r.line.note, lineTotal: r.lineTotal })),
    total,
    tendered: a.tendered,
    change: Math.max(a.tendered - total, 0),
  }
}

/** What the Done screen shows: the server's order, or the offline ticket waiting to sync. */
export type Settled = { kind: "server"; result: PosResult } | { kind: "offline"; sale: OfflineSale }
