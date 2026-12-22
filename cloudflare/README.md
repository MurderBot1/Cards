# Binder accounts (Cloudflare Worker)

The account service the app signs in against: one [Cloudflare Worker](https://developers.cloudflare.com/workers/) backed
by a [D1](https://developers.cloudflare.com/d1/) database. Both are on Cloudflare's free tier.

| Endpoint | Body / header | Result |
|---|---|---|
| `POST /api/auth/register` | `{username, email, password}` | `201 {username, token, expires_at}` |
| `POST /api/auth/login` | `{username, password}` | `200 {username, token, expires_at}` |
| `GET /api/auth/me` | `Authorization: Bearer <token>` | `200 {username, expires_at}` or `401` |
| `POST /api/auth/logout` | `Authorization: Bearer <token>` | `200 {ok: true}` |
| `POST /api/auth/logout-all` | Bearer | `200 {ok: true}`: every session ends |
| `POST /api/auth/password` | Bearer, `{password, newPassword}` | `200 {username, token, expires_at}`; every other session ends |
| `POST /api/auth/delete` | Bearer, `{password}` | `200 {ok: true}`, or `409` while orders are in progress |

There is no "forgot my password" route: the service sends no email. `POST /api/seller` needs `password` when it changes where the money goes,
as do `/api/seller/stripe` and `/api/seller/delete` (`403 {needsPassword: true}` without it).

**Admins.** `ADMIN_USERS` (usernames) or `ADMIN_USER_IDS` (`users.id`), comma separated; `SELF_PURCHASE_USERS` / `SELF_PURCHASE_USER_IDS`
work the same way. A listed username can't be registered, so register an account first and then list it.
| `POST /api/sync` | `{cursor, collections: [doc], deleted: [{id, at}]}` + token | `200 {cursor, more, collections: [doc]}` |
| `GET /api/share` | token | `200 {shares: [{id, token, url}]}` (the lists this account shares) |
| `POST /api/share` | `{id, renew?}` + token | `200 {id, token, url}`; `404` until the list has been synced |
| `POST /api/share/revoke` | `{id}` + token | `200 {ok: true}` |
| `GET /s/<token>` | none | the read-only page for a shared list (HTML), `404` once revoked |
| `GET /api/public` | token | `200 {public: [{kind, id, url}]}` (this account's public pages) |
| `POST /api/public` | `{id}` + token | `200 {kind, id, url}`: makes that wishlist or tradelist public at `/<username>/<kind>`; `404` until synced, `400` for any other kind of list |
| `POST /api/public/revoke` | `{kind}` + token | `200 {ok: true}` |
| `GET /<username>/wishlist`, `GET /<username>/tradelist` | none | the public page (HTML), `404` for anything else |
| `GET /api/seller` | token | `200 {seller: null \| {legalName, phone, address, payout: {kind, ref}, stripe, ready}, payments: {stripe, stripeTest, stripeProblem, paypal}}` |
| `POST /api/seller` | `{legalName, phone, address: {line1, line2?, city, region, postal, country}, payout?: {kind: stripe\|venmo\|paypal, ref?}}` + token | register or update; same answer as `GET`; `400` with a message for anything missing or wrong |
| `POST /api/seller/stripe` | token | `200 {url}`: Stripe's own onboarding page (makes the Accounts v2 connected account once); `503` while Stripe isn't set up |
| `POST /api/seller/delete` | token | `200 {ok, stripe: deleted\|kept\|none}`: removes the profile (and the Stripe account if Stripe allows); `409` while there are orders to ship or be paid |
| `GET /api/shop/prices?ids=a,b` | none | `200 {prices: {<catalog id>: {fromCents, count, quantity}}}`: the lowest price per card; a card nobody sells has no entry |
| `GET /api/shop/listings?cardId=&q=&game=&seller=&sort=&limit=&offset=` | none | `200 {listings, hasMore}`: what is for sale (only a username is ever shown about a seller) |
| `GET /api/shop/listings/mine` | token | `200 {listings}` |
| `POST /api/shop/listing`, `POST /api/shop/listing/remove` | listing fields (`id` to change one) / `{id}` + token | `201/200 {listing}`; `403` unless the seller can be paid |
| `GET /api/shop/cart`, `POST /api/shop/cart/set {listingId, qty}`, `POST /api/shop/cart/clear` | token | the cart: `{items, groups, itemsCents, cardCount}` |
| `GET /api/shop/buyer`, `POST /api/shop/buyer {address}`, `POST /api/shop/buyer/method/remove {id}` | token | saved address and saved cards (brand, last four, expiry) |
| `POST /api/shop/checkout/quote {address?}` | token | per-seller items and shipping, the total, and `problems` that block checkout |
| `POST /api/shop/checkout {address?, provider?}` | token | reserves the cards and returns `{orderId, url}` (Stripe's payment page, or PayPal's) |
| `POST /api/shop/orders/sync {orderId}`, `/abandon {orderId}`, `GET /api/shop/orders` | token | after paying / leaving without paying / the buyer's orders |
| `POST /api/shop/orders/cancel {groupId}`, `/received {groupId}` | token | cancel and refund before it ships / "it arrived" (pays the seller) |
| `GET /api/shop/sales`, `POST /api/shop/sales/label {groupId}`, `/ship {groupId, carrier, trackingNumber}`, `/refund {groupId}` | token | the seller's side: what to ship, buy a Shippo label, tracking typed by hand, refund |
| `POST /api/stripe/webhook` | Stripe-Signature | Stripe's events (needs `STRIPE_WEBHOOK_SECRET`); safe to receive twice |
| `POST /api/shippo/webhook?token=` | `SHIPPO_WEBHOOK_TOKEN` | Shippo's `track_updated`: delivered pays the seller |

- Usernames are 3 to 32 characters (letters, digits, `.`, `-`, `_`) and unique ignoring case. Passwords are 8 to 256.
- The email is required to create an account and stored lowercased (unique). **Nothing uses it yet:** no verification, no
  mail is sent. It is there so password reset and similar can be added later.
- Passwords are stored as salted PBKDF2-SHA256 (100,000 iterations, the most Workers allows). A session token is random;
  only its SHA-256 is stored. A session ends after 14 days without use and after 30 days at the latest.
  `POST /api/auth/logout-all` ends all of an account's sessions (Settings > Account > Sign out everywhere).
- Sign-in is rate limited (HTTP 429), counted before the password is checked so parallel guesses can't slip through: in 15
  minutes, 8 wrong passwords for one username from one address, 30 from one address, or 100 for one username from all
  addresses together. The last does not apply to an address the account has signed in from in the past 90 days, so
  somebody else's guessing does not lock the owner out.
- Requests authenticate with a header, never a cookie, so the API allows any origin (the app calls it from
  `http://127.0.0.1:<port>`).

**Sync** (`src/sync.js`): the app sends the collections that changed on that device; the service merges them with the
account's copy and answers with the merged result plus anything other devices changed since the app's `cursor`. A collection
is a doc `{id, name, kind?, game?, format? (a deck's game and format, kept only as a matching pair), updated, cards: [...], tomb: {cardId: ms}}` (or `{id, deleted: ms}` once deleted); every card has
`updated` (the device's clock, in ms). The newest edit of a card wins, and a removal (a `tomb` entry) beats an older copy
of the card, so nothing is resurrected. Two devices adding different cards both keep them; two devices changing the *same*
card at about the same time keep the later change (clock differences between devices can swing that). A deleted collection
stays deleted unless it was edited after the deletion. At most 90 collections per request (the app batches) and about
1.5 MB per collection.

**Share links** (`src/share.js`): a signed-in person can turn one synced list into a public, read-only page at
`/s/<token>`. The token is 32 random URL-safe characters (24 random bytes), stored in the `shares` table next to the
account's copy of the list; the page is built from that copy on every view, so it follows later syncs, shows only the list's
name and cards (never the username or email, and not which deck cards the owner has), and is sent `no-store` with
`noindex`, a locked-down Content-Security-Policy (no scripts; card pictures only from Scryfall, pokemontcg.io and
YGOPRODeck) and no referrer, so revoking or renewing a link takes effect at once. One link per list, at most 100 shared
lists per account; deleting an account or a list removes the page. Anyone holding the link can see the list, so treat it
like a password-less invite.

**Public pages** (`src/share.js`): opt-in, only for the wishlist and the tradelist, at `/<username>/wishlist` and
`/<username>/tradelist` (username matched ignoring case, shown as the account spelled it). One row per account and kind in
`public_lists` points at the synced list; the page is built from it on every view, headed with the username (it is in the address,
and the app says so before turning it on), never shows the email, and is `no-store` / `noindex` with the same headers as share
pages. Someone with no account, a list that isn't public and a deleted list are the same `404`. The paths are answered before the
`/api` check and only after the app's own files, so a username can't shadow those.

**Shop: sellers** (`src/seller.js`, `src/sellerInput.js`, `src/stripe.js`): seller registration, the first step of the shop. The profile
(full legal name, phone, address, how they want to be paid) is in `sellers`, readable only by its owner and never shown or logged.
Card and bank numbers are never accepted here: Stripe collects them on its own pages, and the Worker keeps only Stripe's account id.
Stripe is called server-side with the secret `STRIPE_SECRET_KEY` (`wrangler secret put STRIPE_SECRET_KEY`, a **test** key to begin
with). A live key is refused unless `PAYMENTS_LIVE` is `true`. To try a whole sale with one account in test mode, set `SELF_PURCHASE_USERS` (e.g. `Test-Account`; comma separated, exact usernames, default none): those accounts may buy their own listings. Without a key the endpoints say payments aren't available yet.

**Shop** (`src/listings.js`, `cart.js`, `buyer.js`, `orders.js`, `shipping.js`, `webhooks.js`, `paypal.js`, `money.js`, `shopInput.js`): listings tied to
catalog cards, a server-side cart, checkout through Stripe Checkout (PayPal/Venmo built and **off** until `PAYPAL_*` are set), one
shipment per seller with Shippo rates (+20%), labels and tracking (or a flat rate and hand-typed tracking), payouts held until
delivery (10% fee), refunds, signed Stripe and token-guarded Shippo webhooks, and an hourly sweep (`scheduled()`, the cron in
`wrangler.jsonc`). The variables and secrets, and how the money moves, are in `../BUILDING.md` ("The shop"). The tests run
against real SQLite (`sql.js`) through a D1-shaped wrapper (`test/helpers/d1.mjs`).

The service does accounts, collection sync, the share and public pages and (in test mode) the shop, and nothing else. Anything about cards themselves (prices, card data) is
fetched by the app straight from the card sites (`app/js/priceSources.js`) and never passes through here.

Layout: `src/worker.js` (routing, CORS), `src/auth/*.js` (the account endpoints), `src/sync.js`, `src/share.js`,
`src/lib.js` (validation, hashing, sessions, rate limiting), `src/schema.js` + `schema.sql` (the tables), `wrangler.jsonc`. The app itself (`../app`) is served as the website.

## One-time setup (Cloudflare dashboard)

1. **Create the database.** Workers & Pages → D1 → *Create database*, name it `binder-accounts`. That is all: the Worker
   creates its own tables (and any it gains later) the first time it runs after a deploy, from the statements in
   [`src/schema.js`](src/schema.js); there is nothing to paste into the console. [`schema.sql`](schema.sql) is the same
   list in plain SQL (a test keeps the two identical) for reference or for running by hand in the console. It has no
   comments on purpose: a `--` comment swallows the rest of the line if the console flattens a paste, and D1 then reports
   "Requests without any query are not supported". Notes on the columns: `email` is stored lowercased and unused for
   now; `password_hash` is `pbkdf2$<iterations>$<salt b64>$<hash b64>`; `sessions` keeps only a SHA-256 of each token.
   Every statement is idempotent (`IF NOT EXISTS`); the two `DROP TABLE IF EXISTS` lines remove the price-cache tables an
   earlier version used. To change the schema, add statements to the end of both files.
2. **Put the database ID in [`wrangler.jsonc`](wrangler.jsonc)** (`database_id`; it's on the database's page, and it is
   not a secret). This is what binds the database to the Worker as `DB`.
3. **Deploy from this folder.** In the Worker's *Settings → Build* (Workers Builds), set **Root directory** to
   `cloudflare`. The deploy command stays `npx wrangler deploy`. Without the root directory, wrangler looks in the repo
   root, finds no config and fails with "Missing entry-point to Worker script or to assets directory".
4. **Point the app at it.** Put the Worker's URL (e.g. `https://binder.<account>.workers.dev`, no trailing slash) in
   [`app/js/config.js`](../app/js/config.js) as `AUTH_URL`, and rebuild the app.

Check it works: opening `https://<worker>/api/auth/me` should show `{"error":"Not signed in"}`, and
`curl -X POST https://<worker>/api/auth/register -H 'Content-Type: application/json'
-d '{"username":"test","email":"t@example.com","password":"password123"}'` should answer `201` with a token.

## Local development

```
cd cloudflare
npm install
npm run dev      # applies schema.sql to a local D1, then serves the API on http://localhost:8787
npm test         # unit tests for src/lib.js
```

To try the app against it, set `AUTH_URL` in `app/js/config.js` to `http://localhost:8787` temporarily.
