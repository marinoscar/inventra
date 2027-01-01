# Brand

**Name:** Inventra. **Line:** Know what you own. Know what happened. Know what needs attention.

## Mark

Four places, one lit: the thing you were looking for. It is drawn in `apps/web/public/favicon.svg`, `apps/web/public/icons/source.svg` and `apps/web/src/brand/Brand.tsx`; change all three together.

Keep clear space of one cell around it. Do not recolour the cells, rotate it or move the lit one.

## Colour

Tokens are in `apps/web/src/theme.ts`. The light primary and background come from `packages/shared/identity.json`.

| Role | Light | Dark |
|---|---|---|
| Main action: filled buttons, the mark's lit cell | `#ffd02e` | `#ffd02e` |
| Primary: links, icons and selection | `#2b2b2b` | `#ffd02e` |
| Attention: needs a person | `#a8430a` | `#ff9466` |
| Error: failed or overdue | `#c2183c` | `#ff6b81` |
| Background | `#f6f6f4` | `#131313` |
| Surface | `#ffffff` | `#1d1d1d` |
| Text | `#1a1a1a` | `#f4f4f2` |
| Secondary text | `#5c5c58` | `#b3b3af` |

Yellow means "you can act here". Text on yellow is `#211a00`, never white. On light backgrounds yellow is only a fill, because yellow text cannot be read on white.

Orange means "this needs you": expiring, unplaced, uncertain. Never use yellow for a warning or orange for decoration, or the real warnings disappear. Crimson is for failures and overdue items. Never rely on colour alone; pair it with words.

## Type

Hanken Grotesk, served by the app. Headings 800, labels and buttons 600, text 400. Sentence case everywhere.

## Voice

- Say what is known and how: "6 at Hillside house, counted Dec 12".
- Say what is not known: "Damp rating unknown", not silence.
- Name the action: "Record both", not "Submit".
- Never report success before the change is saved.
- No exclamation marks, and no talk about the AI itself.

## Mock

The design direction lives in the "Inventra app mock" design canvas. The mock is dark; both themes ship.
