import { notFound } from "next/navigation"

import { getStockChoices, getSuppliers } from "@/components/admin/stock/queries"
import { ReceiveContent } from "@/components/admin/stock/receive"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function ReceiveStockPage({ params }: PageProps<"/[lang]/admin/stock/receive">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("inventory.manage"))
  const [stock, suppliers] = await Promise.all([getStockChoices(), getSuppliers()])
  return <ReceiveContent lang={lang} stock={stock} suppliers={suppliers.filter((s) => s.isActive)} />
}
