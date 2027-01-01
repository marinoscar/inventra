# 0001 Start from the EAB starter

**Status:** Accepted, January 1, 2027. Set by [VISION.md §6](../../VISION.md).

## Decision

Inventra is an app on the published `@marinoscar/platform-*` packages, created with `new-project.mjs create` at version `0.1.0-next.47`. It is not a fork of the platform. All twelve optional slices stay enabled.

## Consequences

- Platform fixes arrive as a version change, opened by Renovate.
- Platform code cannot be changed here. A missing extension point becomes a seam request, with a workaround in this repository until it ships.
- The packages are pre-releases, so an upgrade can break things. `npm run platform:check` and the full test suite gate each one.
