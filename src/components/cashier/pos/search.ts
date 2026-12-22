import type { MenuItemView, MenuView } from "@/components/order/menu/types"

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()

/** Items to show: a search looks through the whole menu, otherwise one category. */
export function visibleItems(menu: MenuView, f: { categoryId: string; query: string; availableOnly: boolean }): MenuItemView[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean)
  const pool = words.length ? menu.categories.flatMap((c) => c.items) : ((menu.categories.find((c) => c.id === f.categoryId) ?? menu.categories[0])?.items ?? [])
  return pool.filter((i) => (!f.availableOnly || i.isAvailable) && words.every((w) => fold(i.name).includes(w)))
}
