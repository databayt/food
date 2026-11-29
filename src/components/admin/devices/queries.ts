import "server-only"

import { db } from "@/lib/db"

import type { DeviceRow, DeviceStatus } from "./content"

/** Devices with a derived status (a placeholder token hash = nobody paired yet). */
export async function listDevices(): Promise<DeviceRow[]> {
  const now = Date.now()
  const devices = await db.device.findMany({ orderBy: { createdAt: "desc" } })
  return devices.map((d) => {
    const unpaired = d.tokenHash.startsWith("pending:")
    const status: DeviceStatus = d.revokedAt
      ? "revoked"
      : !unpaired
        ? "active"
        : d.pairingExpiresAt && d.pairingExpiresAt.getTime() > now
          ? "pending"
          : "expired"
    return { id: d.id, name: d.name, status, unpaired, lastSeenAt: d.lastSeenAt?.toISOString() ?? null, createdAt: d.createdAt.toISOString() }
  })
}
