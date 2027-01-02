# End to end

From the camera to the answer, in a browser, at 1440 x 900 and as a phone; then
once with AI off. The real API, web app, PostgreSQL and job worker; object
storage is a local S3-compatible server. CI job `e2e`.

```bash
npm run build
docker run -d --rm -p 4566:5000 motoserver/moto:5.2.7
cd tests/e2e && npm ci && npx playwright install chromium
E2E_S3_ENDPOINT=http://127.0.0.1:4566 npm test      # POSTGRES_* of a role with CREATEDB
```

It drops and recreates the databases `inventra_e2e_desktop` and
`inventra_e2e_phone`. A failure leaves the picture, the trace and the API log in
`test-results/`.

- **AI is recorded.** The provider `recorded` answers from `fixtures/ai/*.json`,
  by feature and input (photos by their mean colour, a conversation by the
  message). An input with no recording fails with its name; nothing is called.
- **Test only.** The provider and the test sign-in exist only outside
  production: `apps/api/test/test-only.spec.ts` and `test-only.db.spec.ts`.
- Move between pages with `open()`, not `page.goto`: leaving during a full load
  loses the session.
- Not covered: adding an item from an invoice (receipts, #60, are not built).
