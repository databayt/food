import { notFound } from "next/navigation"

import { TablesContent } from "@/components/admin/tables/content"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"
import { db } from "@/lib/db"

export default async function TablesPage({ params }: PageProps<"/[lang]/admin/tables">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("tables.manage"))
  const tables = await db.table.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
  return <TablesContent lang={lang} tables={tables.map((t) => ({ id: t.id, label: t.label, code: t.code, sortOrder: t.sortOrder, active: t.active }))} />
}
