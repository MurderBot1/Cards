# Notes for agents

## UI: show it, don't write it

Outside the Settings menu, avoid long explanatory text. Prefer an icon, chip, step tracker, illustration or button label.
Keep these rules when replacing text:

- Keep a short label or `aria-label` for every icon; color alone never carries meaning.
- Money, deletion, privacy and "what gets shared" still need words. Make them short; don't remove them.
- Longer detail can sit behind an "i" button or a `<details>`.

## Text replacements

All rows below are built. "Text now" is the wording each one replaced. Other Settings pages and dialogs are left alone.

### Lists and cards

| Where | Text now | Better UI |
|---|---|---|
| Empty binder (`listKinds.js`) | "Tap + to add cards. Scan or search, and set the condition…" | Two large buttons, **Scan** and **Search**, over a ghost card grid. |
| Empty deck (`listKinds.js`) | "Tap + to add cards. Once it has some, the tick button marks…" | **Add cards** button. Show a one-time callout on the tick button after the first card is added. |
| Empty tradelist (`listKinds.js`) | "…Prices help you keep trades fair." | **Add cards** button, plus **From my extras** to fill it from spare copies. |
| Empty wishlist (`listKinds.js`) | "…Tap one later to see who sells it." | **Add cards** button. Put a shop-tag badge on wishlist cards that have a seller. |
| New collection hint (`listKinds.js`) | "You can add Magic, Pokémon, and Yu-Gi-Oh! cards to any collection." | Three game icons in a row. |
| Extras (`extrasView.js`) | "… spare copies across … cards. Playsets and the copies your decks need are kept." | Two stat tiles (spare copies, cards). On each row, pips for copies kept and a "+N" chip for spares. |
| No extras (`extrasView.js`) | "No extras: you hold no more than a playset…" | Check mark with "Nothing spare". |
| Mana curve offline (`curveView.js`) | "Mana costs could not be looked up yet (are you online?)…" | Grey placeholder bars, offline icon and a **Retry** button. |

### Import, scan, share

| Where | Text now | Better UI |
|---|---|---|
| Import sheet (`index.html`) | List of supported apps | Row of app-name chips. |
| Import, missing name column (`collectionCsv.js`) | "Couldn't find a card name column. The first row should…" | Preview the first rows of the file and let the user tap the name column. |
| Import, unmatched rows (`importExport.js`) | "… Magic rows couldn't be matched at Scryfall (kept as written)" | A result summary with an "N unmatched" chip that opens those rows. Mark those cards with a "?" badge. |
| Bulk scan (`index.html`) | "Bulk scan — hold a card steady and it's added automatically…" | A ring around the card outline that fills while it is held steady, then a tick and a short vibration. |
| Share sheet (`index.html`) | "Anyone with the link can view this list. They can't edit it…" | Chips: **View only** (eye), **No account details** (lock). |
| Public page (`collections.js`) | "Put your wishlist on a page anyone can open at … You can take it down any time." | A **Public page** switch with the address previewed under it and a "Shows your username" chip. |
| Delete collection (`index.html`) | "This deletes the collection and every card in it for good." | Show the collection's name, thumbnails and card count; button reads "Delete N cards". |

### Selling, cart and orders

| Where | Text now | Better UI |
|---|---|---|
| Seller sheet (`index.html`) | "Only you see these. Bank and card numbers are never entered here." | A lock icon with "Private" beside the title. |
| Seller sheet errors (`sellerProfile.js`) | "Enter your full legal name…", "Pick how you want to be paid…" | Highlight the field with the error under it. Put the examples in placeholders. |
| Payouts off (`sellerProfile.js`) | "… payouts are not switched on yet. Choose Stripe to start selling." | Grey out that option with a "Soon" tag and preselect Stripe. |
| Remove seller profile (`shop.js`) | "Your listings come down and your seller details are deleted." | Show the number of live listings; button reads "Remove N listings". |
| Checkout (`cartView.js`) | "You pay on Stripe's secure page…" | Button "Pay on Stripe" with a lock and an external-link icon. |
| Payment pending (`cartView.js`) | "Your payment is still being confirmed. Check Orders…" | Spinner with a "Confirming" chip and a **View orders** button. |
| Seller next step (`orderText.js`) | "Ship this order and add the tracking…", "Shipped. You are paid once…" | A step tracker (Paid, Shipped, Delivered, Paid out) with the next action as the button and an expected payout date. Show holds as an amber "On hold" step. |
| Dispute (`ordersView.js`) | "Reported: the seller's payment is held while Binder looks into it" | The same tracker turns amber with "Under review"; the toast only says "Reported". |

### Sign-in and address

| Where | Text now | Better UI |
|---|---|---|
| Merge on sign-in (`sync.js`) | "This device has collections from … If not, you will be signed out…" | Old account → new account graphic with the list count; buttons **Add to this account** and **Cancel sign-in**. |
| Address lookup down (`addressForm.js`) | "Address suggestions aren't available right now…" | Hide the suggestion list and show a small "Manual entry" tag on the field. |
