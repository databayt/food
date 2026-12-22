import { notFound } from "next/navigation"

import { RidersContent } from "@/components/admin/riders/content"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"
import { db } from "@/lib/db"

export default async function RidersPage({ params }: PageProps<"/[lang]/admin/riders">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("riders.manage"))
  const riders = await db.rider.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }] })
  return <RidersContent riders={riders.map((r) => ({ id: r.id, name: r.name, phone: r.phone, active: r.active }))} />
}
