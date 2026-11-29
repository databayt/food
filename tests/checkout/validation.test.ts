import { describe, expect, it } from "vitest"

import { CheckoutFormSchema, CreateOrderSchema } from "@/components/order/checkout/validation"
import { getRememberedCustomer, rememberCustomer } from "@/components/order/cart/history"
import { STORAGE_KEYS } from "@/lib/order/storage"

const form = { name: "", phone: "078 123 4567", fulfillment: "PICKUP", address: "", paymentMethod: "MOMO", momoPhone: "", note: "" } as const
const order = {
  idempotencyKey: "5b0c3a7e-8d2f-4a61-9f3c-2e7b1d4c9a10",
  locale: "en",
  phone: "078 123 4567",
  fulfillment: "PICKUP",
  paymentMethod: "MOMO",
  lines: [{ itemId: "i1", quantity: 1 }],
}

describe("checkout validation — one-press MoMo", () => {
  it("the form passes with phone only (name optional)", () => {
    expect(CheckoutFormSchema.safeParse(form).success).toBe(true)
  })
  it("a one-letter name or a 61-character name is still rejected", () => {
    expect(CheckoutFormSchema.safeParse({ ...form, name: "A" }).success).toBe(false)
    expect(CheckoutFormSchema.safeParse({ ...form, name: "x".repeat(61) }).success).toBe(false)
    expect(CheckoutFormSchema.safeParse({ ...form, name: "Al" }).success).toBe(true)
  })
  it("the server schema normalizes a missing or empty name to empty", () => {
    expect(CreateOrderSchema.parse(order).name).toBe("")
    expect(CreateOrderSchema.parse({ ...order, name: "  " }).name).toBe("")
  })
  it("a bad phone still fails", () => {
    expect(CheckoutFormSchema.safeParse({ ...form, phone: "12" }).success).toBe(false)
  })
})

describe("checkout validation — dine-in", () => {
  it("DINE_IN needs no address on the form", () => {
    expect(CheckoutFormSchema.safeParse({ ...form, fulfillment: "DINE_IN" }).success).toBe(true)
  })
  it("the server requires a table code for DINE_IN, and only then", () => {
    const missing = CreateOrderSchema.safeParse({ ...order, fulfillment: "DINE_IN" })
    expect(missing.success).toBe(false)
    expect(!missing.success && missing.error.issues[0]).toMatchObject({ path: ["tableCode"], message: "TABLE_REQUIRED" })
    const ok = CreateOrderSchema.parse({ ...order, fulfillment: "DINE_IN", tableCode: " ABCDEFGH23 " })
    expect(ok).toMatchObject({ fulfillment: "DINE_IN", tableCode: "abcdefgh23", address: "" })
    expect(CreateOrderSchema.parse(order).tableCode).toBe("")
  })
  it("delivery still needs an address", () => {
    expect(CreateOrderSchema.safeParse({ ...order, fulfillment: "DELIVERY" }).success).toBe(false)
  })
})

describe("remembered customer (cb:customer)", () => {
  it("round-trips name, address, pin and payer number", () => {
    window.localStorage.clear()
    const pin = { lat: -1.95, lng: 30.06, accuracy: 20 }
    rememberCustomer({ name: "", phone: "0781234567", fulfillment: "DELIVERY", address: "KG 11 Ave", location: pin, momoPhone: "0791234567" })
    expect(getRememberedCustomer()).toEqual({ name: "", phone: "0781234567", fulfillment: "DELIVERY", address: "KG 11 Ave", location: pin, momoPhone: "0791234567" })
    expect(window.localStorage.getItem(STORAGE_KEYS.customer)).toContain("KG 11 Ave")
  })
  it("reads a legacy record without a name", () => {
    window.localStorage.setItem(STORAGE_KEYS.customer, JSON.stringify({ phone: "0781234567" }))
    expect(getRememberedCustomer()?.name).toBe("")
  })
})
