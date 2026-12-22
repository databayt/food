# lib/pos — desktop POS API (`/api/pos/*`)

Contract (zod + types, importable by the desktop app): `contract.ts`. Cores shared with the web POS:
`orders.ts` (ring-up, take cash, resend MoMo, cancel, poll), `status.ts` (state machine), `queue.ts`.
The web server actions (`components/cashier/pos/actions.ts`, `cashier/actions.ts`) are thin wrappers
(session → `PosActor` → core). A device acts as `{kind:"device", deviceId, name}` with cashier rights.

## Conventions

- Auth: `Authorization: Bearer <token>` on everything except `/pair`. Missing/bad/revoked → `401 {success:false,error:"UNAUTHORIZED"}`.
- Every body is an ActionResponse: `{success:true,data}` | `{success:false,error:CODE,errors?,details?}`. Error values are codes, never prose.
- Money: whole RWF integers. Prices are ALWAYS read from the database; client prices are ignored.
- `?locale=en|rw|ar` (default `en`) on GET and on the `[id]` POSTs (names in receipts/queue). `POST /orders` takes `locale` in the body.
- HTTP status tells you whether to retry: `200` ok · `401` token · `403` FORBIDDEN · `404` NOT_FOUND ·
  `409` STALE_STATE / ALREADY_PAID / INVALID_TRANSITION · `422` validation and business rules
  (VALIDATION, EMPTY_CART, ITEM_UNAVAILABLE, INVALID_MODIFIER, TENDER_SHORT, MOMO_*, PAIRING_CODE_INVALID…) ·
  `429` RATE_LIMITED (`details.retryAfter` s) · `500` GENERIC. Retry only 429/5xx/network; 4xx is final.
- CORS is open (`*`, bearer auth, no cookies) and the proxy skips the origin check for `/api/pos/*`.
- Request ids: `X-Request-Id` response header.

## Endpoints

| Method + path | Request | `data` |
| --- | --- | --- |
| `POST /api/pos/pair` (no auth) | `{code:"123456", name}` | `{token, device:{id,name}, restaurant:{name}}` |
| `GET /api/pos/menu?locale=` | `If-None-Match: "<version>"` optional → `304` | `{version, menu:{categories[{id,slug,name,items[…]}]}, settings:{restaurant:{name,address,phone}, cashEnabled, momoEnabled, deliveryEnabled, deliveryFee}}` |
| `POST /api/pos/orders` | `PosOrderRequest` (below) | `PosResult` |
| `GET /api/pos/orders/{id}?locale=` | – | `PosResult` (settles a pending MoMo prompt first) |
| `POST /api/pos/orders/{id}/cash?locale=` | `{tendered?}` | `PosResult` |
| `POST /api/pos/orders/{id}/momo/resend?locale=` | `{phone?}` | `PosResult` |
| `POST /api/pos/orders/{id}/cancel?locale=` | – | `null` |
| `GET /api/pos/queue?locale=` | – | `QueueOrder[]` (web cashier poll; placed orders only) |
| `POST /api/pos/orders/{id}/cancel-request` | `{reason}` (3+ chars) | `{id}`; `422 CANCEL_ALREADY_REQUESTED` while one is open |
| `POST /api/pos/orders/{id}/status` | `{to, expectedStatus, reason?}` | `{status}` |

Another lane owns `/riders`, `/orders/{id}/dispatch`, `/inbox/**`.

### pair
Admin → Devices → "Add device" shows a 6-digit code valid 10 minutes, single use. Unknown, expired, used and
revoked codes all answer `422 PAIRING_CODE_INVALID`. Rate limited per IP (10 / 10 min) and globally. The token is
returned once; the server stores only its SHA-256. Revoking the device (Admin → Devices) makes the next call 401.

### menu
Exactly the web POS grid: active categories, non-archived items, sold-out items kept with `isAvailable:false`.
`version` = stable hash of `{menu, settings}`; also the `ETag`. `momoEnabled` = restaurant accepts MoMo AND MTN is configured.

### POST /orders — `PosOrderRequest`
`{idempotencyKey: uuid, locale, lines:[{itemId, optionIds[], quantity, note}], fulfillment:"PICKUP"|"DELIVERY",
 name?, phone?, address?, note?, method:"CASH"|"MOMO", tendered?, offlineTicket?, createdAtLocal?(ISO)}`

- Same rules as the web POS: delivery needs phone + address (5+ chars); MoMo needs a phone and sends the PIN prompt
  (the order waits in `AWAITING_PAYMENT`; poll `GET /orders/{id}`); cash pickup needs `tendered` ≥ total and is
  PAID + CONFIRMED in this call (`change` set); cash delivery is CONFIRMED, unpaid (the rider collects).
- **Idempotent** by `idempotencyKey`: a re-send (after reconnect, after a lost response) returns the stored order, writes nothing.
- Sets `Order.deviceId`; `Order.offlineTicket` = `offlineTicket`.
- **Offline rules** (only when `offlineTicket` is sent):
  1. *Unavailable item*: the food was already sold at the counter. If `createdAtLocal` is within the last 12 h and the
     item (and its chosen options) still exists, the order is recorded even if the item/option is now sold out,
     archived or its category inactive. Price comes from the database at sync time. Unknown item/option → `422 ITEM_UNAVAILABLE`
     / `INVALID_MODIFIER` (final). Older than 12 h, or no `createdAtLocal` → strict, like online.
  2. *Cash*: `tendered` present → paid + CONFIRMED even if it is now below the re-priced total (change 0); recorded, not refused.
     Missing `tendered` on cash pickup → `TENDER_SHORT`.
  3. `placedAt` is the sync time (the kitchen clock starts when it reaches the queue); the sale time and ticket are in the history note.
- Audit: `OrderStatusHistory` has no device column. Device rows have `actorId = null` and `note` starting `device:<name>`
  (`device:Counter 1 · OFFLINE A-17 @ 2026-…`); `Payment.recordedById` is null.

### PosResult
`{orderId, token, number, status, fulfillment, total, payment:{method,status,reference}, attempt:{status,reason,createdAt}|null,
 receipt:{number,placedAt,fulfillment,customerName,tableLabel,items[{id,name,quantity,unitPrice?,lineTotal,modifiers[],note?}],subtotal,deliveryFee,total,
invoiceNumber?,customerPhone?,deliveryAddress?,cashierName?,note?,tendered?}|null, change:number|null}`.
`receipt` is set once the order is placed: print it.

### status
Cashier role table (`lib/order/status.ts`): NEW→CONFIRMED→PREPARING→READY→COMPLETED.
A device can't cancel a placed order (`403 FORBIDDEN`): it sends `cancel-request`, and an owner, admin or manager decides in the web app.
The queue row carries the open request as `cancelRequest`.
`expectedStatus` is the status the app saw; a mismatch → `409 STALE_STATE`; an illegal edge → `409 INVALID_TRANSITION`.

### cash / resend / cancel
Same semantics as the web wait screen: `cash` = "Take cash instead" for an `AWAITING_PAYMENT` MoMo ticket (pickup: paid,
needs `tendered` ≥ total; delivery: rider collects); `momo/resend` re-sends the prompt (reuses one sent in the last 2 min to
the same number); `cancel` drops an unpaid `AWAITING_PAYMENT` ticket (else `409 STALE_STATE`).

## Admin
Admin → Devices (`/[lang]/admin/devices`, ADMIN): list (name, last seen, status pending/expired/active/revoked), Add device, Revoke.
