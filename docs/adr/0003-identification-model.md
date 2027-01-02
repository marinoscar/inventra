# 0003: The model that identifies photos

Status: Proposed (2027-01-02)

## Context

Capture asks an AI model what is in a photo ([ARCHITECTURE.md](../ARCHITECTURE.md), "From a photo to an item"). The model is not fixed in code: an administrator chooses a provider and a model in the AI settings. We need to know how good a choice is before trusting it, and to notice when a model or prompt change makes it worse.

## Decision

- A model is judged with the evaluation set in [`evals/capture/`](../../evals/capture/README.md), run by hand with `scripts/eval-capture.mjs`: the job's prompt, schema, mapping and matcher over drawn pictures with known contents.
- Reports are kept in `evals/capture/results/` and compared with the last one of the same model. A measure more than 5 points worse is looked at before the change is merged.
- No model is recommended yet.

## Results

**There is no real-model result.** Only the fake provider has been run, which answers from the cases themselves and measures nothing. The first real run needs an owner's key and spends money; record its date, model, measures and cost a photo here.

| Date | Model | Found | Wrong extras | Category | Count exact | Asked when it should | Cost a photo |
|---|---|---|---|---|---|---|---|
| none yet | | | | | | | |

## Consequences

- The pictures are illustrations. A good score catches regressions; it does not show how well identification works on a household's photos.
- A schema keyword that one provider refuses (`maxItems`, `minimum`, `maximum`) makes every identification fail with it, so the answer schema has none and a test checks that.
