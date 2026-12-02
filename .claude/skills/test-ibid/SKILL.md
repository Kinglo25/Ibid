---
name: test-ibid
description: Test Ibid properly, not just run the unit tests — pick the checks a change needs (offline suite, hand-read answer keys, the real-document corpus, live retrieval, the pane on a real document), run them, and report what each actually showed. Use when asked to test Ibid or check that a change works, and before calling a change to detection, resolution, retrieval or the pane done.
---

# Test Ibid

The unit tests are written by the same understanding that wrote the code, so they only cover
what someone thought of. Bugs in Ibid have repeatedly turned up in a real document right after
"all tests green". This skill runs the checks a change needs and reports the evidence from each.

## 1. Decide what to run

Read what changed: `git status`, and `git diff` against the last commit, the branch base, or the
range the user names. If the user asked for a full test, run every layer and ask before F.

| What changed | Layers |
|---|---|
| anything | A |
| `shared/src` (detection, resolution) | A, B, C, and E if the pane shows the change |
| `api/src` or `api/server.mjs` (retrieval, the server) | A, D |
| `addin/src` (the pane) | A, E |
| `scripts/corpus-sources.mjs` (reading a .docx) | A, B, C, and ask about F |
| `scripts/answer-key.mjs`, `scripts/corpus.mjs` | A, and the harness that changed |
| docs only | nothing to run; say so |

Before B or C, copy the current reports aside. Both are gitignored and every run overwrites them:

    mkdir -p "$SCRATCH/prev" && cp corpus-report.json answer-key-report.json "$SCRATCH/prev/"

(`$SCRATCH` is the session scratchpad.) After the runs,
`node .claude/skills/test-ibid/compare-reports.mjs "$SCRATCH/prev"` prints every figure that moved.

## 2. The layers

**A. Offline suite.** `timeout 600 systemd-run --user --scope -p MemoryMax=4G --quiet npm run verify`
(under a minute). The cap and the timeout are there because `addin/test/App.test.tsx`
intermittently hangs, the runner has no test timeout, and a failing run can grow to ~9 GB and
take WSL's memory with it. A hang or a kill in that file is
that known issue: re-run, up to twice, and say it happened. Take the test counts from the three
`ℹ tests` lines of a complete run only. A failing `todo` test appears under "✖ failing tests"
while the run passes. Report it as an open gap, not as a pass and not as a regression.

**B. Answer keys.** `npm run answer-key` (seconds). Must exit 0. Report each document's counts
line and every `✖` line.

**C. Corpus.** `npm run corpus -- --offline` first (seconds): it checks every identifier already
looked up, but skips new ones silently. If `citations` or `checked` moved since the last run,
or the change alters how an identifier is derived, run `npm run corpus` with the network. It
takes about twenty minutes, so run it in the background. A `WRONG SOURCE` not in
`scripts/corpus-known.json` fails the run, and it is the most serious result there is.

**D. Live retrieval, through the real server.** The resolver tests stub CELLAR, so a retrieval
change is checked against the live service through the entry point the pane uses:

    npm run build -w shared && npm run build -w api
    IBID_API_PORT=4100 IBID_CACHE_DIR="$SCRATCH/live-cache" node api/server.mjs &
    curl -s --get --data-urlencode 'lookup=<json>' http://127.0.0.1:4100/api/sources

The lookup carries the fields `lookupFor` in `addin/src/ui/App.tsx` sends, e.g.
`{"source":"eur-lex","value":"Regulation (EU) 2016/679, Article 17(1)","celex":"32016R0679","locator":{"kind":"article","start":17,"paragraph":1}}`.
Use real citations from the documents, one for each source family the change touches. Show the
start of the `excerpt` and say whether it is the cited passage. Then restart the server with the
same `IBID_CACHE_DIR` and ask again: the answer should carry a fresh `verifiedAt` in well under a
second (a revalidation, not a download). A Commission decision read cold takes minutes; that is
normal. Stop the server by its port, not with `pkill -f`, which matches your own shell:
`kill $(ss -ltnpH 'sport = :4100' | grep -o 'pid=[0-9]*' | cut -d= -f2)`.

**E. The pane on a real document.** `addin/test/real-documents.test.tsx`, part of A, already
drives the pane with footnotes from real files. For anything a reviewer sees, also do one of
these:
- Give the user a short checklist for Word: which document, the text to search for, what to
  highlight (a caret alone opens nothing in desktop Word), and what should appear. Never a note
  number from the harness: in converted documents it is not the printed footnote number.
- When the question is how the pane's own fetch behaves, probe it in Windows Chrome headless
  against a second Vite (`npx vite --port 3100 --strictPort`, with `IBID_API_PORT` pointing at a
  second API), so the user's own `npm run dev` is untouched:
  `"/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --no-first-run --user-data-dir="%TEMP%\ibid-probe-profile" https://localhost:3100/<probe page>`.
  `--dump-dom` does not wait for slow fetches, so have the probe page POST its results to a small
  collector on 127.0.0.1. Put the page in `addin/public/` and delete it afterwards.

**F. Word agreement.** `npm run word-check -- <file.docx>` drives Word on the user's desktop.
Ask first.

## 3. Rules while testing

- Something a user reaches through the server or the pane is checked there, not only through its
  function's unit test. A tested function the entry point never calls is not a feature: on
  2026-12-02, `createApiHealthCheck` passed its tests while the live `/api/health` never called it.
- Never make a check pass by changing what it checks against. Don't edit the answer keys; don't
  add a `.known.json` or `corpus-known.json` entry, or write a reason for one, without the user.
  Show them the outcome and the note's text instead.
- A known entry that no longer happens fails the run on purpose: a fix has landed. Take that one
  entry out and say which.
- This skill tests. Don't fix code during it unless the user asked; report first.

## 4. Report

Lead with a table, one row per layer: the command, the result (passed, failed, or skipped and
why), the key numbers, and what changed since the last run. Then:

- **Not checked**, and why: layers skipped, citation families not tried live, desktop Word, any
  document outside the corpus.
- **For your eyes**, when there is anything: document, search string, what should appear.
- **Open gaps seen**: `todo` tests that fail, known entries the change touched.

Never sum it up as "all green". Say what was checked against real documents and what was not.
