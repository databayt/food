export type MenuOption = {
  id: string
  slug: string
  name: string
  imageUrl: string | null
  price: number
  isAvailable: boolean
}

export type MenuModifierGroup = {
  id: string
  name: string
  minSelect: number
  maxSelect: number
  options: MenuOption[]
}

export type MenuItemView = {
  id: string
  slug: string
  /** Category slug — picks the sheet's instruction badges. */
  category: string
  name: string
  description: string | null
  price: number
  imageUrl: string | null
  /** Orderable right now: switched on, within its hours, and the stock allows it. */
  isAvailable: boolean
  /** Set while it is outside its hours: "11:00–15:00", or "" when it is the wrong day. */
  soldAt?: string
  isNew: boolean
  sortOrder: number
  modifierGroups: MenuModifierGroup[]
}

export type MenuCategoryView = {
  id: string
  slug: string
  name: string
  items: MenuItemView[]
}

export type MenuView = {
  categories: MenuCategoryView[]
}
