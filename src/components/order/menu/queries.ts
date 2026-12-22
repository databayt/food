import "server-only"

import { unstable_cache } from "next/cache"
import { connection } from "next/server"

import type { Locale } from "@/components/internationalization/config"
import { MENU_TAG } from "@/lib/cache-tags"
import { db } from "@/lib/db"
import { hoursLabel, offReason, type AvailabilityRules } from "@/lib/menu/availability"
import { pickTranslation } from "@/lib/order/localize"
import { loadShortages, stockLimits, type Shortages } from "@/lib/stock/shortage"

import { OPTION_IMAGES } from "./option-images"
import type { MenuItemView, MenuView } from "./types"

/**
 * The customer menu, localized. The page still renders per request
 * (`connection()`), but the menu itself is cached per locale: the nested
 * read is nine sequential queries, each a round trip from the Workers edge
 * to the database. Admin edits — availability included — expire the tag
 * immediately; 5 minutes is only the fallback for writes outside the admin
 * (seed scripts). Checkout and the POS still price from the database.
 * Hours and stock are never cached: they are applied on every read.
 * Archived items and inactive categories are excluded; sold-out items stay
 * visible with a Sold out state.
 */
export async function getMenu(locale: Locale): Promise<MenuView> {
  await connection()
  const { menu, limited } = await loadMenu(locale)
  return applyAvailability(menu, limited ? await loadShortages() : null, new Date())
}

type CachedItem = MenuItemView & { rules: AvailabilityRules & { ignoreStock: boolean } }
type CachedMenu = { categories: (Omit<MenuView["categories"][number], "items"> & { items: CachedItem[] })[] }

/** The cached menu as it stands at this minute. */
export function applyAvailability(menu: CachedMenu, short: Shortages | null, now: Date): MenuView {
  return {
    categories: menu.categories.map((c) => ({
      ...c,
      items: c.items.map(({ rules, ...item }): MenuItemView => {
        const stock = rules.ignoreStock ? null : short
        const modifierGroups = item.modifierGroups.map((g) => ({ ...g, options: g.options.map((o) => ({ ...o, isAvailable: o.isAvailable && !stock?.options.has(o.id) })) }))
        // A required choice with nothing left to choose can't be ordered either.
        const stuck = modifierGroups.some((g) => g.options.filter((o) => o.isAvailable).length < g.minSelect)
        const reason = offReason(rules, now, stuck || !!stock?.items.has(item.id))
        return { ...item, modifierGroups, isAvailable: reason === null, ...(reason === "SCHEDULED" ? { soldAt: hoursLabel(rules) ?? "" } : {}) }
      }),
    })),
  }
}

const loadMenu = unstable_cache(readMenu, ["menu-v2"], { tags: [MENU_TAG], revalidate: 300 })

async function readMenu(locale: Locale): Promise<{ menu: CachedMenu; limited: boolean }> {
  const settings = await db.restaurant.findUnique({ where: { id: "default" }, select: { stockDeductAt: true, stockAutoHide: true } })
  const categories = await db.menuCategory.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    include: {
      translations: true,
      items: {
        where: { isArchived: false },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
        include: {
          translations: true,
          modifierGroups: {
            orderBy: { sortOrder: "asc" },
            include: {
              group: {
                include: {
                  translations: true,
                  options: { orderBy: { sortOrder: "asc" }, include: { translations: true } },
                },
              },
            },
          },
        },
      },
    },
  })

  const menu: CachedMenu = {
    categories: categories
      .map((c) => ({
        id: c.id,
        slug: c.slug,
        name: pickTranslation(c.translations, locale)?.name ?? c.slug,
        items: c.items.map(
          (item): CachedItem => {
            const t = pickTranslation(item.translations, locale)
            return {
              id: item.id,
              slug: item.slug,
              category: c.slug,
              name: t?.name ?? item.slug,
              description: t?.description ?? null,
              price: item.price,
              imageUrl: item.imageUrl,
              isAvailable: item.isAvailable,
              isNew: item.isNew,
              sortOrder: item.sortOrder,
              modifierGroups: item.modifierGroups.map(({ group }) => ({
                id: group.id,
                name: pickTranslation(group.translations, locale)?.name ?? group.slug,
                minSelect: group.minSelect,
                maxSelect: group.maxSelect,
                options: group.options.map((o) => ({
                  id: o.id,
                  slug: o.slug,
                  name: pickTranslation(o.translations, locale)?.name ?? o.slug,
                  imageUrl: OPTION_IMAGES[o.slug] ?? null,
                  price: o.price,
                  isAvailable: o.isAvailable,
                })),
              })),
              rules: {
                isAvailable: item.isAvailable,
                pausedUntil: item.pausedUntil?.getTime() ?? null,
                availableFrom: item.availableFrom,
                availableTo: item.availableTo,
                availableDays: item.availableDays,
                ignoreStock: item.ignoreStock,
              },
            }
          }
        ),
      }))
      .filter((c) => c.items.length > 0),
  }
  return { menu, limited: stockLimits(settings) }
}
