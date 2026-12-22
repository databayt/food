import { notFound } from "next/navigation"

import { ItemForm } from "@/components/admin/menu/form"
import { getAdminItem, getEditorOptions } from "@/components/admin/menu/queries"
import { getRecipes, getStockChoices } from "@/components/admin/stock/queries"
import { RecipeEditor } from "@/components/admin/stock/recipe"
import { draftFrom } from "@/components/admin/translation-draft"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { clock } from "@/lib/menu/availability"
import { rolesWith } from "@/lib/permissions"

export default async function EditItemPage({ params }: PageProps<"/[lang]/admin/menu/[id]">) {
  const { lang, id } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("menu.manage"))
  const [item, options, dict, recipes, stock] = await Promise.all([getAdminItem(id), getEditorOptions(lang), getDictionary(lang), getRecipes({ menuItemId: id }), getStockChoices()])
  if (!item) notFound()
  return (
    <main id="main-content">
      <ItemForm
        lang={lang}
        itemId={item.id}
        options={options}
        sourceLabel={dict.admin.menu.source[item.source]}
        initial={{
          slug: item.slug,
          categoryId: item.categoryId,
          price: String(item.price),
          imageUrl: item.imageUrl ?? "",
          sortOrder: String(item.sortOrder),
          isAvailable: item.isAvailable,
          isNew: item.isNew,
          isArchived: item.isArchived,
          pausedUntil: item.pausedUntil && item.pausedUntil > new Date() ? new Date(item.pausedUntil.getTime() + 2 * 3_600_000).toISOString().slice(0, 16) : "",
          availableFrom: item.availableFrom === null ? "" : clock(item.availableFrom),
          availableTo: item.availableTo === null ? "" : clock(item.availableTo),
          availableDays: item.availableDays,
          ignoreStock: item.ignoreStock,
          groupIds: item.modifierGroups.map((g) => g.groupId),
          translations: draftFrom(item.translations),
        }}
      >
        <section className="mt-6 space-y-3 rounded-2xl border bg-background p-4">
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{dict.admin.stock.recipe.title}</h2>
          <p className="text-sm">{dict.admin.stock.recipe.hint}</p>
          <RecipeEditor lang={lang} target={{ menuItemId: item.id }} recipe={recipes.get(item.id) ?? []} stock={stock} price={item.price} />
        </section>
      </ItemForm>
    </main>
  )
}
