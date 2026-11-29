"use client"

import { useSyncExternalStore } from "react"
import { create } from "zustand"
import { createJSONStorage, persist } from "zustand/middleware"

import { STORAGE_KEYS } from "@/lib/order/storage"
import { MAX_LINES, MAX_QUANTITY } from "@/lib/order/pricing"

import type { CartLine } from "./types"
import { lineSignature } from "./util"

/** A guest who scanned a table QR orders dine-in; the table is forgotten after 3 h. */
export const TABLE_TTL_MS = 3 * 60 * 60 * 1000

export type CartTable = { code: string; label: string; setAt: number }

type CartState = {
  lines: CartLine[]
  table: CartTable | null
  setTable: (table: { code: string; label: string }) => void
  clearTable: () => void
  add: (line: Omit<CartLine, "key">) => void
  setQuantity: (key: string, quantity: number) => void
  remove: (key: string) => void
  clear: () => void
}

function newKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

const clampQty = (q: number) => Math.min(Math.max(Math.round(q), 1), MAX_QUANTITY)

/** The cart (zustand + localStorage, mkan's state library). Ids only. */
export const useCart = create<CartState>()(
  persist(
    (set) => ({
      lines: [],
      table: null,
      setTable: ({ code, label }) => set({ table: { code, label, setAt: Date.now() } }),
      clearTable: () => set({ table: null }),
      add: (incoming) =>
        set((state) => {
          const sig = lineSignature(incoming)
          const existing = state.lines.find((l) => lineSignature(l) === sig)
          if (existing) {
            return {
              lines: state.lines.map((l) =>
                l.key === existing.key ? { ...l, quantity: clampQty(l.quantity + incoming.quantity) } : l
              ),
            }
          }
          if (state.lines.length >= MAX_LINES) return state
          return { lines: [...state.lines, { ...incoming, quantity: clampQty(incoming.quantity), key: newKey() }] }
        }),
      setQuantity: (key, quantity) =>
        set((state) => ({ lines: state.lines.map((l) => (l.key === key ? { ...l, quantity: clampQty(quantity) } : l)) })),
      remove: (key) => set((state) => ({ lines: state.lines.filter((l) => l.key !== key) })),
      // A placed order ends the visit: the next one starts as takeaway unless the QR is scanned again.
      clear: () => set({ lines: [], table: null }),
    }),
    {
      name: STORAGE_KEYS.cart,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({ lines: state.lines, table: state.table }),
      // Drop a table the guest scanned more than 3 h ago, so someone who left isn't stuck at it.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<Pick<CartState, "lines" | "table">>
        const fresh = p.table && Date.now() - p.table.setAt < TABLE_TTL_MS ? p.table : null
        return { ...current, lines: p.lines ?? current.lines, table: fresh }
      },
    }
  )
)

const subscribeHydration = (cb: () => void) => useCart.persist.onFinishHydration(cb)

/** True once the persisted cart has loaded — render cart UI only after this. */
export function useCartHydrated(): boolean {
  return useSyncExternalStore(
    subscribeHydration,
    () => useCart.persist.hasHydrated(),
    () => false
  )
}
