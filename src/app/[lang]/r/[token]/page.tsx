import type { Metadata } from "next"
import { notFound } from "next/navigation"

import { isLocale } from "@/components/internationalization/config"
import { getDictionary } from "@/components/internationalization/dictionaries"
import { ReportIssue } from "@/components/report-issue/report-issue"
import { RiderContent } from "@/components/rider/content"
import { getRiderJob } from "@/lib/riders/delivery"

export const metadata: Metadata = { robots: { index: false, follow: false } }
export const dynamic = "force-dynamic"

/** Public rider page: the unguessable token in the URL is the only credential. */
export default async function RiderPage({ params }: PageProps<"/[lang]/r/[token]">) {
  const { lang, token } = await params
  if (!isLocale(lang)) notFound()
  const [dict, job] = await Promise.all([getDictionary(lang), getRiderJob(token, lang)])

  if (!job) {
    return (
      <main id="main-content" className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-2xl font-bold sm:text-2xl lg:text-2xl">{dict.rider.invalid}</h1>
        <p className="mt-2">{dict.rider.invalidHint}</p>
        <p className="mt-4">
          <ReportIssue />
        </p>
      </main>
    )
  }
  return (
    <>
      <RiderContent token={token} job={job} />
      <p className="px-4 pb-8 text-center">
        <ReportIssue />
      </p>
    </>
  )
}
