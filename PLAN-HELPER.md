# Automation Bridge — Helper Tool Plan

The helper tool owns the repos, file writes, and flow history. In this project it is the
**controller**: it creates tickets, sends them to the researcher, parses LLM replies with
the existing seeder parser, decides the next step, reads files on request, applies changes,
and drives the human review workflow.

## Connection (simple)

Two local HTTP servers, fixed ports, no auth, no token, no port-discovery file.

    helper tool      http://127.0.0.1:4710
    researcher tool  http://127.0.0.1:4711

    helper ──POST /jobs, /jobs/:id/next, /jobs/:id/cancel──▶ researcher
    helper ◀──POST /event──────────────────────────────────── researcher

Both bind to `127.0.0.1` only. Ports are constants in one file (`utils/bridgeConfig.js`).

## What the helper exposes (researcher calls these)

    GET  /health                       → { ok: true }
    GET  /repos                        → [{ path, name, active }]
    POST /event  { ticketId, kind, ...}  → state / reply / failed / cancelled

(`/read-files` and `/apply-changes` exist as internal helpers the `/event` handler uses.
The researcher doesn't need to call them directly — the helper reads files itself and pushes
the contents to the researcher via `/jobs/:id/next`.)

## What the helper calls (on the researcher, :4711)

    GET  /accounts
    POST /jobs                { ticketId, repoPath, prompt, accountId }
    POST /jobs/:id/next       { mode: 'send_files' | 'send_tree' | 'send_message' | 'stop', ... }
    POST /jobs/:id/cancel

## Scope (v1)

- Automation panel: prompt box, repo picker, account picker, Send button.
- Ticket list with live state badges (repo, account, round, elapsed time, last log line, actions).
- Local HTTP server for the researcher to report into.
- TicketStore persisting to `userData/automation-tickets.json` (same style as `flowHistory`).
- Desktop notification + unacked badge for `awaiting_human_review`.

## Out of scope (v1)

- Auto account picker.
- Parallelism beyond what the researcher's per-tab runner allows.
- Re-driving tickets after app restart (state is restored, not resumed).

## Ticket model

    ticket = {
      id, title,
      repoPath, repoName,
      prompt, skill,
      accountId, serviceId,
      state, round,
      sentFiles, appliedFiles, failedFiles,
      historyId,
      createdAt, updatedAt,
      events: [{ at, from, to, note }],
      log:    [{ at, level, msg }],
      reviewAcked, error,
    }

## State machine

    draft → queued → waking → ready → prompting → llm_working
                                                  │
                    ┌─────────────────────────────┼──────────────────────────────┐
                    │                             │                              │
             reading_files                  (nothing to do)                  applying
                    │                                                            │
             sending_files                                              awaiting_human_review
                    │                                                            │
                llm_working                                          ┌───────────┴───────────┐
                                                                mark reviewed             revert
                                                                     │                       │
                                                                   done                    done

    any → failed | cancelled

The helper never polls. The researcher pushes `/event`; the helper pushes ticket changes to
its own renderer with `ctx.send('automation:ticket', ticket)`.

## Steps (execute in order)

### Step H1 — Server skeleton

Files:
- `utils/bridgeConfig.js`   (`RESEARCHER_URL = 'http://127.0.0.1:4711'`, `PORT = 4710`)
- `utils/bridgeClient.js`   (tiny `fetch` wrapper: `post/get` to researcher, short timeout, one retry)
- `utils/flowServer.js`     (Express app, `/health` only)

Wire-up:
- `main.js`: start `flowServer` on `127.0.0.1:4710` after `app.whenReady()`; close on `before-quit`.
- Add `express` to `package.json`.

Verify:
- `curl http://127.0.0.1:4710/health` → `{"ok":true}`.

### Step H2 — TicketStore

File: `utils/ticketStore.js`

API:

    init(app)
    create({ repoPath, repoName, prompt, accountId, serviceId, skill }) → ticket
    update(ticketId, patch) → ticket
    transition(ticketId, fromExpected, to, note) → bool
    log(ticketId, level, msg)
    get(ticketId), list({ repoPath?, state? }), remove(ticketId)
    markReviewed(ticketId), markReverted(ticketId, historyId)

Persistence: `userData/automation-tickets.json`. A corrupt file on boot → start fresh and log it.

Verify:
- In a Node REPL: create a ticket, update it, re-require the module → ticket persists.

### Step H3 — Processor extraction (pure function, no UI)

Files:
- `renderer/flowTool/processor.js`  (new)
- `renderer/flowTool/ui.js`         (modify to import from `processor.js`)

Move the process-button logic into:

    export async function processText(basePath, text) →
        { kind: 'file_request', paths: [...] }
      | { kind: 'codebase_request' }
      | { kind: 'file_changes', review: { entries, error } }
      | { kind: 'human_review', lines: [...] }
      | { kind: 'done_ready_review' }
      | { kind: 'unknown', text }

`ui.js` keeps using it for the manual flow tool. The server uses the same function.
`processText` does NOT apply changes — applying stays in `review.js` / `flowHistory.applyWithHistory`.

Verify:
- Paste `^|output-results|^ ...` into the flow tool → same behavior as before.
- Node script calling `processText` with each marker returns the right `kind`.

### Step H4 — Server routes (still no UI)

Modify `utils/flowServer.js`:

    GET  /health
    GET  /repos
    POST /event   { ticketId, kind, ... }
        state      → update ticket.state, log, push to renderer
        reply      → run follow-through (H5)
        failed     → ticket.state = failed
        cancelled  → ticket.state = cancelled

Internal helpers used by `/event`:
- `readFiles(ticket, paths)` → read each path under `ticket.repoPath` → `{ files, missing }`
- `applyChanges(ticket, entries, meta)` → `flowHistory.applyWithHistory(...)`, then set
  `appliedFiles`, `failedFiles`, `historyId`, `state = awaiting_human_review`

Verify:
- POST a fake `/event {kind:'state'}` for a ticket → ticket updates.
- Call `applyChanges` with a tiny full-file entry → file written, `flow:historyList` shows it.

### Step H5 — Reply-driven follow-through

In `flowServer.js`, on `/event {kind:'reply'}`:

1. `const result = await processText(ticket.repoPath, event.text)`
2. Branch on `result.kind`:
   - `file_request` → `readFiles` (respect `utils/docignore.js` if it fits), update `ticket.sentFiles`,
     POST researcher `/jobs/:id/next { mode:'send_files', files }`.
   - `codebase_request` → build folder tree (reuse `utils/treeView.js`), POST `/jobs/:id/next { mode:'send_tree', tree }`.
   - `file_changes` → `applyChanges`, then POST `/jobs/:id/next { mode:'stop' }`.
   - `human_review` / `done_ready_review` → `ticket.state = done`, log the lines, POST `{ mode:'stop' }`.
   - `unknown` → `ticket.state = failed`, log raw text, POST `{ mode:'stop' }`.

Verify:
- Fake researcher sends `{kind:'reply', text:'^|send-file-contents|^...'}` → helper reads files and calls `/jobs/:id/next`.
- Fake `output-results` reply → helper applies, then calls `{mode:'stop'}`.

### Step H6 — IPC + renderer events

File: `ipc/automation_ipc.js`

Channels:

    automation:listTickets    → ticketStore.list(filter)
    automation:createTicket   → ticketStore.create + POST researcher /jobs
    automation:cancelTicket   → POST researcher /jobs/:id/cancel (+ local cancel fallback)
    automation:markReviewed   → ticketStore.markReviewed
    automation:revertTicket   → flowHistory.revert + ticketStore.markReverted
    automation:getAccounts    → GET researcher /accounts
    automation:getRepos       → current repos from existing repo state
    automation:openFlowTool   → open flowTool with repo prefilled

Push to renderer:
- `automation:ticket` on every ticket update/transition.

Wire-up:
- `main.js`: register `automation_ipc`; pass `ctx.send` to `flowServer`.

Verify:
- Renderer devtools: `await window.ipcRenderer.invoke('automation:listTickets')` returns tickets.

### Step H7 — Automation panel UI

Files:
- `renderer/automationTool/index.js`
- `renderer/automationTool/template.js`
- `renderer/automationTool/state.js`
- `renderer/automationTool/ui.js`
- `styles/automation-tool.css`
- register the panel in `renderer/app_manager/panels/panelRegistry.js`

Layout (v1):

    ┌─ Automation ─────────────────────────────────────────────┐
    │ [Prompt textarea                                  ]      │
    │ Repo: [▼ current repo]       Account: [▼ claude-2]       │
    │                               [ Send ticket ] [Refresh]  │
    ├─ Tickets ─────────────────────────────────────────────────┤
    │ ● my-app  · claude-2 · [llm_working] 00:42   round 2     │
    │   round 1: sent 3 files                                  │
    │   [Cancel]                                               │
    │ ● web-api · chatgpt-1 · [review needed] 02:14            │
    │   3 applied · 0 failed                                   │
    │   [Mark reviewed] [Revert] [Open flow tool]              │
    └──────────────────────────────────────────────────────────┘

Wiring:
- On open: load tickets, accounts, repos.
- On Send: validate, `automation:createTicket`, clear textarea, scroll to new ticket.
- Subscribe to `automation:ticket` so rows update live without polling.

Verify:
- Send a ticket with a fake researcher → row appears and transitions as `/event` arrives.
- Mark reviewed on an `awaiting_human_review` ticket → becomes `done`.

### Step H8 — Notifications + badge

Where ticket transitions are centralized (likely `flowServer.js`):
- Enter `awaiting_human_review` while window unfocused → Electron `Notification`
  "Review needed: <repo> · <n> files". Click focuses the window and sends `automation:focus-ticket`.
- Enter `failed` while unfocused → Notification with the reason.
- Panel title shows `(N)` for unacked review tickets; `markReviewed` / `revertTicket` decrement it.

Verify:
- Minimized window + simulated transition → OS notification.
- Click → panel opens on that ticket. Mark reviewed → badge drops.

### Step H9 — Prompt header + repo echo safety

Files:
- `renderer/automationTool/ui.js`   (prepend header before createTicket)
- `utils/flowServer.js`             (check `repo=` on file_request; mismatch → fail)
- `renderer/flowTool/AI_RULE_LATEST.md` (document header + `repo=` echo)

Header added to every prompt:

    <<<HELPER_JOB jobId=tkt_xxxx repo=my-app>>>
    <user prompt>

On `file_request`: if the marker line has `repo=<name>` and it doesn't match → fail ticket
`repo_mismatch`, read nothing. If absent → proceed.

Verify:
- Reply with a mismatched repo → ticket fails, no files sent.
- Reply without `repo=` → proceeds normally.

### Step H10 — Polish

- `listTickets` filters by `{ state, repoPath }`.
- Click a row to expand its log.
- Cancel: `automation:cancelTicket` → researcher `/jobs/:id/cancel` → `/event {kind:'cancelled'}` → ticket cancelled.
  If the researcher is unreachable, cancel locally.
- Prune old `done`/`failed`/`cancelled` tickets on boot (same idea as `flowHistory` MAX_RECORDS).

## Files added

    utils/bridgeConfig.js
    utils/bridgeClient.js
    utils/flowServer.js
    utils/ticketStore.js
    renderer/flowTool/processor.js
    ipc/automation_ipc.js
    renderer/automationTool/index.js
    renderer/automationTool/template.js
    renderer/automationTool/state.js
    renderer/automationTool/ui.js
    styles/automation-tool.css

## Files modified

    main.js                                       (start flowServer, register IPC, ctx.send)
    renderer/flowTool/ui.js                       (use processor.js)
    renderer/app_manager/panels/panelRegistry.js  (register panel)
    renderer/flowTool/AI_RULE_LATEST.md           (header + echo note)
    package.json                                  (express)

---

## Build order across both apps

| # | App | Step | End state |
|---|-----|------|-----------|
| 1 | Researcher | R1 | `GET :4711/health` works |
| 2 | Helper | H1 | `GET :4710/health` works |
| 3 | Helper | H2 | TicketStore persists across restart |
| 4 | Helper | H3 | `processText` extracted; flow tool still works |
| 5 | Researcher | R2 | `GET /accounts` returns live tabs |
| 6 | Researcher | R3 | Read/submit/ready scripts verified in devtools |
| 7 | Researcher | R4 | Smoke script: fake helper → job → `reply` |
| 8 | Helper | H4 | `/event` + read/apply helpers work |
| 9 | Helper | H5 | Reply-driven follow-through works against R4 |
| 10 | Researcher | R5 | `send_files` / `send_tree` / `stop` handled |
| 11 | Researcher | R6 | Cancel / timeout / tab-close fail cleanly |
| 12 | Helper | H6 | IPC live |
| 13 | Helper | H7 | Panel works end to end |
| 14 | Helper | H8 | Notifications + badge |
| 15 | Both | H9 | Repo echo safety |
| 16 | Both | H10 / R7 | Polish |

Steps 1–9 need no UI — everything is curl-verifiable.
