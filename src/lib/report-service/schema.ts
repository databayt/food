import { z } from "zod"

/**
 * What a report holds: the person's words, the kind of page and the browser. No picture and no
 * console capture: a screen here shows customers' names and numbers, and the issue is public.
 */

/**
 * The service drops a shorter report and still answers "received", so the form and the action
 * refuse it first. Signed-out people get this floor only while food is registered with `shortReports`.
 */
export const REPORT_LIMITS = { minChars: 6, minWords: 2, maxChars: 2000 } as const

/** Different words of two letters or more, counted as the service counts them. */
export function countWords(text: string): number {
  const words = text.toLowerCase().replace(/[\u064B-\u0670]/g, "").split(/[\s\p{P}]+/u)
  return new Set(words.filter((word) => word.length >= 2)).size
}

export function meetsFloor(text: string): boolean {
  return text.trim().length >= REPORT_LIMITS.minChars && countWords(text) >= REPORT_LIMITS.minWords
}

/** Every fixed part of an address in this app. Anything else is an id or a secret. */
const KNOWN = new Set(
  (
    "en rw ar order checkout track r login offline cashier pos shift dispatch inbox receipt kitchen admin approvals audit categories " +
    "customers devices menu new modifiers notifications orders qr reports riders settings shifts staff stock history receive suppliers tables"
  ).split(" ")
)

/**
 * The page without its private parts. `/track/<token>` opens an order and `/r/<token>` can mark
 * it delivered, so a part that is not known is masked, whatever it looks like.
 */
export function maskPath(value: string): string {
  const path = value.split(/[?#]/)[0] ?? ""
  return path.split("/").map((part) => (part === "" || KNOWN.has(part) ? part : "[id]")).join("/")
}

/** `origin + masked path`, or nothing when it is not a web address. */
export function maskUrl(value: string): string {
  try {
    const url = new URL(value)
    return url.protocol === "https:" || url.protocol === "http:" ? `${url.origin}${maskPath(url.pathname)}` : ""
  } catch {
    return ""
  }
}

/** People paste the link they are looking at: the same private links, inside the words. */
export function maskLinks(text: string): string {
  return text.replace(/(\/(?:track|r)\/)[^\s/?#]+(?:[?#]\S*)?/gi, "$1[id]")
}

const opt = <T extends z.ZodType>(schema: T) => schema.optional().catch(undefined)

export const reportSchema = z.object({
  description: z.string().trim().max(REPORT_LIMITS.maxChars).refine(meetsFloor).transform(maskLinks),
  pageUrl: z.string().max(2048).catch("").default("").transform(maskUrl),
  route: z.string().max(300).catch("").default("").transform(maskPath),
  locale: opt(z.enum(["en", "rw", "ar"])),
  dir: opt(z.enum(["ltr", "rtl"])),
  viewport: opt(z.string().regex(/^\d{2,5}x\d{2,5}$/)),
  userAgent: opt(z.string().trim().max(500)),
})

export type ReportInput = z.input<typeof reportSchema>

/** The body for the service, or null when the report is not valid. Identity comes from the session: id and role, no name. */
export function serviceBody(raw: unknown, reporter: { id: string; role: string } | null, tenantId?: string): Record<string, unknown> | null {
  const parsed = reportSchema.safeParse(raw)
  if (!parsed.success) return null
  return {
    category: "other",
    ...parsed.data,
    ...(tenantId ? { tenantId } : {}),
    ...(reporter ? { reporter: { id: reporter.id, role: reporter.role } } : {}),
  }
}
