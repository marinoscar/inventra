# 0006. An MCP server for other assistants

- Status: Proposed
- Issue: #64

## Context

Claude, ChatGPT and other assistants speak the Model Context Protocol (MCP). The platform has an OAuth 2.1 server with scopes and protected resources, but no MCP server.

## Versions, checked 2027-01-02

- MCP specification **2026-07-28**, the current stateless revision. Clients of **2025-11-25** and earlier are served too, without sessions.
- Official TypeScript SDK **2.6.0**: `@modelcontextprotocol/server` (and `@modelcontextprotocol/client` in tests).
- Read from the published packages (`npm view`, the SDK's protocol constants). The specification site was not reachable from the build environment: check it again when upgrading.

## Decision

- One endpoint, `/api/mcp`, in `apps/api/src/domain/ask/mcp/`: Streamable HTTP, POST only, no sessions and no server stream. One server per request.
- The tools are `AskToolsService.available(principal)`, the agent's own. None is left out (`MCP_LEFT_OUT`). `read_files` also takes `files` (base64, up to 8 MB each), because an MCP call has no message attachments. Bigger files are uploaded at `/capture`. No tool fetches an address.
- Access is the platform's: OAuth tokens bound to `<APP_URL>/api/mcp` (or a personal access token or session), scopes `inventory:read` and `inventory:write` (scope ids cannot hold a dot), narrowed to the person's permissions and one household. Disconnecting revokes the grant, checked on every request.
- Proposals are kept as proposed changes with `via = mcp` and no conversation, and answered with `<APP_URL>/ask/proposals/:id`. No tool confirms, and an MCP token is refused by the confirm route.
- A browser `Origin` other than the app's is refused. Each person has 60 requests a minute, counted per API process. Each tool call is an audit event with client, tool, outcome and duration, never arguments or results.

## The move rule relies on the assistant

The rule is the app's own (`move-policy.ts`), but the server never sees the person's message. `move_item` takes an extra input, `said`: the person's request as the assistant relays it. With it, and one item and one place fitting, the thing moves at once; without it the answer is a proposal. The server cannot verify `said`, so it trusts the assistant the person chose and gave `inventory:write`. A misled assistant can move a thing, which can be undone; it cannot add, edit or remove one. The owner can tighten this by ignoring `said`.

## Consequences

- The server works with AI off.
- The sample notes scopes (`oauth-example.ts`) are gone.
- The server is general apart from its tools; it could be offered to EnterpriseAppBase.
