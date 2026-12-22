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

## Roadmap

1. Control: roles, approvals, activity log (this phase).
2. Shifts and cash: done, described above.
3. Reports: done, described above. Inventory figures and profit join in phase 5, automatic reports in phase 6.
4. Till and floor: three POS views, dispatch and past-order views, invoice numbers and receipts, customer profiles.
5. Inventory: items, recipes, deduction, alerts, automatic availability.
6. Automation and notifications.

## Decisions waiting on the restaurant

- **Who approves when no manager is there.** Today the request waits.
- **VAT and EBM.** Receipts show no tax until this is answered.
- **When stock is deducted** (at confirmation or completion), before phase 5.
- **Whether managers see financial reports.** Today only owners and admins do (`reports.view`).
- **When the business day ends.** Reports use midnight; a restaurant that closes later may want another hour.

## Deploy order

The code needs the new tables, so migrate **both** production databases before deploying. They only add, so the version
running today keeps working after them. Both migrations (roles and shifts) were rehearsed on 2026-12-22 on a copy of both databases.
