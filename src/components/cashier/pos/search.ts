import type { MenuItemView, MenuView } from "@/components/order/menu/types"

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()

export type MenuGroup = { id: string; name: string; items: MenuItemView[] }

/** What to show, by category: a search looks through the whole menu, otherwise the chosen category, or all of them. */
export function visibleGroups(menu: MenuView, f: { categoryId: string | null; query: string; availableOnly: boolean }): MenuGroup[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean)
  // A category that is gone since it was chosen shows everything, not nothing.
  const chosen = words.length ? undefined : menu.categories.find((c) => c.id === f.categoryId)
  return (chosen ? [chosen] : menu.categories)
    .map(({ id, name, items }) => ({ id, name, items: items.filter((i) => (!f.availableOnly || i.isAvailable) && words.every((w) => fold(i.name).includes(w))) }))
    .filter((g) => g.items.length > 0)
}
