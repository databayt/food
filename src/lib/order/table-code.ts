/** Unguessable table codes — 10 base32 characters = 50 bits, printed in a QR. */
export const TABLE_CODE_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789" // 24 letters (no l, o) + digits 2-9 = 32
export const TABLE_CODE_LENGTH = 10
export const TABLE_CODE_PATTERN = /^[a-km-np-z2-9]{10}$/

/** 10 characters from crypto.getRandomValues; `byte & 31` over 32 symbols has no modulo bias. */
export function generateTableCode(): string {
  const bytes = new Uint8Array(TABLE_CODE_LENGTH)
  crypto.getRandomValues(bytes)
  let out = ""
  for (const b of bytes) out += TABLE_CODE_ALPHABET[b & 31]
  return out
}
