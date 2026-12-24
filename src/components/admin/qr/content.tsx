"use client"

import { useState } from "react"
import { flushSync } from "react-dom"
import { Download, Printer } from "lucide-react"

import { i18n, localeConfig, type Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { ROLL_WIDTH_MM, rollPrintCss } from "@/lib/print"
import { BRAND_NAME } from "@/lib/site"
import { cn } from "@/lib/utils"

export type QrCode = { url: string; dataUrl: string }
export type QrTable = { id: string; label: string; codes: Record<Locale, QrCode> }

export type QrMode = "takeaway" | "tables"
type Format = "roll" | "a6"

/**
 * Printable QR codes: the general takeaway one, and one per active table. On
 * the till's receipt roll they come out as one strip to tear apart; on A6,
 * one card per page.
 */
export function QrContent({ codes, tables, initialMode = "takeaway" }: { codes: Record<Locale, QrCode>; tables: QrTable[]; initialMode?: QrMode }) {
  const dict = useDictionary()
  const t = dict?.admin?.qr
  const [locale, setLocale] = useState<Locale>(i18n.defaultLocale)
  const [mode, setMode] = useState<QrMode>(initialMode)
  const [format, setFormat] = useState<Format>("roll")
  // The one table to print. Kept after printing: window.print() returns at once on phones.
  const [only, setOnly] = useState<string | null>(null)
  const code = codes[locale]
  const tableName = (label: string) => interpolate(dict?.order?.tableChip ?? "Table {label}", { label })

  const print = (id: string | null) => {
    flushSync(() => setOnly(id))
    window.print()
  }

  return (
    <main id="main-content" className="space-y-4">
      {/* i18n-exempt — print stylesheet, not copy */}
      {format === "roll" ? <style>{rollPrintCss(".qr-roll")}</style> : mode === "tables" && <style>{`@media print { @page { size: A6; margin: 0 } }`}</style>}
      <div className="print:hidden">
        <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title}</h1>
        <p className="mt-1">{t?.hint}</p>
        <div className="mt-4 flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t?.language}>
          {i18n.locales.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={l === locale}
              onClick={() => setLocale(l)}
              className={cn("rounded-full border px-4 py-1.5 text-sm", l === locale ? "border-foreground bg-foreground text-background" : "bg-background")}
            >
              {localeConfig[l].nativeName}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t?.kind}>
          {(["takeaway", "tables"] as const).map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={m === mode}
              onClick={() => setMode(m)}
              data-testid={`qr-mode-${m}`}
              className={cn("rounded-full border px-4 py-1.5 text-sm", m === mode ? "border-foreground bg-foreground text-background" : "bg-background")}
            >
              {m === "takeaway" ? t?.takeaway : t?.tables}
            </button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t?.format}>
          {(["roll", "a6"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={f === format}
              onClick={() => setFormat(f)}
              data-testid={`qr-format-${f}`}
              className={cn("rounded-full border px-4 py-1.5 text-sm", f === format ? "border-foreground bg-foreground text-background" : "bg-background")}
            >
              {f === "roll" ? t?.roll : t?.a6}
            </button>
          ))}
        </div>
      </div>

      {mode === "tables" && tables.length === 0 ? (
        <p className="rounded-2xl border bg-background p-4 text-center print:hidden">{t?.noTables}</p>
      ) : format === "roll" ? (
        <div className="qr-roll flex flex-wrap justify-center gap-4 print:block" data-testid="qr-roll">
          {mode === "takeaway" ? (
            <RollTicket code={code} locale={locale} scan={t?.scan} />
          ) : (
            tables.map((table) => (
              <div key={table.id} className={cn("space-y-2", only && only !== table.id && "print:hidden")}>
                <RollTicket code={table.codes[locale]} locale={locale} scan={t?.scan} title={tableName(table.label)} />
                <Button variant="outline" className="w-full rounded-full print:hidden" onClick={() => print(table.id)} data-testid="qr-print-one">
                  <Printer />
                  {t?.printOne}
                </Button>
              </div>
            ))
          )}
        </div>
      ) : mode === "takeaway" ? (
        <section className="mx-auto flex max-w-sm flex-col items-center gap-3 rounded-3xl border bg-background p-8 text-center print:border-0">
          <p className="text-2xl font-black">{BRAND_NAME}</p>
          <p className="text-lg font-semibold text-foreground" lang={locale}>
            {t?.scan}
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimize */}
          <img src={code.dataUrl} alt={code.url} width={280} height={280} className="size-70" />
          <p className="break-all text-xs" dir="ltr">
            {code.url}
          </p>
        </section>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 print:block">
          {tables.map((table) => (
            <section
              key={table.id}
              data-testid="table-qr-card"
              lang={locale}
              className="flex flex-col items-center justify-center gap-2 rounded-3xl border bg-background p-6 text-center print:h-[148mm] print:w-[105mm] print:break-after-page print:rounded-none print:border-0 print:p-[8mm]"
            >
              <p className="text-xl font-black">{BRAND_NAME}</p>
              <p className="text-6xl font-black leading-tight text-foreground sm:text-6xl lg:text-6xl">
                {tableName(table.label)}
              </p>
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimize */}
              <img src={table.codes[locale].dataUrl} alt={table.codes[locale].url} width={280} height={280} className="size-64" />
              <p className="text-lg font-semibold text-foreground">{t?.scan}</p>
            </section>
          ))}
        </div>
      )}

      <div className="flex justify-center gap-2 print:hidden">
        <Button variant="black" className="rounded-full" onClick={() => print(null)} disabled={mode === "tables" && tables.length === 0}>
          <Printer />
          {mode === "tables" && format === "roll" ? t?.printAll : t?.print}
        </Button>
        {mode === "takeaway" && (
          <Button asChild variant="outline" className="rounded-full">
            <a href={code.dataUrl} download={`charles-burgers-menu-${locale}.png`}>
              <Download />
              {t?.download}
            </a>
          </Button>
        )}
      </div>
    </main>
  )
}

/** One code on the receipt roll. Pixelated: a smoothed edge turns to dots on a thermal head. */
function RollTicket({ code, locale, scan, title }: { code: QrCode; locale: Locale; scan?: string; title?: string }) {
  return (
    <section
      lang={locale}
      data-testid="qr-ticket"
      style={{ width: `${ROLL_WIDTH_MM}mm` }}
      className="flex flex-col items-center bg-white pb-[6mm] pt-[3mm] text-center text-black print:break-inside-avoid print:border-b print:border-dashed print:border-black"
    >
      <p className="text-[15px] font-bold text-black">{BRAND_NAME}</p>
      {title && <p className="max-w-full break-words text-[28px] font-black leading-tight text-black">{title}</p>}
      {/* eslint-disable-next-line @next/next/no-img-element -- data URL, nothing to optimize */}
      <img src={code.dataUrl} alt={code.url} width={280} height={280} className="size-[40mm] [image-rendering:pixelated]" />
      <p className="text-[15px] font-bold text-black">{scan}</p>
    </section>
  )
}
