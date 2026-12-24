import { notFound } from "next/navigation"
import QRCode from "qrcode"

import { QrContent, type QrCode, type QrTable } from "@/components/admin/qr/content"
import { i18n, isLocale, type Locale } from "@/components/internationalization/config"
import { requireRole } from "@/lib/auth"
import { rolesWith } from "@/lib/permissions"
import { db } from "@/lib/db"
import { SITE_URL } from "@/lib/site"

const makeCode = async (url: string): Promise<QrCode> => ({
  url,
  dataUrl: await QRCode.toDataURL(url, { width: 560, margin: 2, errorCorrectionLevel: "M" }),
})

async function perLocale(path: (l: Locale) => string): Promise<Record<Locale, QrCode>> {
  const entries = await Promise.all(i18n.locales.map(async (l) => [l, await makeCode(`${SITE_URL}/${l}${path(l)}`)] as const))
  return Object.fromEntries(entries) as Record<Locale, QrCode>
}

export default async function QrPage({ params, searchParams }: PageProps<"/[lang]/admin/qr">) {
  const { lang } = await params
  if (!isLocale(lang)) notFound()
  await requireRole(lang, rolesWith("tables.manage"))
  const { kind } = await searchParams
  const rows = await db.table.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
  const [codes, tables] = await Promise.all([
    perLocale(() => "/order"),
    Promise.all(
      rows.map(async (t): Promise<QrTable> => ({ id: t.id, label: t.label, codes: await perLocale(() => `/order?t=${t.code}`) }))
    ),
  ])
  return <QrContent codes={codes} tables={tables} initialMode={kind === "tables" ? "tables" : "takeaway"} />
}
