# Afrihelp DOM notes (selectors and labels only)

Reference for Mojo and the Afrihost WhatsApp agent dashboard. No client values.

## Mojo (`mojo.afrihost.com`)

- Client URL shape: `/en/client/<n>/client-solution/<n>`. Bootstrap 5 with Angular 1 (`ng-scope`, `ng-binding`).
- Tabs: `ul.management-tabs[role=tablist]` → `button.nav-link` (active: `active`, `aria-selected=true`). Divider: `li.nav-divider` before the last tab.
- Content: `div.tab-content > div.tab-pane.active.show[role=tabpanel]`. Tabs switch without URL change — always read the live DOM.
- Breadcrumb: `nav.mojo-breadcrumb` → `li.breadcrumb-item` → `i.fa-square.status-*` (status class only; never heading text).
- Ignore: `nav.navbar`, `div.notice-bar`, `.teleport-pill`, `.recent-viewers`, `.live-support-pill`, `.client-rating`, Monica widgets.
- Confirmed tab labels: Dashboard | Contact | Carts | Orders | Notes | Interactions | Payment | Financial Documents | Account | All Products | Manage Product.
- **All Products:** `table.client-products-table` with `hide-col-*`; cells `col-solutionCategory`, `col-solutionName`, `col-status` / `status-cancelled`, `col-paymentDetail`, `col-clientPrice`, `col-signUpDate`. Never `col-price` (Cost Price), `col-uid`, `col-accountNumber`. Groups: `tr.mojo-table-sub-header > th`.
- **Account:** `table.age-analysis` — bucket names in body row 1 (`td.age-item`), figures in row 2 (`age-item-green` allowed as a marker only). Transactions: `div.account table.mojo-table` with `transaction-line-danger|default|finalized`. Skip Linked Accounts.
- **Payment:** debit-order tables with header `Bank/Card Type`; Payment Analysis `Analysis Description | Result`. Skip Payment Verification and Account Details.
- **Orders:** card header = status; labels Placed, Paid in full, Courier Company, Rica Status. Items table header includes `Stock Status`. Never recipient PII, waybill, or courier numbers.
- **Financial Documents:** table with Document Type + Payable On / Emailed. Never card titles (may contain account numbers). Skip Unlinked Transactions.
- **Manage Product:** labelled `div.col-3` / `label.col-3` + `div.col-9` values. Allowed labels: Product, Sign Up Date, Last Billing Date, Price, Promotional Wallet, Item, Group. Never card titles or buttons.
- **Notes:** `div.mojo-admin-notes table`, `tr.align-middle`, `td.note-body`. Skip User column and `bg-info-subtle` rows.
- Never read Contact, Carts, Interactions, or Dashboard in Phase 3A. Never click, focus, or submit.

## WhatsApp agent dashboard (`whatsapp.afrihost.com/dashboard/`)

- Open chat hash: `#/agent/chats/<digits>` (chat id only).
- Sidebar: `div.chat-sidebar`, `h3.chat-group-header`, `div.chat-sidebar-card` (`is-focused`). Do not read (names and previews).
- Header: `div.chat-header > div.client-details` (initials, name, `span.formatted-number`). Do not read. Menu: Mark as Complete, Get Previous Chat — never touch.
- Conversation: `div.chat-conversation` (may have `has-screening-card`).
- Messages: `div.chat-messages > div.chat-message`. Text: `div.message-inner > div.message-content`. Time: `dl.message-meta > dt`.
  - **Outgoing (inference, verify on a live chat):** `chat-message is-reply` with read tick `dd.is-read > svg > use[xlink:href="#check-double"]`.
  - **Client:** plain `chat-message` (no tick).
  - No structural difference between Afrihost AI intake and the human agent. No message id attributes.
- Screening: `div.screening-card-slot > section.screening-card…`. Chip `.screening-card-chip`, summary `.screening-card-summary p`, facts `.screening-card-fact` with `.screening-card-label` / `.screening-card-status` (`is-notIdentified` when not identified). Never touch feedback or toggle buttons.
- Footer: `div.chat-footer form.chat-input textarea` + submit — never read, focus, type, or submit.
- Ignore: `header`, `nav`, Monica widgets, `.vue-portal-target`.
- Do not click Get Previous Chat; only on-screen messages are available.
- Attachment/media DOM for client image messages has not been observed live; reader heuristics are marked unverified.
