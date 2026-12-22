"use client"

import Link from "next/link"

import { Price } from "@/components/atom/price"
import { CancelRequestPanel } from "@/components/cashier/cancel"
import { localeConfig, type Locale } from "@/components/internationalization/config"
import { interpolate } from "@/components/internationalization/interpolate"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { TIME_ZONE } from "@/lib/site"

import { useAdminAction } from "../use-admin-action"
import type { Approval } from "./queries"

export function ApprovalsContent({ lang, open, decided }: { lang: Locale; open: Approval[]; decided: Approval[] }) {
  const dict = useDictionary()
  const t = dict?.admin?.approvals
  const { run, pending } = useAdminAction()
  const fmt = new Intl.DateTimeFormat(localeConfig[lang].intl, { dateStyle: "medium", timeStyle: "short", timeZone: TIME_ZONE })

  const head = (a: Approval) => (
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <Link href={`/${lang}/admin/orders/${a.order.id}`} className="font-semibold text-foreground underline-offset-2 hover:underline">
        {interpolate(dict?.track?.title ?? "Order #{number}", { number: a.order.number })} · <Price amount={a.order.total} />
      </Link>
      <span className="text-sm text-muted-foreground">
        {dict?.enums?.orderStatus?.[a.order.status]}
        {a.order.payment && ` · ${dict?.enums?.paymentStatus?.[a.order.payment.status]}`} · {fmt.format(a.createdAt)}
      </span>
    </div>
  )

  return (
    <main id="main-content" className="space-y-4">
      <h1 className="text-2xl font-extrabold sm:text-2xl lg:text-3xl">{t?.title}</h1>
      <p className="text-sm text-muted-foreground">{t?.hint}</p>
      {open.length === 0 && <p className="rounded-2xl border border-dashed bg-background/60 px-4 py-10 text-center text-sm">{t?.empty}</p>}
      <ul className="space-y-3">
        {open.map((a) => (
          <li key={a.id} className="rounded-2xl border bg-background p-4" data-testid="approval" data-number={a.order.number}>
            {head(a)}
            <CancelRequestPanel
              request={{ id: a.id, reason: a.reason, by: a.requestedByName }}
              paid={a.order.payment?.status === "PAID"}
              canDecide
              pending={pending}
              run={(action, success) => run(action, { success })}
            />
          </li>
        ))}
      </ul>
      {decided.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold sm:text-base lg:text-base">{t?.decided}</h2>
          <ul className="divide-y rounded-2xl border bg-background px-4">
            {decided.map((a) => (
              <li key={a.id} className="space-y-1 py-3 text-sm">
                {head(a)}
                <p>
                  <bdi>{a.requestedByName}</bdi>: <bdi>{a.reason}</bdi>
                </p>
                <p className="font-medium text-foreground">
                  {dict?.enums?.cancellationStatus?.[a.status]} · {a.decidedBy?.name}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
