/**
 * Seed the TCC — The Canadian Chef menu (Haysam's restaurant) — idempotent and create-only.
 *
 *   DATABASE_URL=$(security find-generic-password -s cf-food-tcc-DATABASE_URL -w) \
 *     pnpm exec tsx --conditions=react-server scripts/seed-menu-tcc.ts
 *
 * Run it ONLY against TCC's own database: every restaurant has its own DB, and
 * slugs are global, so this must never meet the Charles menu.
 *
 * Prices transcribed from the printed TCC menu photo (2026-12-01), in RWF.
 * Rows are created if missing and never overwritten, like scripts/seed-menu.ts.
 * Kinyarwanda is left to the English fallback until the owner sends copy.
 */
import "dotenv/config"

import { db } from "../src/lib/db"

type Text = { name: string; description?: string }
type Seed = {
  slug: string
  category: string
  name: string
  description?: string
  price: number
  modifiers?: string[]
  ar: Text
}

const CATEGORIES: { slug: string; name: string; ar: Text }[] = [
  { slug: "chicken-meals", name: "Chicken Meals (with chips)", ar: { name: "وجبات الدجاج (مع بطاطس)" } },
  { slug: "family-meals", name: "Family Big Meals", ar: { name: "وجبات عائلية" } },
  { slug: "beef-burgers", name: "Beef Burgers", ar: { name: "برغر لحم" } },
  { slug: "chicken-burgers", name: "Chicken Burgers", ar: { name: "برغر دجاج" } },
  { slug: "shawarma", name: "Shawarma Meals", ar: { name: "وجبات شاورما" } },
  { slug: "sandwiches", name: "Special Sandwiches", ar: { name: "ساندويتشات خاصة" } },
  { slug: "snacks", name: "Snacks", ar: { name: "مقبلات" } },
  { slug: "fries", name: "Fries", ar: { name: "بطاطس" } },
  { slug: "extras", name: "Extras", ar: { name: "إضافات" } },
  { slug: "drinks", name: "Soft Drinks", ar: { name: "مشروبات" } },
]

const MODIFIER_GROUPS: {
  slug: string
  name: string
  ar: Text
  minSelect: number
  maxSelect: number
  options: { slug: string; name: string; price: number; ar: Text }[]
}[] = [
  {
    slug: "sauce",
    name: "Extra sauce",
    ar: { name: "صوص إضافي" },
    minSelect: 0,
    maxSelect: 3,
    options: [{ slug: "sauce-extra", name: "Extra sauce", price: 500, ar: { name: "صوص إضافي" } }],
  },
  {
    slug: "add-drinks",
    name: "Add a drink",
    ar: { name: "أضف مشروباً" },
    minSelect: 0,
    maxSelect: 3,
    options: [
      { slug: "add-soda-500", name: "Soft drink 500 ml", price: 1500, ar: { name: "مشروب غازي 500 مل" } },
      { slug: "add-water", name: "Water", price: 1000, ar: { name: "ماء" } },
      { slug: "add-juice", name: "Juice", price: 1500, ar: { name: "عصير" } },
    ],
  },
]

const MAIN = ["sauce", "add-drinks"]
const AR_DIGITS = ["", "١", "٢", "٣", "٤", "٥", "٦", "٧", "٨", "٩", "١٠", "١١", "١٢"]

// 1–12 pieces with chips, as printed. 12 PC also includes a 1.5 L soft drink.
const PIECES: [number, number][] = [
  [1, 3500], [2, 4000], [3, 6000], [4, 8500], [5, 10000], [6, 11500],
  [7, 13500], [8, 14500], [9, 16500], [10, 17000], [11, 18500], [12, 24500],
]

const ITEMS: Seed[] = [
  ...PIECES.map(([n, price]): Seed => ({
    slug: `chicken-${n}pc`,
    category: "chicken-meals",
    name: `${n} PC Chicken with chips`,
    description: n === 12 ? "With chips and a 1.5 L soft drink." : "With chips.",
    price,
    modifiers: MAIN,
    ar: {
      name: `${AR_DIGITS[n]} قطعة دجاج مع بطاطس`,
      description: n === 12 ? "مع بطاطس ومشروب غازي 1.5 لتر." : "مع بطاطس.",
    },
  })),
  { slug: "quarter-chicken", category: "chicken-meals", name: "Quarter Chicken", description: "With chips and a 500 ml soft drink.", price: 7500, modifiers: MAIN,
    ar: { name: "ربع دجاجة", description: "مع بطاطس ومشروب غازي 500 مل." } },
  { slug: "half-chicken", category: "chicken-meals", name: "Half Chicken", description: "With chips and a 500 ml soft drink.", price: 11500, modifiers: MAIN,
    ar: { name: "نصف دجاجة", description: "مع بطاطس ومشروب غازي 500 مل." } },
  { slug: "whole-chicken", category: "chicken-meals", name: "Whole Chicken (fried)", description: "With chips and a 1.5 L soft drink.", price: 19500, modifiers: MAIN,
    ar: { name: "دجاجة كاملة (مقلية)", description: "مع بطاطس ومشروب غازي 1.5 لتر." } },

  { slug: "family-14pc", category: "family-meals", name: "14 PC Chicken", description: "With family chips.", price: 26000, modifiers: MAIN,
    ar: { name: "١٤ قطعة دجاج", description: "مع بطاطس عائلية." } },
  { slug: "family-18pc", category: "family-meals", name: "18 PC Chicken", description: "With family chips.", price: 32000, modifiers: MAIN,
    ar: { name: "١٨ قطعة دجاج", description: "مع بطاطس عائلية." } },
  { slug: "family-21pc", category: "family-meals", name: "21 PC Chicken", description: "With family chips.", price: 36000, modifiers: MAIN,
    ar: { name: "٢١ قطعة دجاج", description: "مع بطاطس عائلية." } },

  { slug: "tcc-burger", category: "beef-burgers", name: "TCC Burger", price: 2500, modifiers: MAIN,
    ar: { name: "برغر TCC" } },
  { slug: "special-burger", category: "beef-burgers", name: "Special Burger", description: "With chips.", price: 3500, modifiers: MAIN,
    ar: { name: "برغر سبيشال", description: "مع بطاطس." } },
  { slug: "double-burger", category: "beef-burgers", name: "Double Burger", description: "With chips.", price: 4500, modifiers: MAIN,
    ar: { name: "برغر دبل", description: "مع بطاطس." } },
  { slug: "big-mac-burger", category: "beef-burgers", name: "Big Mac Burger", description: "With chips.", price: 6000, modifiers: MAIN,
    ar: { name: "برغر بيغ ماك", description: "مع بطاطس." } },

  { slug: "tcc-chicken-burger", category: "chicken-burgers", name: "TCC Chicken Burger", price: 3000, modifiers: MAIN,
    ar: { name: "برغر دجاج TCC" } },
  { slug: "chicken-burger-special", category: "chicken-burgers", name: "Chicken Burger Special", description: "With chips.", price: 3500, modifiers: MAIN,
    ar: { name: "برغر دجاج سبيشال", description: "مع بطاطس." } },
  { slug: "chicken-zinger-burger", category: "chicken-burgers", name: "Chicken Zinger Burger", description: "With chips.", price: 4500, modifiers: MAIN,
    ar: { name: "برغر دجاج زنجر", description: "مع بطاطس." } },
  { slug: "big-mac-chicken-burger", category: "chicken-burgers", name: "Big Mac Chicken Burger", description: "Sausage, extra chicken, with chips and a soft drink.", price: 7000, modifiers: MAIN,
    ar: { name: "برغر دجاج بيغ ماك", description: "سجق ودجاج إضافي، مع بطاطس ومشروب غازي." } },

  { slug: "shawarma-normal", category: "shawarma", name: "Shawarma Normal", price: 3500, modifiers: MAIN,
    ar: { name: "شاورما عادي" } },
  { slug: "shawarma-normal-chips", category: "shawarma", name: "Shawarma Normal with chips", price: 4000, modifiers: MAIN,
    ar: { name: "شاورما عادي مع بطاطس" } },
  { slug: "shawarma-special", category: "shawarma", name: "Shawarma Special", description: "With chips.", price: 5000, modifiers: MAIN,
    ar: { name: "شاورما سبيشال", description: "مع بطاطس." } },
  { slug: "shawarma-double", category: "shawarma", name: "Shawarma Double", description: "With chips.", price: 7000, modifiers: MAIN,
    ar: { name: "شاورما دبل", description: "مع بطاطس." } },
  { slug: "shawarma-arabic", category: "shawarma", name: "Shawarma Arabic", description: "With chips.", price: 8500, modifiers: MAIN,
    ar: { name: "شاورما عربي", description: "مع بطاطس." } },

  { slug: "crispy-sandwich", category: "sandwiches", name: "Crispy Sandwich", description: "With chips.", price: 4500, modifiers: MAIN,
    ar: { name: "ساندويتش كرسبي", description: "مع بطاطس." } },
  { slug: "hot-dog-special", category: "sandwiches", name: "Hot Dog Special", description: "With chips.", price: 3000, modifiers: MAIN,
    ar: { name: "هوت دوغ سبيشال", description: "مع بطاطس." } },
  { slug: "falafel-sandwich", category: "sandwiches", name: "Falafel Sandwich", price: 2500, modifiers: MAIN,
    ar: { name: "ساندويتش فلافل" } },

  { slug: "samosa-potato", category: "snacks", name: "Samosa Potato", price: 600, ar: { name: "سمبوسة بطاطس" } },
  { slug: "samosa-beef", category: "snacks", name: "Samosa Beef", price: 700, ar: { name: "سمبوسة لحم" } },
  { slug: "samosa-chicken", category: "snacks", name: "Samosa Chicken", price: 700, ar: { name: "سمبوسة دجاج" } },
  { slug: "fatira-bread", category: "snacks", name: "Fatira Bread", price: 500, ar: { name: "خبز فطيرة" } },

  { slug: "fries-normal", category: "fries", name: "Normal Fries", price: 2500, modifiers: ["sauce"], ar: { name: "بطاطس عادية" } },
  { slug: "fries-family", category: "fries", name: "Family Fries", price: 3000, modifiers: ["sauce"], ar: { name: "بطاطس عائلية" } },

  { slug: "extra-sauce", category: "extras", name: "Extra Sauce", price: 500, ar: { name: "صوص إضافي" } },

  { slug: "soda-500", category: "drinks", name: "Soft drink 500 ml", price: 1500, ar: { name: "مشروب غازي 500 مل" } },
  { slug: "water", category: "drinks", name: "Water", price: 1000, ar: { name: "ماء" } },
  { slug: "juice", category: "drinks", name: "Juice", price: 1500, ar: { name: "عصير" } },
  { slug: "soda-1500", category: "drinks", name: "Soft drink 1.5 L", price: 4000, ar: { name: "مشروب غازي 1.5 لتر" } },
]

async function addArabic(existing: { locale: string }[], create: () => Promise<unknown>) {
  if (!existing.some((t) => t.locale === "ar")) await create()
}

async function main() {
  // Refuse to run on a database that already holds another restaurant's menu.
  const charles = await db.menuItem.findUnique({ where: { slug: "classic-beef-burger" }, select: { id: true } })
  if (charles) throw new Error("This database holds the Charles menu — point DATABASE_URL at TCC's database.")

  await db.restaurant.upsert({
    where: { id: "default" },
    update: {},
    create: {
      id: "default",
      name: "TCC — The Canadian Chef",
      address: "Kigali, Rwanda",
      pickupEnabled: true,
      deliveryEnabled: true,
      // Phone, WhatsApp, MoMo code and delivery fee: the owner sets them in Admin → Settings.
      deliveryFee: 0,
    },
  })

  const categoryIds = new Map<string, string>()
  for (const [index, c] of CATEGORIES.entries()) {
    const row = await db.menuCategory.upsert({
      where: { slug: c.slug },
      update: {},
      create: { slug: c.slug, sortOrder: index * 10, translations: { create: { locale: "en", name: c.name } } },
      include: { translations: { select: { locale: true } } },
    })
    await addArabic(row.translations, () =>
      db.menuCategoryTranslation.create({ data: { categoryId: row.id, locale: "ar", name: c.ar.name } })
    )
    categoryIds.set(c.slug, row.id)
  }

  const groupIds = new Map<string, string>()
  for (const [index, g] of MODIFIER_GROUPS.entries()) {
    const row = await db.modifierGroup.upsert({
      where: { slug: g.slug },
      update: {},
      create: {
        slug: g.slug,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        sortOrder: index * 10,
        translations: { create: { locale: "en", name: g.name } },
      },
      include: { translations: { select: { locale: true } } },
    })
    await addArabic(row.translations, () =>
      db.modifierGroupTranslation.create({ data: { groupId: row.id, locale: "ar", name: g.ar.name } })
    )
    groupIds.set(g.slug, row.id)
    for (const [i, o] of g.options.entries()) {
      const option = await db.modifierOption.upsert({
        where: { slug: o.slug },
        update: {},
        create: {
          slug: o.slug,
          groupId: row.id,
          price: o.price,
          sortOrder: i * 10,
          translations: { create: { locale: "en", name: o.name } },
        },
        include: { translations: { select: { locale: true } } },
      })
      await addArabic(option.translations, () =>
        db.modifierOptionTranslation.create({ data: { optionId: option.id, locale: "ar", name: o.ar.name } })
      )
    }
  }

  for (const [index, item] of ITEMS.entries()) {
    const categoryId = categoryIds.get(item.category)
    if (!categoryId) throw new Error(`Unknown category ${item.category}`)
    const row = await db.menuItem.upsert({
      where: { slug: item.slug },
      update: {},
      create: {
        slug: item.slug,
        categoryId,
        price: item.price,
        sortOrder: index * 10,
        source: "PHOTO",
        translations: { create: { locale: "en", name: item.name, description: item.description ?? null } },
      },
      include: { translations: { select: { locale: true } } },
    })
    await addArabic(row.translations, () =>
      db.menuItemTranslation.create({
        data: { itemId: row.id, locale: "ar", name: item.ar.name, description: item.ar.description ?? null },
      })
    )
    for (const [i, groupSlug] of (item.modifiers ?? []).entries()) {
      const groupId = groupIds.get(groupSlug)!
      await db.menuItemModifierGroup.upsert({
        where: { itemId_groupId: { itemId: row.id, groupId } },
        update: {},
        create: { itemId: row.id, groupId, sortOrder: i },
      })
    }
  }

  const [categories, items] = await Promise.all([db.menuCategory.count(), db.menuItem.count()])
  console.log(`✓ TCC menu seeded — ${categories} categories, ${items} items`)
}

main()
  .catch((e) => {
    console.error(e)
    process.exit(1)
  })
  .finally(() => db.$disconnect())
