"use server"

import { Prisma } from "@/generated/prisma/client"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { db } from "@/lib/db"
import { generateTableCode } from "@/lib/order/table-code"

import { adminGuard, revalidateAll } from "../guard"
import { firstError } from "../validation"
import { TableSchema } from "./validation"

const isUniqueViolation = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002"

export async function saveTable(id: string | null, input: unknown): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard()
  if ("error" in guard) return fail(guard.error)
  const parsed = TableSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data

  try {
    if (id) {
      const row = await db.table.update({ where: { id }, data: { label: d.label, sortOrder: d.sortOrder, active: d.active } })
      revalidateAll()
      return ok({ id: row.id })
    }
    // A fresh code collides with one in 2^50; retry rather than ever fail a save.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const row = await db.table.create({
          data: { restaurantId: "default", label: d.label, sortOrder: d.sortOrder, active: d.active, code: generateTableCode() },
        })
        revalidateAll()
        return ok({ id: row.id })
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
      }
    }
    return fail("GENERIC")
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return fail("NOT_FOUND")
    console.error("[saveTable] failed", error)
    return fail("GENERIC")
  }
}

/** New code; the QR printed with the old one stops working at once. */
export async function regenerateTableCode(id: string): Promise<ActionResponse<{ id: string }>> {
  const guard = await adminGuard()
  if ("error" in guard) return fail(guard.error)
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const row = await db.table.update({ where: { id }, data: { code: generateTableCode() } })
        revalidateAll()
        return ok({ id: row.id })
      } catch (error) {
        if (!isUniqueViolation(error)) throw error
      }
    }
    return fail("GENERIC")
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return fail("NOT_FOUND")
    console.error("[regenerateTableCode] failed", error)
    return fail("GENERIC")
  }
}
