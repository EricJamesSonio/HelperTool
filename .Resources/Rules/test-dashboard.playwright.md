# Playwright test dashboard blueprint (general web app)

## What it is

A local web app, started with one package command, that runs Playwright tests against any target web app and shows everything in one place: what exists, what is running, what failed and why. It lives in its own folder (test-dashboard/) beside the target app, never inside it.

## Core ideas

Target app: the web app under test. Configured once (start command, URL, DB connection, env vars). The dashboard starts and stops it.
Test: one Playwright test, with a case ID at the start of its title (such as AUDO-01).
Batch: one run request with one or many tests. History is saved per batch.
Feature: a screen or capability with planned cases and a status: not analyzed, cases drafted or approved.
User type: the top-level category (signed out, app owner, team member). Swap in your project's roles.
Test environment: a dedicated local test database instance + test accounts, prepared before any batch runs. Never the dev or prod database.
Source of truth: the project's markdown docs (overview, features, roles) define what the app should do. Tests are written against those docs, not against whatever the code happens to do.


## Build requirements (do these in order, before writing any test)

### 1. Find and read the project docs

Look for existing markdown files: README.md, docs/, *.md anywhere in the repo. These may hold the project overview, features, user types, roles, rules and business logic.
Read the codebase and identify the actual logic: routes, screens, auth/roles, data models, key actions, validation rules, error states.
Build a docs vs code map: for each feature, what the docs say, what the code does, and whether they agree.


### 2. Ask the user before assuming

Whenever the markdown docs do not match the code, or the docs are missing / unclear / contradictory, stop and ask the user a short, specific question. Do not guess and do not silently follow the code.
Group questions per feature. Give a recommended answer with each question so the user can just confirm.
Examples of what to ask: "Docs say only owners can delete a team, but the code lets any member delete. Which is correct?" / "No doc covers password reset. Should tests cover it, and what is the expected flow?"
Do not write tests for a feature until its expected behavior is confirmed by either the docs or the user.


### 3. Update or create the markdown docs

After the user answers, update the existing markdown files (or create new ones under docs/features/) so they match the confirmed behavior. One short doc per feature: purpose, user types that can access it, planned cases with case IDs, and the expected result of each case.
Keep the planned cases in coverage/features.json as the machine-readable copy.
These docs are the contract. If the app changes later, the docs change first, then the tests.


### 4. Write tests against the docs, using real user actions

Every test must exercise the app the way a real user would: getByRole, getByLabel, clicks, typing, navigation, waits on visible state. No direct DB writes, no API calls to set up state, no page.evaluate to force state, no bypassing auth or validation.
The only exception is the environment setup (DB, seed, accounts) which runs before the batch, not inside tests.
Each test asserts the expected result written in the feature doc. The assertion is the doc's requirement, not a snapshot of current behavior.
When a test fails, the failure is a real finding: either the app broke the documented behavior, or the doc is wrong and must be updated with the user first.


## Workflow for a new project

Read the markdown docs and the codebase; build the docs vs code map.
Ask the user about every mismatch or gap; get answers.
Update or create the feature docs with confirmed behavior and planned cases.
Keep the planned cases in coverage/features.json.
Configure the target in dashboard.config.ts (start command, URL, DB, accounts).
Build the dashboard from these requirements.
Write the tests in e2e/__TEST__/<user-type>/ using real user actions only.
Run, copy all errors, fix, retry the failed ones.


## Test environment setup (runs before every batch)

The queue runs this once per batch, in order, and stops on the first failure:

Start the test database instance. A local, disposable DB (e.g. Docker container or a dedicated local DB/schema) pointed to by the target's test env vars. If it is already running, reuse it and skip.
Apply migrations / schema. If the schema is already at the latest version, skip. Never drop and recreate unless a reset was explicitly requested.
Seed the database. If seed data already exists (checked by a marker row or version), skip. Seed only what is missing.
Prepare test accounts. For each account the selected tests need:

   - If the account exists, skip creation.
   - Create it only if a needed test references it and it is missing.
   - Reset it (password, roles, state) only when the test is marked as requiring a fresh account (@fresh-account or a config flag). Otherwise reuse as-is.
Start the target app against the test DB and wait for the health check.
Run the batch. Stop the target app when the queue is idle.


Rules:
The test DB is always separate from dev/prod. The dashboard refuses to run if the target URL or DB looks like a non-test environment.
Setup steps are idempotent and report per-step status (done / skipped / failed) on the batch page.
"Reset test database" is a manual button on the Queue screen, blocked while anything is active.


## Navbar and screens

The navbar has Tests, Queue (with an active count), History, Setup, and Accounts.

### Tests

Filter by All, user type and feature, showing feature and case coverage.
Run all tests follows the filter. Run everything ignores it. Run selected runs the ticked cards.
Each card shows name, file and last status. Clicking it opens the latest saved result.
Tests that need a fresh account or a DB reset show a small tag so you know before running.


### Queue

Running batches first, then queued, then finished.
Choose how many batches run at once (1 to 4). Tests tagged @exclusive make their batch run alone.
Stop all, Clear finished, and Reset the test database (blocked while anything is active).
Each batch shows its setup steps (DB, seed, accounts, app) with done / skipped / failed.


### History

One card per batch: status, progress, counts, duration and date.
Open, copy errors, retry failed or delete.


### Setup

Shows the target config: app start command, URL, test DB connection, migrations and seed commands.
Shows the last environment check result (DB up, schema current, seed present, app healthy).
A Run environment check button that runs the setup steps without running tests.


### Accounts

Shows the test accounts and whether each is ready.
Creates the reusable ones on demand.
Shows which accounts are reset-per-test and which are shared.


### Batch page

Progress and counts, Stop, Copy all errors, Retry failed.
Setup step results at the top.
One card per test, with a live thumbnail while running, and Show log and Copy error when failed.


### Test page

Live browser view embedded in the dashboard (not a popup), with one button per browser tab and a follow-active-tab option.
Steps with timings and the error, an errors-only switch and copy.


## Behavior rules

Clicking a card body opens it. Buttons and checkboxes inside do only their own action.
Copied errors are plain text: a batch header, then one numbered block per failure with start and end lines, so each stays separate.
Each block holds the test name, file, status, duration, commit, failed steps and error.
Redact secrets (passwords, tokens, DB URLs) before errors are shown or saved.
The live browser view is rendered inside the dashboard's Test page, never as a separate popping window.


## How it works

| Part | Job |
|---|---|
| Config | Reads dashboard.config.ts: target start command, URL, test DB, migrations, seed, accounts |
| Docs sync | Reads project markdown, builds docs vs code map, asks the user about gaps, updates feature docs |
| Test discovery | Runs playwright test --list --reporter=json and links case IDs to features |
| Environment | Starts the test DB, applies migrations, seeds if missing, prepares accounts, starts the target app |
| Queue | Runs environment setup, then batches, stops the app when idle |
| Fixtures | Send test start, test end, tab events and screen frames (CDP screencast) to the dashboard; attach browser problems on failure |
| History | One JSON file per batch in results/, with artifacts in results/artifacts/ |
| Coverage | Latest result per case ID against approved cases in the feature docs |
| UI | React app that polls the local server |

State-changing API calls require a custom x-dashboard header. Keep the server local.

## Writing tests that don't fail falsely

Write tests from the confirmed feature docs, not from reading the app code. The doc is the requirement; the code is what is being tested.
If the doc and the code disagree, that is a bug or a doc gap — ask the user, fix the doc, then let the test fail honestly.
Locate by role and accessible name, and read that name from the component first.
Text that exists only in an aria-label is not found by getByText.
Don't anchor a name pattern with $ when decorations or badges can add to the name.
Use unique names for created data, and a separate test database.
Use real user actions only. No API shortcuts, no direct DB writes, no forced state, no skipping auth or validation.
When a test fails, read the page snapshot in error-context.md before changing app code