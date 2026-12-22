import { notFound } from "next/navigation"

import { StockHistoryContent } from "@/components/admin/stock/history"
import { getMovements, KINDS } from "@/components/admin/stock/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { db } from "@/lib/db"
import { rolesWith } from "@/lib/permissions"

export default async function StockHistoryPage({ params, searchParams }: PageProps<"/[lang]/admin/stock/history">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("inventory.manage"))
  const sp = await searchParams
  const item = typeof sp.item === "string" && /^[\w-]{1,40}$/.test(sp.item) ? sp.item : ""
  const kind = KINDS.find((k) => k === sp.kind) ?? ""
  const page = Math.max(1, Math.min(1000, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1))
  const [dict, history, named] = await Promise.all([getDictionary(lang), getMovements({ item, kind, page }), item ? db.stockItem.findUnique({ where: { id: item }, select: { name: true } }) : null])
  return <StockHistoryContent lang={lang} dict={dict} {...history} item={item} itemName={named?.name ?? null} kind={kind} page={page} />
}
