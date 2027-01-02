# Search evaluation set

Searches with known answers, to measure whether search finds things and to notice when a change makes it worse (issue #65).

## What is here

| File | What |
|---|---|
| `household.json` | 300 invented things, many alike. Written by `generate.mjs` from `things.mjs` |
| `queries.json` | 100 searches. `split`: `tune` (two thirds) or `held` (a third, run only to confirm a result) |
| `images/` | The 30 query pictures, drawn by `generate.mjs` |
| `score.mjs` | The rules, pure |
| `results/` | One report a run: model, date, time, cost, figures and each search |

## What limits it

- The pictures are **drawings**, as in [evals/capture](../capture/README.md): one clean object on a plain background. Picture scores say nothing about a household's own photos.
- The household and the searches were both written by the assistant that built the evaluation, not by a person who owns the things. They were committed before any tuning run, but the words of a search and of an item are likelier to agree than a real person's would. A person should review and add to `queries.json`.
- The trial of #51 has not happened: no real failed search has an invented twin yet. Add each as a thing and a search.

## Scoring

The right item **first**, in the **first three**, or **missing**. A thing not owned must not be a best match (text) or "Same one" (picture); listing it as related or similar is allowed. `words` is every text search, `pictures` every picture search. A neighbour household owns a telescope, which the asking household does not.

## Running it

The runner (`scripts/eval-search.mjs`) starts the API as built against the database in `POSTGRES_*`, records the household in two new households through the API, searches, and removes them. Build first; the database must be migrated and seeded.

```bash
npm run build --workspace=api
node scripts/eval-search.mjs --provider none --split tune --kinds name,facts,absent --require 95 --no-store   # no AI, as CI does
OPENAI_API_KEY=... node scripts/eval-search.mjs --provider openai --split tune \
  --input-price <usd per million> --output-price <usd> --embed-price <usd> --max-cost 0.1
```

- `openai` costs money: it is run by hand and refuses when `CI` is set. The expected cost is printed first; nothing is sent when it is above `--max-cost`, and the run stops before a search that would pass it.
- Tune thresholds, prompts and ranking with `--split tune` only; then `--split held` once.
- A report is compared with the newest earlier one of the same model over the same searches.
- Differences from the app: the photos and each thing's one picture are handed over in place of storage, as 768 x 576 JPEGs; no household settings or AI limits apply.

## Results, 2027-01-02

`gpt-6-luna` with `text-embedding-3-small`, at $0.10 / $0.50 / $0.02 per million tokens (third-party listings, not checked against OpenAI's page). In the first three:

| Run | Words | Pictures (same thing) | Not owned claimed | Cost | Seconds a search (words, pictures) |
|---|---|---|---|---|---|
| tune, before tuning | 97.8% | 100% | 6 | $0.0145 | 0.9, 6.1 |
| tune, after | 97.8% | 100% | 0 | $0.0149 | 1.0, 6.1 |
| held (once) | 95% (20 of 21) | 100% (6 of 6) | 0 | $0.0060 | 1.0, 5.7 |

Tuning, from the tune split: meaning alone claims a best match only from a similarity of 0.6; a picture with another color or none is not "Same one" (prompt); "things" and "stuff" are not searched for.

After the review fixes (only what is close in meaning is a Best match): tune 93.3% words, 100% pictures, $0.0147; held 95% words, 100% pictures, $0.0064; nothing not owned claimed. The tune drop was two sentence searches ("power goes out", "bought for the garage"); a repeat of the `use` and `facts` searches ($0.0009, not stored) found both, with `use` and `facts` at 100% in the first three, so the model's reading of a sentence varies between runs.

Without AI, over all thirds: name 100%, facts 100%, another name 80% (only names recorded on the item are found), nothing claimed.

Missed: "power screwdriver" (lists the screwdrivers before the drills) and, held, "dry the air in the damp cellar" (the dehumidifier is not in the first three).
