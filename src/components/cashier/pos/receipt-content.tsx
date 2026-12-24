"use client"

import Link from "next/link"
import { Printer } from "lucide-react"

import type { Locale } from "@/components/internationalization/config"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { Receipt, type ReceiptRestaurant } from "./receipt"
import { COPIES, type ReceiptCopy } from "./receipt-copy"
import type { PosResult } from "./types"

export function ReceiptContent({ lang, result, restaurant, copy }: { lang: Locale; result: PosResult; restaurant: ReceiptRestaurant; copy: ReceiptCopy }) {
  const dict = useDictionary()
  const t = dict?.receipt
  return (
    <main id="main-content" className="mx-auto max-w-lg space-y-4 px-4 py-4">
      <Button asChild variant="ghost" size="sm" className="-ms-2 px-2">
        <Link href={`/${lang}/cashier`}>{t?.back ?? "Back to orders"}</Link>
      </Button>
      <nav aria-label={t?.copyLabel ?? "Copy"} className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1">
        {COPIES.map((c) => (
          <Link
            key={c}
            href={`/${lang}/cashier/receipt/${result.orderId}?copy=${c}`}
            replace
            aria-current={c === copy ? "page" : undefined}
            className={cn(
              "flex min-h-10 items-center justify-center rounded-lg px-2 text-center text-sm font-semibold",
              c === copy ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"
            )}
            data-testid={`receipt-copy-${c}`}
          >
            {t?.copies?.[c] ?? c}
          </Link>
        ))}
      </nav>
      <Button type="button" size="lg" className="h-14 w-full rounded-2xl text-base" onClick={() => window.print()} data-testid="receipt-print">
        <Printer />
        {dict?.pos?.print ?? "Print receipt"}
      </Button>
      <div className="mx-auto w-full max-w-[58mm] rounded-lg border bg-white px-[7mm] py-4 shadow-xs">
        <Receipt lang={lang} result={result} restaurant={restaurant} copy={copy} preview />
      </div>
    </main>
  )
}
