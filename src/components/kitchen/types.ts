import type { KitchenOrder } from "@/components/cashier/types"

/** A kitchen ticket: the order plus the table it is for (dine-in), as labelled when it was placed. */
export type KitchenTicket = KitchenOrder & { tableLabel: string | null }
