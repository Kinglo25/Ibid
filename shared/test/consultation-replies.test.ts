import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { detectCitations, detectCitationsAcrossFootnotes, type CitationMatch } from '../src/index.ts';

/**
 * Citations as the 2024–2025 consultation replies write them: the documents in
 * `.samples-cache/docx`.
 *
 * Every string below is copied out of one of those documents, or out of the Commission's own
 * guidelines among the demo samples, and the document is named beside it; only the two of the
 * last test are made up. A footnote number is the one printed in the PDF. Most of these
 * conversions left some notes in the body, so the harness's note order is not that number, and
 * one taken from it would send a reader to the wrong note.
 *
 * They were read offline on 2026-11-26 by running detection over all 65 cached replies and the
 * four demo samples. No crash came out of that, and no internally inconsistent identifier
 * either. Two findings did: the hyphen lost from a paragraph range, which is far more widespread
 * than the one document it was recorded against, and the German `f.`, which lost its following
 * paragraph.
 */

const one = (text: string): CitationMatch => {
  const found = detectCitations(text);
  assert.equal(found.length, 1, `expected one citation in "${text}", got ${found.map((c) => `"${c.value}"`).join(', ') || 'none'}`);
  return found[0];
};

describe('technology transfer replies — licensing and standard-essential patents', () => {
  // The 2025 TTBER replies are a different body of law from the Article 102 and merger sets
  // that the answer keys cover. They cite the Huawei/ZTE line, national patent courts, and the
  // draft under consultation, and the replies come from US as well as European drafters.

  test('Huawei v ZTE is read in each of the three forms the replies cite it in', () => {
    const forms = [
      // Colangelo: the European form, an ECLI without its prefix.
      'Case C-170/13, Huawei Technologies Co Ltd v. ZTE Corp, EU:C:2015:477.',
      // Ericsson: "Case No." before the number, and no ECLI at all.
      'CJEU, judgment dated 16 July 2015, Case No. C-170/13 - Huawei v ZTE.',
      // ICLE: Bluebook, the year in brackets after the ECLI.
      'Case C-170/13, Huawei Techs. Co. v. ZTE Corp., ECLI:EU:C:2015:477 (2015).',
    ];
    for (const text of forms) {
      const huawei = one(text);
      assert.equal(huawei.celex, '62013CJ0170', text);
      assert.equal(huawei.documentType, 'judgment', text);
      assert.equal(huawei.status, 'resolved', text);
    }
  });

  test('a national court\'s patent judgment is not reported as an EU authority', () => {
    // Nokia's reply. These are German decisions, with German docket numbers. A tool that
    // reported one as a CJEU case would be offering the reviewer a source for the wrong court.
    const text = 'Nokia v. Daimler, District Court (Landgericht) of Mannheim, 2 O 34/19 (18 August 2020); '
      + 'Sharp v Daimler, Munich I Regional Court 7 O 8818/19(10 September 2020).';
    assert.deepEqual(detectCitations(text), []);
  });

  test('the draft under consultation, cited by its own paragraph, is not an authority', () => {
    // Nokia's reply. A reply quotes the draft's paragraphs back at the Commission
    // throughout, and none of them is an authority that can be retrieved.
    for (const text of [
      'Para 285 of the draft revised Guidelines.',
      'Para 285 (b) of the draft revised Guidelines.',
      'Para 276 of the draft revised Guidelines.',
    ]) {
      assert.deepEqual(detectCitations(text), [], text);
    }
  });

  test('a Commission communication cited by its COM number is not taken for a case', () => {
    // Nokia's reply.
    const text = 'Commission, ‘Setting out the EU Approach to Standard Essential Patents’ COM(2017) 712 final.';
    assert.equal(detectCitations(text).filter((c) => c.source === 'curia').length, 0);
  });

  test('Ibid. after a note that cites no authority resolves to nothing', () => {
    // Nokia's reply, footnotes 15 and 16: a paragraph of the draft, then "Ibid.", into which the
    // conversion drew the number of the page, 5. Nothing in that paragraph can be retrieved, so
    // the back-reference has nothing to inherit, and it has to say so.
    // Huawei is put in front here to give it an authority two notes back that it could wrongly
    // reach for.
    const notes = detectCitationsAcrossFootnotes([
      'Case C-170/13, Huawei Technologies Co Ltd v. ZTE Corp, EU:C:2015:477.',
      'Para 276 of the draft revised Guidelines.',
      'Ibid. 5',
    ]);
    assert.equal(notes[2].length, 1);
    const ibid = notes[2][0];
    assert.ok(ibid.backReference, 'reported as a back-reference');
    assert.equal(ibid.celex, undefined, 'and not as Huawei, two notes back');
    assert.notEqual(ibid.status, 'resolved');
  });
});

describe('a paragraph range whose hyphen the PDF lost', () => {
  // The drafter writes "paragraphs 33-35" and the line breaks after the hyphen. Word's conversion
  // takes that for a word divided at the end of a line and closes it up, "paragraphs 3335", as
  // `pdftotext` does unless told to keep the layout. Detection reads one paragraph, because that
  // is what the document in front of the reviewer says.
  //
  // `scripts/answer-keys/merger-guidelines-2026.known.json` accepts this for four notes of
  // that document (49, 75, 92 and 118). It also records why an impossible number is safe:
  // nothing is located under it, so retrieval shows the opening and labels it as such
  // (`api/test/resolver.test.ts`).
  //
  // Measured offline on 2026-11-26, it is not confined to that document. These pinpoints on
  // EU judgments cannot be real paragraph numbers, and they come out of the demo samples alone.
  // The exclusionary-abuses guidelines have no answer key, and every one of their 481 notes was
  // converted into body text, so each is listed by the words to search for:
  //
  //   exclusionary-abuses guidelines   France Télécom, T-340/03    "paragraphs 103108"  (103–108)
  //                                    Atlantic Container, T-191/98 "paragraphs 932936"  (932–936)
  //                                    Google Android, C-738/22 P   "paragraphs 211213"  (211–213)
  //                                    Post Danmark, C-209/10       "paragraphs 3335"    (33–35)
  //                                    Qualcomm, T-671/19           "paragraphs 334339"  (334–339)
  //                                    TeliaSonera, C-52/09         "paragraphs 3134"    (31–34)
  //                                    Tomra, C-549/10 P            "paragraphs 4346"    (43–46)
  //                                    United Brands, 27/76         "paragraphs 182187"  (182–187)
  //   merger guidelines, footnote 49   thyssenkrupp, C-581/22 P     "paragraphs 9799"    (97–99, known)
  //                      footnote 75   Gencor, T-102/96             "paragraphs 247263"  (247–263, known)
  //
  // The consultation replies add more: Weck and Freshfields on Intel, Baker McKenzie on SEN,
  // Unilever and Irish Sugar, ICLA on Unilever. Some of those are the drafter's own, and stand in
  // the PDF as they do in Word: "5052" for Unilever in both, "207214" for Irish Sugar.
  //
  // These tests pin the reading in place. Changing it should be a decision, taken against
  // that record, not something that happens as a side effect of another change.

  test('the lost hyphen reads as one paragraph, and the intact one as a range', () => {
    // The exclusionary-abuses guidelines, and Baker McKenzie's reply, where the line held.
    const glued = one('Judgment of 27 March 2012, Post Danmark, C-209/10, EU:C:2012:172, paragraphs 3335.');
    const intact = one('Judgment of 27 March 2012, Post Danmark, C-209/10, EU:C:2012:172, paragraphs 33-35.');
    assert.equal(glued.celex, '62010CJ0209');
    assert.deepEqual(glued.pinpoint, { paragraphs: [3335] });
    assert.deepEqual(intact.pinpoint, { paragraphs: [33, 34, 35] });
  });

  test('the identifier is unaffected: only the pinpoint carries the damage', () => {
    // Weck's reply. The hyphen is lost from the pinpoint and nowhere else, so the reviewer
    // still gets the right judgment. Only the passage is missing.
    const intel = detectCitations('see ECJ, Judgment of 06.12.2017, C-413/14 – Intel, ECLI:EU:C:2017:632, paras 136137.');
    const cited = intel.find((c) => c.ecli === 'ECLI:EU:C:2017:632');
    assert.ok(cited, 'Intel is found');
    assert.equal(cited.celex, '62014CJ0413');
    assert.deepEqual(cited.pinpoint, { paragraphs: [136137] });
  });

  test('a range glued across a six-digit boundary is read the same way', () => {
    // Baker McKenzie's reply, on Irish Sugar.
    const irishSugar = one('T-228/97, EU:T:1999:246, paragraphs 228234.');
    assert.equal(irishSugar.celex, '61997TJ0228');
    assert.deepEqual(irishSugar.pinpoint, { paragraphs: [228234] });
  });
});

describe('"and following", in the German forms', () => {
  // German drafting marks the following paragraphs with `ff.` and the one following with `f.`.
  // "Rn. 173 f." is paragraphs 173 and 174.

  test('"ff." is read as the paragraph and those following', () => {
    // Weck's reply.
    const sen = one('ECJ, Judgment of 12.05.2022, C-377/20 – SEN, ECLI:EU:C:2022:379, paras 76 ff.');
    assert.deepEqual(sen.pinpoint, { paragraphs: [76], following: [76] });
  });

  test('"f." is read as the paragraph and the one following', () => {
    // Podszun's reply, footnote 13. Suiker Unie, cited the German way. The pinpoint came back
    // as paragraph 173 alone, and the pane showed that as the whole of the passage.
    const suiker = one('ECJ, Case 40/73, ECLI:EU:C:1975:174, paras 173 f. – Suiker Unie');
    assert.equal(suiker.celex, '61973CJ0040');
    assert.deepEqual(suiker.pinpoint, { paragraphs: [173, 174] });
  });

  test('a list goes on past an "f.", and a party\'s initial is not one', () => {
    assert.deepEqual(one('C-377/20, EU:C:2022:379, paras 76 f., 80 and 91 ff.').pinpoint, { paragraphs: [76, 77, 80, 91], following: [91] });
    assert.deepEqual(one('C-377/20, EU:C:2022:379, paragraph 12 F. Hoffmann-La Roche').pinpoint, { paragraphs: [12] });
  });
});
