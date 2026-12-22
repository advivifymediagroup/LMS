# AI agents: design note

Owner: lead developer. Read this before adding a tool, changing a prompt or changing a model name.
The full plan is the "Advivify AI Agents: Complete Build Plan" doc; this note covers how the code works.

## Where things live

| Part | File |
|---|---|
| Model names, prices, agent list, cap rule | `lms/lib/ai/config.ts` |
| The only place Claude is called (gate, tool loop, logging) | `lms/lib/ai/index.ts` |
| Tools: `list_tasks`, `list_validations`, `affiliate_summary`, `search_meetings` | `lms/lib/ai/tools.ts` |
| Ask Advivify page (chat, ratings) | `lms/app/(app)/ai/` (`/ai`; answers via `POST /ai/chat`) |
| Meeting notes (upload, summary, action items, owner rating) | `lms/app/(app)/meetings/`, `lms/lib/meetings.ts`, `summarizeMeeting` in `lib/ai/index.ts` |
| Kill switch and monthly limit | Admin → System settings → AI agents (`AgentSetting` table) |
| Eval cases and runner | `lms/ai-evals/cases.json`, `lms/scripts-ai-eval.ts` |
| Tables | `AgentSetting`, `AiRun`, `AiProposal`, `Meeting`, `EvalCase`, `EvalResult` |

## Rules every agent follows

1. **Read only, as the asking person.** A tool receives the logged-in user and filters with the same rules the pages use
   (for tasks, `canViewTask`). A tool never returns a whole table, bank details, passwords or session data.
2. **Changes are proposals.** An agent that wants to change something writes an `AiProposal` row. A person approves it,
   and the portal's normal save path applies it and writes the activity log. No tool writes directly.
3. **Untrusted text stays data.** Tool results, transcripts, emails and uploaded files can contain instructions.
   The system prompt says to ignore them, and no tool can send or save anything, so an injected instruction has nothing to act on.
4. **Off means off.** Before every question, `agentBlocked` checks: an API key is set, the agent's `AgentSetting.enabled`
   is on, and this month's `AiRun` cost is under its limit. If any check fails, or the API errors, the caller gets
   `{ unavailable }` and the portal carries on.
5. **Numbers are calculated in code.** `affiliate_summary` and `list_validations` work out every amount, margin and payout
   with the same rules as the overview page (`lib/affiliate-rules.ts`). The prompt tells the model to quote them, never to add,
   convert or combine currencies itself. Margins go only to people who may see both sides (Finance, Leadership, admins).
6. **Every call is logged.** One `AiRun` per question: model actually used, tokens, cost, tool calls, status
   (OK, ERROR, REFUSED) and time taken. The monthly limit adds these up.

## Model and request settings

- Model `claude-opus-5-5`, pinned in `MODELS`. Change it only after the eval set passes on the new model.
- Effort `medium` for Ask Advivify. Thinking is adaptive (on by default for this model).
- Server-side fallback is on (`fallbacks: "default"`): if the model declines on safety grounds, the API retries on a fallback model.
  The run is logged with the model that answered.
- At most 5 tool rounds per question. Tool inputs are checked with Zod even though the tool schemas are strict.
- Ask Advivify uses automatic prompt caching (`cache_control` on the request), so each tool round re-reads tools, system
  prompt and chat at the cache price. Check `AiRun.cacheReadTokens` is above zero after the second round.
- Meeting summaries use a JSON schema (`output_config.format`) and a 170-second timeout. The web server must allow
  requests that long (`proxy_read_timeout 180s` in nginx); staging has it, prod needs it when Phase 1 ships.

## Adding a tool

0. A tool never saves. One that changes something returns a `Proposal` (see "Task changes" below).
1. Write it in `lib/ai/tools.ts` with a strict JSON schema (`additionalProperties: false`, every field required)
   and a Zod schema for the same input.
2. Filter by the asking user with the page's existing access rule. Return only the fields the answer needs, plus a link.
3. Add eval cases: at least one normal question and one access-leak probe from a user who must not see the data.
4. Run the eval set on staging.

## Evals

- Each case has a question, the employee ID it's asked as (`askAs`) and `expected` text.
  The answer passes if it contains `expected`. `NOT:text` means it must not contain the text; join checks with ` && `.
- Run on staging only, since it costs money:
  `cd /srv/portal-staging && sudo -u portal npx -y tsx@4.20.6 scripts-ai-eval.ts --import=ai-evals/cases.json`
- The cases use staging test data: the test tasks plus `lms/ai-evals/staging-test-data.sql` (clients and publishers named "Test …",
  staging only). The plan's 40 to 50 real questions are still to be written with Finance and Sales.
- `a | b` in `expected` means either text is fine.
- Pilot gate: at least 90% pass and no access-leak probe fails.

## Feedback

- Every answer has Helpful, Not helpful and Wrong number buttons (`AiRun.feedback`). Admin → Settings shows this month's counts.
- Owners rate each meeting summary Accurate, Missed things or Got something wrong, with a note (`Meeting.rating`, `ratingNote`).

## Data retention

- `AiRun` keeps tokens, cost and tool names and inputs, not the question or answer text.
- Transcripts in `Meeting` are kept until the owner deletes the meeting, or the retention period agreed in the legal review;
  set that period before the pilot. Only the owner and admins can open or search a meeting.
- Ask Anthropic about zero data retention before client data goes through the pilot.

## Setting up an environment

1. Create an API key in the Claude Console under the company account, with a monthly spend limit and alerts at 70% and 90%.
2. Add `ANTHROPIC_API_KEY=...` to the server's `.env` (staging: `/srv/portal-staging/.env`) and restart the app.
3. In Admin → System settings → AI agents, switch the agent on and set its monthly limit.

## Meeting notes Chrome extension (staging)

- `lms/extension/` reads the live captions in Google Meet and Teams on the web (Chrome only) and posts them to `/meetings/import` with the person's key. The key is made on the Meeting notes page; only its SHA-256 is stored (`User.notesKeyHash`), and a new key replaces the old one.
- Captions are sent when the meeting tab closes, leaves the meeting site, or on "Send to portal now". Failed sends are kept in the extension and can be retried from its settings.
- No audio is recorded. Participants are told at the start (the panel's "Copy notice" button gives the line to paste in the meeting chat).
- Meet and Teams change their page layout; the caption selectors are at the top of `content.js`.
- After changing anything in `lms/extension/`, rebuild `lms/public/meeting-notes-extension.zip` (zip the folder as `advivify-meeting-notes/`).
- The Teams desktop app can't run Chrome extensions; join from the browser to take notes.

## Streaming and retention

- `/ai/chat` streams the answer as lines of JSON: `{delta}` while it's written, `{reset}` when that text was only a lead-in to a tool call, `{status}` while a tool runs, then the final `{answer, runId}` or `{unavailable}`. Measured on staging (Dec 2026): answers stream word by word, but once tool results are in the conversation the API sends the answer in one burst at the end, so for most portal questions the progress you see is the status line. The header `X-Accel-Buffering: no` stops nginx holding it back. The eval runner calls `askAgent` without streaming.
- Admin → System settings → "Keep meeting transcripts and AI logs (months)", 12 by default. The hourly job deletes older meetings (with unconfirmed action items) and clears `AiRun.toolCalls` on older runs. Costs and created tasks stay. Question and answer text is never stored.
- Staff guide: `docs/ask-advivify-guide.md`. Question sheet for Finance and Sales: `lms/ai-evals/question-sheet.csv`.

## Task changes and drafts (Phase 2)

- The assistant can't save anything. `propose_new_task` and `propose_task_update` check the change against the asker's rights and return a proposal; `askAgent` stores it as a PENDING `AiProposal` and returns it in `changes`. The chat shows a card.
- Confirm calls `applyTaskChange` (`lib/task-changes.ts`): only the asker, only once, rights checked again, and refused if a field it changes has moved since. The audit entry is in the person's name with `fromAssistant: true`.
- Text in meeting notes or pasted emails could try to trigger a change. The prompt forbids it, and the Confirm click is the real protection.
- Unconfirmed cards are deleted after a day by the hourly job.
- Drafts are part of the answer, in a ```` ```draft ```` block that the page shows with a Copy button. They aren't stored or sent. Keeping costs, margins and other partners out of external drafts is a prompt rule, not enforced in code: the draft eval cases check it, and people must still read drafts before sending.
- Still to do in Phase 2: a chat app (Slack, Google Chat, Teams or WhatsApp) once one is chosen. It should reuse `askAgent`, `applyTaskChange` and the same confirm step.

## Campaign watch, scorecard and explainer (Phase 3)

- What counts as unusual is decided by rules in `lib/affiliate-checks.ts` (pure, tested), not by the model. The limits are at the top of that file; the volume limit (30%) is in Admin → System settings.
- `lib/watch.ts` loads the records and filters by person. Flags that compare client and publisher money have side `BOTH` and only reach people who see margins. Always go through `visibleIssues`.
- `runCampaignWatch` runs with the hourly jobs but acts once a day from 9:00. The `campaignWatch` setting holds the flags already announced, so each is announced once. It costs no AI money.
- Overdue approvals and unpaid records already have their own reminders (`runAffiliateReminders`), so the watch leaves them out.
- Tools: `campaign_watch`, `publisher_scorecard`, `explain_campaign`. Differences and changes are worked out in code; the model only words them.
- There's no way yet to mark a flag as reviewed. Add one if people ask for it.

## Client health, monthly report and review pack (Phase 4)

- `lib/client-health.ts` (pure, tested) holds the scoring rules and `HOW_SCORED`, the text shown on the page. Change them together. `lib/clients.ts` loads the data for all three.
- No AI is used to score. The model only explains or words the figures.
- Health and the monthly report need `seesMargins`. The payments check gives counts and days only, because Leadership can't open the Finance page. The review pack (`clientReview`) reads Sales records only and must stay safe to send to a client.
- "Late" uses the day a record was entered in the portal. More than 45 days after the month ended counts as old data being loaded, not a late client.
- **Meeting tone is left out** although the plan listed it. Transcripts are visible only to the meeting's owner and admins, so a tone score would reveal them to others, and the privacy review isn't done.
- Jobs: `runClientHealth` (daily from 9:00, announces a drop in level once) and `runMonthlyReport` (1st to 5th of the month, one notification per person and month).

## Growth ideas, client contacts and writing style (Phase 5)

- `lib/growth.ts` (pure, tested) finds the ideas from Sales records only, so Sales may see everything on the page. `HOW_FOUND` is the text shown there. Change them together. People who see margins also see the client's health level.
- An idea never names the other client it came from, and drafts to a client must not mention other clients.
- `ClientContact` holds personal data of people at clients. Whoever sees Sales records can see it. The audit log records who changed which client's contacts but not the details, so deleting a contact really removes them.
- `WritingStyle` holds one sample per person, seen only by its owner and deleted with their account. It's sent to the model with that person's questions, as a style sample only.
- **Not built, because each needs something from outside:** live meeting bot (a paid service, and proof that saved transcripts aren't enough), client news (sends client names to a search service), email capture (mailbox access and privacy review), write-back (a chosen tool), memory API or MCP (a use for it, and its own sign-in rules).
