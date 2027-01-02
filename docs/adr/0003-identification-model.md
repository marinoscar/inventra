# 0003: The model that identifies photos

Status: Proposed (2027-01-02)

## Context

Capture asks an AI model what is in a photo ([ARCHITECTURE.md](../ARCHITECTURE.md), "From a photo to an item"). The model is not fixed in code: an administrator chooses a provider and a model in the AI settings. We need to know how good a choice is before trusting it, and to notice when a model or prompt change makes it worse.

## Decision

- A model is judged with the evaluation set in [`evals/capture/`](../../evals/capture/README.md), run by hand with `scripts/eval-capture.mjs`: the job's prompt, schema, mapping and matcher over drawn pictures with known contents.
- Reports are kept in `evals/capture/results/` and compared with the last one of the same model. A measure more than 5 points worse is looked at before the change is merged.
- `gpt-6-luna` is good enough to start with at its price. Compare another model before relying on it for hidden or poorly lit things.

## Results

First run on 2027-01-02: OpenAI `gpt-6-luna`, all 99 pictures, none failed, $0.054 in total at $0.10 per million input tokens and $0.50 per million output tokens (prices from third-party listings, not checked against OpenAI's own page), 5.3 seconds a picture.

| Date | Model | Found | Wrong extras | Category | Count exact | Asked when it should | Cost a picture |
|---|---|---|---|---|---|---|---|
| 2027-01-02 | gpt-6-luna | 90.9% (140 of 154) | 7.3% | 98.6% | 99.3% | 71.4% | $0.0005 |

Also: attributes right 94.3%, asked without need 2.5%, photos with the right object 100%, empty pictures left empty 100%, known again by the matcher 97.9%.

Most misses are a drawing read as something close (paper towels as toilet rolls, a plant as a succulent, a dim hammer as a mallet). Half-hidden and dimly lit objects are the other group.

## Consequences

- The pictures are illustrations. A good score catches regressions; it does not show how well identification works on a household's photos.
- A schema keyword that one provider refuses (`maxItems`, `minimum`, `maximum`) makes every identification fail with it, so the answer schema has none and a test checks that.
