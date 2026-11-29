import * as z from "zod"

import { sortOrder } from "../validation"

export const TableSchema = z.object({
  label: z.string().trim().min(1, "LABEL_REQUIRED").max(30, "TOO_LONG"),
  sortOrder,
  active: z.boolean(),
})
