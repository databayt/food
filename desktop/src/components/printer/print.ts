// Prints a settled sale the way Settings says: ESC/POS (LAN or system printer), the browser, or not at all.
import type { Prefs } from "../settings/prefs"
import { targetOf } from "../settings/prefs"
import type { Settled } from "../sell/pure"
import { printReceipt } from "./actions"
import { printInBrowser } from "./browser-receipt"
import { docFor, isCashSale, type Restaurant } from "./receipt"

/** Prints the receipt of a sale. Resolves with an error sentence, or null when it went out (or there is nothing to print). */
export async function printSale(settled: Settled, restaurant: Restaurant, prefs: Prefs): Promise<string | null> {
  if (prefs.printMode === "off") return null
  const doc = docFor(settled, restaurant)
  if (!doc) return null
  if (prefs.printMode === "browser") {
    printInBrowser(doc)
    return null
  }
  const target = targetOf(prefs)
  if (!target) return null
  try {
    await printReceipt(target, doc, prefs.drawer && isCashSale(settled))
    return null
  } catch (e) {
    return typeof e === "string" ? e : e instanceof Error ? e.message : "PRINT_FAILED"
  }
}
