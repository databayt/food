"use client"

import { createContext, useContext, useMemo, useReducer } from "react"

import { lineSignature, MAX_LINES, MAX_QUANTITY, type CartLine, type Fulfillment, type Method, type TicketFields } from "./pure"

type State = TicketFields & {
  lines: CartLine[]
  fulfillment: Fulfillment
  method: Method
  /** Cash received, digits only. */
  cash: string
  /** Idempotency key of the ticket being charged: a retry can never ring it up twice. */
  chargeKey: string | null
}

const EMPTY: State = { lines: [], fulfillment: "PICKUP", method: "CASH", cash: "", chargeKey: null, name: "", phone: "", address: "", note: "" }

type Action =
  | { type: "add"; line: Omit<CartLine, "key"> }
  | { type: "quantity"; key: string; quantity: number }
  | { type: "remove"; key: string }
  | { type: "field"; field: keyof TicketFields; value: string }
  | { type: "fulfillment"; value: Fulfillment }
  | { type: "method"; value: Method }
  | { type: "cash"; value: string }
  | { type: "key"; value: string | null }
  | { type: "clear" }

const clamp = (q: number) => Math.min(Math.max(Math.round(q), 1), MAX_QUANTITY)

function reduce(s: State, a: Action): State {
  switch (a.type) {
    case "add": {
      const sig = lineSignature(a.line)
      const existing = s.lines.find((l) => lineSignature(l) === sig)
      if (existing) return { ...s, chargeKey: null, lines: s.lines.map((l) => (l.key === existing.key ? { ...l, quantity: clamp(l.quantity + a.line.quantity) } : l)) }
      if (s.lines.length >= MAX_LINES) return s
      return { ...s, chargeKey: null, lines: [...s.lines, { ...a.line, quantity: clamp(a.line.quantity), key: crypto.randomUUID() }] }
    }
    case "quantity":
      return { ...s, chargeKey: null, lines: s.lines.map((l) => (l.key === a.key ? { ...l, quantity: clamp(a.quantity) } : l)) }
    case "remove":
      return { ...s, chargeKey: null, lines: s.lines.filter((l) => l.key !== a.key) }
    case "field":
      return { ...s, [a.field]: a.value, chargeKey: null }
    case "fulfillment":
      return { ...s, fulfillment: a.value, chargeKey: null }
    case "method":
      return { ...s, method: a.value, chargeKey: null }
    case "cash":
      return { ...s, cash: a.value, chargeKey: null }
    case "key":
      return { ...s, chargeKey: a.value }
    case "clear":
      return EMPTY
  }
}

type Ctx = State & {
  add: (line: Omit<CartLine, "key">) => void
  setQuantity: (key: string, quantity: number) => void
  remove: (key: string) => void
  setField: (field: keyof TicketFields, value: string) => void
  setFulfillment: (v: Fulfillment) => void
  setMethod: (v: Method) => void
  setCash: (v: string) => void
  /** The key for this charge attempt: minted once, reused by every retry of the same ticket. */
  takeChargeKey: () => string
  /** Charging failed for good (a cancelled prompt): the next try is a new order. */
  dropChargeKey: () => void
  clear: () => void
}

const TicketContext = createContext<Ctx | null>(null)

/** The counter ticket lives above the pages, so a trip to the queue never loses a half-rung order. */
export function TicketProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = useReducer(reduce, EMPTY)
  const value = useMemo<Ctx>(
    () => ({
      ...state,
      add: (line) => dispatch({ type: "add", line }),
      setQuantity: (key, quantity) => dispatch({ type: "quantity", key, quantity }),
      remove: (key) => dispatch({ type: "remove", key }),
      setField: (field, v) => dispatch({ type: "field", field, value: v }),
      setFulfillment: (v) => dispatch({ type: "fulfillment", value: v }),
      setMethod: (v) => dispatch({ type: "method", value: v }),
      setCash: (v) => dispatch({ type: "cash", value: v }),
      takeChargeKey: () => {
        if (state.chargeKey) return state.chargeKey
        const key = crypto.randomUUID()
        dispatch({ type: "key", value: key })
        return key
      },
      dropChargeKey: () => dispatch({ type: "key", value: null }),
      clear: () => dispatch({ type: "clear" }),
    }),
    [state]
  )
  return <TicketContext.Provider value={value}>{children}</TicketContext.Provider>
}

export function useTicket(): Ctx {
  const ctx = useContext(TicketContext)
  if (!ctx) throw new Error("useTicket outside <TicketProvider>")
  return ctx
}
