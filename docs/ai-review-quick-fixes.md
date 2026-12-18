# AI review queue quick fixes

The `codex/ai-review-quick-fixes` dashboard branch requires the matching backend
branch and its `migrateWarehouseReviewStamp.js --apply` migration. Release the
backend and migration before this frontend. The backend's
`docs/ai-review-quick-fixes.md` contains the PRD mapping and rollout procedure.

Admins can send warehouses from the dashboard, open the existing AI review
modal from a review action, stamp Reviewed, filter both review workflows, and
approve/dismiss selected AI reviews. Bulk sending uses the choices visible in
its dialog, a counted preview, and a confirmation. On AI Flags, **Send to AI
review** offers **Enter IDs or upload a file** and **Select by filters**. The
first option starts empty and accepts typed or CSV/XLSX IDs. Every send reports
sent/skipped IDs by reason. The queue updates after actions and when processing
finishes. Retry and Resume remain available if a request fails.

Selecting reviews shows a pill at the bottom of the viewport with the count,
Approve, Dismiss and a clear selection button. The pill stays visible during
scrolling and moves below the last card when the user reaches the end. Both
decisions require a comment and confirmation. The confirmation preserves the
selected versions across background refreshes. A conflict receipt identifies
the affected warehouses so the admin can reopen them before deciding again.
After an invalid file upload, sending stays disabled until the admin edits the
IDs or chooses a valid file.

AI review controls, summaries, Reviewed chips and shared review filters are
visible only to admins and reviewers. Ordinary uploaders make no AI-summary
requests. Warehouse viewers can still read active manual flags and original
reviewer notes, and assigned employees can respond to their fields.
Reviewers retain the existing own-entry, adjudicated-outcome summary scope.
Sending, processing, AI decisions and Reviewed changes remain admin-only.
Identity/access changes discard loaded summaries, selections and pending filter
queries before the next list or map request. The map layout preference survives.
Reviewed badges refresh after warehouse edits.

Entered by, Sent for review by, Review stage and Reviewed status are inside the
existing **Filters** panel on the Dashboard and manual review queue. AI Flags
also has a **Filters** button beside search on desktop and in the actions row
on mobile. Its shared filters, sort and reviewer selectors use that same panel.
Closing the panel preserves the selected filters; active-filter indicators
remain visible. Fresh backend reviewer authorization protects filter reads and
filter query parameters on warehouse/map requests. Filter suggestions and
stage counts follow the reviewer's warehouse viewing permissions.

Dashboard cards use an explicit **Send to AI review** button. After submission,
the card shows a queued status; completed findings have a **Review findings**
action with a separate stage and flag count. Other existing results use **View AI
review**. The secondary menu contains eligible reruns and previous results while
a new evaluation is queued.

The header has a **Reviewed / Not reviewed** chip beside **Visible / Hidden**.
Admins can toggle it in either direction after confirmation. Its hover text
shows the reviewer and date; reviewer views are read-only. Setting Reviewed
checks the displayed warehouse revision. Clearing it checks the exact saved
stamp version, retains prior stamp events, and writes an audit entry in the
same transaction. Warehouse edits still invalidate the badge automatically.
The matching backend adds the clear action without another database migration.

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

## Release checks on 18 December 2026

All 74 frontend test files passed the final full coverage run. Of 870 tests,
868 passed and two existing session refresh cases on main remain marked as
expected failures. Those cases cover clearing a rejected credential and a
sign-out during refresh. The first run under heavy load had timeouts and
follow-on failures. The rerun used the same limits after narrowing the filter
queries and isolating one-shot mock responses between tests.

Lint, the production build and all 25 Chromium tests passed with backend
`31cc5f0`. The browser tests use disposable PostGIS and simulated inference.
The deployed worker and real model still need a small authorized smoke test.
