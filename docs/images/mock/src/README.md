# Mocks

Every new or changed screen is drawn here in the dark theme and approved by the owner before it is built ([AGENTS.md](../../../../AGENTS.md), rule 8).

| File | Holds |
|---|---|
| `screens.mjs` | One entry per picture, named like the file without `.png` |
| `kit.mjs` | The shared parts: colours, navigation, cards, buttons, icons, drawings |
| `render.mjs` | Draws them into `docs/images/mock/` |

```bash
node docs/images/mock/src/render.mjs                 # all
node docs/images/mock/src/render.mjs phone-find      # one
```

It needs Playwright with Chromium on the machine. Names that start with `phone-` are 390 px wide; the others are 1440 px.

## Rules

- Use the parts in `kit.mjs`, so every screen looks like one app. Colours and words follow [branding](../../../branding/README.md).
- Show only destinations and actions the MVP will have.
- Invented homes, shops, brands, numbers and belongings only.

## Status

| Mock | Screen | Status |
|---|---|---|
| `phone-add-item` | One photo of a thing, filled in and ready to save | Approved Jan 1, 2027 |
| `phone-add-place` | A photo of a room becomes a place | Approved Jan 1, 2027 |
| `phone-agent`, `agent` | Say it, or drop a photo or document | Approved Jan 1, 2027 |
| `phone-update-add`, `phone-update-review`, `phone-update-agent` | Add a photo or document to an item, and take over what it says | Approved Jan 1, 2027 |
| `phone-find` | Find by describing it, or by picture | Approved Jan 1, 2027 |
| `phone-find-photo`, `find` | Find by picture, and by a full sentence | Approved Jan 1, 2027 |
| `inventory-pictures`, `picture-rules`, `phone-picture-view`, `phone-picture-main` | How photos of any shape are shown: browsing, the rules, the viewer, choosing the main picture | Approved Jan 1, 2027 |
| `invoice-review` | Things and purchase from an invoice | Approved Jan 1, 2027 |
| `receipt-review`, `phone-receipt-review`, `phone-receipt-item` | A shop receipt: no place yet, quantities worked out, details from the web | Approved Jan 2, 2027 |
| `phone-put-away`, `phone-put-away-photo` | Put away what has no place yet, without counting it twice | Approved Jan 2, 2027 |
| `phone-working`, `phone-to-review`, `phone-review-many`, `phone-review-one`, `review-many` | Many photos or a long invoice: runs in the background, waits in To review, add many at once or one by one | Approved Jan 2, 2027 |
| `phone-capture-choose`, `phone-one-thing`, `phone-photo-groups`, `phone-move-photo` | Several photos of one thing, or of several things, with details from the web | Approved Jan 2, 2027 |
| `phone-place`, `phone-place-add`, `phone-place-photos`, `phone-place-review`, `place-add` | Add things from a place: many photos, by hand, a receipt, without adding again what is already there | Approved Jan 2, 2027 |
| `item-story` | One thing: where it is, where it came from, details found | Approved Jan 1, 2027 |
| `item-count` | Things you count: how many and where | Approved Jan 1, 2027 |
| `connected-assistants` | Use Inventra from another assistant (MCP) | Approved Jan 1, 2027 |

The other pictures in `docs/images/mock/` are older and have no source here. Redraw one here when it changes.
