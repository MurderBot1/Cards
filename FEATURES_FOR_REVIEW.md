# Features for review

Each feature is its own pull request, **not merged**. Tell me which to merge, change or close.

| # | Feature | PR | What it does |
|---|---------|----|--------------|
| 1 | Sample hand | [#91](https://github.com/MurderBot1/Cards/pull/91) | A deck gets a Sample hand button: shuffles the main deck (not commander, sideboard or maybeboard), deals seven with a land count, and offers New hand, Mulligan and Draw a card. |
| 2 | Add missing cards to wishlist | [#92](https://github.com/MurderBot1/Cards/pull/92) | In a deck's "What am I missing?" panel, one link adds every missing card (with copies still needed) to the wishlist. |
| 3 | Trade extras | [#93](https://github.com/MurderBot1/Cards/pull/93) | A "Trade extras" link on the Collection tab lists cards you hold beyond a playset (or what any deck needs) across your collections, and adds them all to the tradelist. |
| 4 | Duplicate a list | [#94](https://github.com/MurderBot1/Cards/pull/94) | A Duplicate item in the ... menu copies a collection or deck (with its game/format and each card's sideboard, commander and owned marks) as "<name> (copy)". |
| 5 | Binder statistics | [#95](https://github.com/MurderBot1/Cards/pull/95) | A Statistics link on the Collection tab: total/different cards, worth, bars by game and rarity, most valuable cards (collections only). Touches the same toolbar row as #93, so merging both needs a tiny conflict fix. |
| 6 | Copy list as text | [#96](https://github.com/MurderBot1/Cards/pull/96) | A "Copy as text" item in the ... menu copies any list as "4x Lightning Bolt (M11) LP foil" lines for forums and trade posts (file fallback if no clipboard). |
| 7 | Print a list | [#97](https://github.com/MurderBot1/Cards/pull/97) | A Print item in the ... menu lays a list out as a clean two-column page (commander, main deck, sideboard, maybeboard) and opens the print dialog. Edits the same menu as #94 and #96 (small conflict fix if several merge). |
| 8 | Order your lists | [#98](https://github.com/MurderBot1/Cards/pull/98) | A selector in the Collection toolbar orders the lists in every section: as made, last changed, name, most cards, most valuable. Remembered. Same toolbar as #93 and #95. |
| 9 | Recent shop searches | [#99](https://github.com/MurderBot1/Cards/pull/99) | The shop remembers your last 8 searches and shows them as tappable chips under the empty search box (with Clear). |
| 10 | Undo after removing a card | [#100](https://github.com/MurderBot1/Cards/pull/100) | Removing the last copy of a card shows "Removed X - Undo" for 6 seconds; Undo restores it with its copies and deck marks (sideboard, commander, owned). |
| 11 | Backup and restore | [#101](https://github.com/MurderBot1/Cards/pull/101) | A Backup page in Settings: Save writes all lists, cards and deck marks to a JSON file; Restore adds the lists in a file next to yours (name clashes get "(restored)"; nothing is overwritten). |
| 12 | Low-stock note in the shop | [#102](https://github.com/MurderBot1/Cards/pull/102) | Shop tiles and offers flag cards with 1-3 copies left ("Only 2 left" / "Last one") in amber. |
| 13 | Recently viewed cards in the shop | [#103](https://github.com/MurderBot1/Cards/pull/103) | Cards whose offers you opened are remembered (last 10) and shown as a strip above the shop list when not searching; tap one to reopen its offers. |
| 14 | Group cards by set | [#104](https://github.com/MurderBot1/Cards/pull/104) | A "Group cards by set" checkbox in a list's filter panel lays out collections, wishlists and tradelists in set groups (A to Z) with copy counts; remembered. Decks keep their by-type layout. |
| 15 | Deck average card price | [#105](https://github.com/MurderBot1/Cards/pull/105) | A deck's count line shows the average price of one copy (by quantity, priced cards only) after the total, e.g. "$8.00 · avg $2.00". |
| 16 | Most valuable cards in a list | [#106](https://github.com/MurderBot1/Cards/pull/106) | A "Most valuable cards" item in a list's ⋯ menu shows its ten priciest cards (price × copies) and how many have no price yet. Adds one item to the ⋯ menu (shared with #94/#96/#97). |
| 17 | Select several cards | [#107](https://github.com/MurderBot1/Cards/pull/107) | "Select cards" in a list's ⋯ menu: rows get checkboxes, a bar shows the count with Select all / Remove / Done; Remove asks for a second tap. Adds a ⋯ menu item (shared with #94/#96/#97/#106). |
| 18 | High contrast theme | [#108](https://github.com/MurderBot1/Cards/pull/108) | A fourth Theme choice in Settings > Appearance: black background, white text and borders, yellow accent, thicker focus ring. |
| 19 | Order a card's offers | [#109](https://github.com/MurderBot1/Cards/pull/109) | The offers sheet gets an order menu (2+ offers): price low to high, condition best first, or seller rating. |
| 20 | Number keys switch tabs | [#110](https://github.com/MurderBot1/Cards/pull/110) | Desktop: 1 / 2 / 3 jump to Shop, Collection, Settings (ignored while typing or with a sheet open); listed in the ? shortcuts sheet. |
| 21 | Copy the card name | [#111](https://github.com/MurderBot1/Cards/pull/111) | A "Copy card name" button in a card's detail sheet copies its name to the clipboard. |
| 22 | Copies on list tiles | [#112](https://github.com/MurderBot1/Cards/pull/112) | A list tile says "2 cards · 4 copies" when some cards are held more than once (it only counted different cards before). |
| 23 | Random card | [#113](https://github.com/MurderBot1/Cards/pull/113) | "Random card" in a list's ⋯ menu opens the sheet of a card picked by chance from the list. Adds a ⋯ menu item (shared with #94/#96/#97/#106/#107). |
| 24 | Reset appearance | [#114](https://github.com/MurderBot1/Cards/pull/114) | A "Reset appearance" row in Settings > Appearance puts back the dark theme and medium text in one tap. |
| 25 | Search a list by set and rarity | [#115](https://github.com/MurderBot1/Cards/pull/115) | The search box inside a list matches name, set and rarity, every word having to match ("bolt m11"). Short queries now match more (e.g. "ol" also finds "Rare Holo"); one existing unit test was updated for that. |
| 26 | Highlight the search in shop results | [#116](https://github.com/MurderBot1/Cards/pull/116) | In shop search results the searched words are highlighted in card names. |
| 27 | Back to the top (shop) | [#117](https://github.com/MurderBot1/Cards/pull/117) | Scrolling far down shop results shows a round back-to-top button above the tab bar; one tap scrolls smoothly up. |
| 28 | "no price" badge | [#118](https://github.com/MurderBot1/Cards/pull/118) | After a list's price look-up finishes, cards still without a price show a faint "no price" (also when the price sites cannot be reached; the tooltip says so). |
