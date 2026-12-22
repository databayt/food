import { notFound } from "next/navigation"

import { ShiftsContent } from "@/components/admin/shifts/content"
import { getShifts } from "@/components/cashier/shift/queries"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function ShiftsPage({ params }: PageProps<"/[lang]/admin/shifts">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, rolesWith("shift.approve"))
  return <ShiftsContent lang={lang} shifts={await getShifts()} canApproveOwn={session.user.role !== "MANAGER"} userId={session.user.id} />
}
