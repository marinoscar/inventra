# Inventra brand

![Inventra](banner.svg)

**Name:** Inventra, with a capital I. Never "INVENTRA" or "inventra" in prose; the command line tool is `inventra`.

**Line:** Know what you own. Know what happened. Know what needs attention.

## Files

| File | Use |
|---|---|
| [`logo/mark.svg`](logo/mark.svg) | App icon, favicon, avatar |
| [`logo/mark-512.png`](logo/mark-512.png), [`192`](logo/mark-192.png), [`180`](logo/mark-180.png), [`32`](logo/mark-32.png) | Where SVG is not accepted |
| [`logo/lockup-on-dark.svg`](logo/lockup-on-dark.svg), [`.png`](logo/lockup-on-dark.png) | Mark and name on a dark background |
| [`logo/lockup-on-light.svg`](logo/lockup-on-light.svg), [`.png`](logo/lockup-on-light.png) | Mark and name on a light background |
| [`logo/mark-mono-white.svg`](logo/mark-mono-white.svg), [`black`](logo/mark-mono-black.svg) | One-colour printing, labels, engraving |
| [`banner.svg`](banner.svg) | Top of the README |
| [`social-preview.png`](social-preview.png) | Link previews, 1280 × 640 |
| [`palette.svg`](palette.svg) | The colours at a glance |
| [`screens/ask.png`](screens/ask.png) | Design mock of the Ask screen |

The name is drawn as outlines, so no font is needed to show these files.

## Logo

<img src="logo/mark-192.png" width="96" alt="The Inventra mark: four cells on a dark tile, the bottom right one yellow">

Four places, one lit: the thing you were looking for.

- Keep clear space of one cell around it.
- Use the full mark from 16 px up, and the lockup from 80 px wide up.
- The app draws it in `apps/web/public/favicon.svg`, `apps/web/public/icons/source.svg` and `apps/web/src/brand/Brand.tsx`. Change them and `logo/` together.
- Do not recolour the cells, rotate the mark, move the lit cell or add effects.

## Colour

![Yellow, orange and crimson over black, surface, ink and muted grey](palette.svg)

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
| Dividers | `#e0e0dc` | `#3d3d3d` |

- **Yellow means "you can act here".** Text on yellow is `#211a00`, never white. On light backgrounds yellow is only a fill, because yellow text cannot be read on white.
- **Orange means "this needs you":** expiring, unplaced, uncertain. Never use yellow for a warning or orange for decoration, or the real warnings disappear.
- **Crimson is for failures and overdue items.**
- Never rely on colour alone; pair it with words.

The app's tokens are in `apps/web/src/theme.ts`; the light primary and background come from `packages/shared/identity.json`. Change them and this table together.

Dark is the theme for mocks, screenshots and marketing images. Mocks are drawn from [`docs/images/mock/src/`](../images/mock/src/README.md). The app ships both.

## Type

[Hanken Grotesk](https://github.com/marcologous/hanken-grotesk), under the SIL Open Font License. Headings 800, labels and buttons 600, text 400. Sentence case everywhere. The app serves the font itself.

## Voice

- Say what is known and how: "6 at Hillside house, counted Dec 12".
- Say what is not known: "Damp rating unknown", not silence.
- Name the action: "Record both", not "Submit".
- Never report success before the change is saved.
- No exclamation marks, and no talk about the AI itself.

## Examples and images

Use invented homes, people and belongings. Never a real address, serial number, receipt or photo.
