import Link from "next/link"
import { notFound } from "next/navigation"

import { MovementList } from "@/components/admin/stock/history"
import { StockItemContent } from "@/components/admin/stock/item"
import { getMovements, getStock, getSuppliers, getUses, HISTORY_SIZE } from "@/components/admin/stock/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export default async function StockItemPage({ params }: PageProps<"/[lang]/admin/stock/[id]">) {
  const { lang, id } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("inventory.manage"))
  const [[item], suppliers, uses, history, dict] = await Promise.all([getStock({ id }), getSuppliers(), getUses(id, lang), getMovements({ item: id }), getDictionary(lang)])
  if (!item) notFound()
  return (
    // A new cost or balance starts the form afresh.
    <StockItemContent key={`${item.avgCost}`} lang={lang} item={item} suppliers={suppliers.filter((s) => s.isActive || s.id === item.supplierId)} uses={uses}>
      <h2 className="text-lg font-semibold sm:text-lg lg:text-lg">{dict.admin.stock.tabs.history}</h2>
      <MovementList lang={lang} dict={dict} rows={history.rows} showItem={false} />
      {history.total > HISTORY_SIZE && (
        <Link href={`/${lang}/admin/stock/history?item=${item.id}`} className="text-sm font-medium text-foreground underline underline-offset-2">
          {dict.admin.audit.older}
        </Link>
      )}
    </StockItemContent>
  )
}
