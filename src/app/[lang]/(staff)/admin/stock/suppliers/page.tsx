import { notFound } from "next/navigation"

import { getSuppliers } from "@/components/admin/stock/queries"
import { SuppliersContent } from "@/components/admin/stock/suppliers"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function SuppliersPage({ params }: PageProps<"/[lang]/admin/stock/suppliers">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("inventory.manage"))
  return <SuppliersContent lang={lang} suppliers={await getSuppliers()} />
}
