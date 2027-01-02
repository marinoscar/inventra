# Inventra CLI

Install Inventra on a server, update it and check it, from a terminal. Everything works two ways: a full-screen terminal UI for people, and commands with `--json` for scripts. It also [finds and records your things](#your-inventory).

<p align="center">
  <img src="docs/images/menu.png" alt="The Inventra terminal UI: the shelf mark above a menu with Server, Worker and Log in" width="720">
</p>

**In a hurry?** [Put Inventra on a server](../../docs/runbooks/deploy.md) is the first deployment, step by step.

## Install the CLI

**You need:** Linux, macOS or Windows through WSL, with git and Node.js 24 or later (npm included).

```bash
curl -fsSL https://raw.githubusercontent.com/marinoscar/inventra/main/install.sh | bash
```

It clones the repository into `~/.inventra/app`, builds the CLI and puts `inventra` in `~/.local/bin`. If that folder is not on your `PATH`, it prints the line to add. Run it as your ordinary account, never with `sudo`.

```bash
inventra --version
inventra --help
```

<p align="center">
  <img src="docs/images/help.png" alt="inventra --help: the brand banner above the options and the command list" width="720">
</p>

**Update the CLI:** run the install command again. It prints the version you have and the one it installs, each with its commit. The menu tells you when a newer version is out.

**Remove the CLI:** the same command with `INSTALL_UNINSTALL=1 bash` at the end. Your login in `~/.inventra/config.json` stays. This does not touch a deployed server.

| Installer variable | Default | What it does |
|---|---|---|
| `INSTALL_REF` | `main` | Branch or tag to install |
| `INSTALL_SRC` | none | Install from a local clone instead of GitHub |
| `INSTALL_REPO` | this repository | Git URL to clone, such as a fork |
| `INSTALL_BIN_DIR` | `~/.local/bin` | Where `inventra` goes |
| `INSTALL_UNINSTALL` | none | `1` removes the CLI |

Put a variable before `bash`, not before `curl`:

```bash
curl -fsSL https://raw.githubusercontent.com/marinoscar/inventra/main/install.sh | INSTALL_REF=v1.2.3 bash
```

## The terminal UI

Run `inventra` with no arguments. Use ↑ ↓ and Enter, a number to jump, Esc to go back and `q` to quit.

| Group | What is in it | Needs a login |
|---|---|---|
| **Server** | Deploy (check, install, update, status) and the connection to your server | No |
| **Worker** | This machine as a worker node, and the server's job queue | Only the job queue |
| **Inventory** | Find things and see your places | Yes |
| **Developer** | Call any API endpoint | Yes |
| **Account** | Switch account or server, log out | Yes |

After you log in, the menu shows your server and the extra groups:

<p align="center">
  <img src="docs/images/menu-logged-in.png" alt="The menu when logged in: Server, Worker, Inventory, Developer and Account, with the server address above" width="720">
</p>

On a narrow terminal, such as a phone over SSH, the border goes and the mark shrinks:

<p align="center">
  <img src="docs/images/narrow.png" alt="The same menu in a terminal 44 columns wide" width="400">
</p>

`NO_COLOR=1` or `--no-color` gives plain text.

## Your inventory

Find and record things from a terminal or a script. Log in first (`inventra login --server <url>`); each command calls the server's public API as you.

| Command | Example |
|---|---|
| Find things | `inventra find "e26 bulb" --property cabin` |
| Record new stock | `inventra add "AA batteries" --quantity 8 --place "Utility room/Drawer 2"` |
| Record use | `inventra use "AA batteries" --quantity 2` |
| Move | `inventra move "AA batteries" --to "Hall closet"` (`--from`, `--quantity`) |
| Correct a count | `inventra count "AA batteries" 6` |
| See the places | `inventra places --property cabin` |
| Take a change back | `inventra undo <movement-id>` |

<p align="center">
  <img src="docs/images/find.png" alt="inventra find lists an item, its amount, its id and where it is" width="720"><br>
  <img src="docs/images/use.png" alt="inventra use says the new balance and the command that undoes it" width="720"><br>
  <img src="docs/images/places.png" alt="inventra places prints the property as a tree of places" width="360">
</p>

**Naming things.** An item is a name, a path (`Drawer 2/AA batteries`) or an id (of an item, a tracked thing or a lot). A place is a name, the end of its path (`Utility room/Drawer 2`) or an id. Names ignore case. **When two fit, nothing changes:** in a terminal you choose; otherwise the command lists the ids and exits with 2. Stock of one item kept in several places needs `--place` (`use`, `count`) or `--from` (`move`), or the lot's id.

`use`, `move` and `count` need the whole name: part of one ("oil" in "Aluminium foil") changes nothing and lists the close items with their ids (a terminal offers them).

`add` adds to the item of exactly that name, or makes a new item. It refuses when that name is an archived item, or one whose tracked things have other names (a terminal asks).

**Scripts.** `--key <key>` is the idempotency key of `add`, `use`, `move`, `count` and `undo`: run the same command with the same key and it happens once. Without it, each run is a new change. The command reads the stock again on a retry, so a name can then fit other lots than the first time. A script that retries `use`, `move` or `count` should name the lot (`lot.id` in `--json`, or the candidates of an ambiguous answer) or the tracked thing by id. With a name, give `--from` or `--place`; that is not enough after a whole lot was moved away, so retry a move by id and without `--from`.

### `--json`

One object on stdout and nothing else there. The message of a failure also goes to stderr.

| Command | Fields besides `ok` and `command` |
|---|---|
| `find` | `total`, `items[]` of `id`, `productId`, `assetId`, `name`, `quantity`, `unit`, `places[]` (`id`, `path`, `quantity`), `unplacedQuantity` (at most 20 items) |
| `add`, `use`, `count` | `item`, `added` / `used` / `counted`, `total`, `lot` (`id`, `quantity`, `placeId`, `place`), `movementId`, `undo` |
| `move` | `item`, `moved`, `to` (`id`, `place`), `total`, `movementId`, `undo` |
| `places` | `properties[]` of `id`, `name`, `kind`, `places[]` (`id`, `name`, `kind`, `depth`, `path`, `lots`, `assets`) |
| `undo` | `undid`, `movementId`, `total` |

A failure is `{"ok": false, "command": "use", "error": {"code", "message", "exitCode", "candidates"?}}`; `candidates` are `{id, label}`.

### Exit codes

These are for the commands above; `api`, `deploy` and the other platform commands keep their own.

| Code | Meaning | Examples of `error.code` |
|---|---|---|
| 0 | Done | |
| 1 | Error: server unreachable, bad number, server fault | `ERROR`, `BAD_QUANTITY` |
| 2 | Unclear or not found, or a mistyped line | `AMBIGUOUS`, `NOT_FOUND`, `USAGE` |
| 3 | Not signed in, or the token was refused | `NOT_SIGNED_IN` |
| 4 | Refused by a rule or a missing permission | `NOT_ENOUGH_STOCK`, `ONE_THING` |

## Deploy a server

Run these **on the server**. The [deploy runbook](../../docs/runbooks/deploy.md) covers what to prepare first.

### 1. Check

```bash
inventra deploy doctor --domain inventra.example.com
```

It only reads. Every problem comes with its fix:

<p align="center">
  <img src="docs/images/doctor.png" alt="inventra deploy doctor on a new server: passed checks in green, failed ones in red, each with how to fix it" width="720">
</p>

### 2. Install

```bash
inventra deploy install --domain inventra.example.com
```

Or in the terminal UI: **Server**, **Deploy**, **Install**. Type `inventra` when it asks which deployment.

It asks only what it needs, one question at a time. Secrets are generated for you: press Enter to keep them.

<p align="center">
  <img src="docs/images/install-question.png" alt="One install question: the Google client ID, with where to get it" width="720">
</p>

Options are optional. On a new server, tick the two shown here:

<p align="center">
  <img src="docs/images/install-options.png" alt="The install options, with Create the database and Create the shared proxy ticked" width="720">
</p>

Nothing changes until you confirm. Then each step reports as it finishes, above the live log:

<p align="center">
  <img src="docs/images/installing.png" alt="An install running: finished steps marked OK above the live log" width="720">
</p>

<p align="center">
  <img src="docs/images/installed.png" alt="Install done, with the address to log in at and the account that becomes administrator" width="720">
</p>

If a step fails, it says which one and prints the command that continues from there (`--resume`).

### 3. Update

```bash
inventra deploy update
```

It does nothing when there is no new code. You can also update from the web app, with live progress: [Update Inventra](../../docs/runbooks/software-update.md).

<p align="center">
  <img src="docs/images/updated.png" alt="Update done, with the new commit and the log file" width="720">
</p>

## Commands

Every command has `--help` with its options and examples.

| Command | What it does |
|---|---|
| `inventra deploy doctor` | Check the server; changes nothing |
| `inventra deploy install` | First installation |
| `inventra deploy update` | Move to a newer version |
| `inventra deploy status` | Containers, health checks and sign-in |
| `inventra deploy about` | Version, commit and when it was deployed |
| `inventra deploy list` | Every app deployed on this server |
| `inventra deploy certs` | The TLS certificate and its renewal |
| `inventra deploy runner status` | The service behind updates from the web app (`install`, `uninstall`) |
| `inventra deploy uninstall` | Remove Inventra; `--dry-run` shows what would go |
| `inventra login --server <url>` | Connect this machine to your server |
| `inventra config` | The server and a masked token |
| `inventra api <method> <path>` | Call any API endpoint |
| `inventra node` | Run this machine as a worker node |
| `inventra init` | Create the environment file for local development |

`inventra deploy` always acts on Inventra, even when the server also hosts other apps. `--name` or `--root` picks another deployment; `--repo` and `--ref` install from a fork or another branch.

## Environment variables

| Variable | What it does |
|---|---|
| `INVENTRA_SERVER_URL`, `INVENTRA_TOKEN` | Server and access token, for CI instead of `inventra login` |
| `INVENTRA_NO_TUI=1` | A bare `inventra` prints help instead of opening the UI |
| `INVENTRA_NO_UPDATE_CHECK=1` | Do not look for a newer CLI |

Do not `export` any `POSTGRES_*` variable in the shell you deploy from: it overrides the deployment's own settings.

## Work on the CLI

It is a composition over [`@marinoscar/platform-cli`](https://github.com/marinoscar/EnterpriseAppBase/blob/main/packages/platform-cli/README.md). Commands and screens come from the package; what is Inventra's own is here:

| File | What it holds |
|---|---|
| `src/app.ts` | The composition: theme, menu, update notice |
| `src/menu.ts` | The menu tree |
| `src/brand.ts` | Colours, the shelf mark, the help banner |
| `src/commands/`, `src/inventory/` | The inventory commands, and how names become ids |
| `src/tui/` | The Find and Places screens |
| `src/deploy-target.ts` | Which deployment and which source `inventra deploy` uses |

```bash
npm run build --workspace=cli
npm run test:run --workspace=cli
node scripts/cli-screens.mjs       # redraw the images on this page (needs tmux and Playwright)
```

The install and update images are captures of a real run on a test server, drawn with `node scripts/cli-screens.mjs --from <capture>`.
