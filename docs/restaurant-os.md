# Restaurant OS: audit and roadmap

Source: the "DATABAYT FOOD" brief (2026-12-22). Epic: #3. The rule is to extend what runs today, never rebuild it.
Each restaurant keeps its own Worker and its own database.

## What existed before this work

| Area | State on 2026-12-22 |
| --- | --- |
| Ordering | Guest menu, cart, checkout, tracking, table QR, delivery pin, MoMo. Prices always come from the database. |
| Till | Web POS and a desktop POS with offline tickets. Cash or MoMo, one payment per order. |
| Staff screens | Cashier queue, kitchen, riders over WhatsApp, inbox. |
| Admin | Menu, categories, extras, tables, QR, riders, devices, staff, settings, order history. |
| Missing | Shifts and cash count, reports, inventory and recipes, invoices, customer profiles, roles beyond three, an audit log. |

Gaps in control that were found: a cashier could cancel and refund alone; a refund replaced the name of whoever took the
payment; price, settings and staff changes left no trace; deleting a rider removed them from past deliveries.

## Phase 1: control (#4)

**Roles** live in one file, `src/lib/permissions.ts`. The server checks them on every page and action; the screens only hide buttons.

| Role | Can | Cannot |
| --- | --- | --- |
| Owner, Admin | Everything. Once an owner exists, only an owner can add or change one. | |
| Manager | Counter work, approve cancellations, refunds, menu, tables, riders, order history | Staff, settings, devices, activity log, financial reports |
| Cashier | Sell, take payment, dispatch, ask for a cancellation | Cancel, refund, prices, availability, settings |
| Dispatcher | See the queue, dispatch, complete deliveries, ask for a cancellation | Everything else |
| Waiter | See the queue, complete table orders, ask for a cancellation | Everything else |
| Kitchen | Prepare orders | Everything else |

**Cancellation.** Staff send a request with a reason and the order does not change. An approver accepts or rejects it on the order
card or under Admin → Approvals. An approver can also cancel an open order directly, with a reason. A completed order can only be
reversed through a request. Returning the money is recorded separately from cancelling, so a cancelled order still marked paid means
money is still owed to the customer. Dropping a till MoMo ticket that was never paid is still the cashier's: it never became an order.

**Activity log.** `audit_logs` is written in the same transaction as the change. A database trigger refuses updates and deletes.

**Riders.** One with past orders is deactivated instead of deleted.

## Phase 2: shifts and cash (#5)

One person, one open drawer. Several people can have drawers open at once.

**Expected cash** = opening cash + cash sales − cash refunds + cash in − cash out − expenses. The server works it out; nobody types it.
The cashier counts first and sees the expected amount only after closing.

- **Selling is never blocked.** Cash taken without an open drawer, by a rider or by a paired till waits under "Cash not in a drawer
  yet" until someone with an open drawer presses Receive. Cash from before the first shift ever opened is not listed.
- **Refunds** leave the drawer that took the money while it is open, otherwise the drawer of whoever records the refund. If neither is
  open, the refund is recorded but belongs to no drawer.
- **Approval** locks the shift; a database trigger refuses changes. A correction is a signed adjustment with a reason, by an approver.
- **Own shift.** A manager can't approve their own. An owner or admin can, because they may work alone.
- **MoMo** never counts as drawer cash.
- **Handover** is one person closing and the next opening with their own count. The two counts are not linked.

## Phase 3: reports (#6)

Admin → Reports: a day, a month, a year or any dates, filtered by shift, cashier, category, item, order type and payment method.
Reports are worked out from payments, orders and drawers each time they are opened. Nothing is stored, so there is no migration and no
report that can disagree with the money. The code is `src/lib/sales/` (`period.ts`, `summary.ts`, `queries.ts`).

| Figure | Meaning |
| --- | --- |
| Gross sales | Every payment received, on the day it was received, delivery fees included. One refunded later still counts here. |
| Refunds | Money given back, on the day it was given back. A March sale refunded in April lowers April. |
| Net sales | Gross − discounts − refunds. Discounts are 0 because the system has none yet. |
| Net sales less drawer expenses | Net − expenses paid from a drawer. **Not profit**: rent, salaries and bank payments are not in the system. |
| Cost of goods, profit | "Not recorded yet" until phase 5 gives ingredients a cost. |

- **Outside net sales:** cancelled orders, placed orders not paid yet, and drawer over or short. A cancelled order still marked paid
  counts as a sale until someone records the refund, and is listed for follow-up.
- **A day** is 00:00 to 24:00 in Kigali. A shift that runs past midnight is split between two days; its own report shows it whole.
- **Comparison** is with the period before. A running month is compared with the same part of the last one.
- **Best sellers** leave refunded orders out. Categories use the category an item is in today.
- **Cashier** is whoever recorded the payment. MoMo prompts, riders and paired tills have none.
- **Customers** are phone numbers. New means their first paid order is in the period.

## Phase 4: till, order views, receipts, customers (#9)

**Till.** The menu shows as Compact (most products), Large (touch) or Detailed (description, options, availability). The choice is kept
per browser, apart from the order, so switching never touches it. Search looks through the whole menu; Enter adds the only match.

**Orders.** Three views: Active (the queue), Dispatch (`/cashier/dispatch`, deliveries only) and Past orders (Admin → Order history, for
those with `orders.history`). A card names the status before, who moved the order, and what comes next and whose job it is. MoMo orders
still waiting for a PIN are listed apart in the web queue: nobody can act on them, and they chime only once paid.
Who is responsible, and who may move an order, are both in `src/lib/order/status.ts`. That is configuration in code, not a settings screen.

**Invoice numbers** are given by the database (trigger `orders_invoice`) when an order is placed, because five places in the code place
orders. After that the database refuses any change to the number, the amounts or the
lines sold. It does not refuse deleting an order row or adding a line to one; nothing in the app does either. A cancelled order keeps its number and
its receipt says CANCELLED. An order never paid, or paid only after it was cancelled, has none. Numbers are unique and rise, but **may
skip one** if an order fails while being saved. They are not a tax authority's (EBM) numbers. Orders from before were numbered in the
order they were placed.

**Receipts** come in three copies from one builder (`loadPosResult`): customer, kitchen (no phone, address or money) and internal. The
counter can reprint open orders and today's; older ones need `orders.history`. Cash handed over is stored from now on, so a reprint shows
the change. The restaurant's name, address and phone are today's, not those of the day of sale.

**Customers** are phone numbers. Typing one at the till brings up the name, usual items, past addresses, preferences and comments.

| | Cashier | Manager, Admin, Owner |
| --- | --- | --- |
| Recognise, correct details (logged) | Yes | Yes |
| Spending, groups, full profile | No | Yes |
| Delete | Nobody | Nobody |

- An order no longer renames a customer: before, anyone who typed a number at checkout could, and a till order without a name erased it.
- Figures count paid orders and leave refunded ones out. They are worked out each time, never stored.
- Groups (`src/lib/customers.ts`) are our starting point, not the restaurant's: new = first paid order in 30 days, frequent = 5 in 90
  days, inactive = none for 60 days.

**Not in this phase:** discounts (nobody has said who may give one, or how much), tax lines, dine-in orders at the till (guests order from the table's
QR code), split payments, and the new views on the desktop till, which only gains the invoice number on its receipt.

## Roadmap

1. Control: roles, approvals, activity log (this phase).
2. Shifts and cash: done, described above.
3. Reports: done, described above. Inventory figures and profit join in phase 5, automatic reports in phase 6.
4. Till and floor: done, described above.
5. Inventory: items, recipes, deduction, alerts, automatic availability.
6. Automation and notifications.

## Decisions waiting on the restaurant

- **Who approves when no manager is there.** Today the request waits.
- **VAT and EBM.** Receipts show no tax until this is answered.
- **When stock is deducted** (at confirmation or completion), before phase 5.
- **Whether managers see financial reports.** Today only owners and admins do (`reports.view`).
- **Discounts.** Who may give one, and up to how much.
- **When a customer counts as frequent or inactive** (see phase 4).
- **When the business day ends.** Reports use midnight; a restaurant that closes later may want another hour.

## Deploy order

The code needs the new tables, so migrate **both** production databases before deploying. They only add (and number past orders), so the version
running today keeps working after them. All four migrations (roles, shifts, invoices and
customers, index) were rehearsed on 2026-12-22 on a copy of both databases.
