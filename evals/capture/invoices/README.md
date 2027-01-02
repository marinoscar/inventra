# Receipt and order evaluation set

Fifteen invented documents (issue #60), added to the capture set of #37. `cases.mjs` holds the printed text and what should be read; the script draws them (JPEG, and PDF for two) when it runs. They are clean and typed: they catch a regression, they do not measure accuracy on creased or faded paper.

```bash
npm run build --workspace=api
OPENAI_API_KEY=... node scripts/eval-invoice.mjs --model gpt-6-luna --input-price 0.1 --output-price 0.5 --max-cost 0.3
```

Scored: the header values (a missing one must stay missing), the lines found, the count worked out for each, extra lines, and whether a card or phone number got through. Reports are kept in `results/`.
