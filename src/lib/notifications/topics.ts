import type { UserRole } from "@/generated/prisma/client"
import { can, type Permission } from "@/lib/permissions"

/** What a person can follow. The permission decides who may; the choice is their own. */
export const TOPICS = ["approvals", "payments", "shifts", "stock", "reports", "system"] as const
export type Topic = (typeof TOPICS)[number]

const NEEDS: Record<Topic, Permission> = {
  approvals: "order.cancel.approve",
  payments: "payment.refund",
  shifts: "shift.approve",
  stock: "inventory.manage",
  reports: "reports.view",
  system: "settings.manage",
}

export const KINDS = {
  CANCEL_REQUESTED: "approvals",
  REFUND_DUE: "payments",
  PAYMENT_DUPLICATE: "payments",
  SHIFT_CLOSED: "shifts",
  STOCK_OUT: "stock",
  STOCK_LOW: "stock",
  STOCK_EXPIRED: "stock",
  STOCK_EXPIRING: "stock",
  STOCK_MISMATCH: "stock",
  STOCK_UNUSUAL: "stock",
  REPORT_DAY: "reports",
  REPORT_MONTH: "reports",
  REPORT_YEAR: "reports",
  STOCK_STUCK: "system",
  PAYMENTS_JOB_DOWN: "system",
  WHATSAPP_DOWN: "system",
} as const satisfies Record<string, Topic>
export type Kind = keyof typeof KINDS

/** Something that happened, not a state: it never "ends", so it is only ever listed. */
const MOMENTS: readonly Kind[] = ["PAYMENT_DUPLICATE", "REPORT_DAY", "REPORT_MONTH", "REPORT_YEAR"]
export const isMoment = (kind: string) => (MOMENTS as readonly string[]).includes(kind)

export const isKind = (v: string): v is Kind => Object.hasOwn(KINDS, v)
export const mayFollow = (role: UserRole, topic: Topic) => can(role, NEEDS[topic])
export const topicsFor = (role: UserRole): Topic[] => TOPICS.filter((t) => mayFollow(role, t))
export const kindsOf = (topics: readonly string[]): Kind[] => (Object.keys(KINDS) as Kind[]).filter((k) => topics.includes(KINDS[k]))
