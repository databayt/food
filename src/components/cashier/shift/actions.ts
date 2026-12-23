"use server"

import { revalidatePath } from "next/cache"

import { fail, type ActionResponse } from "@/lib/action-response"
import { getStaffSession, type StaffSession } from "@/lib/auth"
import { notifySoon } from "@/lib/notifications/run"
import { rolesWith, type Permission } from "@/lib/permissions"
import * as core from "@/lib/pos/shift"

/** The rules live in lib/pos/shift.ts, which checks the permission again. */
async function run<T>(permission: Permission, work: (session: StaffSession) => Promise<ActionResponse<T>>): Promise<ActionResponse<T>> {
  const session = await getStaffSession(rolesWith(permission))
  if (!session) return fail("FORBIDDEN")
  const res = await work(session)
  if (res.success) revalidatePath("/[lang]/admin/shifts", "page")
  return res
}

/** A counted drawer waits for an approver, who hears about it now. */
async function told<T>(work: Promise<ActionResponse<T>>): Promise<ActionResponse<T>> {
  const res = await work
  if (res.success) notifySoon("people")
  return res
}

export async function openShift(input: unknown): Promise<ActionResponse<{ id: string }>> {
  return run("shift.use", (s) => core.openShift(s, input))
}
export async function addMovement(input: unknown): Promise<ActionResponse<null>> {
  return run("shift.use", (s) => core.addMovement(s, input))
}
export async function receiveCash(input: unknown): Promise<ActionResponse<null>> {
  return run("shift.use", (s) => core.receiveCash(s, input))
}
export async function closeShift(input: unknown): Promise<ActionResponse<{ expected: number; counted: number }>> {
  return told(run("shift.use", (s) => core.closeShift(s, input)))
}
export async function approveShift(input: unknown): Promise<ActionResponse<null>> {
  return told(run("shift.approve", (s) => core.approveShift(s, input)))
}
export async function adjustShift(input: unknown): Promise<ActionResponse<null>> {
  return run("shift.approve", (s) => core.adjustShift(s, input))
}
