"use server"

import bcrypt from "bcryptjs"
import { Prisma } from "@/generated/prisma/client"

import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, auditUpdate, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"
import { canAssignRole } from "@/lib/permissions"

import { adminGuard } from "../guard"
import { firstError } from "../validation"
import { CreateStaffSchema, UpdateStaffSchema } from "./validation"

async function ownerExists(): Promise<boolean> {
  return (await db.user.count({ where: { role: "OWNER", isActive: true } })) > 0
}

export async function createStaff(input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("staff.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = CreateStaffSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const { password, ...rest } = parsed.data
  try {
    if (!canAssignRole(guard.session.user.role, rest.role, await ownerExists())) return fail("OWNER_ONLY")
    const passwordHash = await bcrypt.hash(password, 12)
    await db.$transaction(async (tx) => {
      const user = await tx.user.create({ data: { ...rest, passwordHash }, select: { id: true } })
      await audit(tx, staffActor(guard.session), { action: "staff.create", entityType: "user", entityId: user.id, after: { ...rest } })
    })
    return ok(null)
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return fail("EMAIL_TAKEN", { errors: { email: "EMAIL_TAKEN" } })
    }
    console.error("[createStaff] failed", error)
    return fail("GENERIC")
  }
}

/** Deactivating (not deleting) keeps the audit trail's actor names intact. */
export async function updateStaff(id: string, input: unknown): Promise<ActionResponse<null>> {
  const guard = await adminGuard("staff.manage")
  if ("error" in guard) return fail(guard.error)
  const parsed = UpdateStaffSchema.safeParse(input)
  if (!parsed.success) return fail("VALIDATION", firstError(parsed.error))
  const d = parsed.data
  if (id === guard.session.user.id && (!d.isActive || d.role !== guard.session.user.role)) return fail("CANNOT_CHANGE_SELF")

  const old = await db.user.findUnique({ where: { id }, select: { name: true, role: true, isActive: true } })
  if (!old) return fail("NOT_FOUND")
  const hasOwner = await ownerExists()
  const actorRole = guard.session.user.role
  // Both sides: an admin can neither make an owner nor touch one.
  if (!canAssignRole(actorRole, old.role, hasOwner) || !canAssignRole(actorRole, d.role, hasOwner)) return fail("OWNER_ONLY")

  const next = { name: d.name, role: d.role, isActive: d.isActive }
  const passwordHash = d.password ? await bcrypt.hash(d.password, 12) : null
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { ...next, ...(passwordHash ? { passwordHash } : {}) } })
    const actor = staffActor(guard.session)
    await auditUpdate(tx, actor, { action: "staff.update", entityType: "user", entityId: id }, old, next)
    if (passwordHash) await audit(tx, actor, { action: "staff.password", entityType: "user", entityId: id })
  })
  return ok(null)
}
