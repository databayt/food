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

## Phase 5: stock and recipes (#10)

**Off until somebody chooses.** Admin → Stock asks when ingredients leave the stock: at confirmation, when the kitchen starts (our
suggestion: that is when food is really used), or at completion. Until an owner or admin chooses, nothing is deducted and nothing
is hidden. Orders placed before the switch-on are never deducted. Items without a recipe are untouched by all of this.

**One source of truth.** `stock_movements` is an append-only list: received, used by an order, given back, wasted, expired, moved, counted,
returned to the supplier. The database refuses to edit or delete a line, and refuses any change to a balance that is not a movement.
A count records the difference itself, against the balance at that moment.

**Deduction happens in the database** (trigger `orders_stock`), because orders are placed and moved in six places in the code. It runs when
the order is saved, once: `orders.stockAt` is set under a lock, and one order line can't use the same ingredient twice. A stock problem
never stops a sale; the order is tried again every five minutes (`stock_apply_missed`, in the settle cron).

**Cancelling.** Before the kitchen started, the ingredients come back. After, they stay used.

**Availability is worked out, not switched.** An item is off for one of four reasons, kept apart: turned off by a person, paused until a
time, outside its hours or days, or out of stock. Only the first needs someone to turn it back on; a delivery or a count
restores the last. Open orders already hold what they need. "Sell it even when stock runs out" on an item is the override, and it is
logged. Menu, checkout and till use the same rule (`src/lib/menu/availability.ts`, `src/lib/stock/`). A ticket rung up offline is always
recorded: the food is gone.

**Cost** is the average of what is in stock, updated by each delivery and stored on each movement. Reports show cost of goods and estimated gross
profit. If some items sold have no known cost, they show the margin of the known part and its share of sales instead. Operating
profit stays "Not recorded": rent and salaries are not here.

| | Cashier, Kitchen, Waiter | Manager | Admin, Owner |
| --- | --- | --- | --- |
| See and change stock, recipes, suppliers (`inventory.manage`) | No | Yes | Yes |
| Choose when stock is deducted | No | No | Yes |
| Profit in reports | No | No | Yes |

**Our starting points, to be confirmed:** managers may adjust stock; average cost; expiry warning 3 days ahead; unusual use = over twice the daily
average with at least 5 days to compare; mismatch = a count over 10% off.

**Limits.** Two orders for the last portion in the same instant can both pass; the balance then goes below zero and is flagged. What is left
of each delivery is estimated oldest first. A transfer names the other place but there is one balance per item, not one per place.
A purchase paid from a drawer is entered in both places. Alerts show in the admin and, from phase 6, in the notifications.
Units are grams, millilitres and pieces, shown as kilos and litres when large.

## Phase 6: automation and notifications (#11)

**Everyone sees what concerns them.** Admin → Notifications, and a bell on every staff screen for managers and above. Who sees what follows from the
permissions of phase 1 (`src/lib/notifications/topics.ts`), checked on the server when the list is read and again when a message leaves.

| Topic | Tells about | Manager | Admin, Owner |
| --- | --- | --- | --- |
| Approvals | A cancellation somebody asked for | Yes | Yes |
| Payments | An order cancelled but still paid, a MoMo payment that came twice | Yes | Yes |
| Shifts | A counted drawer waiting for approval | Yes | Yes |
| Stock | Out (with the dishes it takes off the menu), low, expired, expiring, mismatch, unusual use | Yes | Yes |
| Reports | Yesterday, last month and last year, once they are complete | No | Yes |
| System | The payment check stopped, WhatsApp disconnected, stock not deducted | No | Yes |

**Notifications are worked out, not collected.** Every five minutes, and right after an action people wait for, the job reads the records and
compares: what is true and not yet told is told, what is over is closed. So nothing is lost when a step fails, and running it twice or three times at once tells
nothing twice (`openKey` is unique). Something that ends and returns within two hours is the same event. `plan.ts` holds these rules without a database.

**Automatic reports.** From a chosen hour (07:00 at first), yesterday's report is announced with its main figures and a link. Months and years follow on the first of the
next one, up to three days late if the job was down. A missed day is not announced later, but its report is always there. The figures in the
notification are those of that moment; the report itself is still worked out when opened. A day in which nothing happened is not announced.

**WhatsApp** is each person's own choice, for their own number; nothing is sent until they choose. Several alerts at once make one message.

- Messages do **not** go through the inbox, because every cashier can read that. Whoever holds the restaurant's phone still can, so amounts are left out
  unless the person asks for them.
- A failed message is tried four more times over about five hours. One that got no answer in time may have arrived, so it is not repeated.
- Someone who loses a role or is deactivated stops getting messages at once.
- TCC has no WhatsApp connected, so it has the list only.

**The schedule** is the same single Cloudflare cron. `cf/worker.js` calls `/api/cron/settle`, then `/api/cron/notify` as a request of its own, so alerts can't get in the way of
settling money. `job_runs` keeps when each last ran, and the page says so when the check stops.

**Our starting points, to be confirmed:** reports at 07:00; no quiet hours at night; anything older than seven days is not announced.

**Not in this phase:** e-mail and browser push (they need a mail provider or a new package), a message to the guest when their order is cancelled (what it should say about
the money is the restaurant's call), and performance work: nothing was measured as slow, so nothing was changed.

## Roadmap

1. Control: roles, approvals, activity log (this phase).
2. Shifts and cash: done, described above.
3. Reports: done, described above.
4. Till and floor: done, described above.
5. Inventory: done, described above.
6. Automation and notifications: done, described above.

## Decisions waiting on the restaurant

- **Who approves when no manager is there.** Today the request waits.
- **VAT and EBM.** Receipts show no tax until this is answered.
- **When stock is deducted.** A setting now (Admin → Stock); we suggest when the kitchen starts.
- **The stock starting points** listed under phase 5.
- **Whether managers see financial reports.** Today only owners and admins do (`reports.view`).
- **Discounts.** Who may give one, and up to how much.
- **When a customer counts as frequent or inactive** (see phase 4).
- **The notification starting points** listed under phase 6, and what a guest is told when their order is cancelled.
- **When the business day ends.** Reports use midnight; a restaurant that closes later may want another hour.

## After the first day at the counter (#14, #16, #17)

- **The till** shows the whole menu; the ticket opens as a dialog and asks **Eat here, Take away or Delivery**. It is printed large on the receipt and the
  kitchen ticket. Eating here from the till has no table; a guest who scans the table's QR code still has one.
- **Paid to the merchant code.** Nothing tells the app, so the guest taps "I have paid" (with the transaction ID if they like). It is never proof: the cashier's
  card lights up and chimes until somebody answers "Money received" or "Money not found", and the guest's page shows the answer. "Not found" is in the activity log.
  Automatic MoMo confirmation needs the restaurant's own MTN merchant keys.

## Deploy order

**Live since 2026-12-23:** all six phases and "Report an issue", first at TCC, then at Charles. All six migrations ran on both databases, with every count unchanged.
The restore point is the Neon branch `restore-point-before-six-phases-2026-12-23`.

For the next change with a migration: rehearse it on a copy, take a restore point, migrate **both** production databases, then deploy. Migrations only add, so
the version running keeps working after them. Try it first in `scripts/deploy-cloudflare.sh <env> build` and `preview` pointed at the copy, without the
WhatsApp and MoMo values, so nothing can reach a guest.

After deploying, Admin → Notifications must say "Checked automatically every 5 minutes. Last: …" with a time that moves: that is the proof the schedule runs.
Then save a number and press "Send me a test": no alert has gone through the real WhatsApp server yet.

The phase 6 browser tests need a server of their own; the command is at the top of `tests/e2e/phase6.spec.ts`. A plain `pnpm test:e2e` skips them.
