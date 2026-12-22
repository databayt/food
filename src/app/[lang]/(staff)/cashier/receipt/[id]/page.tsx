import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { parseCopy } from "@/components/cashier/pos/receipt-copy"
import { ReceiptContent } from "@/components/cashier/pos/receipt-content"
import { getReprint } from "@/components/cashier/pos/reprint"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { getRestaurant } from "@/components/restaurant/queries"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"

export async function generateMetadata({ params }: PageProps<"/[lang]/cashier/receipt/[id]">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).receipt.title }
}

/** Look at and print any copy of a placed order's receipt again. */
export default async function ReceiptPage({ params, searchParams }: PageProps<"/[lang]/cashier/receipt/[id]">) {
  const { lang, id } = await params
  if (!isLocale(lang)) notFound()
  const session = await requireRole(lang, rolesWith("receipt.print"))
  const [result, r, sp] = await Promise.all([getReprint(id, lang, session.user.role), getRestaurant(), searchParams])
  if (!result) notFound()
  return <ReceiptContent lang={lang} result={result} restaurant={{ name: r.name, address: r.address, phone: r.phone }} copy={parseCopy(sp.copy)} />
}
