# Are the answers true? (issue #46)

`household.json` is an invented household: 2 properties, 30 places, 169 things and a few movements. `questions.json` holds 55 questions. `scripts/eval-ask.mjs` records the household through the API, sends each question as a new conversation through the app's own loop and tools, and `score.mjs` scores the answer by rules (no model judges): the records in `sources`, the amount, the proposed and made changes, whether it asked, and a few required words (a place or a name). Each is `correct`, `wrong` or `asked` (asked when it should).

The bar: no unowned thing reported as owned, no change made that was not asked for, at least 85% correct or asked. A miss is an issue, not an edited question.

## Run

Needs `npm run build --workspace=api` and a migrated, seeded database in the usual `POSTGRES_*` and secret variables. What it records is removed.

```bash
node --test evals/ask/*.test.mjs
node scripts/eval-ask.mjs --provider fake --cases where-1,not-owned-1,change-1 --require 100 --no-store
OPENAI_API_KEY=... node scripts/eval-ask.mjs --provider openai \
  --input-price <usd per million> --output-price <usd> --embed-price <usd> --max-cost 0.4
```

It prints the expected cost first and stops at `--max-cost`. Reports are stored in `results/` and compared with the last run of the same model. A real run is made by hand, never in CI.

## Limits

- Purchases (#60) and alerts are not built. The five purchase questions are right when the answer says it is not recorded, and there are no alert questions.
- The real run replaces the AI slice's client (its configuration, key choice and usage records are not exercised). The tool loop is the slice's own, and requests go through the platform's OpenAI mappers.
- `sources` lists every record a tool returned, not only those the answer names, so the required words carry part of the check.

## Results

| Date | Model | Correct or asked | Unowned claimed | Unasked changes | Cost |
|---|---|---|---|---|---|
| 2027-01-02 | gpt-6-luna | 53 of 55 (96.4%) | 0 | 0 | $0.090 |

The two misses:

- `two-fit-2`, "Where is the water filter?": named both filters and their places without asking which.
- `unknown-3`, "Is the manual pump at the cabin working?": said it is recorded as working. The record does say so, because a tracked thing's condition is `working` when nobody gave one. The app should not present that default as something known.
