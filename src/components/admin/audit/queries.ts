import "server-only"

import { db } from "@/lib/db"

export const PAGE_SIZE = 50
/** The first word of an action, e.g. "menu" in "menu.item.update". */
export const AREAS = ["menu", "stock", "order", "payment", "shift", "settings", "staff", "device", "rider", "table"] as const
export type Area = (typeof AREAS)[number]

export function parseAuditFilters(sp: Record<string, string | string[] | undefined>): { area: Area | ""; page: number } {
  const area = AREAS.find((a) => a === sp.area) ?? ""
  const page = Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1
  return { area, page: Math.max(1, Math.min(1000, page)) }
}

export async function getAuditLog({ area, page }: { area: Area | ""; page: number }) {
  const where = area ? { action: { startsWith: `${area}.` } } : {}
  const [rows, total] = await Promise.all([
    db.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.auditLog.count({ where }),
  ])
  return { rows, total }
}
