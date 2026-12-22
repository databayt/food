/** What the counter sees when it types a phone number. No spending: that is `customers.view`. */
export type KnownCustomer = {
  id: string
  phone: string
  name: string
  email: string | null
  comments: string | null
  preferences: string | null
  orders: number
  lastOrderAt: string | null
  favourites: string[]
  /** Where we delivered before, latest first. */
  addresses: string[]
}
