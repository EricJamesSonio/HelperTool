# Helper automation implementation status

Plan: `PLAN-HELPER.md`

| Step | Status | Notes |
|---|---|---|
| H1 Server skeleton | Complete | Loopback server, health/repos routes, shared token, and client are wired. |
| H2 TicketStore | Complete | Persistent lifecycle, filtering, logs, review/revert state, and pruning are implemented. |
| H3 Processor extraction | Complete | Manual Flow Tool and automation share the `.mjs` processor. |
| H4 Server routes | Complete | Events, bounded file/tree reads, safe writes, history, and renderer updates are implemented. Bridge commands have stable IDs for retries, and Researcher events are persisted/deduplicated to avoid duplicate application. Researcher now serializes per-job event posts so delayed `created` events cannot overwrite newer states. Initial image payloads are passed through to Researcher with a bounded 64 MiB request body; Researcher waits for upload activity to settle, refocuses the correct tab/composer, serializes native-input focus handoffs across jobs, and can use trusted Electron Enter input or Claude's explicit "Send it again" action after a rejected send. Claude submission verifies the full task text and falls back to trusted Electron text input if DOM insertion or the Send control fails. A rejected send retries once using the existing composer without repeating wake-up, image upload, or prompt insertion. A manual retry endpoint reuses the same account chat for safe pre-send failures, including recovery when Researcher restarted. Permanent job-state errors return 4xx responses instead of being retried as transient server failures. |
| H5 Reply follow-through | Complete | File/tree requests and code application are implemented; automation honors explicit repository-relative paths and surgical Flow Tool directives. Applied changes hold the same Researcher conversation for human review; follow-up reattaches to the ticket's exact account tab when the in-memory job was lost, validates the service/chat URL, then sends without navigating to a new chat. Incomplete code blocks get one browser resend attempt before a diagnostic failure; empty or unreadable file requests get one correction attempt with the exact failure reason before a diagnostic stop. If an image-bearing ticket receives a clear reply that the image arrived without task instructions, HelperTool resends the full task/protocol once in the same conversation without re-uploading the image. Short Claude progress updates keep Researcher polling without resending the prompt; repeated updates are bounded before format recovery. |
| H6 IPC | Complete | Ticket, account, repository, cancellation, review/revert, same-chat follow-up, same-chat prompt retry, direct applied-history navigation, and renderer-event APIs are wired. |
| H7 Automation panel | Complete | Repo/account selection, ticket state/logs, filters, and actions are implemented. Failed tickets with a known pre-send prompt error show a `Retry prompt` action in both the ticket list and details. New tickets can attach up to five PNG/JPEG/GIF/WebP images; Researcher injects them into the AI chat before sending the prompt and fails explicitly if the browser cannot accept them. A dedicated progress state shows image attachment. Each ticket has a detail view with a timestamped timeline of prompts, browser replies, follow-up sends, state transitions, and error/review results. Progress steps now follow the observed state visits, so repeated AI/file/tree exchanges extend the flow instead of being forced into a single fixed sequence. Researcher's internal `awaiting_next` state no longer replaces HelperTool's human-review state; old tickets are repaired on load. A collapsible full timeline preserves all rounds and is opened automatically after follow-up; previously visited later steps remain marked complete and can be reopened. Human-review cards open the matching Flow Tool applied-history entry. Follow-up submission handles button clicks directly, shows send feedback, and blocks concurrent duplicate sends. Unknown legacy ticket states and malformed history collections no longer prevent cards from rendering. Ticket cards use consistent heights; timeline step cards are fixed-size and expandable. The Automation sidebar button and label use a visible purple accent. |
| H8 Notifications and badge | Complete | Review/failure notifications and focus-to-ticket behavior are wired. |
| H9 Prompt and repo echo | Complete | Ticket header and repo echo checks are implemented; the AI rules document the exact reply format. |
| H10 Polish | Complete | Filters, expandable logs, local cancellation fallback, terminal-ticket pruning, and confirmed ticket deletion are implemented. Ticket removal uses an in-app keyboard-dismissible confirmation dialog; deletion removes the local ticket/prompt record, not the remote chat. |

## Verification still needed

- [x] Focused automation bridge and handler tests.
- [x] Automation renderer bundle compilation and CSS build.
- [x] Unknown-state and malformed-history ticket rendering regression tests.
- [x] Automation card sizing and step-detail toggle UI syntax validation.
- [x] `node --test tests/automation-bridge.test.mjs tests/automation-handler.test.mjs` (33 tests)
- [x] `node --test tests/rendererBundle.test.mjs` (2 tests)
- [x] Manual prompt retry is restricted to safe pre-send failures and uses the existing chat without reattaching images.
- [x] `node --test tests/fileSeeder.test.mjs tests/globalSeeder.test.mjs` (92 tests)
- [x] Browser-rendered output parsing and one-retry recovery tests.
- [x] Focused cross-repository bridge tests for retries, duplicate command/event delivery, held review, and same-chat follow-up.
- [x] Researcher regression test verifies job events reach HelperTool in state-transition order.
- [x] Image attachment script, image-before-prompt ordering, payload limits, and failed-send confirmation tests.
- [x] Claude "Send it again" recovery is restricted to a visible explicit retry action and covered by tests.
- [x] Claude send-button rejection falls back to Enter and confirms the composer clears or generation starts.
- [x] Claude prompt text is verified in the composer before Send; one missing-text retry is covered.
- [x] Image-only Claude clarification triggers one task-only resend in the existing conversation.
- [x] Claude's failed synthetic Enter fallback now uses trusted Electron input and confirms composer clearing or generation.
- [x] A rejected prompt submission retries once from the existing composer; retry does not upload images or reinsert the prompt.
- [x] Dynamic progress tests cover repeated AI/file/context cycles, and human review remains a waiting state after Researcher's internal `awaiting_next`.
- [x] Empty AI file requests receive one bounded correction prompt; repeated empty requests fail with a visible diagnostic instead of `no_readable_files`.
- [x] `node --test` in ResearcherTool `code` (195 tests).
- [x] HelperTool automation bridge, handler, and flow tests (34 tests).
- [ ] Live follow-up round-trip after restarting both apps, including reattachment to the existing account tab.
- [ ] Full `npm test`: 590/596 tests passed; unrelated failures remain in deploy-provider URL normalization, Markdown preview module resolution, PDF numbering, and the renderer's CommonJS/ESM `orchestratorCore.js` import.
- [ ] Manual Electron UI and notification/badge check.
- [ ] Confirm the ticket view groups in-progress, review-needed, completed (human-acknowledged), and failed tickets correctly.
- [ ] Live cross-application LLM-tab round-trip.

The helper retains the existing shared token and dynamic port-discovery design for compatibility with the Researcher bridge.
