# Afrihelp: build plan for Cursor

Save this file in the repo as `docs/BUILD_PLAN.md`. Start each Cursor session with:
"Read docs/BUILD_PLAN.md fully. Do Phase N only, then stop and give me the handoff report."

---

## 1. Context

You are working on **Afrihelp**, a browser extension used by one person, Mfuneko, who works in Afrihost's WhatsApp client support team. It is his copilot while he chats with clients. He is also the manual tester: you cannot see his screen, so build diagnostics that let him copy what the extension sees and paste it back.

Machine it must run on (work laptop, Windows 64-bit):
- Intel Core i5-1335U, 20 GB RAM, Intel Iris Xe integrated graphics only. Assume **CPU-only inference**.
- Ollama runs locally at `http://127.0.0.1:11434`. No cloud AI of any kind.

The repo already contains a working Firefox prototype in `extension/` (read all of it before you change anything). It has real flaws, listed in section 4.

## 2. The finished product

A side panel next to WhatsApp Web that:
1. Reads the open WhatsApp chat (read-only) and, every time the client sends a message, **proactively drafts the next reply** for the agent to copy.
2. Reads the Afrihost CRM, called **Mojo** (`mojo.afrihost.com`), read-only, to know the client's products, account standing and other facts.
3. Has a per-chat **context box** where the agent records status ("account verified; client wants fibre relocation; told them ClientZone > Connectivity").
4. Looks up accurate answers from Afrihost's Help Centre, website and T&Cs, plus the agent's trainer notes, and cites which source it used.
5. Follows the **QA scorecard** (section 6) so every reply fits where the conversation is.

The agent's real workflow:
1. Client messages on WhatsApp.
2. Agent greets, shows sympathy if a problem was stated, then **asks for the client's ID number** to verify.
3. After successful verification (done by the agent in Mojo), the agent works in Mojo to see what must be done.
4. The agent troubleshoots, solves, then closes.

## 3. Hard rules (never break these)

1. **Read-only on WhatsApp and Mojo.** Never click, type, submit or modify anything on those pages. The only output is text in the side panel for the agent to copy. Never auto-send.
2. **No client data leaves the PC.** The only network destinations allowed are `127.0.0.1`/`localhost` (Ollama) and `*.afrihost.com` (to build the knowledge index). No telemetry, analytics, or third-party APIs.
3. **Redact before anything is displayed in debug views, stored or sent to the model:** SA ID numbers (13 digits, including spaced or dashed forms), phone numbers, email addresses, UIDs, SIM/ICCID numbers, account numbers, card numbers.
4. **Never persist chat transcripts or CRM snapshots.** Only settings, per-slot status notes, macros and the playbook are stored.
5. **The model must not invent** fees, dates, notice periods, menu paths or technical steps. If the retrieved sources do not contain the answer, the draft says the agent is checking, and the UI shows a visible "No source found" badge.
6. **Reply style:** short WhatsApp-style South African English, polite, no markdown, no headings, no emojis unless the client used them, never repeat a question the client already answered.
7. **Tests and fixtures use synthetic data only.** Never commit real client data, real chat text, real screenshots or Afrihost internal documents. Add `Resources/` and any debug dumps to `.gitignore` (the existing PDFs are internal training notes; do not delete them from disk, just stop tracking them going forward).
8. Keep dependencies minimal. Vanilla JS is fine. If you add a build step, keep it to one simple script.

## 4. Known problems in the current code (from the audit)

| # | Where | Problem | Required fix |
|---|---|---|---|
| 1 | `background.js` `accountStage()` | "Verified" is guessed from a redacted number/email/phone token in the client's messages. A spaced ID (`950101 5009 087`) is neither redacted nor recognised, so the agent asks for the ID again. Any phone number flips it to "verified". | Verified is an explicit per-chat toggle set by the agent. |
| 2 | `lib/redact.js` | Only redacts runs of 10+ digits without separators. Spaced or dashed IDs reach the model raw. | Redact IDs and numbers with separators. Add unit tests. |
| 3 | `background.js` `userPrompt` / `systemPrompt` | The context box is injected as "the agent left an instruction… do it". The agent writes **status facts**, not commands. | Split into two fields: Status notes (facts the model must respect) and optional Next-reply instruction. |
| 4 | `background.js` `suggest()` | The help-centre query is a bag of the first 10 non-stopword tokens (for example `fibre verified clients account relocation need navigate zone then click`). When notes exist, the better LLM query-rewrite step is skipped. | Build the query properly (section 7, Phase 2). |
| 5 | `content/whatsapp.js` | De-duplicates messages on `from|text`, so a repeated "yes" or "ok" disappears and conversation order breaks. | Key on WhatsApp's `data-id`, or on the `data-pre-plain-text` timestamp plus text. |
| 6 | `content/mojo.js` | Reads only the All Products table (category, product, status). | Page-aware reader (Phase 3). |
| 7 | `sidebar.js` | The QA checklist, stage selector and Playbook tab exist in code but are unreachable from the UI. The sidebar's opening/troubleshooting/closing stages never reach the model. | Wire the scorecard in (sections 6 and 7). |
| 8 | `background.js` `callOllama` | No temperature, no context size, no keep-alive, no abort. | Settings and an abort controller (Phase 0 and 1). |
| 9 | `background.js` `searchHelp` | Uses the undocumented dev endpoint `www-dev-cms.afrihost.com/graphql` live on every message. | Pre-built local index (Phase 2). Check `help.afrihost.com` public pages and its sitemap first. |
| 10 | `background.js` `SITE_PAGES` | Five hard-coded URLs, about 900 characters around the first keyword hit. | Index all product pages and T&Cs (Phase 2). |
| 11 | `knowledge/pack.json` | 42 trainer-note entries, all `verified:false`, sent to the model as fact. | Label as "trainer notes (unverified)" in prompts and the UI. |
| 12 | `manifest.json` | Firefox-only (`sidebar_action`, `webRequestBlocking`, temporary add-on). | Port to Chrome Manifest V3 (Phase 0). |

## 5. Target architecture

```
WhatsApp tab                         Mojo tab
 content/whatsapp.js (read-only)      content/mojo.js (read-only, page-aware)
        \                                  /
         \--- chrome.runtime messages ----/
                      |
              Side panel page (sidepanel.html/js)
   state machine  ->  retrieval  ->  prompt builder  ->  Ollama (127.0.0.1)
   (per-chat slot)    (local BM25)    (scorecard rules)     streaming draft
                      |
          debug panel: exact redacted prompt, sources, timings
```

Design decisions:
- **Run orchestration in the side panel page**, not a service worker. Long local LLM calls get killed in MV3 service workers. The service worker only opens the side panel and relays if needed.
- **Code decides the stage and the retrieval.** The model only writes the reply text for the given stage, using the given facts and sources. A small CPU-only model is unreliable at deciding what to do, so do not make it. (Phase 4 adds an experimental model-driven tool loop behind a flag.)
- **Keep prompts small, ideally under 1,200 tokens.** CPU prompt processing is the main latency cost. Keep the static system prompt as an identical prefix on every call so Ollama's KV cache is reused, and set `keep_alive` so the model stays loaded.

## 6. The QA scorecard and how it maps to behaviour

This is the scorecard WhatsApp agents are graded on. The sidebar checklist uses it, and the drafting stages enforce it.

**Opening**
- Opened the Mojo profile.
- Validated the client information and the product, to target the right product.
- Showed empathy, built mutual trust and understanding.
- Managed delays, pauses and dead air: politely cued the client **before** a delay ("bear with me while I check…"), and checked in periodically.
- Cancellation mentioned: found out why and tried to retain the client by rectifying their situation.

**Troubleshooting**
- Product and technical accuracy.
- Showed understanding of the problem and explained/broke it down accurately.
- If the client just signed up, verify payment details.
- Solution is appropriate and relevant; aim for first-contact resolution.
- Anticipated and answered the client's next questions.
- Probing and diagnosing: a line of questioning to reach certainty.

**Closing**
- Asked "is there anything else I can assist with?"
- Ended with a pleasant salutation.

Stage model (replace the current four regex stages). Stage is stored per chat slot and is set by code plus agent buttons:

| Stage | Entered when | The reply MUST contain |
|---|---|---|
| `greeting` | Client has said only a greeting | Short greeting, ask how you can help. Do not ask for the ID yet. |
| `opening` | Client stated a problem; not verified | Greeting if none sent yet, one-sentence empathy that names their problem, ask for ID number. No troubleshooting. |
| `no-id` | Client says they have no ID | Ask for primary phone number or email instead. |
| `verified` (agent toggles "Account verified") | Agent confirms in Mojo | Do not ask for ID or contact details again. Probe or give the next step from the facts and sources. |
| `solving` | Verified and a fault is identified | Appropriate solution from sources, explain simply, anticipate the likely next question. |
| `closing` (agent button) | Problem resolved | Ask if there is anything else, then a pleasant salutation. |

Extras: if the client mentions cancelling, add a retention question (why, and can we fix it), but not when they are **relocating**. If the client waited longer than the existing timer threshold, offer a one-tap "check-in" macro. The "bear with me" macro is a one-tap macro, not LLM-generated.

## 7. Phases

Do one phase at a time. At the end of each phase: commit with a clear message, then give the **handoff report** (section 8) and stop.

### Phase 0: Chrome port and connection check
1. Convert to **Chrome Manifest V3**: `side_panel` plus the `sidePanel` permission, `host_permissions` for WhatsApp Web, Mojo, `*.afrihost.com`, and Ollama. Content scripts stay. Remove `webRequest`/`webRequestBlocking` and the Firefox `browser_specific_settings`. Keep the code `chrome`-namespace-clean. Target Chrome, and note Edge compatibility.
2. Move `suggest()` and the Ollama/search logic out of `background.js` into modules used by the side panel page. Keep a minimal service worker that opens the side panel when the toolbar icon or `Ctrl+Shift+H` is used.
3. Ollama origin handling: Ollama may return 403 for the `chrome-extension://` origin. Do **not** fight it with header hacks. Add a Data-tab **Connection check** that: pings `/api/tags`, lists the installed models, shows whether the selected model exists, and on a 403 shows the exact fix (set the user environment variable `OLLAMA_ORIGINS=chrome-extension://*`, then restart Ollama). If that cannot be made to work, fall back to `declarativeNetRequest` to rewrite the `Origin` header for requests to `127.0.0.1:11434`, and explain why.
4. Add settings (stored in `chrome.storage.local`): model name, `num_ctx` (default 4096), `temperature` (default 0.3), `keep_alive` (default `30m`). Pass them through the Ollama `options` / `keep_alive` fields.
5. Add `README.md`: install Ollama, `ollama pull <model>`, set `OLLAMA_ORIGINS`, load unpacked in `chrome://extensions`, open WhatsApp Web, open the side panel.
6. Housekeeping: `.gitignore` for `Resources/` and debug dumps.

Acceptance: loads unpacked in Chrome with no manifest errors; side panel opens from the icon and shortcut; Connection check shows green when Ollama is up and a clear red message when it is not; the existing flow still produces a draft.

### Phase 1: Correctness and scorecard
1. Fix the chat reader (problem 5). Include the message timestamp from `data-pre-plain-text` where available. Do not cap at 20 messages blindly: keep the latest 12 messages plus any earlier message that contains the problem statement, within a character budget.
2. Rewrite `lib/redact.js` (problem 2): SA ID (13 digits with optional spaces or dashes), any digit run of 10+ digits with separators, phones (`+27`/`0` formats), emails, UIDs like `AH6af1b1cc0cbe9`, ICCIDs (`8927...`), `*@ws.afrihost.fwa` style logins. Add `tests/redact.test.js` using `node --test`, with synthetic cases including the spaced and dashed ID forms.
3. Per-chat **"Account verified" toggle**, and a Closing button, driving the stage model in section 6. Remove the regex `accountStage()` as the source of truth. Auto-detect only `greeting`, `opening` and `no-id` from the chat.
4. Split the context box into **Status notes** and **Next-reply instruction** (optional). The prompt must present status notes as facts the agent has already done, for example "Already done: …". The model must not ask the client to repeat anything covered there.
5. Render the **scorecard checklist** (manual ticks, per chat) grouped by Opening/Troubleshooting/Closing. Show the "next missing item". Make the Playbook tab reachable again.
6. Abort any in-flight Ollama request when a newer client message arrives (`AbortController`).
7. **Debug panel** (collapsed by default): the exact redacted prompt sent, the sources used (title, URL, score), the stage, and timings, plus a **Copy debug report** button. Redaction applies to this too.
8. **Replay harness:** `tests/fixtures/*.json` with 8 synthetic chats (fibre relocation, fibre cancellation, no ID given, spaced ID given, AirMobile port-in stuck, LTE no service, email not arriving, closing). `npm run replay` runs each through the real prompt builder and Ollama, and prints the draft and Ollama's timing fields (`prompt_eval_count`, `prompt_eval_duration`, `eval_count`, `eval_duration`, converted to tokens/s). I will use this to choose the model size.

Acceptance: a client typing a spaced ID gets stage `opening` until the agent ticks Verified, with the ID redacted everywhere; repeated "yes" messages both appear; the status notes box visibly changes the draft; `node --test` passes; replay prints drafts and timings for all fixtures.

### Phase 2: Knowledge index and retrieval
1. `tools/build-knowledge.mjs` (run manually by the user, polite rate limit, identifiable User-Agent) crawls `help.afrihost.com` (use the sitemap or public article pages; use the existing GraphQL only if the public pages are not crawlable) and the Afrihost product and T&C pages on `www.afrihost.com` for every product line: fibre, LTE/fixed wireless, AirMobile, VoIP, hosting, domains, billing. Output `extension/knowledge/index.json`: chunks of about 150 to 250 words, each with `title`, `url`, `product`, `section`, `text`, `fetchedAt`.
2. Local **BM25** retrieval in plain JS (`lib/retrieve.js`), with a product boost when the chat's product is known (from the Mojo snapshot or the sidebar selector). Tune the stopword list to include this domain's filler words (`verified`, `account`, `client`, `please`, `navigate`, `click` and so on).
3. Retrieval query = the last two client messages, plus the Status notes, plus the product, plus the Mojo product names. No LLM query-rewrite unless the top score is weak (below a threshold you choose and document).
4. The prompt includes at most 3 chunks (about 900 characters each), each labelled with its source title. The trainer-notes pack entries are labelled **"trainer notes (unverified)"**.
5. The UI lists the sources used as clickable links, and shows the index date ("Knowledge last updated: …", amber if older than 14 days). Show a red **No source found** badge when nothing relevant was retrieved, and the draft must then say the agent is checking.
6. Add the replay fixtures' expected sources to `tests/` and report whether retrieval found the right article for each.

Acceptance: the fibre relocation fixture retrieves the relocation article, and the cancellation fixture retrieves the fibre T&C notice-period text, with the URLs shown; an unanswerable question shows "No source found" and a non-inventing draft.

### Phase 3: Mojo reader
1. Detect the active Mojo tab/page from the tab strip (Dashboard, Contact, Carts, Orders, Notes, Interactions, Payment, Financial Documents, Account, All Products, Manage Product) and fall back to the URL path.
2. Per page type, extract compact, redacted facts. **All Products:** the table has columns Manage, Category, Product, UID/Name, Status, Payment, Account, Billing Price, Sign-up, with group rows like "Mobile (4)". Produce lines like `Fibre: <Product> - Active - R0.00 - signed 2026-11-09`; mark Cancelled items and billing amounts, and never output UID or account numbers. **Contact, Account, Manage Product, Notes, Interactions, Payment:** generic label-value pair and table extraction (`dl`, `th`/`td`, label+input, headed tables), keeping short facts about account standing, arrears, balances, status, service address (suburb only), and the latest notes/interactions.
3. A **generic fallback** when a page is not recognised: the visible main-content text, truncated, redacted.
4. Keep the **latest snapshot per page type** in memory (never persisted) and push updates to the side panel when the Mojo page changes. Detect a client change in Mojo (a hash of the client name, not stored) and clear the snapshots. Add a button **"Attach Mojo to this chat"** that ties the current snapshots to the active slot. Cap the CRM text in the prompt at about 1,000 characters, prioritising: products and statuses, account standing, then the latest notes.
5. Add a Data-tab button **Copy Mojo page structure**: a sanitised outline of the current Mojo page (tags, key classes, tab names, table headers, label text) with all values replaced by type tokens such as `<text>`, `<number>`, `<date>`. The user pastes it back so we can refine the selectors. Never include raw values.

Acceptance: on the All Products page the CRM summary shows products with statuses, fees and sign-up dates but no IDs; on other pages the summary shows sensible facts or the fallback text; the structure-dump button produces a redacted outline.

### Phase 4: Experimental tool-calling mode (off by default)
Add a setting "Let the model call tools". When on, use Ollama `/api/chat` with a `tools` array and run a loop of at most 3 iterations with these tools: `search_help_centre(query)`, `search_product_terms(product, query)`, `get_crm_snapshot()`, `search_trainer_notes(query)`. The tools execute locally through the same retrieval modules and return redacted, size-capped text. Show each tool call in the debug panel. Add a `npm run replay -- --tools` mode so the same fixtures can be compared against the fixed pipeline on draft quality, correct sources and latency. Do **not** make this the default; report the comparison.

### Phase 5: Speed and polish
Stream the draft into the side panel as it is generated. Pre-warm the model when WhatsApp Web loads. Prompt-size budget enforcement with a visible token estimate in the debug panel. Final README and a one-page user guide.

## 8. Handoff report (after every phase)

Give exactly this, in plain language:
1. **What changed:** files and a one-line summary each.
2. **How to test it:** numbered steps for Mfuneko, covering exact clicks, what he should see, and what a failure looks like.
3. **What I could not verify**, and why.
4. **Decisions I made** that were not specified here.
5. **The commit hash**, and anything that should be reviewed first.

Do not start the next phase. Do not refactor unrelated code. If something in this plan conflicts with what the code actually allows, stop and explain instead of improvising.
