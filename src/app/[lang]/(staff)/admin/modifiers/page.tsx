import { notFound } from "next/navigation"

import { ModifiersContent } from "@/components/admin/modifiers/content"
import { getRecipes, getStockChoices } from "@/components/admin/stock/queries"
import { draftFrom } from "@/components/admin/translation-draft"
import { isLocale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"
import { db } from "@/lib/db"

export default async function ModifiersPage({ params }: PageProps<"/[lang]/admin/modifiers">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("menu.manage"))
  const [recipes, stock] = await Promise.all([getRecipes("options"), getStockChoices()])
  const groups = await db.modifierGroup.findMany({
    orderBy: { sortOrder: "asc" },
    include: {
      translations: true,
      options: { orderBy: { sortOrder: "asc" }, include: { translations: true } },
      _count: { select: { items: true } },
    },
  })
  return (
    <ModifiersContent
      lang={lang}
      stock={stock}
      groups={groups.map((g) => ({
        id: g.id,
        slug: g.slug,
        sortOrder: g.sortOrder,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        usedBy: g._count.items,
        translations: draftFrom(g.translations),
        options: g.options.map((o) => ({
          id: o.id,
          slug: o.slug,
          sortOrder: o.sortOrder,
          price: o.price,
          isAvailable: o.isAvailable,
          recipe: recipes.get(o.id) ?? [],
          translations: draftFrom(o.translations),
        })),
      }))}
    />
  )
}
