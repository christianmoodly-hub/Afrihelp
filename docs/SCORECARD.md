# Afrihelp scorecard assessor

Press **Check scorecard** when you think a chat is done. Afrihelp reads only the human agent’s messages, grades the QA items, and suggests the closing reply.

Live model accuracy is measured on your PC with `npm run assess-bench`. Cursor cloud VMs cannot reach your local Ollama, so the bench is not run there.

## Item ids

| Id | Group | Decided by | Notes |
|---|---|---|---|
| `mojo_profile` | Opening | Code | Met when a Mojo page is linked (`matched` or agent link). |
| `validate_client_product` | Opening | Model | Account-verified toggle is passed as extra evidence only. |
| `empathy` | Opening | Model | |
| `delay_cue` | Opening | Model | Cue before a delay (“bear with me…”). |
| `periodic_check_in` | Opening | Code | Depends on `delay_cue`: met → 5-minute time check; missing → `na`; unsure → `unsure`. Missing times → `manual`. |
| `retention` | Opening | Model | Only judged when a prior yes/no call says the client asked to cancel. Otherwise `na` (not shown in the summary). |
| `technical_accuracy` | Troubleshooting | Manual | Agent ticks. |
| `explain_break_down` | Troubleshooting | Manual | Agent ticks. |
| `probing` | Troubleshooting | Model | |
| `solution` | Troubleshooting | Model | |
| `first_contact_resolution` | Troubleshooting | Model | |
| `anticipate_questions` | Troubleshooting | Manual | Agent ticks. |
| `further_assistance` | Closing | Model | |
| `salutation` | Closing | Model | |

## Evidence rules

- Only `from: "you"` agent messages count (bot baseline already applied).
- Numbered `A1…An` with HH:MM time and the preceding client line (120 characters, context only).
- Last 40 agent messages; whole evidence pack capped near 1,800 characters.
- Bot messages are never cited and never shown as evidence.

## Scorecard model

Drafting, intent, and stage logic use the drafting model. The scorecard uses **Scorecard model**. Leave it blank to use the drafting model. The scorecard keep-alive is `2m`. When the scorecard model differs, Afrihelp unloads it after the run. A draft and a scorecard do not run at the same time. If the models differ, only **Check scorecard** starts a run.

**Scorecard questions** defaults to asking each item twice. Asking once is available for the timing experiment. Either way the UI shows Looks met, Looks missing, or Not sure until the agent confirms.

## Model calls

Default is two small JSON calls per language item, with opposite polarity. Asking once uses only the positive question.

- Positive: “Does any of these messages …?”
- Negative: “Is it true that none of these messages …?”
- With two questions, agreeing answers become Looks met or Looks missing. Disagreement or unclear becomes Not sure.
- With one question, yes is Looks met, no is Looks missing, and unclear is Not sure.
- The prompt does not include a yes-only JSON example. That example pushed the small model toward yes.
- Salutation looks at the last agent message only. Further assistance uses the last 3.
- The UI shows suggestions, not a bright green Met, until the agent confirms. The summary reads “Looks like 9 of 12. You have confirmed 4.”

## Validation (small-model guardrails)

1. Each language item is two JSON calls. The answer must be `yes`, `no`, or `unclear`. A parse failure makes that item `unsure`.
2. With two questions, Looks met requires positive `yes` and negative `no`. Looks missing requires positive `no` and negative `yes`. Any other pair is Not sure. With one question, `yes` is Looks met, `no` is Looks missing, and `unclear` is Not sure.
3. Code decides Mojo profile and the check-in timing. Account verified and the Mojo link can force Validate client and product to missing.
4. Salutation is judged on the last agent message only. Further assistance and first-contact resolution use the last 3.
5. UI shows Looks met, Looks missing, or Not sure in a muted style, with the window note and the agent messages considered. A confirmed tick is the agent’s own.
6. `unsure` is shown as “Not sure”.
7. Agent overrides are stored as flags per chat only (`assessOverrides`), never message text.
8. The assess bench prints false greens: a model `met` where the case expected `missing` or `unsure`. Overall false-green rate above 10% is a fail.

## Closing flow after Check scorecard

- If `further_assistance` is not met → draft the “anything else” closing template (`closing` stage).
- If it is met → one tiny local model call (~16 tokens): “Is the client finished? yes or no” on the latest client message.
  - `yes` → closing salutation (`signoff` stage)
  - `no` → back to solving (closing flag cleared)

## Bench (local only)

```bash
npm run assess-bench
npm run assess-bench -- --raw
# optional:
npm run assess-bench -- --model llama3.2 --polarity double
npm run assess-bench -- --model llama3.1:8b --polarity single
```

Uses cases in `tests/assess-cases/`, calls Ollama at `127.0.0.1:11434`, refuses non-local models with the same cloud guard as chat, and prints agreement, committed accuracy, Not sure rate, false greens, and time. False-green rate above 10% and any parse failure are hard fails. Committed accuracy should be at least 85%. Not sure rate should be at most 40%. Time is reported only.

## Reply intent (Phase 6.1, split in 6.6)

Before drafting in `solving` / `verified` / `takeover` when the latest message is from the client, Afrihelp runs two tiny local JSON calls (no phrase lists):

1. **Step A** on the agent’s last message plus the client’s reply: `{"agent_state":"..."}` with a JSON schema enum. If the agent is still working or asked the client something, the intent is `new_question` and step B is skipped.
2. **Step B** (only after `gave_answer` or `offered_more_help`): `{"intent":"..."}` with a JSON schema enum.

Intent classes are `new_question`, `thanks`, and `finished`. `thanks` uses the anything-else template after `gave_answer`. If step A is `offered_more_help` and step B is `thanks` or `finished`, the draft signs off. If step B says finished after an answer, the draft asks if there is anything else. If both attempts fail to parse, the result is unknown: no sign-off, no anything-else template, and the UI says “Could not tell what the client meant, use the buttons”.

Structured outputs need Ollama **0.5.0** or newer. Older Ollama falls back to `format: "json"`. Token caps: step A 40, step B 40, scorecard verify 30. The retry uses only the last agent message and client reply (200 characters each) plus the allowed values.

```bash
npm run intent-bench -- --raw
```

The agent can override with **Still solving**, **Ask anything else**, or **Sign off**. That choice is stored as `intentOverride` (`atClientCount` + intent, no text) until the client speaks again.

Local accuracy bench (reports A and B separately):

```bash
npm run intent-bench
```
