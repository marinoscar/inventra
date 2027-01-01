# Put Inventra on a server

The first deployment, from an empty server to signing in. Plan about an hour, most of it waiting for DNS and Google.

All commands run **on the server**, as your ordinary account. Never put `sudo` in front of `inventra`: it loses your PATH and leaves files you cannot update later.

## 1. Prepare

| You need | Notes |
|---|---|
| An Ubuntu server with Docker (Compose 2.24 or later), git and Node.js 24 | Your account is in the `docker` group. 4 GB of memory and 20 GB of free disk is a comfortable start |
| A domain name, such as `inventra.example.com` | Its DNS **A record** already points at the server. Ports 80 and 443 are open |
| A PostgreSQL 16 server the machine can reach | Inventra does not bring its own. Have its administrator login at hand: it is used once, to create Inventra's own database and ordinary user, and is not kept |
| A Google OAuth client (type "Web application") | From [Google Cloud credentials](https://console.cloud.google.com/apis/credentials). Its redirect URI is exactly `https://<your domain>/api/auth/google/callback` |
| Your Google email address | The first person to sign in with it becomes the administrator |

Let your account own the folder deployments live in:

```bash
sudo mkdir -p /opt/infra && sudo chown "$USER" /opt/infra
```

**PostgreSQL on the same server?** Inventra runs in containers, so `localhost` means the container. Use the address of Docker's network, usually `172.17.0.1`, and let PostgreSQL listen on it.

## 2. Install the CLI

```bash
curl -fsSL https://raw.githubusercontent.com/marinoscar/inventra/main/install.sh | bash
```

## 3. Check the server

```bash
inventra deploy doctor --domain inventra.example.com
```

Fix what it marks `XX`. On a new server the proxy checks fail; that is expected, because the install creates the proxy.

## 4. Install

```bash
inventra deploy install --domain inventra.example.com --bootstrap-proxy --create-database --provision-app-role
```

- Drop `--bootstrap-proxy` if the server already runs the shared proxy for another app. An existing proxy is never replaced.
- Answer the questions. Press Enter to keep a generated secret.
- **Nervous about certificates?** Add `--staging` for a practice run: browsers will warn about it, but failed attempts do not count against Let's Encrypt's limits. Afterwards run it again with `--reinstall` and without `--staging`.

Prefer screens? Run `inventra`, then **Server**, **Deploy**, **Install**. Type `inventra` as the deployment name, whatever it suggests, and tick "Create the database" and "Create the shared proxy".

![The install running](../../apps/cli/docs/images/installing.png)

**What it does, in order:** checks the server, fetches the code, writes the settings, creates the database, builds, migrates, starts, gets the certificate, schedules its renewal, installs the update runner, then opens the site from outside to prove it works.

**If it stops:** it names the step and the reason. Fix it, then run the command it prints, which continues from that step (`--resume`).

## 5. Sign in first

Open `https://inventra.example.com` and sign in with the email address you gave. **Do this at once:** nobody is administrator until you do.

Then check:

```bash
inventra deploy status           # ends with "healthy"
inventra deploy runner status    # says "active"
```

If the runner is not installed, `status` prints the one command that needs `sudo`. Without it you can still update from the terminal, but not from the web app.

**Done when:** you are signed in as administrator, `status` says healthy, and **Administration, Software update** shows "Runner installed".

## Good to know

- **The version number.** Each install and update raises the version and commits it to the repository. If the server has no permission to push, it only warns and the deployment is fine. `--no-version-bump` skips it.
- **Unattended installs.** `--non-interactive` asks nothing and lists what is missing. Supply `JWT_SECRET`, `COOKIE_SECRET` and `SECRETS_ENCRYPTION_KEY` yourself: `openssl rand -base64 32`.
- **Keep `SECRETS_ENCRYPTION_KEY` safe.** It is in `/opt/infra/apps/inventra/repo/infra/compose/.env`. A database backup cannot be fully used without it.
- **File storage is off at first.** Uploads answer 503 until you set it up in Administration, Storage. That is a later step.

## Problems

| You see | Do this |
|---|---|
| "A deployment already exists" after a failed attempt | Run the same command with `--resume` |
| The domain does not resolve, or points elsewhere | Fix the A record and wait; `inventra deploy doctor --domain ...` tells you when it is right |
| The database refuses the login although it is correct | Run `unset $(compgen -v POSTGRES_)`, then again: a variable in your shell overrides the settings |
| Google says `redirect_uri_mismatch` | The redirect URI in Google must match the one in step 1 exactly |
| "Migrations could not be determined" in `status` | Known and harmless: the check cannot run in this version. The install's own "Apply migrations" line is the truth |
| `git push` failed, as a warning | The server cannot push the version number. Ignore it, or use `--no-version-bump` |

Logs of every run are in `/opt/infra/apps/inventra/logs/`.

## Remove it

```bash
inventra deploy uninstall --dry-run
inventra deploy uninstall
```

It keeps the database, stored files, the certificate and the shared proxy unless you ask otherwise.

More detail, such as several apps on one server: the platform's [VPS runbook](https://github.com/marinoscar/EnterpriseAppBase/blob/main/docs/runbooks/deploy-to-vps.md), where the CLI is called `appctl`.
