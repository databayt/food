"use server"

import { revalidatePath } from "next/cache"

import { Prisma } from "@/generated/prisma/client"
import { fail, ok, type ActionResponse } from "@/lib/action-response"
import { audit, staffActor } from "@/lib/audit"
import { db } from "@/lib/db"

import { adminGuard } from "../guard"

/** How long a pairing code works. */
const PAIRING_MINUTES = 10

function randomCode(): string {
  const [n] = crypto.getRandomValues(new Uint32Array(1))
  return String(n % 1_000_000).padStart(6, "0")
}

/**
 * Add a device: a row with a placeholder token hash (it can never match a
 * real SHA-256 hex digest) and a 6-digit code valid for 10 minutes. The
 * desktop app trades the code for its token at POST /api/pos/pair, which also
 * sets the device's name.
 */
export async function createDevice(): Promise<ActionResponse<{ code: string; expiresAt: string }>> {
  const guard = await adminGuard("devices.manage")
  if ("error" in guard) return fail(guard.error)

  const now = new Date()
  const expiresAt = new Date(now.getTime() + PAIRING_MINUTES * 60_000)
  try {
    // Free the codes of devices nobody paired in time (the column is unique).
    await db.device.updateMany({
      where: { pairingCode: { not: null }, pairingExpiresAt: { lt: now } },
      data: { pairingCode: null },
    })
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode()
      try {
        await db.$transaction(async (tx) => {
          const device = await tx.device.create({
            data: {
              restaurantId: "default",
              name: "New device",
              tokenHash: `pending:${crypto.randomUUID()}`,
              pairingCode: code,
              pairingExpiresAt: expiresAt,
            },
          })
          await audit(tx, staffActor(guard.session), { action: "device.create", entityType: "device", entityId: device.id })
        })
        revalidatePath("/[lang]/admin/devices", "page")
        return ok({ code, expiresAt: expiresAt.toISOString() })
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue
        throw error
      }
    }
    return fail("GENERIC")
  } catch (error) {
    console.error("[createDevice] failed", error)
    return fail("GENERIC")
  }
}

/** Revoke: the token stops working at once (requireDevice checks revokedAt); a pending code dies too. */
export async function revokeDevice(id: string): Promise<ActionResponse<null>> {
  const guard = await adminGuard("devices.manage")
  if ("error" in guard) return fail(guard.error)
  if (typeof id !== "string" || id.length === 0 || id.length > 40) return fail("NOT_FOUND")

  const revoked = await db.$transaction(async (tx) => {
    const res = await tx.device.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), pairingCode: null, pairingExpiresAt: null },
    })
    if (res.count === 1) await audit(tx, staffActor(guard.session), { action: "device.revoke", entityType: "device", entityId: id })
    return res.count === 1
  })
  if (!revoked) return fail("NOT_FOUND")
  revalidatePath("/[lang]/admin/devices", "page")
  return ok(null)
}
