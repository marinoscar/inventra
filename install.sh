#!/usr/bin/env bash
# Install this app's CLI from source:
#
#   curl -fsSL https://raw.githubusercontent.com/marinoscar/inventra/main/install.sh | bash
#
# Fetched and run BEFORE the repository exists on disk, so it cannot read
# packages/shared/identity.json: the CLI name and the repository below are
# literal targets of scripts/rename.mjs. Re-run it to update.
#
# Environment (set it on `bash`, not on `curl`):
#   INSTALL_REF        branch or tag (default main; with INSTALL_SRC, the clone's current branch)
#   INSTALL_SRC        install from a local clone instead of GitHub (a path)
#   INSTALL_REPO       git URL to clone (default below)
#   INSTALL_BIN_DIR    where the command goes (default ~/.local/bin)
#   INSTALL_UNINSTALL  1 removes the CLI (your login is kept)
set -euo pipefail

CLI_NAME="inventra"
REPO="${INSTALL_REPO:-https://github.com/marinoscar/inventra.git}"
HOME_DIR="$HOME/.$CLI_NAME"
APP_DIR="$HOME_DIR/app"
BIN_DIR="${INSTALL_BIN_DIR:-$HOME/.local/bin}"
SHIM="$BIN_DIR/$CLI_NAME"

say() { printf '%s\n' "$*"; }
die() { printf 'install: %s\n' "$*" >&2; exit 1; }

if [[ "${INSTALL_UNINSTALL:-}" == "1" ]]; then
  rm -rf "$APP_DIR" "$SHIM"
  say "Removed $CLI_NAME ($APP_DIR, $SHIM). Your settings in $HOME_DIR are kept."
  exit 0
fi

command -v git >/dev/null || die "git is required"

if [[ -n "${INSTALL_SRC:-}" ]]; then
  git -C "$INSTALL_SRC" rev-parse --git-dir >/dev/null 2>&1 || die "INSTALL_SRC=$INSTALL_SRC is not a git clone"
  REPO="file://$(cd "$INSTALL_SRC" && pwd)"
  REF="${INSTALL_REF:-$(git -C "$INSTALL_SRC" rev-parse --abbrev-ref HEAD)}"
else
  REF="${INSTALL_REF:-main}"
fi

command -v npm >/dev/null || die "npm is required (it comes with Node.js)"
command -v node >/dev/null || die "Node.js 24 or later is required"
major="$(node -p 'process.versions.node.split(".")[0]')"
(( major >= 24 )) || die "Node.js 24 or later is required (found $(node -v))"

commit_of() { git -C "$APP_DIR" rev-parse --short HEAD 2>/dev/null || true; }
previous=""
if [[ -x "$SHIM" ]]; then
  previous="$("$SHIM" --version 2>/dev/null | awk '{print $1}' || true)"
  previous="${previous:+$previous ($(commit_of))}"
fi

mkdir -p "$HOME_DIR" "$BIN_DIR"
if [[ -d "$APP_DIR/.git" ]]; then
  say "Updating $APP_DIR ($REF)"
  git -C "$APP_DIR" remote set-url origin "$REPO"
  git -C "$APP_DIR" fetch --depth 1 origin "$REF"
  git -C "$APP_DIR" reset -q --hard FETCH_HEAD
else
  say "Cloning $REPO ($REF)"
  git clone --depth 1 --branch "$REF" "$REPO" "$APP_DIR"
fi

# On a branch of that name, never a detached HEAD: the terminal UI's install
# wizard reads the repository and the branch to deploy from this checkout.
git -C "$APP_DIR" checkout -q -B "$REF"

incoming="$(node -p 'require(process.argv[1]).version' "$APP_DIR/apps/cli/package.json") ($(commit_of))"
say ""
if [[ -n "$previous" ]]; then
  say "  current version: $CLI_NAME $previous"
  say "  new version:     $CLI_NAME $incoming"
else
  say "  installing:      $CLI_NAME $incoming"
fi
say ""

say "Building the CLI (about a minute)"
(cd "$APP_DIR" && npm ci --workspace=cli --include-workspace-root --no-audit --no-fund && npm run build --workspace=cli)

cat > "$SHIM" <<SHIM
#!/usr/bin/env bash
exec node "$APP_DIR/apps/cli/dist/cli.js" "\$@"
SHIM
chmod +x "$SHIM"

say ""
"$SHIM" --version >/dev/null || die "the build finished but $SHIM does not run"
if [[ -n "$previous" && "$previous" != "$incoming" ]]; then
  say "Updated $CLI_NAME $previous -> $incoming"
else
  say "Installed $CLI_NAME $incoming"
fi
say "  app:     $APP_DIR"
say "  command: $SHIM"
say ""
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *)
    say "$BIN_DIR is not on your PATH. Add it, then open a new shell:"
    say "  echo 'export PATH=\"$BIN_DIR:\$PATH\"' >> ~/.bashrc"
    say ""
    ;;
esac
say "Next, to put the app on this server: $CLI_NAME deploy doctor"
say "Or open the terminal UI:             $CLI_NAME"
