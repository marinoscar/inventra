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
| `phone-add-item` | One photo of a thing, filled in and ready to save | Waiting for approval |
| `phone-add-place` | A photo of a room becomes a place | Waiting for approval |
| `phone-agent`, `agent` | Say it, or drop a photo or document | Waiting for approval |
| `phone-find` | Find by describing it, or by picture | Waiting for approval |
| `invoice-review` | Things and purchase from an invoice | Waiting for approval |
| `item-story` | One thing: where it is, where it came from, details found | Waiting for approval |
| `item-count` | Things you count: how many and where | Waiting for approval |
| `connected-assistants` | Use Inventra from another assistant (MCP) | Waiting for approval |

The other pictures in `docs/images/mock/` are older and have no source here. Redraw one here when it changes.
