import { notFound } from "next/navigation"

import { StockItemContent } from "@/components/admin/stock/item"
import { getSuppliers } from "@/components/admin/stock/queries"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function NewStockItemPage({ params }: PageProps<"/[lang]/admin/stock/new">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("inventory.manage"))
  const suppliers = await getSuppliers()
  return <StockItemContent lang={lang} item={null} suppliers={suppliers.filter((s) => s.isActive)} />
}
