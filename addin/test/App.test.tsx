import { test, describe, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import App from '../src/ui/App.tsx';
import { installWordStub } from './word-stub.ts';

/**
 * The task pane, rendered. Everything below goes through the browser-preview document that
 * ships in `shared`, so what these tests click through is the same memo the resolver suite
 * asserts against — one fixture, not two that can drift.
 *
 * These cover the wiring the pure `citation-view` tests cannot: that the right citation
 * reaches the right footnote, that confirming one actually changes the pane, and that a
 * confirmation carries to the back-references depending on it.
 */

afterEach(cleanup);

/**
 * Nothing on screen matches — asserted without handing the node to `assert`.
 *
 * `assert.equal(node, null)` inspects the node to depth 1000 when it fails, with custom
 * inspectors switched off, and a happy-dom node reaches the whole window from its own
 * properties. The process grew to 14GB and the kernel killed it, so a one-line failure
 * surfaced as a SIGKILL of the whole file with no message. The markup is what a reader of
 * the failure wants anyway.
 */
const absent = (node: HTMLElement | null, message?: string) => {
  if (node === null) return;
  const markup = node.outerHTML.length > 300 ? `${node.outerHTML.slice(0, 300)}…` : node.outerHTML;
  assert.fail(`${message ? `${message}: ` : ''}expected nothing, found ${markup}`);
};

/**
 * The pane's default stub returns no documents, so every retrieval state below the 'empty'
 * one went unexercised — including the note that tells a lawyer the passage in front of
 * them is not English. That note is the whole of the current French policy: where no
 * English version was ever published, Ibid shows the authentic French and says why. It is
 * the one thing that must not silently regress, because the failure mode is a reader
 * assuming they are looking at something they are not.
 */
const originalFetch = globalThis.fetch;
const servingDocuments = (documents: unknown[]) => {
  globalThis.fetch = (() => Promise.resolve({
    ok: true, status: 200, json: () => Promise.resolve({ documents }),
  } as Response)) as typeof fetch;
};
afterEach(() => { globalThis.fetch = originalFetch; });

const frenchJudgment = {
  title: 'Case C-280/19', source: 'CURIA', url: 'https://eur-lex.europa.eu/x',
  excerpt: '30 Par lettre du 24 juin 2016, l\u2019ERCEA a confirm\u00e9 sa position.',
  language: 'fr' as const,
};

const findChip = async (label: string) => {
  const chips = await screen.findAllByRole('button', { name: (name) => name.trim() === label });
  return chips;
};

/**
 * The document has been read and the pane has rendered it.
 *
 * The footnote index used to be what these waited on. It is no longer always there — it
 * appears when a citation needs a decision and otherwise is not rendered at all — so they
 * wait on the status line instead, which is what the pane says once it holds a document and
 * is what was really being waited for.
 */
const paneReady = () => screen.findByText(/footnotes? ready for review\./);

/** The list defaults to what needs a decision; resolved citations live behind the toggle. */
const showEveryFootnote = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: /Show all/ }));
};

describe('the pane, rendered', () => {
  test('reads the preview document when Word is not there', async () => {
    const user = userEvent.setup();
    render(<App />);
    await showEveryFootnote(user);
    // Footnote 1 is the GDPR cited in full; its chip is the act itself.
    assert.ok(await screen.findByRole('button', { name: /Regulation \(EU\) 2016\/679/ }));
    // ...and the memo runs all the way to its back-references, so the whole document was
    // read rather than just its opening.
    assert.equal((await findChip('Ibid.')).length, 1);
    assert.equal((await findChip('Supra note 14')).length, 1);
  });

  test('lists only what needs a decision, until asked for everything', async () => {
    // The reason the pane changed shape. A brief with a hundred footnotes has a handful
    // that need a person, and listing all hundred buries them.
    const user = userEvent.setup();
    render(<App />);

    // "Schrems" is ambiguous and "Post Danmark" undefined, so both must be listed...
    assert.ok(await screen.findByRole('button', { name: /Schrems \?/ }));
    assert.ok(await screen.findByRole('button', { name: /Post Danmark \?/ }));
    // ...while a citation that resolved cleanly is not competing for attention.
    absent(screen.queryByRole('button', { name: /Regulation \(EU\) 2016\/679/ }));

    await showEveryFootnote(user);
    assert.ok(await screen.findByRole('button', { name: /Regulation \(EU\) 2016\/679/ }));
  });

  test('says how many footnotes are still outstanding', async () => {
    render(<App />);
    await screen.findByRole('heading', { name: 'Needs review' });
    // The memo leaves exactly two: the ambiguous "Schrems" and the undefined "Post Danmark".
    const count = await screen.findByText('2', { selector: '.count' });
    assert.ok(count);
  });

  test('a resolved back-reference says which footnote it was read from', async () => {
    // Footnote 20 is a bare `Ibid.`; footnote 19 is `Supra note 14`. Selecting each has to
    // show provenance naming the footnote it read, not a generic "stated in this footnote".
    const user = userEvent.setup();
    render(<App />);
    await showEveryFootnote(user);

    const [supra] = await findChip('Supra note 14');
    await user.click(supra);
    await screen.findByText('Read from footnote 14, which this reference names.');

    const [ibid] = await findChip('Ibid.');
    await user.click(ibid);
    await screen.findByText('Read as the authority cited immediately before it, in footnote 19.');
  });

  test('an ambiguous citation offers its candidates instead of a source', async () => {
    // Footnote 12's "Schrems" matches both Schrems judgments, which the memo cites in full.
    const user = userEvent.setup();
    render(<App />);

    const [schrems] = await findChip('Schrems ?');
    await user.click(schrems);
    await screen.findByText(/could refer to more than one authority/);
    assert.equal(screen.getAllByRole('button', { name: 'Use this' }).length, 2);
  });

  test('confirming an ambiguous citation resolves it and says who decided', async () => {
    const user = userEvent.setup();
    render(<App />);

    const [schrems] = await findChip('Schrems ?');
    await user.click(schrems);
    const [firstCandidate] = await screen.findAllByRole('button', { name: 'Use this' });
    await user.click(firstCandidate);

    await screen.findByText('Confirmed by you for this document.');
    await waitFor(() => absent(screen.queryByRole('button', { name: 'Use this' })));
  });

  describe('the language of the passage', () => {
    test('a French passage is shown in French and says so', async () => {
      // What the reviewer must never do is read this as English. No translator is
      // configured, so the authentic text is what there is - labelled, not disguised.
      servingDocuments([frenchJudgment]);
      const user = userEvent.setup();
      render(<App />);
      await showEveryFootnote(user);
      await user.click((await findChip('Ibid.'))[0]);

      // Not "published only in French": the English can be a summary without the paragraph, or
      // one that EUR-Lex failed to deliver.
      await screen.findByText('This is the official French text: EUR-Lex gave no English text to show this passage from.');
      assert.ok(screen.getByText(/Par lettre du 24 juin 2016/));
    });

    test('the published English text is shown with no note at all', async () => {
      // The case that needs no explaining. A note here would be noise on every citation.
      servingDocuments([{ ...frenchJudgment, language: 'en', excerpt: '40 Nor is that retention of data...' }]);
      const user = userEvent.setup();
      render(<App />);
      await showEveryFootnote(user);
      await user.click((await findChip('Ibid.'))[0]);

      await screen.findByText(/Nor is that retention of data/);
      absent(screen.queryByText(/official French text/));
    });

    test('a machine translation is marked as not authentic and links to the French', async () => {
      // Unreachable today - no translator is wired - but this is the path that opens the
      // moment one is, and a translation presented as the authority is the worst outcome
      // the feature can produce.
      servingDocuments([{ ...frenchJudgment, language: 'en', excerpt: '30 By letter of 24 June 2016...',
        translation: { from: 'fr', officialUrl: 'https://eur-lex.europa.eu/official-fr' } }]);
      const user = userEvent.setup();
      render(<App />);
      await showEveryFootnote(user);
      await user.click((await findChip('Ibid.'))[0]);

      await screen.findByText(/this is not the authentic text/);
      const link = screen.getByRole('link', { name: 'Open the official version' });
      assert.equal(link.getAttribute('href'), 'https://eur-lex.europa.eu/official-fr');
      absent(screen.queryByText(/official French text/));
    });
  });

  /**
   * Whether the passage is the one that was cited.
   *
   * The resolver can retrieve the right judgment and still fail to find the paragraph
   * inside it — the markup conventions are not exhausted — and what it shows then is the
   * document's opening. On screen, under a citation naming a paragraph, that is
   * indistinguishable from the answer unless the pane says which one it is.
   */
  describe('what the passage is', () => {
    const wouters = {
      title: 'Wouters and Others, C-309/99', source: 'CURIA', url: 'https://eur-lex.europa.eu/x',
      locator: 'Point 46', language: 'en' as const,
    };

    test('the document opening is labelled as not being the cited paragraph', async () => {
      servingDocuments([{ ...wouters, passage: 'opening',
        excerpt: 'Avis juridique important | 61999J0309 Judgment of the Court of 19 February 2002...' }]);
      const user = userEvent.setup();
      render(<App />);
      await showEveryFootnote(user);
      await user.click((await findChip('Ibid.'))[0]);

      await screen.findByText(/Point 46 could not be located in the retrieved text/);
    });

    test('the cited paragraph carries no such note', async () => {
      servingDocuments([{ ...wouters, passage: 'cited',
        excerpt: '46 According to settled case-law, in the field of competition law...' }]);
      const user = userEvent.setup();
      render(<App />);
      await showEveryFootnote(user);
      await user.click((await findChip('Ibid.'))[0]);

      await screen.findByText(/According to settled case-law/);
      absent(screen.queryByText(/could not be located/));
    });

    /**
     * The Reports published this order as a summary and EUR-Lex holds nothing else, so
     * "could not be located" would send the reviewer hunting a paragraph that is not there
     * to find — and one of them did exactly that, and was told by a chatbot that EUR-Lex was
     * broken. The grounds are real and CURIA has them, which is the only reason this case is
     * worth separating from an ordinary miss: it ends with a link instead of a shrug.
     */
    test('a summary publication says so, and links to the full text on CURIA', async () => {
      servingDocuments([{
        title: 'Intel v Commission, T-457/08 R (order)', source: 'CURIA',
        url: 'https://eur-lex.europa.eu/x', locator: 'Point 87', language: 'en' as const,
        passage: 'summary', fullTextUrl: 'https://curia.europa.eu/juris/liste.jsf?language=en&num=T-457%2F08%20R',
        excerpt: 'Order of the President of the Court of First Instance of 27 January 2009...',
      }]);
      const user = userEvent.setup();
      render(<App />);
      await showEveryFootnote(user);
      await user.click((await findChip('Ibid.'))[0]);

      await screen.findByText(/EUR-Lex holds only the published summary/);
      absent(screen.queryByText(/could not be located/));
      const curia = screen.getByRole('link', { name: 'CURIA' });
      assert.equal(curia.getAttribute('href'), 'https://curia.europa.eu/juris/liste.jsf?language=en&num=T-457%2F08%20R');
    });
  });
});

/**
 * Warming the sources at document open.
 *
 * The pane knows every citation in the document before the reviewer clicks anything, so
 * waiting for a click before asking EUR-Lex for any of it makes the first inspection of
 * every authority a cold retrieval. These assert the two halves of doing it earlier: that
 * the work actually starts and is reported honestly, and that it stays one request at a
 * time and stops when the document goes away.
 */
describe('warming the sources at document open', () => {
  const gdpr = 'Regulation (EU) 2016/679, Article 15.';
  const googleSpain = 'Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD, C-131/12, ECLI:EU:C:2014:317, paras 80-82.';
  const again = 'Google Spain, para. 81.';

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  /** Records every lookup the pane sends, and how many were open at once. */
  const recordingFetch = (documents: unknown[] = []) => {
    const lookups: string[] = [];
    let inFlight = 0;
    let peak = 0;
    globalThis.fetch = ((url: string) => {
      lookups.push(String(url));
      inFlight += 1;
      peak = Math.max(peak, inFlight);
      return Promise.resolve({
        ok: true,
        status: 200,
        json: () => { inFlight -= 1; return Promise.resolve({ documents }); },
      } as unknown as Response);
    }) as typeof fetch;
    return { lookups, peak: () => peak };
  };

  test('retrieves each distinct authority once, and says how far it has got', async () => {
    // Three footnotes, two authorities: the second Google Spain citation is the same
    // document at a different pinpoint, and the resolver now caches the document itself, so
    // warming it twice would be retrieving one judgment twice.
    const recorded = recordingFetch([{ title: 'x', excerpt: 'y', url: 'https://example.test/x', source: 'EUR-Lex' }]);
    word = installWordStub([gdpr, googleSpain, again]);
    render(<App />);

    await screen.findByText('Retrieved all 2 sources.');
    assert.equal(recorded.lookups.length, 2, `expected two lookups, saw ${recorded.lookups.length}`);
    assert.ok(recorded.lookups.some((url) => url.includes('32016R0679')));
    assert.ok(recorded.lookups.some((url) => url.includes('62012CJ0131')));
  });

  test('sends nothing but the citation identifier, exactly as a click does', async () => {
    // The guarantee in docs/DATA-FLOW.md. Warming happens without the reviewer asking for
    // it, so it is the path most worth checking never grew a field: the footnote's text and
    // the prose around the citation are on the object in memory and must not be on the wire.
    const recorded = recordingFetch();
    word = installWordStub([googleSpain]);
    render(<App />);

    await screen.findByText(/Retrieved/);
    const sent = JSON.parse(decodeURIComponent(recorded.lookups[0].split('lookup=')[1]));
    assert.deepEqual(Object.keys(sent).sort(), [
      'caseName', 'caseNumber', 'celex', 'documentType', 'ecli', 'locator', 'paragraphs', 'source', 'value',
    ]);
    assert.equal(sent.celex, '62012CJ0131');
    // The footnote as written, and the prose around the citation, are on the object the
    // pane holds. Neither may be on the wire.
    assert.ok(!recorded.lookups[0].includes('Judgment%20of%2013%20May'));
    assert.equal(sent.context, undefined);
  });

  test('and nothing but the identifiers where a joined case sends more than one', async () => {
    // The key set above is the one an ordinary citation produces. A joined case carries the
    // group's other CELEX identifiers as well, and that field is the whole of what it adds:
    // a tenth identifier, not a tenth kind of thing. Asserted separately because
    // `JSON.stringify` drops an absent field — the test above would go on passing whatever a
    // joined-case lookup put on the wire.
    const recorded = recordingFetch();
    word = installWordStub(['Joined Cases C-293/12 Digital Rights Ireland and C-594/12 Seitlinger and Others, para. 65.']);
    render(<App />);

    await screen.findByText(/Retrieved/);
    const sent = JSON.parse(decodeURIComponent(recorded.lookups[0].split('lookup=')[1]));
    assert.deepEqual(Object.keys(sent).sort(), [
      'alternativeCelexes', 'caseName', 'caseNumber', 'celex', 'documentType', 'locator', 'paragraphs', 'source', 'value',
    ]);
    assert.deepEqual(sent.alternativeCelexes, ['62012CJ0594']);
    assert.equal(sent.context, undefined);
  });

  test('one request at a time, never a burst', async () => {
    // A burst of concurrent fetches is the fingerprint anti-bot protection reacts to, and
    // being a well-behaved identifiable client is part of what this tool claims.
    const recorded = recordingFetch();
    word = installWordStub([gdpr, googleSpain, 'Directive 2002/58/EC, Article 15.']);
    render(<App />);

    await screen.findByText('Retrieved all 3 sources.');
    assert.equal(recorded.peak(), 1, 'the queue must never have two lookups open together');
  });

  test('a citation already warmed opens without a retrieval state', async () => {
    // The point of starting early: by the time the cursor lands on it, the passage is here.
    recordingFetch([{ title: 'Google Spain', excerpt: 'The passage.', url: 'https://example.test/x', source: 'CURIA' }]);
    word = installWordStub([googleSpain]);
    render(<App />);
    await screen.findByText('Retrieved all 1 sources.');

    word.putCursorOn(0);
    await screen.findByText('The passage.');
    absent(screen.queryByText('Retrieving the official source passage…'),
      'nothing already in hand should show a loading state on its way to the screen');
  });

  test('the browser preview warms nothing, because nobody opened a document', async () => {
    // The sample memo's citations are real, so warming them would be real requests to a
    // public service on behalf of someone who is only looking at a demo.
    const recorded = recordingFetch();
    render(<App />);
    await screen.findByRole('button', { name: /Show all/ });
    assert.deepEqual(recorded.lookups, []);
  });
});

/**
 * A Commission decision the server already holds, answered at once and confirmed afterwards.
 *
 * Confirming first is what made a second look at a decision slow: the `304` itself is quick,
 * but it waits for a turn at the server's one-at-a-time wire, once for every decision in the
 * case. These pin the three things that make answering first safe — the reviewer is told a
 * check is coming, a changed decision replaces the passage and says so, and the check never
 * pushes back a passage the reviewer has not been shown yet.
 */
describe('a decision answered from what the server holds', () => {
  const intel = 'AT.37990, EC Decision of 13 May 2009, para. 1000.';
  const googleSpain = 'Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD, C-131/12, ECLI:EU:C:2014:317, paras 80-82.';

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  const decision = (excerpt: string, extra: Record<string, unknown> = {}) => ({
    title: 'AT.37990', source: 'European Commission', url: 'https://ec.europa.eu/competition/37990.pdf',
    excerpt, passage: 'cited', locator: 'Paragraph 1000', verifiedAt: '2026-09-01T10:00:00.000Z', ...extra,
  });

  /** Answers a held lookup and its confirmation differently, and records which was asked. */
  const commissionFetch = (confirmed: ReturnType<typeof decision>, respond: (url: string) => Promise<unknown[]> | undefined = () => undefined) => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(String(url));
      const documents = await (respond(String(url))
        ?? Promise.resolve(String(url).includes('confirm=later')
          ? [decision('(1000) The held passage.', { confirmation: 'pending' })]
          : [confirmed]));
      return { ok: true, status: 200, json: () => Promise.resolve({ documents }) } as unknown as Response;
    }) as typeof fetch;
    return urls;
  };

  test('is shown at once, says a check is coming, and is replaced by what the Commission now publishes', async () => {
    // The confirmation is held back until the held answer has been seen, which over a real
    // network it always is: the confirmation is a second request, and waits its turn.
    let releaseConfirmation: () => void = () => undefined;
    const confirmationSent = new Promise<void>((resolve) => { releaseConfirmation = resolve; });
    const republished = decision('(1000) The republished passage.', { verifiedAt: new Date().toISOString() });
    const urls = commissionFetch(republished, (url) =>
      url.includes('confirm=later') ? undefined : confirmationSent.then(() => [republished]));
    word = installWordStub([intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('(1000) The held passage.');
    await screen.findByText(/Verified against the Commission on 1 September( 2026)? at \d\d:\d\d; checking for changes/);

    releaseConfirmation();
    await screen.findByText('(1000) The republished passage.');
    assert.ok(screen.getByText(/has published a different version of this decision since Ibid last read it/));
    absent(screen.queryByText(/checking for changes/), 'the check is over, so it no longer says one is coming');
    assert.equal(urls.length, 2);
    assert.ok(urls[0].includes('confirm=later'), 'the reviewer is answered from what is held');
    assert.ok(!urls[1].includes('confirm=later'), 'and the second request is the confirmation');
  });

  test('a confirmation that finds nothing changed updates only the date', async () => {
    const urls = commissionFetch(decision('(1000) The held passage.', { verifiedAt: new Date().toISOString() }));
    word = installWordStub([intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('(1000) The held passage.');
    await screen.findByText(/^Verified against the Commission at \d\d:\d\d$/);
    absent(screen.queryByText(/published a different version/), 'a 304 is not announced as a change');
    assert.equal(urls.length, 2);
  });

  test('a confirmation that cannot be sent stops saying a check is coming', async () => {
    // Nothing will ask again, so "checking for changes" left on screen would be a promise
    // the pane does not keep. The passage stays, with the date it really was last confirmed.
    commissionFetch(decision('(1000) unused'), (url) =>
      url.includes('confirm=later') ? undefined : Promise.reject(new TypeError('Failed to fetch')));
    word = installWordStub([intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText(/^Verified against the Commission on 1 September( 2026)? at \d\d:\d\d$/);
    assert.ok(screen.getByText('(1000) The held passage.'));
    absent(screen.queryByText(/published a different version/));
  });

  test('a footnote citing three passages "et seq." shows each, and says what is not shown', async () => {
    // Footnote 28 of the Commission's 2026 draft merger guidelines, as it was reported: the
    // pane showed recital 189 as the whole of a footnote citing 189, 1324 and 1398.
    const urls = commissionFetch(decision('unused'), () => Promise.resolve([decision(
      '(189) The Notifying Parties submit.\n\n…\n\n(1324) First, the market investigation.',
      { unlocated: ['1398'] },
    )]));
    word = installWordStub(['See, e.g., Case M.8713 – Tata Steel/thyssenkrupp/JV, paragraphs 189 et seq., 1324 et seq. and 1398 et seq.']);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('(189) The Notifying Parties submit.');
    assert.ok(screen.getByText('(1324) First, the market investigation.'), 'a passage of its own, not run into the first');
    assert.ok(screen.getByText('Paragraph 1398 is not in the retrieved text; the other paragraphs cited are shown.'));
    assert.ok(screen.getByText('Cited “et seq.”: paragraphs 189 and 1324 are shown, not the paragraphs after each.'));
    const sent = JSON.parse(decodeURIComponent(urls[0].split('lookup=')[1]));
    assert.deepEqual(sent.paragraphs, [189, 1324, 1398], 'all three reach the server');
    assert.equal(sent.following, undefined, '"et seq." stays in the pane');
  });

  test('a case number that is another case shows the case named, warns first, and links it', async () => {
    // Footnote 33 of the Commission's 2026 draft merger guidelines.
    // Ball/Rexam publishes two decisions, and the warning belongs to the citation, not to each.
    const mismatch = { cited: 'M.7967', citedTitle: 'APAX PARTNERS / NEUBERGER BERMAN / ENGINEERING', name: 'Ball/Rexam', caseNumber: 'M.7567' };
    const urls = commissionFetch(decision('unused'), () => Promise.resolve([
      decision('Decision - web publication of 15 January 2016, published by the Commission.', {
        title: 'M.7567 – BALL / REXAM', url: 'https://ec.europa.eu/competition/mergers/cases/decisions/m7567_4959_3.pdf', passage: undefined, numberMismatch: mismatch,
      }),
      decision('Decision - web publication of 17 June 2016, published by the Commission.', {
        title: 'M.7567 – BALL / REXAM', url: 'https://ec.europa.eu/competition/mergers/cases/decisions/m7567_5294_5.pdf', passage: undefined, numberMismatch: mismatch,
      }),
    ]));
    word = installWordStub(['See, e.g., Case M.7967 – Ball/Rexam.']);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText(/17 June 2016/);
    const [warning, ...more] = screen.getAllByRole('alert');
    assert.equal(more.length, 0, 'said once, not once per decision');
    assert.match(warning.textContent ?? '', /^Case number corrected\. The footnote cites M\.7967, .* is M\.7567, and that is the case shown here\.$/);
    assert.equal(screen.getAllByRole('link', { name: 'M.7567 – BALL / REXAM' }).length, 2);
    assert.equal(screen.getByRole('link', { name: 'Open official source' }).getAttribute('href'),
      'https://competition-cases.ec.europa.eu/cases/M.7567', 'the register page of the case shown, not of Apax Partners');
    const sent = JSON.parse(decodeURIComponent(urls[0].split('lookup=')[1]));
    assert.equal(sent.caseName, 'Ball/Rexam', 'the name travels with the number, so the server can check one against the other');
  });

  test('an Opinion the footnote calls a judgment is shown as what it is', async () => {
    // Footnote 460 of the Commission's 2026 draft merger guidelines. The resolver fetches the
    // document the ECLI names and reports that its heading makes it an Opinion.
    commissionFetch(decision('unused'), () => Promise.resolve([{
      title: 'Superleague v FIFA, C-333/21 (opinion)', source: 'CURIA',
      url: 'https://publications.europa.eu/resource/ecli/ECLI%3AEU%3AC%3A2022%3A993',
      excerpt: '251 The Advocate General says this.', passage: 'cited', locator: 'Point 251',
      verifiedAt: '2026-09-17T10:00:00.000Z', documentType: 'opinion',
    }]));
    word = installWordStub(['Judgment of 15 December 2002, Superleague v FIFA, C-333/21, EU:C:2022:993, paragraph 251.']);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('251 The Advocate General says this.');
    // Two things wrong with how the footnote wrote it, each said once: the year, which the
    // ECLI contradicts, and the kind of document, which the retrieved heading does.
    assert.deepEqual(screen.getAllByRole('alert').map((alert) => alert.textContent), [
      'The footnote dates this 15 December 2002, but its ECLI (EU:C:2022:993) is of 2022 — check the date and the ECLI.',
      'The footnote calls this a judgment, but the document its ECLI names is an Advocate General’s Opinion, and that is what is shown here.',
    ]);
    assert.ok(screen.getByRole('link', { name: 'Superleague v FIFA, C-333/21 (opinion)' }));
  });

  test('a judgment opened for an Opinion whose ECLI is another case\'s is shown under its date', async () => {
    // Footnote 14 of a real reply to the Article 102 consultation. The date is right and the ECLI
    // is wrong; the judgment of 2022 came up under the number, and nothing on screen said so.
    commissionFetch(decision('unused'), () => Promise.resolve([{
      title: 'Servizio Elettrico Nazionale and Others, C-377/20', source: 'CURIA',
      url: 'https://publications.europa.eu/resource/celex/62020CJ0377',
      excerpt: '48 The judgment says this.', passage: 'cited', locator: 'Point 48', verifiedAt: '2026-12-30T10:00:00.000Z',
      documentDate: '2022-05-12', ecliOfAnotherCase: { ecli: 'ECLI:EU:C:2024:726', named: ['C-48/22 P'] },
    }]));
    word = installWordStub(['Opinion of 9 December 2021, Servizio Elettrico Nazionale, C-377/20, EU:C:2024:726, paragraph 48.']);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('48 The judgment says this.');
    assert.deepEqual(screen.getAllByRole('alert').map((alert) => alert.textContent), [
      'The footnote dates this 9 December 2021, but its ECLI (EU:C:2024:726) is of 2024 — check the date and the ECLI.',
      "The footnote's ECLI (EU:C:2024:726) is that of Case C-48/22 P. The passage shown is from Case C-377/20, which the footnote names by its number and its name — correct the ECLI.",
      'This is cited with the date 9 December 2021, but the document shown is dated 12 May 2022. A case can be decided more than once under one number — check that this is the decision cited.',
    ]);
  });

  test('waits for the sources the reviewer has not been shown yet', async () => {
    // Google Spain is being warmed and has not come back. The Intel passage is already on
    // screen, dated, so its confirmation is the request that waits.
    let releaseWarming: (documents: unknown[]) => void = () => undefined;
    const warmingDone = new Promise<unknown[]>((resolve) => { releaseWarming = resolve; });
    const urls = commissionFetch(decision('(1000) The held passage.'), (url) =>
      url.includes('62012CJ0131') ? warmingDone : undefined);
    word = installWordStub([googleSpain, intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(1);
    await screen.findByText('(1000) The held passage.');
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(urls.filter((url) => url.includes('AT.37990') && !url.includes('confirm=later')).length, 0,
      'no confirmation while warming is still out');

    releaseWarming([{ title: 'Google Spain', excerpt: 'The passage.', url: 'https://example.test/x', source: 'CURIA' }]);
    await waitFor(() => assert.equal(
      urls.filter((url) => url.includes('AT.37990') && !url.includes('confirm=later')).length, 1));
  });
});

/**
 * An answer that arrives after the reviewer has moved on.
 *
 * A Commission decision read cold took 207s and 224s against the draft merger guidelines, so
 * this is the ordinary case rather than a race: the reviewer does not wait on one footnote for
 * four minutes. Neither citation below carries a CELEX, so nothing is warmed and every request
 * is one a selection made.
 */
describe('an answer that arrives after the reviewer has moved on', () => {
  const linkedIn = 'Case M.8124 – Microsoft / LinkedIn, paragraph 350.';
  const intel = 'AT.37990, EC Decision of 13 May 2009, para. 1000.';

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  const passage = (excerpt: string) => [{ title: 'Decision', source: 'European Commission', url: `https://ec.europa.eu/${excerpt.length}.pdf`, excerpt, passage: 'cited' }];

  /** LinkedIn answers when released; Intel at once. Records every LinkedIn request sent. */
  const slowLinkedIn = () => {
    let settle: { resolve: (documents: unknown[]) => void; reject: (error: Error) => void } = { resolve: () => undefined, reject: () => undefined };
    const answer = new Promise<unknown[]>((resolve, reject) => { settle = { resolve, reject }; });
    const linkedInRequests: string[] = [];
    globalThis.fetch = (async (url: string) => {
      const slow = String(url).includes('M.8124');
      if (slow) linkedInRequests.push(String(url));
      const documents = await (slow ? answer : Promise.resolve(passage('(1000) The Intel passage.')));
      return { ok: true, status: 200, json: () => Promise.resolve({ documents }) } as unknown as Response;
    }) as typeof fetch;
    return { settle, linkedInRequests };
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 50));

  test('stays with the citation it was asked for, and is there on going back', async () => {
    const { settle, linkedInRequests } = slowLinkedIn();
    word = installWordStub([linkedIn, intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Retrieving the official source passage…');
    word.putCursorOn(1);
    await screen.findByText('(1000) The Intel passage.');

    settle.resolve(passage('(350) The LinkedIn passage.'));
    await settled();
    assert.ok(screen.getByText('(1000) The Intel passage.'), 'the passage for the footnote the cursor is on stays');
    absent(screen.queryByText('(350) The LinkedIn passage.'), 'not replaced by an answer to another footnote');
    assert.ok(screen.getByText('Footnote 2 context'));

    word.putCursorOn(0);
    await screen.findByText('(350) The LinkedIn passage.');
    assert.equal(linkedInRequests.length, 1, 'held when it arrived, so going back sends nothing');
  });

  test('a failure arriving late is not shown under another footnote', async () => {
    const { settle } = slowLinkedIn();
    word = installWordStub([linkedIn, intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Retrieving the official source passage…');
    word.putCursorOn(1);
    await screen.findByText('(1000) The Intel passage.');

    settle.reject(new TypeError('Failed to fetch'));
    await settled();
    assert.ok(screen.getByText('(1000) The Intel passage.'));
    absent(screen.queryByText(/could not/));
  });

  test('coming back before it arrives waits for the same request', async () => {
    const { settle, linkedInRequests } = slowLinkedIn();
    word = installWordStub([linkedIn, intel]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Retrieving the official source passage…');
    word.putCursorOn(1);
    await screen.findByText('(1000) The Intel passage.');
    word.putCursorOn(0);
    await screen.findByText('Retrieving the official source passage…');

    settle.resolve(passage('(350) The LinkedIn passage.'));
    await screen.findByText('(350) The LinkedIn passage.');
    assert.equal(linkedInRequests.length, 1, 'every decision in the case is not queued for download twice');
  });
});

test('a server that cannot be reached is said to be unreachable, not the source', async () => {
  // Observed in Word with the dev server stopped and the pane still open: every citation not
  // already retrieved read "The source could not be retrieved", a claim about the authority
  // made when nothing had been asked of EUR-Lex at all.
  globalThis.fetch = (() => Promise.reject(new TypeError('Failed to fetch'))) as typeof fetch;
  const word = installWordStub(['AT.37990, EC Decision of 13 May 2009, para. 1000.']);
  try {
    render(<App />);
    await paneReady();
    word.putCursorOn(0);
    await screen.findByText('Ibid could not reach its server, so nothing was retrieved. Open the official record below.');
    absent(screen.queryByText(/The source could not be retrieved/));
  } finally {
    word.remove();
  }
});

/**
 * The pane with a cursor, which is how it is actually used.
 *
 * A reviewer works from the document and asks the pane about the citation in front of them.
 * These drive a caret between footnotes through the Word stub and assert what is on screen,
 * which is the behaviour the browser-preview tests above structurally cannot reach.
 */
describe('following the cursor', () => {
  const googleSpain = 'Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD, C-131/12, ECLI:EU:C:2014:317, paras 80-82.';
  const crossReference = 'See paragraph 12 above.';

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  test("a footnote carrying Word's reference mark still knows what Ibid. means", async () => {
    // Found by opening back-reference-test.docx in Word, and invisible to every fixture in
    // this repository: `Footnote.body.text` opens with the mark that draws the note's
    // number (U+0002), which is not whitespace and so survives `trim`. `Ibid.` is
    // recognised only at the start of a footnote, so the mark sat between the anchor and
    // the word — and every back-reference in a real document silently became no citation at
    // all, while `Ibidem` was reported as a short form the document never defines.
    const mark = String.fromCharCode(2);
    word = installWordStub([mark + googleSpain, mark + 'Ibid., para. 97.']);
    render(<App />);
    await paneReady();

    word.putCursorOn(1);
    await screen.findByText('Ibid.', { selector: '.selected-citation' });
    // And the mark is not on screen either: an exact match here fails if it survived.
    await screen.findByText('Ibid., para. 97.');
  });

  test('no footnote list while the cursor is being followed', async () => {
    // On a real Commission decision the index is a hundred and twelve entries, and it stood
    // between the reviewer and the one panel they wanted. Three entries were already enough
    // to push the source off the screen. Where the pane answers about the cursor, the list
    // is a second place to read the same document from.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();
    // Word answers the handler registration on its own schedule, which can land after the
    // document is read — so wait for the pane to say it is following before asserting what
    // following hides.
    await screen.findByText(/Highlight a citation in your document/);

    absent(screen.queryByRole('heading', { name: 'Needs review' }));
    absent(screen.queryByRole('button', { name: /Show all/ }));
    // The pane still answers about the cursor, which is the whole point of removing it.
    word.putCursorOn(0);
    await screen.findByText('ECLI:EU:C:2014:317', { selector: '.selected-citation' });
  });

  test('what is outstanding is said in one line rather than listed', async () => {
    // That anything is waiting at all is not something the cursor can tell a reviewer —
    // without this they move through the document and finish believing every citation
    // resolved. The line names the footnotes, so finding them is not a walk through the
    // whole document either.
    word = installWordStub([googleSpain, 'See Akzo Nobel, para. 40.']);
    render(<App />);
    await paneReady();

    await screen.findByText('Footnote 2 still needs a decision.');
    absent(screen.queryByRole('heading', { name: 'Needs review' }), 'said, not listed');
  });

  test('the list is still the whole pane where the cursor cannot be followed', async () => {
    // The browser preview, and any Word build whose selection events do not register. There
    // the list is the only route to a citation, so removing it would leave nothing at all.
    render(<App />);
    await screen.findByRole('heading', { name: 'Needs review' });
    assert.ok(await screen.findByRole('button', { name: /Show all/ }));
  });

  test('landing on a citation opens it without being asked', async () => {
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByRole('heading', { name: 'Source' });
    await screen.findByText('ECLI:EU:C:2014:317', { selector: '.selected-citation' });
  });

  test('moving the cursor to a footnote without a citation clears the source', async () => {
    // Otherwise the only thing on screen describes a footnote the reviewer has left, which
    // is worse with the index collapsed than it was with a list to re-orient against.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByRole('heading', { name: 'Source' });

    word.putCursorOn(1);
    await screen.findByRole('heading', { name: 'No citation selected' });
  });

  test('a footnote whose body Word will not name is found by the paragraph the caret is in', async () => {
    // The build this was written for: a caret inside a long footnote of a converted
    // decision, with a hundred characters of it selected, reported as being in no footnote
    // at all. `parentBody` said the document, the reference-mark route said nothing, and the
    // pane concluded the reviewer had left the footnotes entirely — leaving the previous
    // footnote's source up as the answer. The paragraph is the smaller, more local claim.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.putCursorInFootnoteParagraph(0);
    await screen.findByText('Footnote 1 context');
    assert.equal(word.documentTextLoads(), 0, 'and still without reading the whole document');
  });

  test('one citation picked out of a footnote holding several names that footnote', async () => {
    // A reviewer with seven citations in one footnote selects the one they want. Word calls
    // the parent body the section, reports no reference mark, and hands back the fragment —
    // 122 characters that are plainly the footnote's own opening words.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.selectWithinFootnote(0, 60);
    await screen.findByText('Footnote 1 context');
  });

  test('a fragment Word spells differently from the footnote it came from still matches', async () => {
    // The failure this was written for. Every route that worked compared a body's text to a
    // body's text; this is the only one comparing a `Range` to a `Body`, and Word need not
    // spell them alike — a hyperlinked ECLI, a non-breaking hyphen holding a case number
    // together across a line break, the footnote's own numbering mark. So identity rests on
    // letters and digits, not on how Word chose to punctuate them.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.selectWithinFootnote(0, 60, (text) => `\u0002 ${text.replace(/-/g, '\u2011').replace(/, /g, ',\u00a0')}`);
    await screen.findByText('Footnote 1 context');
  });

  test('a footnote a selection was dragged across is read back out of the selection', async () => {
    // What a reviewer actually did: swept the cursor over a long multi-citation footnote in
    // a decision converted from PDF. Word named the parent body the section, handed back
    // more text than the footnote holds, and offered body paragraphs for it — so every route
    // that asks what the caret is inside failed, and the pane left the previous footnote's
    // source standing as though it were the answer. A selection that contains a footnote
    // identifies it just as well as one contained by it.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.dragAcrossFootnote(0);
    await screen.findByText('Footnote 1 context');
  });

  test('a section the cursor turns out to be in is not read either', async () => {
    // A section of a decision converted from PDF is the decision. Skipping only `MainDoc`
    // meant the one cursor position that reports a section paid the whole cost the rest of
    // this function exists to avoid, on every movement of the caret.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.dragAcrossFootnote(0);
    await screen.findByText('Footnote 1 context');

    assert.equal(word.documentTextLoads(), 0, 'a section is as expensive to read as the document');
  });

  test('a short footnote swallowed by a long selection is not claimed as the answer', async () => {
    // The containing direction is the dangerous one. This document has 148 footnotes whose
    // text duplicates another's, and the short ones — `Ibid.`, a bare cross-reference — sit
    // inside almost any long passage. Matching on one would answer confidently with a
    // footnote the reviewer had not gone anywhere near.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.dragAcrossFootnote(1);
    await screen.findByRole('heading', { name: 'No citation selected' });
  });

  test('a selection holding two footnotes answers with the one it is about', async () => {
    // The rule that settles the containing direction when more than one footnote qualifies:
    // the longest. A sweep across a long note in a converted decision picks up whatever short
    // notes sit beside it, and answering with one of those would be answering about a
    // footnote the reviewer never went near.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.dragAcrossFootnote(0, crossReference);
    await screen.findByText('Footnote 1 context');
  });

  test('landing on a reference mark does not read the whole document', async () => {
    // The caret on a reference mark sits in the body, so `selection.parentBody` is the
    // document itself. Loading its text alongside its type cost every word of a 199-page
    // decision on every cursor movement, before a single match had been attempted — and
    // the one thing that string can never be is equal to a footnote.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');

    assert.equal(word.documentTextLoads(), 0, 'the document body is not what identifies a footnote');
  });

  test('re-reading the document leaves the handler the cursor arrives on alone', async () => {
    // Registering a handler and removing one are both asynchronous, and the pane awaits
    // neither, so tearing one down and putting it back races Office for the live handler.
    // Keying registration on the footnotes forced exactly that — a fresh array twice at
    // startup, since StrictMode double-invokes the mount effect, and once per hot update.
    // The pane that loses the race answers the reviewer's first click and freezes on it,
    // which is indistinguishable on screen from a pane that is simply following.
    const user = userEvent.setup();
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    await user.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText(/footnotes ready for review/);
    assert.deepEqual(word.handlerChurn(), { registrations: 1, removals: 0 });

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');
  });

  test('a source the cursor has moved away from says so rather than reading as the answer', async () => {
    // The cursor in ordinary body text deliberately leaves the panel up — a reviewer
    // reading the document should not have the source they are working from blanked at the
    // first click. But with the index collapsed the panel is the only thing on screen, and
    // it answers a question about where the cursor is. It has to say which footnote it is
    // still describing.
    word = installWordStub([googleSpain, crossReference]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');

    word.putCursorOn(null);
    await screen.findByText(/The selection has left footnote 1/);
    assert.ok(screen.getByText('Footnote 1 context'), 'the source itself stays, so nothing is taken away');
  });
});

/**
 * The cursor in places the reference-mark route does not reach.
 *
 * A reviewer reading a long footnote clicks in the footnote itself, at the foot of the
 * page, not on the mark in the body. That is a different path through the Word API and it
 * is the one that was failing in practice.
 */
describe('finding the footnote the cursor is actually in', () => {
  const akzo = 'Judgment of 10 September 2009, Akzo Nobel and Others v Commission, Case C-97/08 P, ECLI:EU:C:2009:536, paragraph 60.';
  const sevenCitations = 'See, by analogy judgments of 10 September 2009, Akzo Nobel and others v Commission, C-97/08 P, EU:C:2009:536, paragraph 61; of 1 October 2013, Elf Aquitaine v Commission, C-521/09 P, EU:C:2011:620, paragraphs 57 and 63.';

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  test('clicking inside the footnote text finds that footnote, not the one before it', async () => {
    word = installWordStub([akzo, sevenCitations]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');

    // The footnote citing several authorities. It opens none of them by itself, but the
    // pane must at least have moved off footnote 1 — that staleness was the reported bug.
    word.putCursorInFootnoteText(1);
    await screen.findByText('Footnote 2', { selector: '.count' });
    // Waited for, not read at once: the badge moves on the render the cursor causes, and the
    // source is cleared by the effect that render runs, one commit later.
    await waitFor(() => absent(screen.queryByText('Footnote 1 context')));
  });

  test('a footnote citing several authorities offers each of them', async () => {
    word = installWordStub([akzo, sevenCitations]);
    render(<App />);
    await paneReady();

    word.putCursorInFootnoteText(1);
    await screen.findByText('Footnote 2', { selector: '.count' });

    // Nothing opens by itself where there is a choice to make, so both are offered — on the
    // footnote under the cursor, which is a different row from the index's own chips.
    const chips = within(document.querySelector('.focused-chips') as HTMLElement);
    assert.ok(chips.getByRole('button', { name: /EU:C:2009:536/ }));
    assert.ok(chips.getByRole('button', { name: /EU:C:2011:620/ }));
  });

  test('a selection identifies its footnote even when the parent body does not', async () => {
    word = installWordStub([akzo, sevenCitations]);
    render(<App />);
    await paneReady();

    // Word reported a body the pane never read; the selected text still pins it down.
    word.putCursorInUnknownFootnote('Elf Aquitaine v Commission, C-521/09 P');
    await screen.findByText('Footnote 2', { selector: '.count' });
  });

  test('a note the conversion left in the body is followed like any other', async () => {
    // The point of picking those notes up at all: no selecting, no explaining. The caret
    // lands in the paragraph and the pane answers, exactly as it does for a real footnote.
    const inline = `72 ${sevenCitations}`;
    word = installWordStub([akzo], `Body text of the decision.\r${inline}\rMore body text.`);
    render(<App />);
    await paneReady();

    word.putCursorInBodyParagraph(inline);
    // "Note" rather than "Footnote" is the body-text distinction; the badge is a fixed
    // pill, so it carries the label and the context line below carries the explanation.
    await screen.findByText('Note 72', { selector: '.count' });
  });

  test('a note broken over a page break is told from the notes that open the same way', async () => {
    // Reported from the 2026 guidelines on exclusionary abuses, where twenty-three footnotes
    // open with the same judgment and part company only at the pinpoint. Note 6 there runs
    // over a page break, so its first paragraph is exactly that shared opening — and the
    // pane, taking the first note whose text contained it, answered with a note five pages
    // earlier. It named that note confidently and retrieved the right source for it, which
    // is the failure worth guarding: the reviewer is shown a real authority for a footnote
    // they are not looking at.
    const opening = 'Judgment of 14 September 2022, Google and Alphabet v Commission (Google Android), T-604/18,';
    const tail = 'EU:T:2022:541, paragraph 281. See also judgment of 21 December 2023, European Superleague Company, C-333/21, EU:C:2023:1011, paragraph 131.';
    // The decoy is note 3, so a reader taking the first match takes it rather than note 6.
    const decoy = `See also ${opening} EU:T:2022:541, paragraph 1028: in that case the General Court held the practices detrimental to consumers.`;
    const prose = 'Ordinary prose of the document, set larger than the notes at the foot of the page.';
    word = installWordStub([], `${prose}\r${prose}\r${prose}`, [
      { label: '(3)', text: decoy, size: 10 },
      { label: '(6)', text: opening, size: 10 },
      // No label: the remainder of note 6, which the conversion left on its own.
      { text: tail, size: 10 },
    ]);
    render(<App />);
    await paneReady();

    // The caret in the half that names no pinpoint, with the rest of its note after it.
    word.putCursorInBodyParagraph(opening, tail);
    await screen.findByText('Note 6', { selector: '.count' });
  });

  test('a paragraph that is a whole note is that note, not the longer one quoting it', async () => {
    // A short note cited in full, and a longer note quoting the same passage. Both contain
    // the paragraph the caret is in; only one of them *is* it.
    const short = 'Judgment of 14 February 1978, United Brands v Commission, C-27/76, EU:C:1978:22, paragraph 65.';
    const prose = 'Ordinary prose of the document, set larger than the notes at the foot of the page.';
    word = installWordStub([], `${prose}\r${prose}\r${prose}`, [
      { label: '(4)', text: `See, to that effect, ${short} And see further the Commission's own practice.`, size: 10 },
      { label: '(9)', text: short, size: 10 },
    ]);
    render(<App />);
    await paneReady();

    word.putCursorInBodyParagraph(short, '');
    await screen.findByText('Note 9', { selector: '.count' });
  });

  test('a note in the body keeps the number the document shows, not a position in the list', async () => {
    // It is appended past the 549 real footnotes so that nothing already numbered moves,
    // and it is the seventy-second note on the page. The reviewer goes looking for 72.
    const inline = `72 ${sevenCitations}`;
    word = installWordStub([akzo], `Body text of the decision.\r${inline}`);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context', undefined, { timeout: 3000 });

    word.putCursorInBodyParagraph(inline);
    // "Note" rather than "Footnote" is the body-text distinction; the badge is a fixed
    // pill, so it carries the label and the context line below carries the explanation.
    await screen.findByText('Note 72', { selector: '.count' });
    absent(screen.queryByText('Footnote 2 context'), 'its position in the list is not its number');
  });

  test('a citation Word has no footnote for is answered from the text selected', async () => {
    // A real decision converted from PDF: some footnote text is left inline in the body,
    // so Word reports the section, reports no reference mark, and the pane's list — 549
    // footnotes, none of them empty — holds no entry matching what is on screen. There is no
    // footnote here to find. The reviewer is still looking straight at a citation.
    word = installWordStub([akzo]);
    render(<App />);
    await paneReady();

    word.selectTextOutsideFootnotes(sevenCitations.slice(0, 121));
    await screen.findByRole('heading', { name: 'Source' });
    await screen.findByText('EU:C:2009:536', { selector: '.selected-citation' });
  });

  test('a passage answered from the selection claims no footnote number', async () => {
    // Word does not know this is a footnote, so the pane must not invent a number the
    // reviewer could go looking for in the document.
    word = installWordStub([akzo]);
    render(<App />);
    await paneReady();

    word.selectTextOutsideFootnotes(sevenCitations.slice(0, 121));
    await screen.findByText('What you selected', { selector: '.context-label' });
    absent(screen.queryByText(/Footnote \d+ context/), 'no footnote number is claimed');
    assert.ok(screen.getByText('Selected text', { selector: '.count' }), 'the panel says what it is about');
  });

  test('reading through the document does not answer from whatever words are under the caret', async () => {
    // Answering from a selection is something the reviewer asked for by making one. Doing it
    // for a caret would replace the source they are working from at the first click into the
    // text, which is the behaviour the cursor-follow was careful to avoid.
    word = installWordStub([akzo]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');

    word.selectTextOutsideFootnotes('Akzo Nobel');
    await screen.findByText(/The selection has left footnote 1/);
    assert.ok(screen.getByText('Footnote 1 context'), 'the source itself stays, so nothing is taken away');
  });

  test('a selection holding several citations opens none of them by itself', async () => {
    // The same rule a footnote holding several gets: the reviewer says which they meant.
    word = installWordStub([akzo]);
    render(<App />);
    await paneReady();

    word.selectTextOutsideFootnotes(sevenCitations);
    const chips = await screen.findByText(/EU:C:2011:620/);
    assert.ok(chips, 'each citation in the selection is offered');
    absent(screen.queryByText('What you selected', { selector: '.context-label' }), 'and none opens by itself');
  });

  test('a footnote it cannot identify is admitted, not answered stale', async () => {
    word = installWordStub([akzo, sevenCitations]);
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');

    // Nothing to match on at all. The previous footnote's source must not stay on screen
    // pretending to describe this one.
    word.putCursorInUnknownFootnote('');
    await screen.findByText(/could not match to one it has read/);
    absent(screen.queryByText('Footnote 1 context'));
  });
});

/**
 * Footnotes whose text is the same and whose meaning is not.
 *
 * Found by walking the back-reference sample in a browser: with the cursor on footnote 11,
 * an `Ibid.` following Digital Rights Ireland, the pane showed footnote 5 — also `Ibid.`, and
 * Google Spain at point 97 — because it matched the cursor's footnote by its text and took the
 * first footnote with that text.
 */
describe('footnotes that read the same', () => {
  const googleSpain = 'Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD, C-131/12, ECLI:EU:C:2014:317, paras 80-82.';
  const digitalRights = 'Judgment of 8 April 2014, Digital Rights Ireland, Joined Cases C-293/12 and C-594/12, ECLI:EU:C:2014:238, paras 57-65.';
  const notes = [googleSpain, 'Ibid.', digitalRights, 'Ibid.'];

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  test('the reference mark names its own footnote, not the first with its text', async () => {
    word = installWordStub(notes);
    render(<App />);
    await paneReady();

    word.putCursorOn(3);
    await screen.findByText('Footnote 4', { selector: '.count' });
    await screen.findByText(/in footnote 3\./);
    absent(screen.queryByText(/in footnote 1\./));
  });

  test('so does a caret inside the footnote\'s own text', async () => {
    word = installWordStub(notes);
    render(<App />);
    await paneReady();

    word.putCursorInFootnoteText(3);
    await screen.findByText('Footnote 4', { selector: '.count' });
    await screen.findByText(/in footnote 3\./);
  });

  test('where Word cannot say which, the pane says so rather than guessing', async () => {
    word = installWordStub(notes);
    render(<App />);
    await paneReady();

    // Two footnotes read `Ibid.` and cite different judgments, and this build cannot compare
    // ranges, so nothing says which of the two the caret is on.
    word.breakRangeComparison();
    word.putCursorOn(3);
    await screen.findByText(/other footnotes repeat/);
    absent(screen.queryByText('Footnote 2', { selector: '.count' }));
    absent(screen.queryByText(/in footnote 1\./));
  });

  test('a caret in a paragraph too short to tell anything by is not guessed at either', async () => {
    word = installWordStub(notes);
    render(<App />);
    await paneReady();

    word.putCursorInFootnoteParagraph(3);
    // Given time to answer, it has claimed neither footnote reading `Ibid.`.
    await new Promise((resolve) => setTimeout(resolve, 50));
    absent(screen.queryByText('Footnote 2', { selector: '.count' }));
    absent(screen.queryByText('Footnote 4', { selector: '.count' }));
  });

  test('a footnote repeating another word for word is still named by its own number', async () => {
    word = installWordStub([googleSpain, 'Google Spain, para. 81.', 'Google Spain, para. 81.']);
    render(<App />);
    await paneReady();

    word.putCursorOn(2);
    await screen.findByText('Footnote 3', { selector: '.count' });
  });

  test('footnotes repeating one another word for word and in meaning are still answered', async () => {
    word = installWordStub([googleSpain, googleSpain]);
    render(<App />);
    await paneReady();

    word.putCursorInFootnoteParagraph(1);
    await screen.findByText(/Footnote [12] context/);
  });
});

/**
 * Footnotes a conversion rebuilt as an auto-numbered list.
 *
 * The third shape that decision's footnotes arrive in. Fifty-three of them are body
 * paragraphs whose number Word draws itself, so the paragraph's own text opens at "Judgment
 * of 31 May 2018, Groningen Seaports v. Commission…" and no reading of the body text can
 * find a number in it. It is also why the same decision shows two footnotes numbered 275:
 * Word renumbered its own 549 from one, while these kept the numbers they had in the PDF.
 */
describe('footnotes Word numbers but does not hold', () => {
  const groningen = 'Judgment of 31 May 2018, Groningen Seaports v. Commission, Case T-160/16, EU:T:2018:317, paragraph 116.';

  let word: ReturnType<typeof installWordStub> | undefined;
  afterEach(() => { word?.remove(); word = undefined; });

  test('a note whose number only Word knows is read with that number', async () => {
    word = installWordStub(['Reply to the second RFI, request 2 of section VII.'], 'Body text.', [
      { label: '275', text: groningen },
    ]);
    render(<App />);
    await paneReady();

    word.putCursorInBodyParagraph(groningen);
    await screen.findByText('Note 275', { selector: '.count' });
    await screen.findByText('Note 275 context, in body text');
    await screen.findByText('EU:T:2018:317', { selector: '.selected-citation' });
  });

  test('a recital numbered as a list is not read as a note', async () => {
    // The decision's own recitals are an auto-numbered list too. They render as `(48)`, and
    // the converted footnotes as a bare `275` — which is the whole of the difference left
    // between them after the conversion.
    word = installWordStub(['A real footnote.'], 'Body text.', []);
    render(<App />);
    await paneReady();

    word.putCursorInBodyParagraph('A recital of the decision, numbered as a list.');
    absent(screen.queryByText(/in body text/), 'a recital is not a footnote');
  });

  test('a document Word cannot list paragraphs for still reads its footnotes', async () => {
    // Guarded on purpose: this is one more call into API surface that varies by build, at
    // the point where the whole document is being read. Losing the list-numbered notes is a
    // gap; losing the 549 real footnotes with them would be the pane not working at all.
    word = installWordStub(['Judgment of 10 September 2009, Akzo Nobel and Others v Commission, Case C-97/08 P, ECLI:EU:C:2009:536, paragraph 60.']);
    word.breakParagraphs();
    render(<App />);
    await paneReady();

    word.putCursorOn(0);
    await screen.findByText('Footnote 1 context');
  });
});
