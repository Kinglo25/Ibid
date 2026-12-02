# Ibid

An EU-law Word add-in. It finds the citations in a document's footnotes and parenthesised running
text and shows the official passage (EUR-Lex/CELLAR, CURIA, Commission registers) in the task pane.
Workspaces: `shared` (detection and resolution), `api` (retrieval), `addin` (the pane).
`docs/STATUS.md` is the product as it stands; `docs/HANDOFF.md` is the engineering record, with
the known issues and the next work; `scripts/README.md` explains the real-document checks.

## What everything else serves

A wrong source shown with confidence is worse than a gap the reviewer can see. An ambiguous
citation is reported, never guessed, and nothing is fetched on a candidate. `wrong-source`,
`wrong-document` and `wrong-pinpoint` are the failures that can put a false authority into a legal
document; treat any new one as the most serious result a change can have.

## Commands

    npm run verify        lint, test type-check, every unit test, build. Offline, under a minute.
    npm run answer-key    detection against six hand-read answer keys (753 citations). Seconds.
                          Needs the documents in .samples-cache/.
    npm run corpus        detection over 58 real documents, identifiers checked against CELLAR.
                          Network, about twenty minutes. `-- --offline` takes seconds and checks
                          every identifier already looked up, but skips new ones without saying so.
    npm run word-check    the .docx reader against real Word. Drives Word on Windows through
                          powershell.exe, on the user's desktop — ask before running it.
    npm run dev           API on 127.0.0.1:4000, pane on https://localhost:3000
                          (IBID_API_PORT=4001 npm run dev if 4000 is taken).

One test file, from the repository root:

    node --test shared/test/citation-formats.test.ts          (same shape for api/test)
    node --test --test-name-pattern="<test name>" shared/test/<file>.test.ts
    cd addin && TSX_TSCONFIG_PATH=./tsconfig.test.json node --import tsx --import ./test/setup-dom.ts --test test/<file>.test.ts

To test a change properly, use the `/test-ibid` skill: it decides which of these the change
needs and how to report the result.

## What "done" means here

`npm run verify` passing says the tree is sound. It does not say Ibid works: every defect of
consequence so far was found in a real document after the suite was green. A change to detection,
resolution, retrieval or the pane is done when it has been checked against real documents, and
the report says what was checked, with numbers, and what was not.

## Things that will mislead you

- `addin/test/App.test.tsx` hangs on a large share of runs (HANDOFF, "Known issue: App.test.tsx
  intermittently hangs"). A failing run can grow to ~9 GB and take WSL's memory with it, so run
  verify under a cap: `timeout 600 systemd-run --user --scope -p MemoryMax=4G --quiet npm run verify`. A hang
  or a kill there is that issue, not your change — re-run. A test count from a stalled run is wrong.
- A `todo` test that fails is listed under "✖ failing tests" while the run still passes. It is a
  known gap written down as a test, not a pass and not a regression.
- A note's position in the harness is not its printed footnote number in a converted document:
  Word's footnotes come first, then the notes a conversion left in the body. Answer keys' `n` and
  `.known.json`'s `note` are printed numbers. To point someone at a note, quote a search string.
- The answer keys in `scripts/answer-keys/*.jsonl` were written from the PDF without looking at
  Ibid's output. Never change a key to match what Ibid reports; a genuine correction goes in the
  key's `amended` header with its reason.
- `.known.json` and `scripts/corpus-known.json` entries are gaps accepted after reading the
  document. Don't add one, or write a reason for one, without the user. `--write-known` marks new
  entries `TODO`, and a `TODO` still fails the check.
- `.samples-cache/` holds 65 documents converted by real Word. Rebuilding needs Windows Word and
  does not reproduce the same files the keys were written against. Don't delete it.
- Real documents and anything carrying their text stay out of git. `samples/ibid-demo-docx/` is
  an allow-list; `.accuracy/`, `.corpus-cache/` and `.samples-cache/` are local.
- The resolver tests stub CELLAR. After touching `fetchEurLex`, `loadCellarDocument`,
  `extractLocator` or `extractJudgmentPoint`, check against the live service as HANDOFF
  ("Current verification") describes.
- `shared/src/index.ts` cannot be split with `import './x.ts'`: the tests import `.ts` paths
  directly and only `tsconfig.test.json` allows it (HANDOFF, "Codebase health check").
- In desktop Word only a highlighted selection reaches the pane; a caret alone opens nothing.
  Ask whoever checks by hand to highlight the citation.

## Environment

WSL, against Word for Windows. Word is driven through `powershell.exe`. The pane's real fetch
behaviour is probed with Windows Chrome headless; there is no usable `msedge.exe`. The live
service is on Render (`docs/HOSTING.md`). Push with plain `git push origin` (SSH); `gh` is not
installed.

## Working here

- Preserve uncommitted work you did not make; never reset or discard the worktree wholesale.
- Commit messages follow `git log`: a subject sentence saying what changed and why, then prose.
- A figure written into the docs (test counts, corpus totals) comes from a complete run.
