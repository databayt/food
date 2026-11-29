import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { OrderMenuContent } from "@/components/order/menu/content"
import { resolveTable } from "@/lib/order/table"

export async function generateMetadata({ params }: PageProps<"/[lang]/order">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  const dict = await getDictionary(lang)
  return { title: dict.order.title }
}

export default async function OrderPage({ params, searchParams }: PageProps<"/[lang]/order">) {
  const [{ lang }, sp] = await Promise.all([params, searchParams])
  if (!isLocale(lang)) notFound()
  // `?t=<code>` is a table QR. Unknown or switched-off codes fall back to the normal menu with a notice.
  const code = typeof sp.t === "string" ? sp.t.trim().toLowerCase() : null
  const table = code ? await resolveTable(code) : null
  return <OrderMenuContent lang={lang} table={table ? { code: table.code, label: table.label } : null} tableInvalid={!!code && !table} />
}
