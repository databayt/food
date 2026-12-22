export const COPIES = ["customer", "kitchen", "internal"] as const
export type ReceiptCopy = (typeof COPIES)[number]
export const parseCopy = (value: unknown): ReceiptCopy => COPIES.find((c) => c === value) ?? "customer"
