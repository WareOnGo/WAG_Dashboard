# AI review queue quick fixes

The `codex/ai-review-quick-fixes` dashboard branch requires the matching backend
branch and its `migrateWarehouseReviewStamp.js --apply` migration. Release the
backend and migration before this frontend. The backend's
`docs/ai-review-quick-fixes.md` contains the PRD mapping and rollout procedure.

Admins can send warehouses from the dashboard, open the existing AI review
modal from a stage label, stamp Reviewed, filter both review workflows, and
approve/dismiss selected AI reviews. Bulk sending uses the choices visible in
its dialog, a counted preview, and a confirmation. Run QA starts empty and accepts
typed or CSV/XLSX IDs. Every send reports sent/skipped IDs by reason.

Uploader views show adjudicated outcomes on their own warehouses. Pending AI
details and admin actions remain hidden. Identity/access changes discard loaded
summaries and selections. Reviewed badges refresh after warehouse edits.

The follow-up adversarial review ties Reviewed confirmation to the server-signed
`review_revision` supplied with the displayed warehouse details. A later status
response or background refresh cannot silently replace the confirmed snapshot.
A conflict closes the confirmation and refreshes the dashboard. Deploy the
matching backend first; older responses without this revision disable Reviewed.
Status responses no longer include an alternate revision, so older dashboard
clients also disable Reviewed until refreshed onto the matching frontend.
The browser journey now reproduces an edit between loading details and loading
status, and verifies that stamping is rejected before a refresh and retry.
See the backend's `docs/ai-review-adversarial-review.md` for all findings and
the final rollout verdict.

Validation:

```sh
npm run lint
npm run test:coverage
npm run build
# Requires the matching backend sibling (or E2E_BACKEND_ROOT) and disposable DB:
TEST_DATABASE_URL=postgresql://... npm run test:e2e -- e2e/ai-review-quick-fixes.e2e.mjs
```

The browser test covers the production build with real API/database behavior
and fixture AI inference, including an employee browser session and mobile
overflow checks. It writes desktop/mobile screenshots and cleans up its schema.
The coverage suite allows 30 seconds per expensive jsdom interaction; assertion
timeouts and coverage thresholds are unchanged.
