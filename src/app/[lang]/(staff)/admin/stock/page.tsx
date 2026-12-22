import { notFound } from "next/navigation"

import { StockContent } from "@/components/admin/stock/content"
import { countWithoutRecipe, getStock, getStockRules } from "@/components/admin/stock/queries"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { can, rolesWith } from "@/lib/permissions"

export default async function StockPage({ params }: PageProps<"/[lang]/admin/stock">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, rolesWith("inventory.manage"))
  const [items, rules, withoutRecipe] = await Promise.all([getStock(), getStockRules(), countWithoutRecipe()])
  return <StockContent lang={lang} items={items} rules={rules} canSetRules={can(session.user.role, "settings.manage")} withoutRecipe={withoutRecipe} />
}
