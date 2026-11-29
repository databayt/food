"use client"

import { useEffect, useSyncExternalStore } from "react"

import type { ReceiptDoc } from "./types"

// The fallback when no ESC/POS printer is set up: render the receipt and let the OS print dialog
// take it (globals.css carries the 80 mm @page and hides everything else).
let current: ReceiptDoc | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** Shows the receipt in the (print-only) receipt node and opens the print dialog. */
export function printInBrowser(doc: ReceiptDoc) {
  current = doc
  emit()
}

export function BrowserReceipt() {
  const doc = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
    () => null
  )
  useEffect(() => {
    if (!doc) return
    const id = window.setTimeout(() => {
      window.print()
      current = null
      emit()
    }, 50)
    return () => window.clearTimeout(id)
  }, [doc])

  if (!doc) return null
  return (
    <div className="pos-receipt hidden text-[12px] leading-snug text-black print:block" aria-hidden="true">
      <p className="text-center text-[15px] font-bold">{doc.restaurant}</p>
      {doc.headerLines.map((l) => (
        <p key={l} className="text-center">
          {l}
        </p>
      ))}
      <p className="mt-2 border-t border-dashed border-black pt-1 text-[14px] font-bold">{doc.numberLabel}</p>
      <p className="flex justify-between">
        <span>{doc.metaLeft}</span>
        <span dir="ltr">{doc.metaRight}</span>
      </p>
      {doc.infoLines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      <ul className="my-1 border-y border-dashed border-black py-1">
        {doc.lines.map((l, i) => (
          <li key={i}>
            <div className="flex justify-between gap-2">
              <span>
                {l.quantity}× <bdi>{l.name}</bdi>
              </span>
              <span dir="ltr">{l.total}</span>
            </div>
            {l.modifiers.length > 0 && <div className="ps-3">+ {l.modifiers.join(", ")}</div>}
            {l.note && <div className="ps-3">* {l.note}</div>}
          </li>
        ))}
      </ul>
      {doc.rows.map((r, i) => (
        <p key={i} className={`flex justify-between ${r.bold ? "text-[14px] font-bold" : ""}`}>
          <span>{r.label}</span>
          <span dir="ltr">{r.value}</span>
        </p>
      ))}
      {doc.footerLines.map((l) => (
        <p key={l} className="mt-2 text-center font-bold">
          {l}
        </p>
      ))}
    </div>
  )
}
