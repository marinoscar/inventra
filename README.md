# Inventra

![Inventra: a shelf of household things with one lit up](docs/branding/banner.svg)

Know what you own. Know what happened. Know what needs attention.

[![CI](https://github.com/marinoscar/inventra/actions/workflows/ci.yml/badge.svg)](https://github.com/marinoscar/inventra/actions/workflows/ci.yml)

Inventra is a second memory for the things a household owns: what you have, how many, where it is and where it came from.

- **Snap to add.** Photograph a drill, and AI fills in what it is. Say "I'll keep it in the garage", approve, done. A photo of a room becomes a storage place the same way.
- **Find it by describing it, or by picture.** "The thing I use to hang pictures" finds the stud finder. So does a photo of one.
- **Know where it came from** (planned, [#60](https://github.com/marinoscar/inventra/issues/60)). Share an invoice as a PDF or screenshot to record the items, store, date, price, order number and return date.
- **Let it fill the gaps** (planned, [#61](https://github.com/marinoscar/inventra/issues/61)). Add another photo or document at any time, or let it look online. It proposes the missing details with their source.
- **Just say it.** "I moved the drill to the attic" gets done, with Undo. One agent does everything the screens do, in the app or from your own AI assistant through MCP.

It runs on your own server, and everyday lookups and edits work with AI switched off.

![Design mock of the agent: a conversation that moves a thing and reads a document](docs/images/mock/agent.png)

<p align="center">
<img src="docs/images/mock/phone-add-item.png" alt="Design mock: one photo of a thing, filled in and ready to save" width="270">
<img src="docs/images/mock/phone-find-photo.png" alt="Design mock: finding a thing by its picture" width="270">
<img src="docs/images/mock/phone-picture-main.png" alt="Design mock: choosing the main picture of a thing" width="270">
</p>

*These are approved design mocks, not screenshots; some of what they show is not built. [See them all](docs/images/mock/src/README.md).*

## Status

**The MVP is partly built and has not been through its trial.** Sign-in, settings, storage, AI configuration, backups and the admin console come from the platform. Inventra adds properties and places with labels, items and stock with history and undo, photos and documents, capture from photos, search, Ask (in the app and through MCP), inventory commands in the CLI and first-run setup. [What works where](docs/CAPABILITIES.md).

Not built: receipts and invoices ([#60](https://github.com/marinoscar/inventra/issues/60)), looking items up on the web ([#61](https://github.com/marinoscar/inventra/issues/61)) and a proven backup and restore ([#54](https://github.com/marinoscar/inventra/issues/54)). Food, expiry and low-stock alerts and barcodes come later. See the [draft release notes](docs/releases/0.2.md) and the [roadmap](docs/ROADMAP.md).

## What makes it different

- **A thing, a kind of thing and an amount are separate.** One drill is an asset, a bulb model is a product, and the four bulbs on shelf B are a stock lot.
- **Nothing is overwritten.** Every use, move and correction is a recorded movement, so any count can be explained and undone.
- **AI proposes, you confirm.** A guess from a photo stays a proposal until a person accepts it. Only a clear move you ask for, such as "the drill is in the attic now", happens at once, and you can undo it.
- **Search is built in from the start.** Each thing is saved with what it looks like, what it is for and what else people call it, and every result says why it matched.
- **Every fact has a source.** You can see whether it was seen, stated, read from a document or inferred.

## Put it on a server

```bash
curl -fsSL https://raw.githubusercontent.com/marinoscar/inventra/main/install.sh | bash
inventra
```

<p align="center"><img src="apps/cli/docs/images/menu.png" alt="The Inventra terminal UI" width="640"></p>

The `inventra` command checks the server, installs the app, and updates it later. Start with the [first deployment guide](docs/runbooks/deploy.md). Updates also run from [the web app](docs/runbooks/software-update.md).

## Run it on your machine

You need Node 24, Docker and a Google OAuth client.

```bash
git clone https://github.com/marinoscar/inventra.git
cd inventra
npm install
npm run setup                    # builds the CLI and writes infra/compose/.env
docker network create devnet     # once per machine
```

In `infra/compose/.env`, set `INITIAL_ADMIN_EMAIL` (your Google account, which becomes the administrator), `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set `POSTGRES_HOST=db` to use the bundled database. In Google Cloud, allow the redirect URI `http://localhost:3535/api/auth/google/callback`.

```bash
cd infra/compose
docker compose -f base.compose.yml -f dev.compose.yml -f devdb.compose.yml up -d
docker compose -f base.compose.yml -f dev.compose.yml -f devdb.compose.yml exec api npm run prisma:migrate
docker compose -f base.compose.yml -f dev.compose.yml -f devdb.compose.yml exec api npm run prisma:seed
```

Open http://localhost:3535. Storage, AI, email and push are set up in Administration, never in `.env`.

## Check your changes

```bash
npm run platform:check            # generated files still equal the platform's
npm run typecheck
npm test                          # API, web and CLI
npm run build
npm run test:db --workspace=api   # against a migrated, seeded PostgreSQL
```

## Where things are

| Path | What |
|---|---|
| `apps/api/src/domain/` | Inventra's own domain, one folder per context |
| `apps/api/src/platform/` | How the platform packages are configured |
| `apps/web/src/` | The web app: routes, navigation, theme, brand |
| `apps/cli/` | The `inventra` command ([README](apps/cli/README.md)) |
| `packages/shared/` | The product's identity and the list of enabled platform slices |
| `infra/` | Compose and nginx. Platform files here are generated |

| Read | For |
|---|---|
| [VISION.md](VISION.md) | Where the product is going |
| [docs/CAPABILITIES.md](docs/CAPABILITIES.md) | What works in the web app, CLI, Ask and MCP |
| [docs/ROADMAP.md](docs/ROADMAP.md) | MVP epics, their order and what comes later |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Contexts, the rules between them and how a change is written |
| [docs/DOMAIN-MODEL.md](docs/DOMAIN-MODEL.md) | The vocabulary: what each word means here |
| [Mocks](docs/images/mock/src/README.md) | The approved screens, and how to draw a new one |
| [docs/branding/](docs/branding/README.md) | Logo files, colours, type and voice |
| [docs/runbooks/deploy.md](docs/runbooks/deploy.md) | The first deployment, step by step |
| [docs/runbooks/software-update.md](docs/runbooks/software-update.md) | Updating from the web app, terminal or API |
| [docs/runbooks/search.md](docs/runbooks/search.md) | Search: the pg_trgm extension and rebuilding the index |
| [docs/PLATFORM.md](docs/PLATFORM.md) | Adding a feature, platform slices and upgrades |
| [docs/adr/](docs/adr/README.md) | Decisions and their reasons |
| [AGENTS.md](AGENTS.md) | Rules for coding agents |

Inventra is built on [EnterpriseAppBase](https://github.com/marinoscar/EnterpriseAppBase) packages. Platform code is never edited here; a missing extension point is requested there.

## License

No license has been chosen yet, so all rights are reserved.

Third-party note: the API decodes HEIC photos with [`libheif-js`](https://github.com/catdad-experiments/libheif-js) (libheif and libde265 compiled to WebAssembly), licensed LGPL-3.0 and used unmodified as a dependency.
