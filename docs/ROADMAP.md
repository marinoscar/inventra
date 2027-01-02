# Roadmap

The MVP is about things and where they are: add a thing from a photo or an invoice, find it again by describing it or showing a picture, and tell the app what changed. Issues hold the detail and the acceptance criteria; this page holds the order.

## MVP (phases 0 and 1)

In build order. Each issue has approved pictures, the files to write, the tests and what "done" means; the shared recipe is [BUILDING.md](BUILDING.md).

| Step | Epic | Outcome | Needs |
|---|---|---|---|
| 1. Foundation | [E00 First deployment](https://github.com/marinoscar/inventra/issues/1) | On your server, signed in, able to update itself |  |
| | [E09 Storage, AI, backup and phone](https://github.com/marinoscar/inventra/issues/53) | The services later epics use, and a proven restore | E00 |
| | [E01 Household, properties and places](https://github.com/marinoscar/inventra/issues/2) | Everything has somewhere to be | E00 merged |
| | [E02 Products, assets and stock lots](https://github.com/marinoscar/inventra/issues/3) | What you have and how many, by hand too | E01 |
| | [E03 Counts, moves and history](https://github.com/marinoscar/inventra/issues/4) | Move, use, count and undo; the history writes itself | E02 |
| 2. Snap to add | [E04 Evidence](https://github.com/marinoscar/inventra/issues/5) | Many photos and documents per item, one of them its main picture, all shown well | E02, E09 |
| | [E05 Capture](https://github.com/marinoscar/inventra/issues/6) | Photos, up to 40 at once, become items or a place, filled in for you to approve | E03, E04 |
| 3. Find it | [E06 Search](https://github.com/marinoscar/inventra/issues/7) | Find by words, by meaning or by picture | E05 |
| 4. Where it came from | [E10 Purchases and complete details](https://github.com/marinoscar/inventra/issues/58) | Receipts and invoices, web details, putting things away, and filling in what was missing | E05 |
| 5. Just say it | [E07 Ask](https://github.com/marinoscar/inventra/issues/8) | One agent that does all of it, in the app and through MCP | E06, E10 |
| 6. Proof | [E08 MVP proof and release](https://github.com/marinoscar/inventra/issues/9) | The whole path, used for real | E07 |

E01 to E03 use no AI: they give capture and the agent correct rules to call, and a useful app if AI is off. E09 can run beside them, but backups must work before the server holds anything you cannot lose.

**Moved out of the MVP** (place QR labels, [#19](https://github.com/marinoscar/inventra/issues/19), were built with E01 after all): expiry and low-stock alerts ([#27](https://github.com/marinoscar/inventra/issues/27)), barcode scan ([#36](https://github.com/marinoscar/inventra/issues/36)), and food as a category.

**Web search** uses the AI provider's own. The platform offers it with OpenAI models today; other providers need a change in EnterpriseAppBase first ([#61](https://github.com/marinoscar/inventra/issues/61)).

## Where it stands

- **Built:** E00 to E03, E04, and the main parts of E05 to E07; CLI commands, first-run setup and the [capability registry](CAPABILITIES.md) from E08.
- **Not built:** purchases, receipts and invoices ([#60](https://github.com/marinoscar/inventra/issues/60)), web lookup ([#61](https://github.com/marinoscar/inventra/issues/61)) and the rest of E10; the proof of backup and restore ([#54](https://github.com/marinoscar/inventra/issues/54)); the end-to-end test ([#47](https://github.com/marinoscar/inventra/issues/47)); barcode scan ([#36](https://github.com/marinoscar/inventra/issues/36)).
- **Not done:** the owner's trial and release 0.2 ([#51](https://github.com/marinoscar/inventra/issues/51), [draft notes](releases/0.2.md)). Phase 2 is not confirmed until its numbers are in.

## Later phases

Not filed as issues until the MVP trial confirms them. Scope is in [VISION.md §11](../VISION.md).

| Phase | Adds | Screens in the mock |
|---|---|---|
| 2 | Maintenance, incidents, work orders, projects | Care, Projects, Documents |
| 3 | Obligations, expenses, payment matching (single invoices are in the MVP) | Money |
| 4 | Calling other MCP servers, Hexactra, runs and schedules (the MCP server is in the MVP) | Inbox, Connections |
| 5 | Compatibility graph, lifecycle analytics, exports | |
