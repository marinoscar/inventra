# Connected assistants (MCP)

## Turn it on

1. `APP_URL` must be the public HTTPS address people open. Hosted assistants cannot reach `localhost` or a private network.
2. As an administrator, open **Administration, OAuth clients** (`/admin/settings/oauth-clients`) and switch the OAuth server on.
3. Check **Administration, Doctor**: the OAuth checks must pass.
4. Each person finds the address in **Settings, Connected assistants**: `<APP_URL>/api/mcp`.

## Connect Claude

1. In Claude, open Settings, Connectors, Add custom connector.
2. Paste the address and add it, then choose Connect.
3. Sign in to Inventra, check the household, choose what it may do, and allow.
4. Ask "Where is my drill?".

## Connect ChatGPT

1. In ChatGPT, open Settings, Apps and connectors, turn on developer mode, and create a connector.
2. Paste the address, choose OAuth, and create it.
3. Sign in and allow, as above.
4. Start a chat with the connector selected and ask "Where is my drill?".

Menu names are the assistants' own and change. An assistant from a host the administrator's client policy does not allow is refused: add its host on the OAuth clients page.

## A command-line assistant

A personal access token (Settings, Access Tokens) works as a Bearer header on the same address. It carries all of the person's permissions, so prefer OAuth.

## What it may do

Find things; move a thing at once when only one item and one place fit; suggest everything else, confirmed at the link it answers with. A read-only connection sees no tool that changes anything.

## Disconnect

**Settings, Connected assistants, Disconnect**. Access stops with the next request. An administrator can also disable a client for everyone.

## When it fails

| Answer | Meaning |
|---|---|
| 401 | Not signed in, disconnected, expired, or the OAuth server is off |
| 403 | A token for something else, or a browser page of another site |
| 413 | The file is too big: upload it at `/capture` |
| 429 | More than 60 requests in a minute; wait for `Retry-After` |

Tool calls are in the audit log as `mcp.tool_call`: who, client, tool, outcome and duration.
