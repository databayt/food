import "server-only"

import { db } from "@/lib/db"

import { TABLE_CODE_PATTERN } from "./table-code"

export type ResolvedTable = { id: string; code: string; label: string }

/** An ACTIVE table by its QR code; unknown, malformed or switched-off codes give null. */
export async function resolveTable(code: string | null | undefined): Promise<ResolvedTable | null> {
  if (!code || !TABLE_CODE_PATTERN.test(code)) return null
  return db.table.findFirst({ where: { code, active: true }, select: { id: true, code: true, label: true } })
}
