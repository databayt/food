import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { CustomersContent } from "@/components/admin/customers/content"
import { listCustomers } from "@/components/customers/queries"
import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { requireRole } from "@/lib/auth"
import { parseSegment } from "@/lib/customers"
import { rolesWith } from "@/lib/permissions"

export async function generateMetadata({ params }: PageProps<"/[lang]/admin/customers">): Promise<Metadata> {
  const { lang } = await params
  if (!isLocale(lang)) return {}
  return { title: (await getDictionary(lang)).customers.title }
}

export default async function CustomersPage({ params, searchParams }: PageProps<"/[lang]/admin/customers">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("customers.view"))
  const sp = await searchParams
  const filters = {
    q: typeof sp.q === "string" ? sp.q.trim().slice(0, 60) : "",
    segment: parseSegment(sp.segment),
    page: Math.max(1, Math.min(1000, Number.parseInt(typeof sp.page === "string" ? sp.page : "1", 10) || 1)),
  }
  const [dict, result] = await Promise.all([getDictionary(lang), listCustomers(filters)])
  return <CustomersContent lang={lang} dict={dict} filters={filters} result={result} />
}
