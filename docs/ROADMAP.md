# Roadmap

The MVP proves one path: photograph something, confirm what it is, find it later and record what happened to it. Issues hold the detail and the acceptance criteria; this page holds the order.

## MVP (phases 0 and 1)

In build order. Each issue has pictures, the files to write, the tests and what "done" means; the shared recipe is [BUILDING.md](BUILDING.md).

| Epic | Outcome | Needs |
|---|---|---|
| [E00 First deployment](https://github.com/marinoscar/inventra/issues/1) | On your server, signed in, able to update itself |  |
| [E09 Storage, AI, backup and phone](https://github.com/marinoscar/inventra/issues/53) | The services later epics use, and a proven restore | E00 |
| [E01 Household, properties and places](https://github.com/marinoscar/inventra/issues/2) | Everything has somewhere to be | E00 merged |
| [E02 Products, assets and stock lots](https://github.com/marinoscar/inventra/issues/3) | What a thing is, apart from how much is held | E01 |
| [E03 Movement ledger](https://github.com/marinoscar/inventra/issues/4) | Every count can be explained | E02 |
| [E04 Evidence](https://github.com/marinoscar/inventra/issues/5) | Photos and documents linked to facts | E02, E09 |
| [E05 Capture and reviewable identification](https://github.com/marinoscar/inventra/issues/6) | A photo becomes proposals | E03, E04 |
| [E06 Search](https://github.com/marinoscar/inventra/issues/7) | Find by name, trait, meaning or photo | E03; photo search needs E05 |
| [E07 Ask](https://github.com/marinoscar/inventra/issues/8) | Answers from your records, changes to confirm | E03, E06 |
| [E08 MVP proof and release](https://github.com/marinoscar/inventra/issues/9) | The whole path, used for real | E05, E07 |

E00 is only what the first deployment needs. E01 to E03 use no AI: they give capture and Ask correct rules to call, and a useful app if AI is off. E09 can run beside them, but backups must work before the server holds anything you cannot lose.

## Later phases

Not filed as issues until the MVP trial confirms them. Scope is in [VISION.md §11](../VISION.md).

| Phase | Adds | Screens in the mock |
|---|---|---|
| 2 | Maintenance, incidents, work orders, projects | Care, Projects, Documents |
| 3 | Obligations, expenses, payment matching | Money |
| 4 | MCP in both directions, Hexactra, runs and schedules | Inbox, Connections |
| 5 | Compatibility graph, lifecycle analytics, exports | |
