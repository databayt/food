import type { UserRole } from "@/generated/prisma/client"

/**
 * Who is acting on an order. The web POS acts as a signed-in staff member;
 * the desktop POS acts as a paired device (a bearer token, no user row).
 * Every core function in lib/pos takes one, so both go through the same rules.
 */
export type PosActor =
  | { kind: "staff"; userId: string; role: UserRole; name?: string | null }
  | { kind: "device"; deviceId: string; name: string }

/** The User row to record in `actorId` / `recordedById`; null for a device. */
export function actorUserId(actor: PosActor): string | null {
  return actor.kind === "staff" ? actor.userId : null
}

export function actorDeviceId(actor: PosActor): string | null {
  return actor.kind === "device" ? actor.deviceId : null
}

/** A device acts with the cashier's rights, nothing more. */
export function actorRole(actor: PosActor): UserRole {
  return actor.kind === "staff" ? actor.role : "CASHIER"
}

/** Name snapshot for the audit log and cancellation requests. */
export function actorName(actor: PosActor): string {
  return actor.kind === "staff" ? actor.name || actor.userId : `device:${actor.name}`
}

/** Rate-limit identity. */
export function actorKey(actor: PosActor): string {
  return actor.kind === "staff" ? actor.userId : `device:${actor.deviceId}`
}

/**
 * OrderStatusHistory has no device column, so a device's rows carry
 * `device:<name>` at the start of the existing `note` (actorId stays null).
 * Staff notes are untouched.
 */
export function actorNote(actor: PosActor, note: string | null = null): string | null {
  if (actor.kind === "staff") return note
  return note ? `device:${actor.name} · ${note}` : `device:${actor.name}`
}
