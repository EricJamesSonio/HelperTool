const { def } = require('./helpers.js');

module.exports = [
    def(
        'playwright-test-dashboard',
        'Playwright Test Dashboard',
        'A local web app, started with one package command, that runs Playwright tests against any target web app and shows what exists, what is running, what failed and why.',
        'Shared',
        'Testing',
        ['testing', 'playwright', 'test-dashboard', 'e2e'],
        [],
        [],
        [
            ['a', 'm', 'Separate folder', 'The dashboard lives in its own folder (test-dashboard/) beside the target app, never inside it. It is started with one package command.'],
            ['a', 'm', 'Core terms', 'Target app: the web app under test. Test: one Playwright test with a case ID at the start of its title (such as AUDO-01). Batch: one run request with one or many tests. Feature: a screen or capability with planned cases and a status (not analyzed, cases drafted, approved). User type: the top-level category (signed out, app owner, team member, or the roles of the project).'],
            ['a', 'm', 'Target config', 'dashboard.config.ts holds the target start command, URL, test DB connection, env vars, migrations, seed commands and accounts. The dashboard starts and stops the target app.'],

            ['f', 'm', 'Step 1: read the docs and code', 'Before writing any test, read every markdown file (README.md, docs/, any *.md) and the codebase: routes, screens, auth and roles, data models, key actions, validation rules and error states. Build a docs vs code map showing for each feature what the docs say, what the code does and whether they agree.'],
            ['f', 'm', 'Step 2: ask before assuming', 'When docs and code disagree, or docs are missing, unclear or contradictory, stop and ask a short, specific question. Group questions per feature and give a recommended answer with each. Do not write tests for a feature until its expected behavior is confirmed by the docs or the user.'],
            ['f', 'm', 'Step 3: update the docs', 'Update or create one short doc per feature under docs/features/: purpose, user types with access, planned cases with case IDs and the expected result of each. Keep a machine-readable copy in coverage/features.json. Docs are the contract: when the app changes, docs change first, then tests.'],
            ['f', 's', 'Workflow for a new project', 'Read docs and code, ask about gaps, update feature docs and coverage/features.json, configure the target, build the dashboard, write tests in e2e/__TEST__/<user-type>/, then run, copy all errors, fix and retry the failed ones.'],

            ['t', 'm', 'Docs are the source of truth', 'Write tests from the confirmed feature docs, not from the app code. Each test asserts the documented expected result, not a snapshot of current behavior. A failure is a real finding: the app broke the behavior, or the doc is wrong and is updated with the user first.'],
            ['t', 'm', 'Real user actions only', 'Use getByRole, getByLabel, clicks, typing, navigation and waits on visible state. No direct DB writes, no API setup calls, no page.evaluate to force state, no bypassing auth or validation. Environment setup before the batch is the only exception.'],
            ['t', 's', 'Avoid false failures', 'Locate by role and accessible name, reading the name from the component first. aria-label text is not found by getByText. Do not anchor name patterns with $ when badges can add to the name. Use unique names for created data and a separate test database.'],
            ['t', 's', 'Debugging failures', 'When a test fails, read the page snapshot in error-context.md before changing app code.'],

            ['d', 'm', 'Isolated test environment', 'Use a dedicated local test database and test accounts, never dev or prod. The dashboard refuses to run when the target URL or DB looks like a non-test environment.'],
            ['d', 'm', 'Setup before every batch', 'Run once per batch in order and stop on the first failure: start the test DB (reuse if running), apply migrations (skip if current, never drop without an explicit reset), seed (skip if the marker exists, add only what is missing), prepare accounts, start the target app and wait for the health check. Stop the app when the queue is idle.'],
            ['d', 'm', 'Test accounts', 'Skip existing accounts. Create one only when a selected test needs it and it is missing. Reset password, roles or state only for tests marked @fresh-account or by a config flag.'],
            ['d', 's', 'Idempotent setup and reset', 'Each setup step reports done, skipped or failed on the batch page. Reset test database is a manual button on the Queue screen, blocked while anything is active.'],

            ['u', 'm', 'Navbar', 'Tests, Queue (with an active count), History, Setup and Accounts.'],
            ['u', 'm', 'Tests screen', 'Filter by All, user type and feature, showing feature and case coverage. Run all follows the filter, Run everything ignores it, Run selected runs the ticked cards. Cards show name, file and last status and open the latest saved result. Tag tests that need a fresh account or DB reset.'],
            ['u', 'm', 'Queue screen', 'Order running, queued, then finished. Run 1 to 4 batches at once; tests tagged @exclusive make their batch run alone. Offer Stop all, Clear finished and Reset test database. Each batch shows its setup steps.'],
            ['u', 's', 'History screen', 'One card per batch with status, progress, counts, duration and date. Actions: open, copy errors, retry failed, delete.'],
            ['u', 's', 'Setup screen', 'Show the start command, URL, test DB connection, migration and seed commands and the last environment check (DB up, schema current, seed present, app healthy). Run environment check runs setup without tests.'],
            ['u', 's', 'Accounts screen', 'Show each test account and whether it is ready, create reusable ones on demand, and show which are reset per test and which are shared.'],
            ['u', 'm', 'Batch page', 'Setup results at the top, progress and counts, Stop, Copy all errors and Retry failed. One card per test with a live thumbnail while running, and Show log and Copy error when failed.'],
            ['u', 'm', 'Test page', 'Live browser view inside the dashboard, never a popup window, with one button per browser tab and a follow-active-tab option. Show steps with timings and the error, an errors-only switch and copy.'],
            ['u', 's', 'Click behavior', 'Clicking a card body opens it. Buttons and checkboxes inside do only their own action.'],

            ['e', 'm', 'Copied error format', 'Plain text: a batch header, then one numbered block per failure with start and end lines. Each block holds test name, file, status, duration, commit, failed steps and error.'],

            ['s', 'm', 'Redact secrets', 'Redact passwords, tokens and DB URLs before errors are shown or saved.'],
            ['s', 'm', 'Local server only', 'Keep the server local. State-changing API calls require a custom x-dashboard header.'],

            ['i', 's', 'Discovery and fixtures', 'Discover tests with playwright test --list --reporter=json and link case IDs to features. Fixtures send test start, test end, tab events and CDP screencast frames to the dashboard and attach browser problems on failure.'],
            ['a', 's', 'Parts', 'Config, docs sync, test discovery, environment, queue, fixtures, history (one JSON file per batch in results/, artifacts in results/artifacts/), coverage (latest result per case ID against approved cases) and a React UI that polls the local server.'],
        ]
    ),
];