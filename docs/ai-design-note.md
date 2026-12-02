# AI agents: design note

Owner: lead developer. Read this before adding a tool, changing a prompt or changing a model name.
The full plan is the "Advivify AI Agents: Complete Build Plan" doc; this note covers how the code works.

## Where things live

| Part | File |
|---|---|
| Model names, prices, agent list, cap rule | `lms/lib/ai/config.ts` |
| The only place Claude is called (gate, tool loop, logging) | `lms/lib/ai/index.ts` |
| Tools | `lms/lib/ai/tools.ts` |
| Chat endpoint | `lms/app/(app)/ai/chat/route.ts` (`POST /ai/chat`) |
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
5. **Every call is logged.** One `AiRun` per question: model actually used, tokens, cost, tool calls, status
   (OK, ERROR, REFUSED) and time taken. The monthly limit adds these up.

## Model and request settings

- Model `claude-opus-5-5`, pinned in `MODELS`. Change it only after the eval set passes on the new model.
- Effort `medium` for Ask Advivify. Thinking is adaptive (on by default for this model).
- Server-side fallback is on (`fallbacks: "default"`): if the model declines on safety grounds, the API retries on a fallback model.
  The run is logged with the model that answered.
- At most 5 tool rounds per question. Tool inputs are checked with Zod even though the tool schemas are strict.
- Prompt caching isn't used yet: the system prompt is below the minimum cacheable size. Add `cache_control`
  once Phase 1 prompts and tool lists are long enough.

## Adding a tool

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
- The current cases use staging's test tasks. The plan's 40 to 50 real questions are written with Finance and Sales in Phase 1.
- Pilot gate: at least 90% pass and no access-leak probe fails.

## Data retention

- `AiRun` keeps tokens, cost and tool names and inputs, not the question or answer text.
- Transcripts in `Meeting` (Phase 1) are kept until the retention period agreed in the legal review; set it before the pilot.
- Ask Anthropic about zero data retention before client data goes through the pilot.

## Setting up an environment

1. Create an API key in the Claude Console under the company account, with a monthly spend limit and alerts at 70% and 90%.
2. Add `ANTHROPIC_API_KEY=...` to the server's `.env` (staging: `/srv/portal-staging/.env`) and restart the app.
3. In Admin → System settings → AI agents, switch the agent on and set its monthly limit.
