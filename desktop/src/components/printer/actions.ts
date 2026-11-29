// printer — the TS face of rust.rs (ESC/POS over LAN, `lp` or the Windows spooler).
import { call, inTauri } from "@/lib/tauri"

import type { PrintTarget, ReceiptDoc } from "./types"

export type { PrintTarget, ReceiptDoc }

export const printersList = () => (inTauri() ? call<string[]>("printer", "printers_list") : Promise.resolve([]))
export const printReceipt = (target: PrintTarget, doc: ReceiptDoc, openDrawer: boolean) => call<void>("printer", "print_receipt", { target, doc, openDrawer })
export const printTest = (target: PrintTarget) => call<void>("printer", "print_test", { target })
export const openDrawer = (target: PrintTarget) => call<void>("printer", "open_drawer", { target })
