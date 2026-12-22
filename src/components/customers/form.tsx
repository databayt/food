"use client"

import { useState } from "react"
import { Loader2 } from "lucide-react"

import { useAdminAction } from "@/components/admin/use-admin-action"
import { useDictionary } from "@/components/internationalization/use-dictionary"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"

import { updateCustomer } from "./actions"
import type { KnownCustomer } from "./types"

/** Correct a customer's details: used at the till and on the profile page. */
export function CustomerForm({ customer, onSaved }: { customer: Pick<KnownCustomer, "id" | "name" | "email" | "comments" | "preferences">; onSaved?: () => void }) {
  const dict = useDictionary()
  const t = dict?.customers
  const { run, pending, errorText } = useAdminAction()
  const [v, setV] = useState({ name: customer.name, email: customer.email ?? "", comments: customer.comments ?? "", preferences: customer.preferences ?? "" })
  const [errors, setErrors] = useState<Record<string, string>>({})
  const field = (key: keyof typeof v) => ({
    id: `customer-${key}`,
    value: v[key],
    onChange: (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value }),
    "data-testid": `customer-${key}`,
  })
  const error = (key: keyof typeof v) => errors[key] && <p className="text-xs font-medium text-destructive">{errorText(errors[key])}</p>

  const save = () => {
    setErrors({})
    run(
      async () => {
        const res = await updateCustomer({ id: customer.id, ...v })
        if (!res.success) setErrors(res.errors ?? {})
        return res
      },
      { success: t?.edited, onSuccess: onSaved }
    )
  }

  return (
    <div className="grid gap-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="customer-name">{t?.name}</Label>
          <Input {...field("name")} maxLength={60} />
          {error("name")}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="customer-email">{t?.email}</Label>
          <Input {...field("email")} type="email" dir="ltr" maxLength={120} />
          {error("email")}
        </div>
      </div>
      {(["preferences", "comments"] as const).map((key) => (
        <div key={key} className="space-y-1.5">
          <Label htmlFor={`customer-${key}`}>{t?.[key]}</Label>
          <Textarea {...field(key)} rows={2} maxLength={280} />
          {error(key)}
        </div>
      ))}
      <Button type="button" className="rounded-full sm:w-fit" onClick={save} disabled={pending} data-testid="customer-save">
        {pending && <Loader2 className="animate-spin" />}
        {dict?.common?.save}
      </Button>
    </div>
  )
}
