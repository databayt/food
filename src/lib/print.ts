/**
 * Printing on a till roll. Charles's PT280 takes 58 mm paper and its head marks
 * about 46 mm from where the page starts (measured on a cut-off receipt,
 * food#21). 1 mm of margin + 43 mm of content stays inside with room to spare.
 *
 * No `size`: the roll's length is the printer driver's, and guessing one
 * splits a long receipt. Anything wider than the page, even hidden, makes the
 * browser shrink the whole print, so the rest of the page leaves the layout
 * (`:has`); a browser too old for that still hides it.
 */
export const ROLL_WIDTH_MM = 43

/** Print only `selector`, black, at the roll's width. Transitions are off: shadcn buttons animate `visibility` and would print mid-fade. */
export const rollPrintCss = (selector: string) =>
  `@media print { @page { margin: 4mm 1mm } * { transition: none !important; animation: none !important } body * { visibility: hidden } ${selector}, ${selector} * { visibility: visible; color: #000 !important } ${selector} { position: absolute; inset: 0 auto auto 0; width: ${ROLL_WIDTH_MM}mm } body *:not(:has(${selector})):not(${selector}):not(${selector} *) { display: none !important } }`
