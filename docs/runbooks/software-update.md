# Update Inventra

Update a running server from the web app, the terminal or the API. All three do the same thing.

## From the web app

**Administration, Software update** (administrators only).

![The Software update page](../images/software-update.png)

1. **Check for updates** shows how many commits the server is behind.
2. **Update…** asks for the version and options, then for the word `UPDATE`.
3. The page follows every step. Around the restart it reconnects by itself.

**The version number.** Leave it empty and Inventra picks the next one: the middle number goes up when the update brings a new feature, otherwise the last one. The first number changes only when you type it. A number you type must be above both the published version and the one the server runs. It is checked as soon as you enter it, here and in the terminal screens, and a wrong one shows the number to use.

**Back up the database first** is on by default and needs file storage to be set up. Until it is, turn it off and make your own copy if there is data you care about.

If an update fails, **Roll back** starts a new update to the previous commit. It brings back the code, not the database: migrations are not undone.

## From the terminal

On the server:

```bash
inventra deploy update
inventra deploy update --ref v1.2.0
```

It does nothing when there is no new code. In the terminal UI: **Server**, **Deploy**, **Update**.

![An update running in the terminal](../../apps/cli/docs/images/updating.png)

Changing database users or passwords is possible only here, never from the web app.

## From the API

With an administrator's access token, under `/api/admin/software-update`:

| Method and path | What it does |
|---|---|
| `GET /` | What is deployed, the runner, the last check |
| `POST /check` | Look for updates; read the answer from `GET /` |
| `POST /runs` | Start one: `{ "confirmation": "UPDATE" }`, optionally `ref`, `appVersion`, `backupFirst`, `options` |
| `GET /runs/{id}` | Status and steps |
| `GET /runs/{id}/events?after=<n>` | The log after event `n` |
| `POST /runs/{id}/cancel` | Cancel |

Poll every 5 seconds until the status is `succeeded`, `failed`, `cancelled` or `lost`. Keep trying through connection errors and 502 to 504 answers: the API restarts halfway.

## How it works

The API cannot replace itself while it runs. It writes a signed request into a folder on the server, and a small system service, the **update runner**, runs `inventra deploy update` for it.

The first install or update sets the runner up when your account can use `sudo` without a password. Otherwise run this once:

```bash
sudo env "PATH=$PATH" inventra deploy runner install --root /opt/infra/apps/inventra
inventra deploy runner status
```

## Problems

| You see | Do this |
|---|---|
| "Runner not installed" | Run the command above |
| The run says `lost` | `inventra deploy status`, then `inventra deploy update` on the server |
| The CLI on the server is older than the app | Run the [CLI install command](../../apps/cli/README.md#install-the-cli) again |

Design, security model and error codes: the platform's [software update spec](https://github.com/marinoscar/EnterpriseAppBase/blob/main/docs/specs/software-update.md).
