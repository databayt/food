import "server-only"

import { timingSafeEqual } from "node:crypto"
import { NextResponse, type NextRequest } from "next/server"

import { db } from "@/lib/db"

function sameSecret(given: string | null, expected: string): boolean {
  if (!given) return false
  const a = Buffer.from(given)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** Only the Worker's schedule may start a job: null, or the refusal to return. */
export function refuseCron(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret) return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 })
  if (!sameSecret(request.headers.get("x-cron-secret"), secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  return null
}

/** Note that a job ran. Keeping the note must never fail the job. */
export async function noteRun(name: string, error: string | null, now: Date = new Date()): Promise<void> {
  const done = { lastRunAt: now, error, ...(error ? {} : { lastOkAt: now }) }
  try {
    await db.jobRun.upsert({ where: { name }, update: done, create: { name, ...done } })
  } catch (e) {
    console.error(`[job ${name}] could not note the run`, e)
  }
}
