# Domain model

The words Inventra uses, in code, screens and issues. If a new concept does not fit one of these, add it here first.

| Word | Meaning | Example |
|---|---|---|
| Household | The people who share records, and the boundary nobody else sees across | The people in one home |
| Property | A site a household manages | Hillside house |
| Place | Somewhere inside a property, in a tree of at most 8 levels. Archiving hides it with what is inside; only an empty place is deleted. It may carry a short description and extra details | Pantry, then Shelf 1 |
| Product | What something is, with its traits. Has no quantity or place | LED bulb, E26, 8 W |
| Category | The kind of product. It names the typed attributes a product has, how it is usually tracked and whether it expires | Lighting: base, power, color |
| Asset | One physical thing tracked on its own | The drill in the garage |
| Stock lot | An amount of one product in one place, with its own dates | 4 bulbs on shelf B, bought Dec 12 |
| Movement | One recorded change to lots or assets: receive, use, move, adjust or dispose, with a line for each one it changed. Screens call it history | Used 2 |
| Put away | Moving things that have no place into one, several at a time. A photo of something already bought asks first, so it is never counted twice | Put 2 in Garage |
| Purchase | Where things came from: seller, date, price, order and invoice number, return date (an estimate says so: worked out from days a person set for the seller) | The order with the drill and the gloves |
| Evidence | A stored photo or document that supports a fact | The receipt |
| Evidence link | What one file supports: a product, asset, stock lot, place or movement, with the page, region and field | Page 1 supports the drill's serial number |
| Main picture | The photo of a thing that stands for it in lists and search. The first one, until a person chooses another | The drill on the bench |
| Code | A barcode or QR code of a product, unique in the household | An EAN-13 on the box |
| Fact | How one field of a product, asset or lot is known (see below) | Serial number: stated |
| Extra detail | A label and value the category does not define. Searchable, but no rule depends on it | Chuck: 1/2 in |
| Capture | One set of photos (later also documents) looked at together: up to 40 photos and 200 proposals. Its purpose is items, a place or an invoice; for items, the person says the photos are of one thing or of several. It is processing, ready to review, done or failed | Three photos of the pantry shelves; four photos of one drill |
| Capture group | Photos of an items capture that are looked at together: five, in the order taken, or all the photos of one thing. It is waiting, working, done or failed, and only a failed one is tried again | Photos 6 to 10 of a 36-photo capture |
| Document capture | A capture of a receipt, invoice or order (PDF of up to 20 pages, photos or screenshots), read three pages to a group. Its proposals are the lines; accepting records the items, the purchase and the document together. It starts with no place. How many a line is, is worked out in code with the reason shown, or asked | `LED A19 E26 4PK`, `QTY 2` is 8 bulbs |
| To review | The open captures, one entry each, never one per item: ready for you, still working, or needing a hand | "34 things, 3 questions" |
| Already here | A proposal whose known product is recorded in the capture's place or inside it. It is not added unless a person says so | "You have 3 here, the photos show 8." |
| Proposal | Something a photo, document or web page may show, waiting for a person. It is ready, needs an answer, accepted or rejected | "Almond flour, 1 lb" |
| Match | How sure the app is that a proposal is something the household already has: match, likely, possible or none, always with the reason | "Same base, power and color" |
| Match rejection | "It is different": a product that is not offered for that thing again | This E12 bulb is not the E26 one |
| Proposal photo | One of the photos that show a proposal; one is the main picture. A person can move it to another proposal, and all of them become evidence when accepted | The front, the box and the label of a drill |
| Accept | Adding the chosen proposals (up to 200) in one go, all or nothing; a refusal names the proposal. It can be undone as a whole | "Add 4 ready items" |

## Asset or stock?

Track it as an **asset** if you would ask "what happened to that one?". Track it as **stock** if you would ask "how many are left?". A product can have both.

## Web lookups

A **lookup** is what the AI provider's web search says about one product, each value with the page it came from. It is shown apart and saved only when a person adds it, as `inferred` with the page kept, never over a value that was stated, read or observed. Only names, codes and, for a receipt line, the printed line and shop are sent. Each goods line of a document is looked up as soon as it is read; services and gift cards are not.

## Sources of a fact

Each stored fact says how it is known. Nothing moves up this list without a person or a document, and a weaker source never replaces a stronger one. A person who changes a value is the exception: the earlier proof was about the old value, so the new one is `stated`.

| Source | Meaning |
|---|---|
| Inferred | AI or a rule suggests it |
| Stated | A person said so |
| Read | Taken from a document or label, with a link to it |
| Observed | A person confirmed it against the physical thing |

Screens name them "Suggested", "You said so", "Read from a document" and "Checked".

## Words that are easy to confuse

- A **proposal** is not inventory. Accepting it is what makes the item; a value the person did not change stays **inferred**.
- A **similar photo** is not the same item.
- A **correction** is a new movement, not an edit.
- An **undo** is a new movement that reverses one earlier movement. It is final: to get the change back, do the action again.
- An **empty lot** (quantity 0) is history: it holds nothing and is in no count.
- **Last confirmed** is when a person checked, not when the record changed.
- A **place** is where a thing is, not who owns it or who has it.

## Sharing into the app

On Android the installed app is in the share menu for pictures and PDFs (the manifest's `share_target`, taken by the service worker, so it needs the notifications slice). On an iPhone a web app cannot be: choose the file or photo in Inventra.

## Files added later

A photo or document added to an item is kept with it at once. Its **details** are read by a job and only offered: a value for an empty field, and a question where the file says something else. A guess never questions what was stated, read or seen. **Still missing** is worked out in code from the category; **Complete my items** lists those with the most missing.
