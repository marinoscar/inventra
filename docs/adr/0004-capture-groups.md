# 0004: Many photos are looked at in groups

Status: Proposed (2027-01-02)

## Context

A capture takes up to 40 photos (#120). One AI request with all of them is slow, shows no progress, loses everything when it fails and may answer with more than it can hold.

## Decision

- The photos of several things are looked at five at a time, in the order taken, one queue job per group. The photos of one thing are one group, of which ten are sent.
- A group is the unit of progress, failure, retry and idempotency. The capture's state is worked out from its groups and proposals.
- Each group numbers its proposals in its own band, so jobs never wait on one another for a number. Screens show the rank.
- The same thing in two groups is found afterwards, by the rules that match things to products (`matcher.ts`), under the capture's lock. It merges only where nothing a person decided or typed is lost, and asks when unsure.

## Consequences

- A thing photographed across a group boundary is seen twice, and is one again only when the matcher can tell; a similar name alone leaves both.
- A barcode or brand and model number read from two different things of the same kind makes them one proposal, whose photos a person can separate.
- Prices of AI models are code (`platform/ai/ai-pricing.ts`) and change with a release.
