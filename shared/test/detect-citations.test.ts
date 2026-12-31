import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { detectCitations, detectCitationsAcrossFootnotes, getCitationContexts, getCitationContextsForFootnotes, resolveTwoDigitYear, celexForCase } from '../src/index.ts';

const find = (text: string, value: string) =>
  detectCitations(text).find((citation) => citation.value === value);

describe('ECLI identifiers', () => {
  test('detects an ECLI and normalises it to upper case', () => {
    const [citation] = detectCitations('See ecli:eu:c:2014:317.');
    assert.equal(citation.value, 'ECLI:EU:C:2014:317');
    assert.equal(citation.ecli, 'ECLI:EU:C:2014:317');
    assert.equal(citation.source, 'curia');
    assert.equal(citation.label, 'CJEU judgment');
  });

  test('detects a General Court ECLI', () => {
    const [citation] = detectCitations('ECLI:EU:T:2019:222');
    assert.equal(citation.ecli, 'ECLI:EU:T:2019:222');
    assert.equal(citation.source, 'curia');
  });

  test('attaches a preceding case number and derives its CELEX', () => {
    const [citation] = detectCitations('Case C-131/12 Google Spain, ECLI:EU:C:2014:317');
    assert.equal(citation.caseNumber, 'C-131/12');
    assert.equal(citation.celex, '62012CJ0131');
  });

  test('reports the case number as stated, without inferring one that is absent', () => {
    const [citation] = detectCitations('Judgment in ECLI:EU:C:2014:317.');
    assert.equal(citation.caseNumber, undefined);
    assert.equal(citation.celex, undefined);
  });

  test('takes the first case number of a joined-cases group', () => {
    const text = 'Joined Cases C-293/12 and C-594/12 Digital Rights Ireland, ECLI:EU:C:2014:238';
    const [citation] = detectCitations(text);
    assert.equal(citation.caseNumber, 'C-293/12');
    assert.equal(citation.celex, '62012CJ0293');
  });
});

describe('CJEU case numbers', () => {
  test('derives CELEX for a Court of Justice case', () => {
    const citation = find('Case C-293/12 concerned data retention.', 'C-293/12');
    assert.equal(citation?.celex, '62012CJ0293');
    assert.equal(citation?.label, 'CJEU case number');
  });

  test('derives CELEX for a General Court case using the T sector', () => {
    const citation = find('Case T-79/12 is relevant.', 'T-79/12');
    assert.equal(citation?.celex, '62012TJ0079');
  });

  test('pads the case number to four digits and resolves the pre-2000 century', () => {
    // Costa v ENEL: the two-digit year "64" means 1964, not 2064.
    assert.equal(find('Case C-6/64 Costa v ENEL', 'C-6/64')?.celex, '61964CJ0006');
  });

  test('resolves other well-known pre-2000 cases to the 20th century', () => {
    assert.equal(find('Case C-26/62 Van Gend en Loos', 'C-26/62')?.celex, '61962CJ0026');
    assert.equal(find('Case C-120/78 Cassis de Dijon', 'C-120/78')?.celex, '61978CJ0120');
  });

  test('does not emit a duplicate entry for a case number stated next to its ECLI', () => {
    const citations = detectCitations('Case C-131/12, ECLI:EU:C:2014:317, at point 80.');
    assert.equal(citations.length, 1);
    assert.equal(citations[0].ecli, 'ECLI:EU:C:2014:317');
  });

  test('still detects a case number that stands far from any ECLI', () => {
    const text = `Case C-131/12 was decided in 2014. ${'Padding text. '.repeat(40)} ECLI:EU:C:2014:317`;
    const values = detectCitations(text).map((citation) => citation.value);
    assert.ok(values.includes('C-131/12'));
    assert.ok(values.includes('ECLI:EU:C:2014:317'));
  });

  test('does not suppress a genuinely different case number that merely sits near an unrelated ECLI', () => {
    // Found via a proactive citation-format sweep: a footnote citing two independent
    // authorities ("Akzo Nobel, ECLI:..., para. 40; and Case C-1/10, ...") used to
    // report only the ECLI — the standalone case-number loop used a plain textual-
    // proximity check ("is any ECLI within 160/250 characters"), so C-1/10 was wrongly
    // treated as a duplicate of the unrelated nearby Akzo Nobel ECLI and dropped.
    const text = 'See Akzo Nobel, ECLI:EU:C:2010:512, para. 40; and Case C-1/10, Second Authority, paras 25–27.';
    const citations = detectCitations(text);
    assert.equal(citations.length, 2);
    assert.equal(citations[0].ecli, 'ECLI:EU:C:2010:512');
    assert.equal(citations[1].caseNumber, 'C-1/10');
    assert.equal(citations[1].celex, '62010CJ0001');
  });

  test('still suppresses every case number in a joined-cases group, not just the first', () => {
    const text = 'Joined Cases C-293/12 and C-594/12 Digital Rights Ireland, ECLI:EU:C:2014:238';
    const citations = detectCitations(text);
    assert.equal(citations.length, 1, 'the second joined case number must not become its own citation');
  });
});

describe('resolveTwoDigitYear (century pivot)', () => {
  test('keeps a two-digit year in the current century when it is not in the future', () => {
    assert.equal(resolveTwoDigitYear('12', 2026), 2012);
    assert.equal(resolveTwoDigitYear('00', 2026), 2000);
  });

  test('rolls a two-digit year back a century exactly when it would otherwise be in the future', () => {
    assert.equal(resolveTwoDigitYear('26', 2026), 2026, 'the reference year itself must not roll back');
    assert.equal(resolveTwoDigitYear('27', 2026), 1927, 'one year ahead of the reference year rolls back');
    assert.equal(resolveTwoDigitYear('99', 2026), 1999);
  });

  test('re-derives correctly as the reference year advances', () => {
    // The same two-digit year means a different century depending on "now" — this is
    // the property that keeps the heuristic correct for decades without a fixed cutoff.
    assert.equal(resolveTwoDigitYear('50', 2026), 1950);
    assert.equal(resolveTwoDigitYear('50', 2060), 2050);
  });
});

describe('celexForCase (exported for direct testing)', () => {
  test('rejects a case number that does not match the C-NNN/YY shape', () => {
    assert.equal(celexForCase('not-a-case-number'), undefined);
  });

  test('refuses to derive a CELEX that would predate the Court', () => {
    // "C-1/27" cited as of reference year 2026 resolves to 1927 — before the Court
    // existed. Rather than emit a fabricated CELEX, this must fail closed.
    assert.equal(celexForCase('C-1/27', { referenceYear: 2026 }), undefined);
  });

  test('accepts a year exactly at the founding boundary', () => {
    assert.equal(celexForCase('C-1/52', { referenceYear: 2026 }), '61952CJ0001');
  });

  test('derives the judgment given on a renvoi, not the one the appeal set aside', () => {
    // CELLAR, 24 November 2026: 62009TJ0286 is EU:T:2014:547, the first Intel judgment;
    // 62009TJ0286(01) is EU:T:2022:19, the judgment on the renvoi. The corpus found three
    // RENV citations in the Commission's Antin decision derived to the annulled judgment.
    assert.equal(celexForCase('T-286/09 RENV'), '62009TJ0286(01)');
    assert.equal(celexForCase('T-286/09'), '62009TJ0286');
    const [citation] = detectCitations('Judgment of 2 October 2024, Antin, T-624/15 RENV, EU:T:2024:659, paragraph 51.');
    assert.equal(citation.celex, '62015TJ0624(01)');
  });

  test('derives nothing for proceedings filed among a decided case\'s own documents', () => {
    assert.equal(celexForCase('T-286/09 RENV', { documentType: 'order' }), undefined);
    assert.equal(celexForCase('T-79/12 DEP', { documentType: 'order' }), undefined);
    assert.equal(celexForCase('C-1/12 REV'), undefined);
  });
});

describe('CURIA document-type detection', () => {
  test('defaults to judgment when no signal is present', () => {
    const citation = find('Case C-293/12 concerned data retention.', 'C-293/12');
    assert.equal(citation?.documentType, 'judgment');
    assert.equal(citation?.label, 'CJEU case number');
  });

  test('recognises an Advocate General opinion preceding the case number', () => {
    const citation = find('Opinion of Advocate General Kokott in Case C-293/12.', 'C-293/12');
    assert.equal(citation?.documentType, 'opinion');
    assert.equal(citation?.label, 'CJEU Advocate General opinion');
  });

  test('recognises an Advocate General opinion attached to an ECLI', () => {
    const [citation] = detectCitations('Opinion of Advocate General Kokott, ECLI:EU:C:2013:633.');
    assert.equal(citation.documentType, 'opinion');
    assert.equal(citation.label, 'CJEU Advocate General opinion');
  });

  test('recognises the French wording for an Advocate General opinion', () => {
    const citation = find("Conclusions de l'avocat général dans l'affaire C-293/12.", 'C-293/12');
    assert.equal(citation?.documentType, 'opinion');
  });

  test('recognises an order of the Court', () => {
    const citation = find('Order of the Court in Case C-293/12.', 'C-293/12');
    assert.equal(citation?.documentType, 'order');
    assert.equal(citation?.label, 'CJEU order');
  });

  test('recognises an order of the General Court', () => {
    const citation = find('Order of the General Court in Case T-79/12.', 'T-79/12');
    assert.equal(citation?.documentType, 'order');
  });

  test('recognises an order of the President, which is how interim measures are cited', () => {
    // Interim measures are ordered by the President and cited that way. Without the office
    // in the pattern this read as a judgment, the derived CELEX named `TJ` where the
    // document is `TO`, and an order CELLAR does hold came back as nothing but a link to
    // the case record — which is indistinguishable, to a reviewer, from a source that is
    // simply not available anywhere.
    const [citation] = detectCitations(
      'Order of the President of the General Court of 12 July 2024, Commission v WebGroup Czech Republic, T-139/24 R, EU:T:2024:475.',
    );
    assert.equal(citation.documentType, 'order');
    assert.equal(citation.celex, '62024TO0139');
  });

  test('recognises "Order in Case", a third convention in the same decision', () => {
    // Alongside "Order of the President of…" and "Order of [date]". Each convention missed
    // is a whole class of orders derived under the judgment sector, which is a well-formed
    // identifier for a document that is not the one cited.
    const [citation] = detectCitations('See Order in Case C-639/23 P(R), Commission v Amazon Services Europe, EU:C:2024:277, paragraph 162.');
    assert.equal(citation.documentType, 'order');
    assert.equal(citation.celex, '62023CO0639');
  });

  test('an ECLI takes the case number nearest it, not the first one in the footnote', () => {
    // A footnote citing two authorities in sequence puts the first one's case number inside
    // the second one's look-behind. Taking the first match derived the second citation's
    // CELEX from the first citation's case — wrong, but well-formed, so nothing failed.
    const citations = detectCitations(
      'Order of the Vice President of the Court of 27 March 2024 in Case C-639/23 P(R), Commission v Amazon, EU:C:2024:277, paragraph 155. '
      + 'See also Order of the President of the General Court of 2 July 2024 in Case T-138/24 R, Aylo Freesites v Commission, EU:T:2024:431, paragraph 113.',
    );
    const aylo = citations.find((citation) => citation.value.includes('2024:431'));
    assert.equal(aylo?.caseNumber, 'T-138/24 R');
    assert.equal(aylo?.celex, '62024TO0138');
  });

  test('a joined-cases group written without the words is still one authority', () => {
    // The modern style writes no "Joined Cases" at all, so the group is read off the text
    // between the numbers: separated by nothing but a connector, they are one judgment, and
    // the first of them names it.
    const [citation] = detectCitations('Judgment in Digital Rights Ireland (C-293/12 and C-594/12, EU:C:2014:238, paragraph 46).');
    assert.equal(citation.caseNumber, 'C-293/12');
  });

  test('an ECLI does not reach past the one cited before it for a case number', () => {
    // Found by the corpus harness: a footnote citing two authorities in sequence let the
    // second ECLI reach back over the first one's ECLI to the first one's case number, so a
    // 1982 judgment was derived under a 2013 case. CELLAR confirmed the identifier named a
    // different document; nothing about it looked wrong on screen.
    const citations = detectCitations(
      'Judgment of 12 June 2014, Ascendi (C-377/13, EU:C:2014:1754, paragraph 27). '
      + 'See also, to that effect, judgments of 23 March 1982, Nordsee (102/81, EU:C:1982:107).',
    );
    // Nordsee's own number is the bare `102/81` in front of its ECLI, which is how the Court
    // writes a case from before 1989 — once read, it is Nordsee's number and not Ascendi's.
    const nordsee = citations.find((citation) => citation.value.includes('1982:107'));
    assert.equal(nordsee?.caseNumber, 'C-102/81', 'its own case number, never another citation\'s');
    assert.equal(nordsee?.celex, '61981CJ0102');
  });

  test('an ECLI does not swallow the case cited before it with no ECLI of its own', () => {
    // COM(2026) 353, footnote 8, with Panellionios's ECLI mistyped "EU: C: 201: 567" and so no
    // ECLI at all: every case number APVE's ECLI could see was marked as its own, and
    // Panellionios was not reported. The two are separated by a pinpoint and a name, which is
    // what makes them two authorities.
    const citations = detectCitations('Judgment of 19 September 2013, Panellionios Szdesmos Viomichanion Metapoiisis Paknou, C-373/11, EU: C: 201: 567, paragraph 39, most recently recalled in Judgment of 14 November 2017, APVE and Others,  C‑671/15, EU:C:2017:860, paragraph 37.');
    assert.deepEqual(citations.map((citation) => [citation.caseNumber, citation.pinpoint?.paragraphs]), [['C-373/11', [39]], ['C-671/15', [37]]]);
  });

  test('a joined group with its parties between its numbers stays one authority', () => {
    // SWD(2026) 125, footnote 354.
    const citations = detectCitations('Judgment of the Court of Justice of 19 September 2024 in Joined Cases C-555/22 P, United Kingdom and Others v Commission, C-556/22 P, ITV v Commission and Others and C-564/22 P, LSEGH (Luxembourg) and London Stock Exchange Group Holdings (Italy) v Commission and Others, ECLI:EU:C:2024:763.');
    assert.equal(citations.length, 1);
    assert.equal(citations[0].ecli, 'ECLI:EU:C:2024:763');
  });

  test('recognises "my Opinion in", the way an Advocate General cites their own', () => {
    // None of "my Opinion in", "his Opinion in" or a bare "Opinion in" names the office,
    // which is all the pattern used to look for — so an opinion cited that way derived the
    // judgment's CELEX, a well-formed identifier for the very document the citation was
    // distinguishing itself from.
    const [citation] = detectCitations('See, for the benefits of that shortcut, my Opinion in CB v Commission, C-67/13 P, EU:C:2014:1958, point 35.');
    assert.equal(citation.documentType, 'opinion');
    assert.equal(citation.celex, '62013CC0067');
  });

  test('a judgment and the opinion in the same case are typed by the words nearest each', () => {
    // One footnote routinely cites both. Trying opinion before judgment let the second
    // citation's wording relabel the first, which is the same silent-wrong-source failure
    // read from the other end.
    const citations = detectCitations(
      'See also, to that effect, judgment of 21 May 2015, CDC Hydrogen Peroxide (C-352/13, EU:C:2015:335, paragraphs 57 to 72), '
      + 'where the Court did not follow the point of view which Advocate General Jaaskinen expressed in his Opinion in CDC Hydrogen Peroxide (C-352/13, EU:C:2014:2443).',
    );
    assert.equal(citations.find((c) => c.value.includes('2015:335'))?.documentType, 'judgment');
    assert.equal(citations.find((c) => c.value.includes('2014:2443'))?.documentType, 'opinion');
  });

  test('recognises an order of the Vice-President', () => {
    const [citation] = detectCitations('Order of the Vice-President of the Court of 2 July 2024, Case C-511/24, ECLI:EU:C:2024:431.');
    assert.equal(citation.documentType, 'order');
  });

  test('an ECLI names the court, whatever letter the case number carries', () => {
    // From the decision under review: `C511/24, ECLI:EU:T:2024:431` — a Court of Justice
    // case number against a General Court ECLI. Deriving from the case number produced
    // `62024CJ0511`, a well-formed identifier for a different case entirely, so the mistake
    // could not fail loudly: it would retrieve another court's judgment and present it as
    // the source of this citation.
    const [citation] = detectCitations('Order of the President of the General Court of 2 July 2024, Aylo Freesites LTD v Commission, C511/24, ECLI:EU:T:2024:431.');
    assert.equal(citation.celex, '62024TO0511');
  });

  test('does not treat an unrelated use of "order" nearby as a signal', () => {
    const citation = find('In order to assess the claim, see Case C-293/12.', 'C-293/12');
    assert.equal(citation?.documentType, 'judgment');
  });

  test('does not pick up a signal that is far outside the scan window', () => {
    const text = `Order of the Court. ${'Padding text. '.repeat(30)} Case C-293/12 was later cited.`;
    const citation = find(text, 'C-293/12');
    assert.equal(citation?.documentType, 'judgment');
  });

  test('recognises "Order of [date]", the same dating convention "Judgment of [date]" uses', () => {
    // Found via a proactive citation-format sweep: only "Order of the Court" was
    // recognised, not this at-least-as-common dating convention — an order cited
    // this way was silently mislabelled as a judgment.
    const [citation] = detectCitations('Order of 17 November 2009, Akzo Nobel v Commission, ECLI:EU:C:2009:712, para. 15.');
    assert.equal(citation.documentType, 'order');
    assert.equal(citation.label, 'CJEU order');
  });
});

describe('EU legislation', () => {
  test('maps a directive to the L sector', () => {
    const citation = find('Directive 2002/58/CE, Article 15', 'Directive 2002/58/CE');
    assert.equal(citation?.celex, '32002L0058');
    assert.equal(citation?.label, 'EU directive');
    assert.equal(citation?.source, 'eur-lex');
  });

  test('maps a regulation to the R sector', () => {
    const citation = find('Regulation (EU) 2016/679/EU applies.', 'Regulation (EU) 2016/679/EU');
    assert.equal(citation?.celex, '32016R0679');
    assert.equal(citation?.label, 'EU regulation');
  });

  test('recognises the French act name with a trailing suffix', () => {
    const citation = find('Règlement (CE) 2016/679/CE', 'Règlement (CE) 2016/679/CE');
    assert.equal(citation?.celex, '32016R0679');
    assert.equal(citation?.label, 'EU regulation');
  });

  test('maps a published decision to the D sector', () => {
    const citation = find('Decision 2010/87/EU', 'Decision 2010/87/EU');
    assert.equal(citation?.celex, '32010D0087');
    assert.equal(citation?.label, 'EU decision');
  });

  test('maps a recommendation to the H sector', () => {
    // "Recommendation" was missing from the keyword list entirely — found by
    // testing a batch of realistic citation formats beyond the ones already
    // fixed. Confirmed live that recommendations use CELEX sector letter 'H',
    // not 'D': 32003H0361 resolves against the real EUR-Lex/CELLAR endpoint,
    // 32003D0361 (the 'D' guess) 404s.
    const citation = find('Commission Recommendation 2003/361/EC concerning SMEs.', 'Recommendation 2003/361/EC');
    assert.equal(citation?.celex, '32003H0361');
    assert.equal(citation?.label, 'EU recommendation');
  });
});

describe('post-2015 legislation (bracketed sector, no trailing suffix)', () => {
  test('recognises the GDPR', () => {
    const citation = find('Regulation (EU) 2016/679', 'Regulation (EU) 2016/679');
    assert.equal(citation?.celex, '32016R0679');
    assert.equal(citation?.label, 'EU regulation');
  });

  test('recognises a post-2015 directive', () => {
    const citation = find('Directive (EU) 2016/680', 'Directive (EU) 2016/680');
    assert.equal(citation?.celex, '32016L0680');
    assert.equal(citation?.label, 'EU directive');
  });

  test('recognises the French bracket form', () => {
    const citation = find('Règlement (UE) 2016/679', 'Règlement (UE) 2016/679');
    assert.equal(citation?.celex, '32016R0679');
    assert.equal(citation?.label, 'EU regulation');
  });

  test('does not require the "(EU)" bracket to sit directly against the number', () => {
    const citation = find('Regulation (EU) 2016/679 of the European Parliament', 'Regulation (EU) 2016/679');
    assert.equal(citation?.celex, '32016R0679');
  });

  test('recognises the informal short form that drops the sector bracket entirely', () => {
    // Confirmed against a real citation ("Implementing Regulation 2023/814, Art. 8(5)")
    // and the CELEX it implies (32023R0814) against the live EUR-Lex/CELLAR endpoint.
    // The keyword plus an unambiguous 4-digit year is enough; the bracket is only
    // needed to disambiguate the "No" (pre-2015 regulation) case, which reverses
    // the number order — see parseActNumbers.
    const citation = find('Implementing Regulation 2023/814, Art. 8(5).', 'Regulation 2023/814');
    assert.equal(citation?.celex, '32023R0814');
    assert.equal(citation?.label, 'EU regulation');
    assert.deepEqual(citation?.locator, { kind: 'article', start: 8, paragraph: 5, end: undefined });
  });

  test('recognises a bracket-less directive the same way', () => {
    const citation = find('Directive 2019/1937 on whistleblower protection', 'Directive 2019/1937');
    assert.equal(citation?.celex, '32019L1937');
  });
});

describe('pre-2015 regulations (number/year, marked by "No")', () => {
  test('recognises Regulation (EC) No 1/2003 with a single-digit number', () => {
    const citation = find('Regulation (EC) No 1/2003', 'Regulation (EC) No 1/2003');
    assert.equal(citation?.celex, '32003R0001');
  });

  test('recognises the Merger Regulation, ignoring the "Council" prefix', () => {
    const citation = find('Council Regulation (EC) No 139/2004', 'Regulation (EC) No 139/2004');
    assert.equal(citation?.celex, '32004R0139');
  });

  test('recognises Brussels Ia', () => {
    const citation = find('Regulation (EU) No 1215/2012', 'Regulation (EU) No 1215/2012');
    assert.equal(citation?.celex, '32012R1215');
  });
});

describe('pre-2015 regulations with the bracket and no "No"', () => {
  // The Commission's own reports write them so — "Council Regulations (EC) No 1/2003 and
  // Commission Regulation (EC) 773/2004" (COM(2024) 394, footnote 13) — and so do most
  // practitioners. The bracket dates the act, and with it the order of its numbers.
  test('reads an (EC) regulation number first', () => {
    assert.equal(find('Commission Regulation (EC) 773/2004 relating to the conduct of proceedings', 'Regulation (EC) 773/2004')?.celex, '32004R0773');
    assert.equal(find('Council Regulation (EC) 1/2003, Article 7(1)', 'Regulation (EC) 1/2003')?.celex, '32003R0001');
    assert.equal(find('règlement (CE) 1/2003, article 23', 'règlement (CE) 1/2003')?.celex, '32003R0001');
  });

  test('reads an (EC) regulation number first even where the number looks like a year', () => {
    // The de minimis regulation of 2006. Without the bracket this stays unread — see "known
    // detection gaps" — because nothing then says which number is the year.
    assert.equal(find('Commission Regulation (EC) 1998/2006 on de minimis aid', 'Regulation (EC) 1998/2006')?.celex, '32006R1998');
  });

  test('reads an (EEC) regulation with a two-digit year', () => {
    assert.equal(find('Council Regulation (EEC) 4064/89 on the control of concentrations', 'Regulation (EEC) 4064/89')?.celex, '31989R4064');
  });

  test('reads an (EU) regulation number first only for a year that convention could carry', () => {
    assert.equal(find('Regulation (EU) 1308/2013 establishing a common organisation', 'Regulation (EU) 1308/2013')?.celex, '32013R1308');
    // From 2015 the year leads; before 2009 there was no (EU) regulation to cite.
    assert.equal(find('Regulation (EU) 2015/2120', 'Regulation (EU) 2015/2120')?.celex, '32015R2120');
    assert.deepEqual(detectCitations('Regulation (EU) 999/2008'), []);
    assert.deepEqual(detectCitations('Regulation (EU) 1/2015'), []);
  });
});

/**
 * These remain unrecognised by design, so the boundary is visible rather than
 * implied.
 */
describe('known detection gaps', () => {
  test('does not read a two-digit year the text does not mark as one', () => {
    // "No" marks a regulation's year as the second number and a suffix marks a directive's as
    // the first; with neither, "4064/89" says nothing about which is which. See the tests for
    // acts adopted before 1999 for the forms that are read.
    assert.deepEqual(detectCitations('Council Regulation 4064/89 applies.'), []);
    // Nor an ECSC act, which runs on into a suffix of its own and is numbered apart.
    assert.deepEqual(detectCitations('Decision No 2064/86/ECSC'), []);
  });

  test('does not take a four-digit regulation number for its year', () => {
    // The 1989 Merger Regulation, as the 2026 draft merger guidelines cite it. Read year-first
    // it became CELEX 34064R0089, reported as resolved.
    assert.deepEqual(detectCitations('Notes on Council Regulation 4064/89, p. 25.'), []);
  });

  test('does not read a pre-2015 regulation year-first', () => {
    // Number 1998 of 2006. A regulation's year has led only since 2015, so the year-first
    // reading would be a regulation of 1998 — another document. Bracket-less number/year is
    // not read at all, so this reports nothing rather than the wrong act.
    assert.deepEqual(detectCitations('Commission Regulation 1998/2006 on de minimis aid'), []);
  });
});

describe('Treaty articles', () => {
  // Likely the single most common EU-law citation format of all, previously
  // undetected entirely. Individual treaty articles carry their own
  // dedicated CELEX identifier — confirmed live against the real EUR-Lex/
  // CELLAR endpoint: 12016E101 (TFEU Art. 101), 12016M006 (TEU Art. 6), and
  // 12016P047 (Charter Art. 47) each resolve to a small single-article
  // document containing the correct provision. See celexForTreatyArticle.
  test('recognises a TFEU article', () => {
    const [citation] = detectCitations('This infringes Article 101 TFEU and is void.');
    assert.equal(citation.celex, '12016E101');
    assert.equal(citation.label, 'TFEU article');
    assert.equal(citation.source, 'eur-lex');
    assert.deepEqual(citation.locator, { kind: 'article', start: 101, paragraph: undefined });
  });

  test('recognises a TEU article with a paragraph locator', () => {
    const [citation] = detectCitations('See Article 6(3) TEU.');
    assert.equal(citation.celex, '12016M006');
    assert.equal(citation.label, 'TEU article');
    assert.deepEqual(citation.locator, { kind: 'article', start: 6, paragraph: 3 });
  });

  test('recognises the Charter, with or without "of Fundamental Rights" spelled out', () => {
    const short = detectCitations('Article 47 of the Charter guarantees an effective remedy.');
    assert.equal(short[0].celex, '12016P047');
    assert.equal(short[0].label, 'Charter article');

    const long = detectCitations('Article 47 of the Charter of Fundamental Rights guarantees an effective remedy.');
    assert.equal(long[0].celex, '12016P047');
  });

  test('recognises the Charter abbreviation "CFR"', () => {
    const [citation] = detectCitations('Article 8 CFR protects personal data.');
    assert.equal(citation.celex, '12016P008');
  });

  test('recognises the French treaty abbreviations and the "de la" form', () => {
    const teu = detectCitations('Voir article 6 TUE.');
    assert.equal(teu[0].celex, '12016M006');

    const charter = detectCitations('article 47 de la Charte des droits fondamentaux.');
    assert.equal(charter[0].celex, '12016P047');
  });

  test('recognises the "Art." abbreviation for a treaty article', () => {
    const [citation] = detectCitations('Art. 102 TFEU prohibits abuse of dominance.');
    assert.equal(citation.celex, '12016E102');
  });

  test('does not treat a bare article number as a treaty citation without a treaty marker', () => {
    assert.deepEqual(detectCitations('Article 6 sets out the general obligations.'), []);
  });

  test('does not mistake an ECHR article for an EU treaty article', () => {
    // "Article 6 of the Convention" (European Convention on Human Rights) is
    // not an EU source; only the EU-treaty markers should match.
    assert.deepEqual(detectCitations('Article 6 of the Convention guarantees a fair trial.'), []);
  });
});

describe('Commission decisions', () => {
  test('routes a C(yyyy) decision to the Commission register', () => {
    const [citation] = detectCitations('Commission Decision C(2019) 3288 final');
    assert.equal(citation.source, 'commission');
    assert.equal(citation.label, 'Commission decision');
    assert.equal(citation.celex, undefined, 'CELEX is not derivable for C(yyyy) decisions');
  });

  test('detects the decision without the Commission prefix', () => {
    const [citation] = detectCitations('see Decision C(2017) 4444');
    assert.equal(citation.source, 'commission');
  });
});

describe('Commission competition case numbers', () => {
  // DG Competition's own case-number convention: distinct from the C(yyyy)
  // decision number above, and not preceded by "Decision" at all. Confirmed
  // against a real citation ("AT.37990, EC Decision of 22 September 2023...").
  test('recognises an antitrust case number', () => {
    const [citation] = detectCitations('AT.37990, EC Decision of 22 September 2023, para. 1(c).');
    assert.equal(citation.value, 'AT.37990');
    assert.equal(citation.source, 'commission');
    assert.equal(citation.label, 'Commission antitrust case');
  });

  test('recognises a State aid case number', () => {
    const [citation] = detectCitations('Case SA.12345 concerned a tax exemption.');
    assert.equal(citation.value, 'SA.12345');
    assert.equal(citation.label, 'Commission State aid case');
  });

  test('recognises a merger case number, with or without the COMP/ prefix', () => {
    const short = detectCitations('Case M.7217 (Facebook/WhatsApp).');
    assert.equal(short[0].value, 'M.7217');
    assert.equal(short[0].label, 'Commission merger case');

    const long = detectCitations('Case COMP/M.7217 (Facebook/WhatsApp).');
    assert.equal(long[0].value, 'COMP/M.7217');
    assert.equal(long[0].label, 'Commission merger case');
  });

  test('does not mistake "M." followed by a name for a merger case number', () => {
    // French abbreviation for "Monsieur" — must not collide with the merger
    // case format, which always has a digit immediately after the dot.
    assert.deepEqual(detectCitations('M. Dupont submitted observations.'), []);
  });

  test('reads a case number written with a space after the dot, as the register files it', () => {
    // From the staff working document on the Commission's 2025 competition report
    // (SWD(2026) 125), footnotes 240 and 285, and its 2026 evaluation of State aid rules for
    // banks (SWD(2026) 85), footnote 206 — each read as no citation at all.
    const [aid] = detectCitations('Case SA. 103901 – The Netherlands – Nationale Investeringsmodule Klimaatprojecten Industrie (NIKI).');
    assert.equal(aid.value, 'SA. 103901');
    assert.equal(aid.caseNumber, 'SA.103901');
    assert.equal(aid.label, 'Commission State aid case');
    const [merger] = detectCitations('Case M. 11807 – United Group/ Motor Oil (Hellas)/ Alpha Satellite TV.');
    assert.equal(merger.caseNumber, 'M.11807');
    assert.equal(merger.caseName, 'United Group/ Motor Oil');
    assert.equal(detectCitations('SA. 35334 – Recapitalisation of the Cooperative Central Bank, Commission decision of 24 February 2014.')[0]?.caseNumber, 'SA.35334');
    assert.deepEqual(detectCitations('Cases SA. 34572 – Greece; and SA.9398 – Italy.').map((c) => c.caseNumber ?? c.value), ['SA.34572', 'SA.9398']);
  });

  test('reads a case number written with a colon in place of the dot', () => {
    // 'Case M:11246 \u2013 Rolex/Bucherer', in the 2026 draft merger guidelines, read as nothing.
    const [citation] = detectCitations('Case M:11246 \u2013 Rolex/Bucherer, recital 40.');
    assert.equal(citation.value, 'M:11246');
    assert.equal(citation.caseNumber, 'M.11246');
    assert.equal(citation.label, 'Commission merger case');
    assert.deepEqual(citation.pinpoint?.paragraphs, [40]);
    assert.equal(detectCitations('Case AT:39740 \u2013 Google Search.')[0]?.caseNumber, 'AT.39740');
    // The dot's own form is untouched, and carries no case number of its own to correct.
    const [plain] = detectCitations('Case M.8124 \u2013 Microsoft/LinkedIn.');
    assert.equal(plain.value, 'M.8124');
    assert.equal(plain.caseNumber, undefined);
  });

  test('keeps the cited pinpoint of a spaced case number', () => {
    const [citation] = detectCitations('Case M. 7932 – Dow/DuPont, paragraph 1975.');
    assert.equal(citation.caseNumber, 'M.7932');
    assert.deepEqual(citation.pinpoint?.paragraphs, [1975]);
  });

  test('does not read a company name ending a sentence as a spaced case number', () => {
    // A short number is taken only after the word "Case", and none after a word.
    assert.deepEqual(detectCitations('M. 2019 a présenté ses observations.'), []);
    assert.deepEqual(detectCitations('Aid granted to Engie SA. 2019 saw a further increase.'), []);
    assert.deepEqual(detectCitations('Carpatair SA. 12345 shares were transferred.'), []);
  });
});

describe('locators', () => {
  test('reads a single point', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, point 80');
    assert.deepEqual(citation.locator, { kind: 'point', start: 80, paragraph: undefined, end: undefined });
  });

  test('reads a point range written with a hyphen', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, points 60-65');
    assert.deepEqual(citation.locator, { kind: 'point', start: 60, paragraph: undefined, end: 65 });
  });

  test('reads a point range written in French', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:238, points 24 à 29');
    assert.deepEqual(citation.locator, { kind: 'point', start: 24, paragraph: undefined, end: 29 });
  });

  test('reads an article locator', () => {
    const citation = find('Directive 2002/58/CE, Article 15', 'Directive 2002/58/CE');
    assert.deepEqual(citation?.locator, { kind: 'article', start: 15, paragraph: undefined, end: undefined });
  });

  test('ignores a locator that appears beyond the lookahead window', () => {
    const [citation] = detectCitations(`ECLI:EU:C:2014:317${' '.repeat(200)}point 80`);
    assert.equal(citation.locator, undefined);
  });

  // Found missing against a real client document: these abbreviations and
  // symbols are all common in practice and none were recognised before —
  // the citation itself was still detected, only the locator was silently lost.
  test('reads the "Art." abbreviation, including the paragraph within the article', () => {
    // "Art. 8(5)" is Article 8, paragraph 5 — not a range, and not "Article 8"
    // with the "(5)" discarded. Found missing against a real client document:
    // the excerpt showed the whole of Article 8 instead of just paragraph 5.
    // On an act: a judgment is cited by paragraph, and an article after one is refused.
    const [citation] = detectCitations('Directive 2002/58/EC, Art. 8(5)');
    assert.deepEqual(citation.locator, { kind: 'article', start: 8, paragraph: 5, end: undefined });
  });

  test('reads the "para." abbreviation', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, para. 1(c)');
    assert.deepEqual(citation.locator, { kind: 'point', start: 1, paragraph: undefined, end: undefined });
  });

  test('reads the "paras." plural abbreviation with a range', () => {
    // Found missing against a real client document ("paras. 35-36"): neither
    // "para\." (requires the "." right after "para", not after "paras") nor
    // the spelled-out "paragraphs?" matched it, so the locator was silently
    // lost even though the citation itself was still detected.
    const [citation] = detectCitations('ECLI:EU:C:2013:160, paras. 35-36');
    assert.deepEqual(citation.locator, { kind: 'point', start: 35, paragraph: undefined, end: 36 });
  });

  test('reads bare "paras" without a trailing period', () => {
    // Found via a proactive citation-format sweep: "paras 40-44" (no period) matched
    // neither "para\." (needs the period right after "para") nor "paragraphs?", so the
    // locator was silently lost even though "paras." (with a period) already worked.
    // Unlike singular "para", plural "paras" is not an ordinary English/French word on
    // its own, so no period is required to avoid false positives.
    const [citation] = detectCitations('ECLI:EU:C:2010:512, paras 40–44');
    assert.deepEqual(citation.locator, { kind: 'point', start: 40, paragraph: undefined, end: 44 });
  });

  test('does not let a later, incidental pinpoint override the actually-cited range', () => {
    // Before the bare-"paras" fix above, this silently reported paragraph 41 instead of
    // the cited 40-44 range, purely because "para. 41" happened to carry a period and
    // "paras 40-44" didn't — a wrong pinpoint shown with full confidence.
    const [citation] = detectCitations(
      'ECLI:EU:C:2010:512, paras 40–44, in particular para. 41.',
    );
    assert.deepEqual(citation.locator, { kind: 'point', start: 40, paragraph: undefined, end: 44 });
  });

  test('still requires the period for singular "para", to avoid colliding with other words', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, a para 40 discussion');
    assert.equal(citation.locator, undefined);
  });

  test('reads bare "para" where it follows the citation directly', () => {
    // UK and Brussels drafting writes "para 62" with no full stop — "Case C-252/21 Meta
    // Platforms, EU:C:2023:537, para 62" lost its pinpoint, and so did "Id. at para 64". Taken
    // only straight after the citation: there it can only be the citation's paragraph, where
    // further along the sentence it could be prose.
    for (const text of ['Case C-252/21 Meta Platforms, EU:C:2023:537, para 62.', 'Case C-252/21 Meta, EU:C:2023:537, at para 62.', 'Judgment in Meta Platforms, C-252/21, EU:C:2023:537, para 62-64 and 70']) {
      const [citation] = detectCitations(text);
      assert.equal(citation.locator?.start, 62, text);
    }
    const [ranged] = detectCitations('Judgment in Meta Platforms, C-252/21, EU:C:2023:537, para 62-64 and 70');
    assert.deepEqual(ranged.pinpoint?.paragraphs, [62, 63, 64, 70]);
    const [id] = detectCitationsAcrossFootnotes(['Case C-252/21 Meta Platforms, EU:C:2023:537, para. 60.', 'Id. at para 64.'])[1];
    assert.equal(id.locator?.start, 64);
  });

  test('a bare "para" further along the sentence is still not a pinpoint', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, which the Court read in its para 40 discussion');
    assert.equal(citation.locator, undefined);
  });

  test('a directly adjacent bare "para" is the pinpoint, not a later one', () => {
    const [citation] = detectCitations('ECLI:EU:C:2010:512, para 40, as explained in paragraph 55 of the Opinion.');
    assert.equal(citation.locator?.start, 40);
  });

  test('reads a section-sign locator with no space', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, §128');
    assert.deepEqual(citation.locator, { kind: 'point', start: 128, paragraph: undefined, end: undefined });
  });

  test('reads a pilcrow locator with no space', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, ¶87');
    assert.deepEqual(citation.locator, { kind: 'point', start: 87, paragraph: undefined, end: undefined });
  });

  test('does not treat the bare word "art" without a period as a locator', () => {
    const [citation] = detectCitations('ECLI:EU:C:2014:317, a fine art 15 exhibit');
    assert.equal(citation.locator, undefined);
  });
});

describe('Commission case locators', () => {
  // The AT./SA./M. detection loop did not call locatorAfter at all — found
  // missing against a real client document ("AT.37990 ... para. 1(c)"): the
  // citation was detected, but no locator was ever attached, unlike every
  // other citation family.
  test('attaches a locator to a Commission competition case number', () => {
    const [citation] = detectCitations('AT.37990, EC Decision of 22 September 2023, para. 1(c).');
    assert.deepEqual(citation.locator, { kind: 'point', start: 1, paragraph: undefined, end: undefined });
  });
});

describe('the name a Commission case is cited under', () => {
  // Kept to check the number against: the Commission's 2026 draft merger guidelines cite
  // `M.7967 – Ball/Rexam`, and M.7967 is another case. Every shape below is from those
  // guidelines or the guidelines on exclusionary abuses.
  const nameOf = (text: string, value: string) => find(text, value)?.caseName;

  test('after a dash, up to where the citation moves on', () => {
    assert.equal(nameOf('See, e.g., Case M.7967 – Ball/Rexam; and Case M.8713 – Tata Steel/thyssenkrupp/JV, paragraphs 1318 et seq.', 'M.7967'), 'Ball/Rexam');
    assert.equal(nameOf('See, e.g., Case M.7967 – Ball/Rexam; and Case M.8713 – Tata Steel/thyssenkrupp/JV, paragraphs 1318 et seq.', 'M.8713'), 'Tata Steel/thyssenkrupp/JV');
    assert.equal(nameOf('Case M.10301 – CVC/Ethniki (patients’ health data)', 'M.10301'), 'CVC/Ethniki');
    assert.equal(nameOf('Case M.7932 – Dow/DuPont and Case M.7278 – General Electric/Alstom (Thermal Power), paragraph 3.', 'M.7932'), 'Dow/DuPont');
    assert.equal(nameOf('Case M.1616 – BSCH/Champalimaud. The Commission also adopted decisions.', 'M.1616'), 'BSCH/Champalimaud');
    assert.equal(nameOf('Case M.12052 – UniCredit/Banco BPM.', 'M.12052'), 'UniCredit/Banco BPM');
    assert.equal(nameOf('Case M.9728 –Altice/Omers/Allianz/Covage, paragraph 12.', 'M.9728'), 'Altice/Omers/Allianz/Covage');
    assert.equal(nameOf('Case AT.40437 – Apple – App Store (music streaming), paragraph 7.', 'AT.40437'), 'Apple – App Store');
  });

  test('without a dash only where it is a merger’s Party/Party', () => {
    assert.equal(nameOf('Case M.6461 Outokumpu/Inoxum, paragraphs 496-510.', 'M.6461'), 'Outokumpu/Inoxum');
    assert.equal(nameOf('AT.37990, EC Decision of 22 September 2023, para. 1(c).', 'AT.37990'), undefined);
    assert.equal(nameOf('Case AT.39740 Google Shopping, paragraph 12.', 'AT.39740'), undefined, 'no slash and no dash: not taken as a name');
  });

  test('is not turned loose as a short form for the rest of the document', () => {
    const [, later] = getCitationContextsForFootnotes([
      'Case M.8713 – Tata Steel/thyssenkrupp/JV, paragraph 189.',
      'Tata Steel/thyssenkrupp/JV, paragraph 12.',
    ]);
    assert.deepEqual(later, []);
  });
});

describe('a Commission decision cited by its numbered sections', () => {
  // Every shape from the Commission's two 2026 sets of guidelines.
  const locatorOf = (text: string, value: string) => find(text, value)?.locator;

  test('one section, a range, and a list', () => {
    assert.deepEqual(locatorOf('See, e.g., Case M.10658 – Norsk Hydro/Alumetal, section 9.1.3.3.7.', 'M.10658'),
      { kind: 'section', start: 9, sections: [{ from: '9.1.3.3.7' }] });
    assert.deepEqual(locatorOf('Case M.11071 – Lufthansa/MEF/ITA, Sections 7.5-7.7.', 'M.11071'),
      { kind: 'section', start: 7, sections: [{ from: '7.5', to: '7.7' }] });
    assert.deepEqual(locatorOf('Case AT.40670 – Google - Adtech and Data-related practices, sections 8.3.4.1 and 8.4.4.1.', 'AT.40670'),
      { kind: 'section', start: 8, sections: [{ from: '8.3.4.1' }, { from: '8.4.4.1' }] });
  });

  test('each case keeps its own section, and one without takes none', () => {
    const text = 'Case M.11793 – Mytheresa/YNAP, Section 6.2.7, and Case M.10615 – Booking/eTraveli, Section 6.4.';
    assert.deepEqual(locatorOf(text, 'M.11793')?.sections, [{ from: '6.2.7' }]);
    assert.deepEqual(locatorOf(text, 'M.10615')?.sections, [{ from: '6.4' }]);
    assert.equal(locatorOf('Case M.7967 – Ball/Rexam and Case M.8713 – Tata Steel, section 5.', 'M.7967'), undefined);
  });

  test("an annex's section is not the decision's", () => {
    assert.equal(locatorOf('Case M.7932 – Dow/DuPont, Annex 5, Section 6.', 'M.7932'), undefined);
  });

  test('a paragraph pinpoint is still a paragraph pinpoint', () => {
    assert.equal(locatorOf('Case M.8713 – Tata Steel/thyssenkrupp/JV, paragraphs 189 et seq.', 'M.8713')?.kind, 'point');
  });
});

/**
 * Every text below is a footnote of the Commission's 2026 draft merger guidelines, and every
 * one put a passage the drafter never cited on screen under a case they did cite. Found by
 * comparing detection against an answer key built from the published PDF without reference
 * to what detection reported — `scripts/answer-keys/`.
 */
describe('a Commission case takes only its own pinpoint', () => {
  const citation = (text: string, value: string) => find(text, value);

  test('not the paragraph of the case cited after it in the same sentence (footnote 143)', () => {
    const text = 'See, e.g., Case M.7278 – General Electric/Alstom (Thermal Power - Renewable Power & Grid Business), Section 8.7.3 and Case M.11177 – Pfizer/Seagen, paragraph 183.';
    assert.deepEqual(citation(text, 'M.7278')?.locator, { kind: 'section', start: 8, sections: [{ from: '8.7.3' }] });
    assert.equal(citation(text, 'M.7278')?.pinpoint, undefined);
    assert.deepEqual(citation(text, 'M.11177')?.pinpoint, { paragraphs: [183] });
  });

  test('a case with no pinpoint of its own takes none from the next (footnote 144)', () => {
    const text = 'See, e.g., Cases M.7932 - Dow/DuPont and Case M.7278 – General Electric/Alstom (Thermal Power - Renewable Power & Grid Business), paragraph 387 and Section 8.7.4.';
    assert.equal(citation(text, 'M.7932')?.locator, undefined);
    assert.deepEqual(citation(text, 'M.7278')?.pinpoint, { paragraphs: [387] });
  });

  test('nor from a judgment cited after it', () => {
    const text = 'See, e.g., Case M.7612 – Hutchison 3G UK/Telefonica UK, and Judgment of 13 July 2023, European Commission v CK Telecoms UK Investments Ltd, C-376/20 P, EU:C:2023:561, paragraph 165.';
    assert.equal(citation(text, 'M.7612')?.locator, undefined);
  });

  test('a parenthesis describing which decision is meant is not a pinpoint (footnote 472)', () => {
    const text = 'Case M.1616 –  BSCH/Champalimaud (Article 21(3) decision of 20.07.1999), paragraphs 65-67; Case M.10494 – VIG/AEGON CEE, paragraph 32.';
    const bsch = citation(text, 'M.1616');
    assert.equal(bsch?.locator?.kind, 'point');
    assert.deepEqual(bsch?.pinpoint, { paragraphs: [65, 66, 67] });
    assert.deepEqual(citation('Case M.4197 – E.ON/Endesa (decision of 20.12.2006), paragraph 25.', 'M.4197')?.pinpoint, { paragraphs: [25] });
  });

  test('nor from the sentence after it (footnote 432)', () => {
    const text = 'See Case M.1346 – EDF / London Electricity; Case M.567 – Lyonnaise des Eaux / Northumbrian Water. The application of Article 21 EUMR has also been considered in a number of other cases.';
    assert.equal(citation(text, 'M.567')?.locator, undefined);
    assert.deepEqual(citation('Case M.8124 – Microsoft/LinkedIn, para. 350. See also recital 12.', 'M.8124')?.pinpoint, { paragraphs: [350] },
      'an abbreviation before the pinpoint is not the end of the sentence');
  });

  test("an annex's paragraph is not the decision's", () => {
    assert.equal(citation('See, e.g., Case M.9730 – FCA/PSA, Economic Annex, paragraph 45.', 'M.9730')?.locator, undefined);
    assert.equal(citation('See, e.g., Case M.10896 – Orange/MásMóvil, Annex A, paragraph 5 et seq.', 'M.10896')?.locator, undefined);
    assert.equal(citation('See, e.g., Case M.7612 – H3G UK/Telefónica UK, Annex A, paragraphs 96-100 and Section 3.1.', 'M.7612')?.locator, undefined);
    assert.deepEqual(citation('See, e.g., Case M.7932 – Dow/DuPont, paragraphs 2337–2352 and Annex 5.', 'M.7932')?.locator,
      { kind: 'point', start: 2337, paragraph: undefined, end: 2352 }, 'an annex named after the pinpoint takes nothing from it');
  });
});

describe('a lettered paragraph is not the paragraph its number names', () => {
  // Orange/MásMóvil numbers paragraphs inserted into its decision `1605a` and `1694b`; the
  // guidelines cite three of them. Read as 1605, the pane showed the paragraph before the one
  // cited.
  test('refused, rather than read as its number', () => {
    assert.equal(find('See, e.g., Case M.10896 – Orange/MásMóvil, paragraph 1605a.', 'M.10896')?.locator, undefined);
    assert.equal(find('Case M.10896 – Orange/MásMóvil, paragraph 1694b; Case M.7000 – Liberty Global/Ziggo, paragraph 373.', 'M.10896')?.locator, undefined);
    assert.equal(find('Directive 2002/58/EC, Article 15a', 'Directive 2002/58/EC')?.locator, undefined);
  });

  test('the forms that only look similar still read', () => {
    assert.deepEqual(find('Case C-131/12, ECLI:EU:C:2014:317, para. 1(c).', 'ECLI:EU:C:2014:317')?.locator,
      { kind: 'point', start: 1, paragraph: undefined, end: undefined });
    assert.equal(find('Regulation (EU) 2016/679, Article 17(1)(b)', 'Regulation (EU) 2016/679')?.locator?.start, 17);
    assert.equal(find('Case M.10896 – Orange/MásMóvil, paragraph 1605 and 1606.', 'M.10896')?.locator?.start, 1605);
  });
});

describe('an act named in the title of another act', () => {
  // Footnote 47 of the 2026 draft merger guidelines. The paragraphs are the Form's, in Annex I
  // to Regulation 2023/914; the acts the title names were given them.
  const text = 'See also Annex I to the Commission Implementing Regulation (EU) 2023/914 of 20 April 2023 implementing Council Regulation (EC) No 139/2004 on the control of concentrations between undertakings and repealing Commission Regulation (EC) No 802/2004, Form Relating to the Notification of a Concentration Pursuant to Council Regulation (EC) No 139/2004, paragraphs 13-14.';

  test('takes no pinpoint that belongs to the act whose title it is in', () => {
    const acts = detectCitations(text).filter((citation) => citation.source === 'eur-lex');
    assert.deepEqual(acts.map((citation) => citation.celex), ['32023R0914', '32004R0139', '32004R0802', '32004R0139']);
    assert.deepEqual(acts.map((citation) => citation.locator), [undefined, undefined, undefined, undefined]);
  });

  test('an act cited for itself keeps its pinpoint', () => {
    assert.equal(find('See Regulation (EU) 2022/1925, Article 6(5).', 'Regulation (EU) 2022/1925')?.locator?.start, 6);
    assert.equal(find('Undertakings operating under Regulation (EU) 2022/1925, Article 6(5), must comply.', 'Regulation (EU) 2022/1925')?.locator?.start, 6,
      '"under" alone is prose; it is a title only where an instrument was named before it');
  });
});

describe('pinpoints cited "et seq."', () => {
  // From the Commission's 2026 draft merger guidelines, footnote 28. The list stopped at the
  // first "et seq.", so the pane showed recital 189 as all of what this footnote cites.
  test('keeps every paragraph of a list whose items are each "et seq."', () => {
    const [citation] = detectCitations('See, e.g., Case M.8713 – Tata Steel/thyssenkrupp/JV, paragraphs 189 et seq., 1324 et seq. and 1398 et seq.');
    assert.deepEqual(citation.pinpoint, { paragraphs: [189, 1324, 1398], following: [189, 1324, 1398] });
    assert.equal(citation.locator?.start, 189);
  });

  test('and does not reach across the semicolon into the next case', () => {
    // Footnote 30 of the same guidelines.
    const text = 'See, e.g., Case M.7932 – Dow/DuPont, paragraphs 1975 et seq.; Case M.8084 – Bayer/Monsanto, paragraphs 61 et seq., 1004 et seq.; and Case M.11177 – Pfizer/Seagen, paragraphs 18-20, 179-185.';
    assert.deepEqual(find(text, 'M.7932')?.pinpoint, { paragraphs: [1975], following: [1975] });
    assert.deepEqual(find(text, 'M.8084')?.pinpoint, { paragraphs: [61, 1004], following: [61, 1004] });
    assert.deepEqual(find(text, 'M.11177')?.pinpoint, { paragraphs: [18, 19, 20, 179, 180, 181, 182, 183, 184, 185] },
      'a list with no "et seq." carries no `following`');
  });

  test('reads the other spellings: ff., et seqq., and the French et s. and et suiv.', () => {
    assert.deepEqual(detectCitations('Case M.8124, paragraph 350 ff.')[0].pinpoint, { paragraphs: [350], following: [350] });
    assert.deepEqual(detectCitations('Case M.8124, paragraphs 350 et seqq.')[0].pinpoint, { paragraphs: [350], following: [350] });
    // French "et" is also a joiner, which is exactly what the list used to be split on.
    assert.deepEqual(detectCitations('Affaire AT.39740, points 40 et s. et 52 et suiv.')[0].pinpoint,
      { paragraphs: [40, 52], following: [40, 52] });
    assert.deepEqual(detectCitations('Affaire AT.39740, points 40 et 52.')[0].pinpoint, { paragraphs: [40, 52] });
  });

  test('marks only the items that say so', () => {
    const [citation] = detectCitations('Case C-413/14 P, paras 40–44, 46 et seq. and 48.');
    assert.deepEqual(citation.pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46, 48], following: [46] });
  });
});

describe('result set', () => {
  test('returns citations in document order', () => {
    const text = 'Directive 2002/58/CE, then Case C-293/12, then C(2019) 3288.';
    const indexes = detectCitations(text).map((citation) => citation.index);
    assert.deepEqual([...indexes].sort((a, b) => a - b), indexes);
  });

  test('returns an empty list when nothing is recognised', () => {
    assert.deepEqual(detectCitations('This footnote cites no EU source.'), []);
  });

  test('keeps the same citation cited at two different positions', () => {
    const citations = detectCitations('Case C-293/12 ... and again Case C-293/12.');
    assert.equal(citations.length, 2);
  });
});

describe('detectCitationsAcrossFootnotes (explicitly defined short forms)', () => {
  // The single most common real citation pattern: cite in full once, then abbreviate for
  // the rest of the document. detectCitations alone cannot resolve the later, shorthand
  // footnotes — it only ever sees one footnote's text at a time.
  test('resolves a later footnote that only uses a defined case-name short form', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 40 ("Akzo Nobel").',
      'Akzo Nobel, para. 45.',
    ]);
    assert.equal(second.length, 1);
    assert.equal(second[0].ecli, 'ECLI:EU:C:2010:512');
    assert.equal(second[0].source, 'curia');
    assert.deepEqual(second[0].locator, { kind: 'point', start: 45, paragraph: undefined, end: undefined });
  });

  test('reads a short form the document defines in its running text, not in a note', () => {
    // The 2026 draft merger guidelines open by defining the EUMR in their first paragraph and
    // then cite "EUMR, Article 2" in 26 footnotes. Read from the notes alone, those came out as
    // nothing at all where an article followed, and as an undefined short form where a recital
    // did.
    const prose = ['Council Regulation (EC) No 139/2004 of 20 January 2004 on the control of concentrations '
      + 'between undertakings (\u2018EUMR\u2019) requires the Commission to appraise concentrations.'];
    const notes = ['EUMR, Article 2.', 'EUMR, recital 6.'];
    assert.deepEqual(detectCitationsAcrossFootnotes(notes)[0], [], 'without the prose there is nothing to resolve against');

    const [article, recital] = detectCitationsAcrossFootnotes(notes, { definitions: prose });
    assert.equal(article[0].celex, '32004R0139');
    assert.equal(article[0].status, 'resolved');
    assert.deepEqual(article[0].locator, { kind: 'article', start: 2, paragraph: undefined, end: undefined });
    assert.equal(recital[0].celex, '32004R0139');
    assert.deepEqual(recital[0].locator, { kind: 'point', start: 6, paragraph: undefined, end: undefined });
  });

  test('prose defines a name, never a concept', () => {
    // A quoted parenthesis in prose is as often a concept as a short form, and the guidelines on
    // exclusionary abuses put one a sentence after citing the Treaty article it belongs to.
    const prose = ['Article 102 TFEU prohibits abuse of a dominant position. An undertaking may '
      + 'nonetheless rely on an (\u2018objective necessity defence\u2019) in such a case.'];
    assert.deepEqual(detectCitationsAcrossFootnotes(['Objective necessity defence, paragraph 5.'], { definitions: prose })[0], []);
    // Nor across a sentence, even where the term does read as a name.
    const across = ['Regulation (EU) 2022/1925 lays down harmonised rules. The Commission applies the (\u2018DMA\u2019).'];
    assert.deepEqual(detectCitationsAcrossFootnotes(['DMA, Article 6(5).'], { definitions: across })[0], []);
  });

  test('a short form takes the pinpoint beside it, never one further on in the sentence', () => {
    // Both from the 2026 draft merger guidelines, and both wrong the other way round: a short
    // form standing in a footnote's prose reached a pinpoint belonging to something else.
    const prose = ['Council Regulation (EC) No 139/2004 (\u2018EUMR\u2019) applies.'];

    // The article is the Treaty's; the footnote says so.
    const [first] = detectCitationsAcrossFootnotes([
      'The rules set out in the EUMR are among the competition rules referred to in Article 3(1)(b) '
      + 'of the TFEU as necessary for the functioning of the internal market.',
    ], { definitions: prose });
    const regulation = first.find((citation) => citation.celex === '32004R0139');
    assert.ok(regulation, 'the Regulation is still cited');
    assert.equal(regulation.pinpoint, undefined, 'and carries no pinpoint of its own');
    assert.ok(first.some((citation) => citation.celex === '12016E003'), 'the Treaty article is its own citation');

    // The paragraph is the judgment's, reached through "ibid.".
    const [second] = detectCitationsAcrossFootnotes([
      'EUMR, recital 6, and Judgment of 13 July 2023, European Commission v CK Telecoms UK Investments Ltd, '
      + 'C-376/20 P, EU:C:2023:561, paragraph 87. The EUMR contains neither positive nor negative presumptions '
      + 'that a merger is compatible or incompatible with the internal market (ibid., paragraph 71).',
    ], { definitions: prose });
    const inProse = second.filter((citation) => citation.celex === '32004R0139');
    assert.ok(inProse.length >= 1);
    assert.deepEqual(inProse.at(-1)?.pinpoint?.paragraphs, undefined, 'the prose mention takes no paragraph');
    // Beside the term it is still read, in either of the two ways it is written.
    assert.deepEqual(detectCitationsAcrossFootnotes(['EUMR, Article 2.'], { definitions: prose })[0][0]?.locator,
      { kind: 'article', start: 2, paragraph: undefined, end: undefined });
    assert.deepEqual(detectCitationsAcrossFootnotes(['EUMR (Article 2).'], { definitions: prose })[0][0]?.locator,
      { kind: 'article', start: 2, paragraph: undefined, end: undefined });
  });

  test('a note defining the same term again is the nearer definition', () => {
    const prose = ['Regulation (EU) 2016/679 (\u2018the Regulation\u2019) applies.'];
    const [, second] = detectCitationsAcrossFootnotes([
      'Council Regulation (EC) No 139/2004 (\u2018the Regulation\u2019).',
      'The Regulation, Article 2.',
    ], { definitions: prose });
    assert.equal(second[0].celex, '32004R0139');
  });

  test('nothing the prose itself cites is reported as a citation of the document', () => {
    // Only short forms are taken from the body here. The citations written into the running
    // text are the parenthesis reader's to report, and are listed by the pane separately.
    const prose = ['The Court held otherwise in Case C-413/14 P Intel v Commission, EU:C:2017:632, paragraph 138.'];
    assert.deepEqual(detectCitationsAcrossFootnotes([], { definitions: prose }), []);
    assert.deepEqual(detectCitationsAcrossFootnotes(['See above.'], { definitions: prose })[0], []);
  });

  test('resolves a later footnote that only uses a defined legislation acronym', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'Regulation (EU) 2022/1925 (the "DMA").',
      'DMA, Article 6(5).',
    ]);
    assert.equal(second.length, 1);
    assert.equal(second[0].celex, '32022R1925');
    assert.deepEqual(second[0].locator, { kind: 'article', start: 6, paragraph: 5, end: undefined });
  });

  test('recognises a curly-quoted defined term', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'Opinion of Advocate General Kokott, ECLI:EU:C:2010:229 (“Kokott Opinion”).',
      'Kokott Opinion, para. 12.',
    ]);
    assert.equal(second.length, 1);
    assert.equal(second[0].ecli, 'ECLI:EU:C:2010:229');
    assert.equal(second[0].documentType, 'opinion');
  });

  test('does not self-match the definition footnote against its own parenthetical', () => {
    const [first] = detectCitationsAcrossFootnotes([
      'ECLI:EU:C:2010:512, para. 40 ("Akzo Nobel").',
    ]);
    assert.equal(first.length, 1, 'only the hard ECLI match, not a spurious second match on "Akzo Nobel"');
  });

  test('reports an undefined short form as an unresolved gap rather than silently dropping it', () => {
    // Previously this returned nothing at all: a bare party name was never matched, so a
    // real citation the reader would recognise came back as "no citation in this footnote".
    // "Intel" names more than one EU competition case and this footnote gives nothing to
    // choose between them, so the reviewer is shown the candidates and asked, not guessed at.
    const [only] = detectCitationsAcrossFootnotes(['Intel, para. 132.']);
    assert.equal(only.length, 1);
    assert.equal(only[0].status, 'unresolved_ambiguous');
    assert.equal(only[0].celex, undefined, 'an ambiguous short form must never carry a resolved identifier');
    assert.ok((only[0].candidates?.length ?? 0) > 1);
  });

  test('resolves a party name that the document cited in full but never defined in quotes', () => {
    // Most drafting never declares a short form in quotes at all — it states the case in
    // full once and abbreviates from then on. Requiring an explicit parenthetical missed
    // every one of those, which is the common case, not the exception.
    const [, second] = detectCitationsAcrossFootnotes([
      'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 40.',
      'Akzo Nobel, para. 45.',
    ]);
    assert.equal(second.length, 1);
    assert.equal(second[0].status, 'resolved');
    assert.equal(second[0].resolutionMethod, 'generated_variant');
    assert.equal(second[0].ecli, 'ECLI:EU:C:2010:512');
    assert.deepEqual(second[0].locator, { kind: 'point', start: 45, paragraph: undefined, end: undefined });
  });

  test('does not treat an inferred short form used as prose as a citation', () => {
    // A generated variant is inferred, not declared, so it only counts where the text is
    // unmistakably citing: carrying a pinpoint. Without this, "the Akzo Nobel line of
    // cases" would put a source panel behind a phrase the drafter never meant as a
    // reference.
    const [, second] = detectCitationsAcrossFootnotes([
      'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 40.',
      'This follows the Akzo Nobel line of cases.',
    ]);
    assert.deepEqual(second, []);
  });

  test('an explicitly declared short form still needs no pinpoint', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'ECLI:EU:C:2010:512 ("Akzo Nobel").',
      'This follows Akzo Nobel.',
    ]);
    assert.equal(second.length, 1);
    assert.equal(second[0].resolutionMethod, 'explicit_alias');
  });

  test('does not duplicate a citation when a footnote uses both the short form and the full identifier together', () => {
    // e.g. "See Akzo Nobel, ECLI:EU:C:2010:512, para. 40" — "Akzo Nobel" is plain framing
    // text right next to the restated ECLI for the very same document, not a second,
    // independent shorthand reference; it must not produce a duplicate chip.
    const [, second] = detectCitationsAcrossFootnotes([
      'ECLI:EU:C:2010:512 ("Akzo Nobel").',
      'See Akzo Nobel, ECLI:EU:C:2010:512, para. 40; and Case C-1/10, Second Authority, paras 25–27.',
    ]);
    assert.equal(second.length, 2, 'the Akzo Nobel ECLI once, and the unrelated C-1/10, not three');
    assert.equal(second.filter((citation) => citation.ecli === 'ECLI:EU:C:2010:512').length, 1);
  });

  test('resolves the same defined term across multiple later footnotes independently', () => {
    const [, second, third] = detectCitationsAcrossFootnotes([
      'ECLI:EU:C:2010:512 ("Akzo Nobel").',
      'Akzo Nobel, para. 41.',
      'See further Akzo Nobel, para. 60.',
    ]);
    assert.deepEqual(second[0].locator, { kind: 'point', start: 41, paragraph: undefined, end: undefined });
    assert.deepEqual(third[0].locator, { kind: 'point', start: 60, paragraph: undefined, end: undefined });
  });

  // From the Commission's 2026 draft merger guidelines. The term names the Notice, which
  // detection does not report; the Regulation is only in the Notice's title. Bound to the
  // Regulation, every later use of the term showed the Merger Regulation as the document cited.
  test('does not give an act the term defined for a notice whose title names it', () => {
    const [first, second] = detectCitationsAcrossFootnotes([
      'See Commission Notice on a simplified treatment for certain concentrations under Council Regulation (EC) No 139/2004 on the control of concentrations between undertakings, OJ C 160, 5.5.2023, p.1 (‘Notice on Simplified Procedure’).',
      'Notice on Simplified Procedure, paragraph 5(d)(bb).',
    ]);
    assert.deepEqual(first.map((citation) => citation.celex), ['32004R0139'], 'the Regulation is still cited where it is named');
    // What is left is the ordinary report of a name Ibid cannot place: asked about, not answered.
    assert.ok(second.length > 0);
    assert.ok(second.every((citation) => citation.status !== 'resolved' && !citation.celex && !citation.ecli && !citation.caseNumber));
  });

  test('does not give a term to an act named inside another act’s title', () => {
    // Nearest to the term is the Regulation being repealed. Nor does the term pass back to the
    // act at the head of the title: whether it would be right to is not something the text
    // around a single citation can settle, and an undefined term shows nothing wrong.
    const [, second] = detectCitationsAcrossFootnotes([
      'Commission Implementing Regulation (EU) 2023/914 implementing Council Regulation (EC) No 139/2004 and repealing Commission Regulation (EC) No 802/2004 (‘Implementing Regulation’).',
      'See the Implementing Regulation.',
    ]);
    assert.deepEqual(second, []);
  });

  test('does not give a judgment’s short name to the Treaty article it interprets', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, on Article 102 TFEU (‘Intel’).',
      'Intel, paragraph 138.',
    ]);
    assert.equal(second.some((citation) => citation.celex === '12016E102'), false);
  });

  test('still gives the term to the act it follows where nothing else is named first', () => {
    // The same guidelines, and the shape the rule above must leave alone: an article of the
    // act is not a different instrument.
    const [, second] = detectCitationsAcrossFootnotes([
      'As guaranteed by Article 22 of Regulation (EU) 2024/1083 establishing a common framework for media services in the internal market (the ‘European Media Freedom Act’).',
      'Article 22 European Media Freedom Act.',
    ]);
    assert.equal(second.length, 1);
    assert.equal(second[0].celex, '32024R1083');
    assert.equal(second[0].resolutionMethod, 'explicit_alias');
  });

  test('reads each act of a list against its own term', () => {
    // A term already declared ends the reference it closed, so the second act is not taken
    // for part of the first one's title.
    const [, second] = detectCitationsAcrossFootnotes([
      'Regulation (EU) 2022/1925 (‘DMA’) and Regulation (EU) 2022/2065 (‘DSA’).',
      'DMA, Article 6; DSA, Article 34.',
    ]);
    assert.deepEqual(second.map((citation) => citation.celex), ['32022R1925', '32022R2065']);
  });
});

describe('getCitationContextsForFootnotes', () => {
  test('carries the resolved citation fields and builds a context around the short form', () => {
    const [, second] = getCitationContextsForFootnotes([
      'ECLI:EU:C:2010:512 ("Akzo Nobel").',
      'Akzo Nobel, para. 45.',
    ]);
    assert.equal(second[0].ecli, 'ECLI:EU:C:2010:512');
    assert.ok(second[0].context.includes('Akzo Nobel, para. 45'));
  });
});

describe('getCitationContexts', () => {
  test('collapses whitespace in the surrounding context', () => {
    const [context] = getCitationContexts('Judgment in\n\n   Case C-293/12   here.');
    assert.ok(!/\s{2}/.test(context.context));
    assert.ok(context.context.includes('C-293/12'));
  });

  test('marks a truncated context with ellipses on both sides', () => {
    const filler = 'x'.repeat(400);
    const [context] = getCitationContexts(`${filler} Case C-293/12 ${filler}`);
    assert.ok(context.context.startsWith('…'));
    assert.ok(context.context.endsWith('…'));
  });

  test('omits ellipses when the whole text is inside the radius', () => {
    const [context] = getCitationContexts('Case C-293/12.');
    assert.ok(!context.context.startsWith('…'));
    assert.ok(!context.context.endsWith('…'));
  });

  test('honours a custom radius', () => {
    const filler = 'x'.repeat(400);
    const [narrow] = getCitationContexts(`${filler} Case C-293/12 ${filler}`, 20);
    const [wide] = getCitationContexts(`${filler} Case C-293/12 ${filler}`, 200);
    assert.ok(narrow.context.length < wide.context.length);
  });

  test('carries the citation fields through unchanged', () => {
    const [context] = getCitationContexts('Directive 2002/58/CE, Article 15');
    assert.equal(context.celex, '32002L0058');
    assert.equal(context.source, 'eur-lex');
  });
});

describe('Commission decisions, as the Commission writes them', () => {
  test('a pre-2012 antitrust file number is the Commission\'s case, never a court\'s', () => {
    // "COMP/C-3/37.990" read as Case C-3/37 — a court case from 1937, resolved, and handed the
    // decision's recitals as its paragraphs.
    const citations = detectCitations('Commission Decision of 13 May 2009 in Case COMP/C-3/37.990 – Intel, recitals 916 to 925.');
    assert.equal(citations.length, 1);
    const [intel] = citations;
    assert.equal(intel.source, 'commission');
    assert.equal(intel.value, 'COMP/C-3/37.990');
    assert.equal(intel.caseNumber, 'AT.37990');
    assert.equal(intel.caseName, 'Intel');
    assert.deepEqual(intel.pinpoint?.paragraphs, [916, 917, 918, 919, 920, 921, 922, 923, 924, 925]);
  });

  test('reads the file numbers without a directorate, and the DG IV ones before them', () => {
    assert.equal(find('Case COMP/38.784 – Wanadoo España v Telefónica, recitals 211 to 215.', 'COMP/38.784')?.caseNumber, 'AT.38784');
    assert.equal(find('Case COMP/39.525 – Telekomunikacja Polska.', 'COMP/39.525')?.caseNumber, 'AT.39525');
    // Recognised, so it is not read as anything else, but not translated: see the detector.
    const old = find('Case IV/35.337 – X, recital 3.', 'IV/35.337');
    assert.equal(old?.source, 'commission');
    assert.equal(old?.caseNumber, undefined);
  });

  test('a Commission case\'s name is not a short form of a judgment of the same name', () => {
    // "Intel" after AT.37990 was resolved to the Court's Intel judgment, opened at a paragraph
    // 916 it does not have.
    const [, decision] = detectCitationsAcrossFootnotes([
      'Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraph 138.',
      'Commission Decision of 13 May 2009 in Case AT.37990 – Intel, recital 916.',
    ]);
    assert.deepEqual(decision.map((citation) => citation.value), ['AT.37990']);
  });

  test('an article named in an act\'s title is not the act\'s pinpoint', () => {
    const regulation = find('Council Regulation (EC) No 1/2003 of 16 December 2002 on the implementation of the rules on competition laid down in Articles 81 and 82 of the Treaty (OJ L 1, 4.1.2003, p. 1).', 'Regulation (EC) No 1/2003');
    assert.equal(regulation?.celex, '32003R0001');
    assert.equal(regulation?.locator, undefined);
    const decision = find('Commission Decision 2007/53/EC of 24 March 2004 relating to a proceeding pursuant to Article 82 of the EC Treaty (Case COMP/C-3/37.792 — Microsoft).', 'Decision 2007/53/EC');
    assert.equal(decision?.locator, undefined);
    assert.equal(find('Regulation (EC) No 1/2003 and Article 102 TFEU.', 'Regulation (EC) No 1/2003')?.locator, undefined);
    // The act's own provision still reads, including one that points back at the act.
    assert.equal(find('Regulation (EC) No 139/2004 (OJ L 24, 29.1.2004, p. 1), Article 2(3).', 'Regulation (EC) No 139/2004')?.locator?.start, 2);
    assert.equal(find('Regulation (EC) No 139/2004, Article 2(3) of that Regulation.', 'Regulation (EC) No 139/2004')?.locator?.start, 2);
  });

  test('nor one its title names by another act\'s abbreviation', () => {
    // COM(2024) 357, footnote 118: the Decision was opened at an Article 28(7) it does not have.
    const decision = find('Commission Implementing Decision (EU) 2021/915 of 4 June 2021 on standard contractual clauses between controllers and processors under Article 28(7) GDPR and Article 29(7) GDPR (C/2021/3701).', 'Decision (EU) 2021/915');
    assert.equal(decision?.celex, '32021D0915');
    assert.equal(decision?.locator, undefined);
    // An act's own article under its own abbreviation is still its pinpoint.
    const dma = find('Regulation (EU) 2022/1925, Article 6(5) DMA.', 'Regulation (EU) 2022/1925')?.locator;
    assert.equal(dma?.start, 6);
    assert.equal(dma?.paragraph, 5);
  });
});

describe('the Court of Justice\'s numbers from before 1989, as the Court writes them', () => {
  test('reads a bare case number in front of its ECLI', () => {
    const [citation] = detectCitations('Judgment of 13 February 1979, Hoffmann-La Roche v Commission, 85/76, EU:C:1979:36, paragraph 91.');
    assert.equal(citation.caseNumber, 'C-85/76');
    assert.equal(citation.celex, '61976CJ0085');
    assert.equal(citation.caseName, 'Hoffmann-La Roche v Commission');
  });

  test('so later short forms of it resolve', () => {
    const [, later] = detectCitationsAcrossFootnotes([
      'Judgment of 13 February 1979, Hoffmann-La Roche v Commission, 85/76, EU:C:1979:36, paragraph 91.',
      'Hoffmann-La Roche, paragraph 38.',
    ]);
    assert.equal(later[0].status, 'resolved');
    assert.equal(later[0].celex, '61976CJ0085');
    assert.deepEqual(later[0].pinpoint?.paragraphs, [38]);
  });

  test('a joined group of them is one judgment, named after the group', () => {
    const citations = detectCitations('Joined Cases 40/73 to 48/73, 50/73, 54/73 to 56/73, 111/73, 113/73 and 114/73 Suiker Unie and Others v Commission, EU:C:1975:174, paragraph 173.');
    assert.equal(citations.length, 1);
    assert.equal(citations[0].caseNumber, 'C-40/73');
    assert.equal(citations[0].celex, '61973CJ0040');
    assert.equal(citations[0].caseName, 'Suiker Unie and Others v Commission');
  });

  test('refuses a bare number the citation does not vouch for', () => {
    // A regulation's number is not a case's, and neither is a number after the ECLI's year.
    const [citation] = detectCitations('Regulation No 17/62 applied; see judgment of 13 February 1979, Hoffmann-La Roche v Commission, EU:C:1979:36.');
    assert.equal(citation.caseNumber, undefined);
    assert.equal(detectCitations('Judgment of 1970, X v Commission, 85/76, EU:C:1970:1.').find((match) => match.ecli)?.caseNumber, undefined);
    // Nor at the General Court, which did not exist before 1989.
    assert.equal(detectCitations('X v Commission, 85/76, EU:T:1990:1.').find((match) => match.ecli)?.caseNumber, undefined);
  });
});

describe('"cited in footnote 2", as the Court and the Commission write "supra note 2"', () => {
  const judgments = [
    'Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraphs 138 and 139.',
    'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547, paragraph 76.',
  ];

  test('the footnote named says which of two cases of the same name is meant', () => {
    const [, , third] = detectCitationsAcrossFootnotes([...judgments, 'Intel v Commission, cited in footnote 1, paragraph 136.']);
    assert.equal(third[0].status, 'resolved');
    assert.equal(third[0].celex, '62014CJ0413');
    assert.equal(third[0].resolutionMethod, 'numbered_footnote');
    assert.deepEqual(third[0].pinpoint?.paragraphs, [136]);
    const [, , fourth] = detectCitationsAcrossFootnotes([...judgments, 'Intel v Commission, cited above in footnote 2, paragraph 80.']);
    assert.equal(fourth[0].celex, '62009TJ0286');
  });

  test('without the number, two cases of the same name stay a question', () => {
    const [, , third] = detectCitationsAcrossFootnotes([...judgments, 'Intel v Commission, cited above, paragraph 136.']);
    assert.equal(third[0].status, 'unresolved_ambiguous');
  });

  test('a name the document never defined still reads through the footnote it points at', () => {
    // "85/76" was not read then, so the name was never registered; the number still leads there.
    const [, second] = detectCitationsAcrossFootnotes([
      'Case 85/76 Hoffmann-La Roche v Commission [1979] ECR 461, paragraph 91.',
      'The judgment cited in footnote 1, paragraph 38.',
    ]);
    assert.equal(second[0].status, 'resolved');
    assert.equal(second[0].celex, '61976CJ0085');
    assert.equal(second[0].backReference?.footnote, 1);
    assert.deepEqual(second[0].pinpoint?.paragraphs, [38]);
  });

  test('reads the French', () => {
    const [, second, third] = detectCitationsAcrossFootnotes([
      'Arrêt du 6 septembre 2017, Intel/Commission, C‑413/14 P, EU:C:2017:632, point 138.',
      'Arrêt Intel/Commission, précité à la note 1, point 139.',
      'Arrêt Intel, point 140.',
    ]);
    assert.equal(second[0].celex, '62014CJ0413');
    assert.deepEqual(second[0].pinpoint?.paragraphs, [139]);
    assert.equal(third[0].celex, '62014CJ0413');
    assert.deepEqual(third[0].pinpoint?.paragraphs, [140]);
  });

  test('a definition pointed at is not an authority cited', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraph 138.',
      'As defined in footnote 1 above.',
    ]);
    assert.deepEqual(second, []);
  });
});

describe('case names that carry a nickname', () => {
  test('the parties are the name, and the nickname is a short form of its own', () => {
    const [android, , later] = detectCitationsAcrossFootnotes([
      'Judgment of 14 September 2022, Google and Alphabet v Commission (Google Android), T‑604/18, EU:T:2022:541, paragraph 639.',
      'Judgment of 10 September 2024, Google and Alphabet v Commission (Google Shopping), C‑48/22 P, EU:C:2024:726, paragraph 165.',
      'Google Android, paragraph 640; Google Shopping, paragraph 166.',
    ]);
    assert.equal(android[0].caseName, 'Google and Alphabet v Commission (Google Android)');
    assert.deepEqual(later.map((citation) => citation.celex), ['62018TJ0604', '62022CJ0048']);
  });

  test('the formation that sat is not a nickname', () => {
    const [citation] = detectCitations('Judgment of 6 October 2015, Schrems v Data Protection Commissioner (Grand Chamber), C-362/14, EU:C:2015:650, paragraph 94.');
    assert.equal(citation.caseName, 'Schrems v Data Protection Commissioner');
  });

  test('a French Advocate General\'s opinion is named after the case "dans l\'affaire"', () => {
    const [citation] = detectCitations('Conclusions de l\'avocat général Wahl dans l\'affaire Intel/Commission (C‑413/14 P, EU:C:2016:788, point 93).');
    assert.equal(citation.caseName, 'Intel/Commission');
    assert.equal(citation.celex, '62014CC0413');
  });
});

describe('the footnote a short form says it was cited in', () => {
  test('is checked against what that footnote cites', () => {
    const [, , right, wrong] = detectCitationsAcrossFootnotes([
      'Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraph 138.',
      'Judgment of 3 July 1991, AKZO v Commission, C-62/86, EU:C:1991:286, paragraph 60.',
      'Intel v Commission, cited in footnote 1, paragraph 139.',
      'Intel v Commission, cited in footnote 2, paragraph 140.',
    ]);
    assert.deepEqual(right[0].citedIn, { footnote: 1, agrees: true });
    // The name still resolves it; the number is reported as not matching.
    assert.equal(wrong[0].celex, '62014CJ0413');
    assert.deepEqual(wrong[0].citedIn, { footnote: 2, agrees: false });
  });
});

describe('acts adopted before 1999, with two-digit years', () => {
  test('reads the year where the text marks it', () => {
    // The Data Protection Directive and the first Merger Regulation, cited as they are written.
    assert.equal(find('Directive 95/46/EC of the European Parliament and of the Council, Article 7(f).', 'Directive 95/46/EC')?.celex, '31995L0046');
    assert.equal(find('Council Regulation (EEC) No 4064/89 of 21 December 1989, Article 2(3).', 'Regulation (EEC) No 4064/89')?.celex, '31989R4064');
    assert.equal(find('Regulation (EEC) No 2913/92', 'Regulation (EEC) No 2913/92')?.celex, '31992R2913');
    assert.equal(find('Council Directive 85/374/EEC', 'Directive 85/374/EEC')?.celex, '31985L0374');
  });

  test('only for the years that were written that way', () => {
    // Four digits from 1999; nothing before the first acts of 1958.
    assert.deepEqual(detectCitations('Directive 99/44/EC'), []);
    assert.deepEqual(detectCitations('Directive 45/12/EEC'), []);
  });
});

describe('found by a third batch of Commission-style footnotes', () => {
  test('the next citation\'s wording does not retype this one', () => {
    const [judgment, order] = detectCitations('Judgment of 11 September 2014, MasterCard and Others v Commission, C‑382/12 P, EU:C:2014:2201, paragraph 161; Order of 29 February 2024, X v Commission, C‑1/24 P(R), EU:C:2024:180, paragraph 3.');
    assert.equal(judgment.documentType, 'judgment');
    assert.equal(judgment.celex, '62012CJ0382');
    assert.equal(order.documentType, 'order');
  });

  test('a recital numbered in brackets, the way the Commission numbers them', () => {
    assert.deepEqual(find('Commission Decision of 27 June 2017 in Case AT.39740 – Google Search (Shopping), recitals (344) to (350).', 'AT.39740')?.pinpoint?.paragraphs, [344, 345, 346, 347, 348, 349, 350]);
    assert.deepEqual(find('Case M.8677 – Siemens/Alstom, recitals (12), (15) and (20).', 'M.8677')?.pinpoint?.paragraphs, [12, 15, 20]);
    assert.deepEqual(find('Regulation (EU) 2022/1925, recital (14).', 'Regulation (EU) 2022/1925')?.pinpoint?.paragraphs, [14]);
    // Only the recital's own number: a bracketed aside is still an aside.
    assert.deepEqual(find('Case M.1616 – BSCH/Champalimaud (Article 21(3) decision of 20.07.1999), paragraphs 65-67.', 'M.1616')?.pinpoint?.paragraphs, [65, 66, 67]);
  });

  test('several articles of one treaty, named once', () => {
    const citations = detectCitations('Articles 101(1) and 102 TFEU; Articles 7 and 8 of the Charter.');
    assert.deepEqual(citations.map((citation) => citation.celex), ['12016E101', '12016E102', '12016P007', '12016P008']);
    assert.deepEqual(citations[0].locator, { kind: 'article', start: 101, paragraph: 1 });
  });

  test('a range of Treaty articles is each article it names', () => {
    const citations = detectCitations('See Articles 28-37 TFEU.');
    assert.deepEqual(citations.map((citation) => citation.celex),
      ['12016E028', '12016E029', '12016E030', '12016E031', '12016E032', '12016E033', '12016E034', '12016E035', '12016E036', '12016E037']);
    assert.equal(citations[0].value, 'Article 28 TFEU');
    assert.deepEqual(citations[9].locator, { kind: 'article', start: 37, paragraph: undefined });
    // The spelled-out joiner, and the Charter, which keeps its preposition.
    assert.deepEqual(detectCitations('Articles 2 to 4 of the Charter.').map((citation) => citation.value),
      ['Article 2 of the Charter', 'Article 3 of the Charter', 'Article 4 of the Charter']);
  });

  test('a range wider than a dozen articles reports only the ends it writes', () => {
    assert.deepEqual(detectCitations('Articles 1-300 TFEU.').map((citation) => citation.celex), ['12016E001', '12016E300']);
    // Nothing at all from a range that runs backwards.
    assert.deepEqual(detectCitations('Articles 37-28 TFEU.'), []);
  });

  test('the Treaty named in full before its article', () => {
    const [citation] = detectCitations('See also the Treaty on the Functioning of the European Union (\u2018TFEU\u2019), Article 173.');
    assert.equal(citation.celex, '12016E173');
    assert.equal(citation.value, 'Article 173 TFEU');
    assert.equal(citation.label, 'TFEU article');
    const [teu] = detectCitations('Treaty on European Union, Article 4(3).');
    assert.equal(teu.celex, '12016M004');
    assert.deepEqual(teu.locator, { kind: 'article', start: 4, paragraph: 3 });
    // Only with the full title: a short form followed by another act's article is not this one's.
    const found = detectCitations('Article 102 TFEU, Article 5 of Regulation (EC) No 1/2003.');
    assert.deepEqual(found.map((citation) => citation.celex), ['12016E102', '32003R0001']);
  });

  test('an act written with neither a bracket nor "No", where the numbers say the convention', () => {
    // "Regulation 1/2003" is how practitioners write the regulation that governs antitrust
    // procedure; the City of London Law Society's reply quotes its Article 2 that way, and it
    // was read as no citation at all.
    const [older] = detectCitations('Article 2, Regulation 1/2003 continues: the undertaking shall bear the burden of proving.');
    assert.equal(older.celex, '32003R0001');
    assert.equal(older.label, 'EU regulation');
    assert.equal(detectCitations('Decision 5/2019 of the board.')[0]?.celex, '32019D0005');
    // The current convention, year first, is unchanged.
    assert.equal(detectCitations('Regulation 2016/679, Article 17.')[0]?.celex, '32016R0679');
    // Refused where both numbers could be a year: the shape does not say which it is.
    assert.deepEqual(detectCitations('Regulation 2003/2004 applies.'), []);
  });

  test('Regulation No 17, cited by its number alone', () => {
    const [citation] = detectCitations('Regulation No 17, Article 15(2).');
    assert.equal(citation.celex, '31962R0017');
    assert.equal(citation.locator?.kind, 'article');
    assert.equal(citation.locator?.start, 15);
    assert.equal(citation.locator?.paragraph, 2);
    assert.equal(detectCitations('Regulation No 170/2000')[0]?.celex, '32000R0170');
  });

  test('a procedural suffix written without its space', () => {
    const [citation] = detectCitations('Case C‑413/14P Intel v Commission, EU:C:2017:632, paragraph 139.');
    assert.equal(citation.caseNumber, 'C-413/14 P');
    assert.equal(citation.caseName, 'Intel v Commission');
  });
});

describe('what a footnote contradicts about its own ECLI', () => {
  test('a date of another year, and a case number of the other court', () => {
    const [citation] = detectCitations('Judgment of 22 June 2002, thyssenkrupp v Commission, T-584/19, EU:T:2022:386, paragraph 514.');
    assert.deepEqual(citation.drafting, [{ kind: 'date', written: '22 June 2002', ecli: 'ECLI:EU:T:2022:386' }]);
    const [court] = detectCitations('Judgment of 22 June 2022, thyssenkrupp v Commission, C-584/19 P, EU:T:2022:386, paragraph 246.');
    assert.deepEqual(court.drafting, [{ kind: 'court', written: 'C-584/19 P', ecli: 'ECLI:EU:T:2022:386' }]);
    // What is retrieved still follows the ECLI.
    assert.equal(court.celex, '62019TJ0584');
  });

  test('a date that is not the decision\'s is not held against it', () => {
    assert.equal(detectCitations('Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632.')[0].drafting, undefined);
    // A regulation's date, before a judgment that names no date of its own.
    assert.equal(detectCitations('Regulation (EC) No 1/2003 of 16 December 2002 and the judgment in Intel v Commission, C-413/14 P, EU:C:2017:632.')
      .find((citation) => citation.ecli)?.drafting, undefined);
    assert.equal(detectCitations('Opinion of Advocate General Wahl delivered on 20 October 2016 in Intel, EU:C:2016:788, point 93.')[0].drafting, undefined);
  });

  test('in the Commission\'s draft merger guidelines, exactly the errors the answer key records', () => {
    // The key was written by hand from the published PDF; every date and court contradiction
    // it records is found, and nothing else in 478 footnotes is.
    const notes = JSON.parse(readFileSync(new URL('../../scripts/answer-keys/merger-guidelines-2026.notes.json', import.meta.url), 'utf8')).notes as Record<string, string>;
    const numbers = Object.keys(notes).sort((a, b) => Number(a) - Number(b));
    const flagged = detectCitationsAcrossFootnotes(numbers.map((number) => notes[number]))
      .flatMap((citations, index) => citations.flatMap((citation) => (citation.drafting ?? []).map((problem) => `${numbers[index]} ${problem.kind}`)));
    assert.deepEqual(flagged, ['40 date', '46 date', '56 court', '60 date', '62 date', '200 date', '201 date', '294 date', '389 date', '460 date', '460 date', '463 date']);
  });

  test('a case number a PDF broke after its hyphen', () => {
    const [citation] = detectCitations('Judgment of 23 January 2019, Commission v United Parcel Service, C- 265/17P, EU:C:2019:23, paragraphs 53-54.');
    assert.equal(citation.caseNumber, 'C-265/17 P');
    assert.equal(citation.celex, '62017CJ0265');
  });
});

describe('a party that writes its name in lower case', () => {
  test('still names its case, and the case can be cited again by it', () => {
    const [first, again] = detectCitationsAcrossFootnotes([
      'Judgment of 22 June 2022, thyssenkrupp v Commission, T-584/19, EU:T:2022:386, paragraph 514.',
      'thyssenkrupp, paragraph 515.',
    ]);
    assert.equal(first[0].caseName, 'thyssenkrupp v Commission');
    assert.equal(again[0].celex, '62019TJ0584');
    assert.deepEqual(again[0].pinpoint?.paragraphs, [515]);
  });

  test('but lower-case prose is not a name', () => {
    assert.equal(detectCitations('and so on v Commission, EU:C:2022:202')[0].caseName, undefined);
  });
});

describe('a pinpoint belongs to the authority it follows, and to no other', () => {
  const pins = (text: string) => detectCitations(text).map((citation) => [citation.value, citation.pinpoint?.paragraphs ?? citation.locator?.start ?? null]);

  test('not to an authority cited before another', () => {
    assert.deepEqual(pins('See Alpha (C-1/10, EU:C:2011:1) and Beta (C-2/10, EU:C:2012:2, paragraph 7).'),
      [['EU:C:2011:1', null], ['EU:C:2012:2', [7]]]);
    assert.deepEqual(pins('Alpha, C-1/10, EU:C:2011:1, as confirmed by Beta, C-2/10, EU:C:2012:2, paragraph 9.'),
      [['EU:C:2011:1', null], ['EU:C:2012:2', [9]]]);
    assert.deepEqual(pins('Case C-1/10 Alpha and Case C-2/10 Beta, paragraph 5.'), [['C-1/10', null], ['C-2/10', [5]]]);
    assert.deepEqual(pins('Regulation (EU) 2016/679 and Directive 2002/58/EC, Article 15.'),
      [['Regulation (EU) 2016/679', null], ['Directive 2002/58/EC', 15]]);
  });

  test('each its own, where each states one', () => {
    assert.deepEqual(pins('Judgment of 1 May 2011, Alpha, C-1/10, EU:C:2011:1, paragraph 3, and judgment of 2 June 2012, Beta, C-2/10, EU:C:2012:2, paragraph 40.'),
      [['EU:C:2011:1', [3]], ['EU:C:2012:2', [40]]]);
    assert.deepEqual(pins('Article 5(1) of Regulation (EU) 2016/679 and Article 15 of Directive 2002/58/EC.'),
      [['Regulation (EU) 2016/679', 5], ['Directive 2002/58/EC', 15]]);
  });

  test('"respectively" gives each its own, in order, or none where the count does not match', () => {
    assert.deepEqual(pins('Judgments in Alpha, C-1/10, EU:C:2011:1, and Beta, C-2/10, EU:C:2012:2, paragraphs 5 and 6 respectively.'),
      [['EU:C:2011:1', [5]], ['EU:C:2012:2', [6]]]);
    assert.deepEqual(pins('Judgments in Alpha, C-1/10, EU:C:2011:1, and Beta, C-2/10, EU:C:2012:2, paragraphs 5, 6 and 7 respectively.'),
      [['EU:C:2011:1', null], ['EU:C:2012:2', null]]);
  });
});

describe('a recital or an article is never a judgment\'s', () => {
  const intel = [
    'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547, paragraph 76.',
    'Commission Decision of 13 May 2009 in Case COMP/C-3/37.990 – Intel, recital 916.',
  ];

  test('a short form naming a judgment but citing a recital is left unresolved, and says why', () => {
    const [, , recital, paragraph] = detectCitationsAcrossFootnotes([...intel, 'Intel, recital 920.', 'Intel, paragraph 80.']);
    assert.equal(recital[0].status, 'unresolved_not_found');
    assert.equal(recital[0].pinpointMismatch, 'recital');
    assert.equal(recital[0].celex, undefined);
    // A paragraph is a judgment's, and still resolves.
    assert.equal(paragraph[0].celex, '62009TJ0286');
  });

  test('nor an article, nor after "Ibid."', () => {
    const [, article, , ibid] = detectCitationsAcrossFootnotes([
      'Judgment of 13 May 2014, Google Spain and Google, C-131/12, EU:C:2014:317, paragraph 80.',
      'Google Spain, Article 17.',
      'Judgment of 13 May 2014, Google Spain and Google, C-131/12, EU:C:2014:317, paragraph 81.',
      'Ibid., recital 5.',
    ]);
    assert.equal(article[0].pinpointMismatch, 'article');
    assert.equal(ibid[0].pinpointMismatch, 'recital');
    assert.equal(ibid[0].status, 'unresolved_not_found');
  });

  test('a party named before another act\'s article is not a citation at all', () => {
    // SWD(2026) 123, footnote 93, after two footnotes citing Apple's actions against the
    // Commission: "(Meta Article 5(2) of the DMA, Apple Article 5(4) of the DMA)" listed
    // three "Apple" chips for the reviewer to resolve.
    const [, list] = detectCitationsAcrossFootnotes([
      'Case T-438/25, Apple v Commission, action brought on 7 July 2025.',
      'Two were completed (Meta Article 5(2) of the DMA, Apple Article 5(4) of the DMA) and one is ongoing (Apple Article 6(4) DMA).',
    ]);
    assert.deepEqual(list, []);
  });

  test('an act\'s recitals and articles still resolve', () => {
    const [, recital, article] = detectCitationsAcrossFootnotes(['Regulation (EU) 2016/679 (the "GDPR"), Article 17.', 'GDPR, recital 65.', 'Ibid., Article 18.']);
    assert.equal(recital[0].celex, '32016R0679');
    assert.deepEqual(recital[0].pinpoint?.paragraphs, [65]);
    // And a new pinpoint replaces the old one whole: Article 18, not Article 18 with recital 65.
    assert.equal(article[0].locator?.kind, 'article');
    assert.equal(article[0].locator?.start, 18);
    assert.equal(article[0].pinpoint, undefined);
  });
});

describe('a case name whose parties carry their abbreviations', () => {
  test('is the parties, not the last abbreviation', () => {
    // Footnote 39 of the 2026 draft merger guidelines; the pane titled the judgment "UEFA)".
    const [citation] = detectCitations('Judgment of 21 December 2023, European Superleague Company SL v Fédération internationale de football association (FIFA), Union of European Football Associations (UEFA), C-333/21, EU:C:2023:1011, paragraph 202.');
    assert.ok(citation.caseName?.startsWith('European Superleague Company SL v Fédération internationale de football association'), citation.caseName);
    assert.ok(!citation.caseName?.endsWith(')') || citation.caseName.includes('('), citation.caseName);
  });

  test('is read whole where a party\'s own name holds brackets', () => {
    // SWD(2026) 125, footnote 354; the judgment was titled "Italy) v Commission and Others".
    const [citation] = detectCitations('Judgment of 19 September 2024, LSEGH (Luxembourg) and London Stock Exchange Group Holdings (Italy) v Commission and Others, C-564/22 P, EU:C:2024:763, paragraph 50.');
    assert.equal(citation.caseName, 'LSEGH (Luxembourg) and London Stock Exchange Group Holdings (Italy) v Commission and Others');
  });
});

describe('an act defined in the memo, cited by its provision', () => {
  // The Digital Markets Act as a Brussels competition memo cites it: defined once, then cited
  // with the provision in front of the defined term. The act was found and the article lost.
  const DEFINED = 'Regulation (EU) 2022/1925 of the European Parliament and of the Council of 14 September 2022 on contestable and fair markets in the digital sector (the "DMA"), Article 6(7).';
  const later = (text: string) => detectCitationsAcrossFootnotes([DEFINED, text])[1];

  test('with the provision before the term, with or without "of the"', () => {
    for (const text of ['Article 5(2) DMA.', 'Article 5(2) of the DMA.', 'See Articles 5(2) and 6(7) DMA.']) {
      const [citation] = later(text);
      assert.equal(citation?.celex, '32022R1925', text);
      assert.deepEqual([citation?.locator?.kind, citation?.locator?.start, citation?.locator?.paragraph], ['article', 5, 2], text);
    }
  });

  test('a recital before the term', () => {
    const [citation] = later('See recital 36 DMA.');
    assert.equal(citation.locator?.start, 36);
  });

  test('the provision after the term still reads as before', () => {
    const [citation] = later('DMA, Article 5(2).');
    assert.deepEqual([citation.locator?.start, citation.locator?.paragraph], [5, 2]);
  });

  test('a provision of something else in front of the term is not taken', () => {
    const [citation] = later('Article 102 TFEU and the DMA.').filter((found) => found.celex === '32022R1925');
    assert.equal(citation?.locator, undefined);
  });

  test('defined after the Official Journal reference, as the Commission and the Court write it', () => {
    // "… (Digital Markets Act), OJ L 265, 12.10.2022, p. 1 (the "DMA"), Article 6(7)." — the
    // term sat beyond the reach of the scan for it, so neither the term nor Article 6(7) was read.
    const full = 'Regulation (EU) 2022/1925 of the European Parliament and of the Council of 14 September 2022 on contestable and fair markets in the digital sector and amending Directives (EU) 2019/1937 and (EU) 2020/1828 (Digital Markets Act), OJ L 265, 12.10.2022, p. 1 (the "DMA"), Article 6(7).';
    const [first, second] = detectCitationsAcrossFootnotes([full, 'Article 5(2) DMA.']);
    const act = first.find((found) => found.celex === '32022R1925');
    assert.deepEqual([act?.locator?.start, act?.locator?.paragraph], [6, 7]);
    assert.equal(second[0]?.celex, '32022R1925');
    assert.deepEqual([second[0]?.locator?.start, second[0]?.locator?.paragraph], [5, 2]);
  });
});

describe('a paper is not a case', () => {
  test('"the 1996 Green Paper, paragraph 29" is not offered as a case', () => {
    // From Emiliou's opinion in Illumina/Grail: it was reported as an unconfirmed short form of
    // a court judgment, with a link to search the Court's register for "Green Paper".
    const [found] = detectCitationsAcrossFootnotes(['See also the 1996 Green Paper, paragraph 29.']);
    assert.deepEqual(found.filter((citation) => /Paper/.test(citation.value)), []);
  });
});

describe('found in a Latham & Watkins client alert', () => {
  test('a list closed with a serial comma keeps its last paragraph', () => {
    // "EU:C:2026:361, paras 56, 78, and 88" was read as 56 and 78: paragraph 88 was dropped
    // without a word, and the pane showed two of the three passages as the whole citation.
    const [citation] = detectCitations('Case C-133/24 - CD Tondela, 30 April 2026, EU:C:2026:361, paras 56, 78, and 88.');
    assert.deepEqual(citation.pinpoint?.paragraphs, [56, 78, 88]);
    const [ranged] = detectCitations('Case C-133/24 - CD Tondela, 30 April 2026, EU:C:2026:361, paras 41, 47-48, and 50.');
    assert.deepEqual(ranged.pinpoint?.paragraphs, [41, 47, 48, 50]);
  });

  test('a judgment does not take the Treaty article the sentence goes on to name', () => {
    // "In ROGON (C-428/23, 9 July 2026) confirms that the Wouters/Meca-Medina exception to
    // Article 101(1) TFEU can apply" gave the judgment the pinpoint "Article 101(1)", and the
    // pane told the reader to look for Article 101(1) in the judgment.
    const found = detectCitations('ROGON (C-428/23, 9 July 2026) confirms that the Wouters/Meca-Medina exception to Article 101(1) TFEU can apply.');
    const judgment = found.find((citation) => citation.caseNumber === 'C-428/23');
    assert.equal(judgment?.locator, undefined);
    assert.ok(found.some((citation) => citation.celex === '12016E101'), 'the Treaty article is still its own citation');
  });
});

describe('the date a footnote gives a Commission decision', () => {
  // "See EC decision of 24 March 2004, Microsoft, COMP/C-3/37.792, para. 841" — the case has
  // ten decisions in the register, and the date the footnote gives is what says which.
  test('is read, as a date and not as the words written', () => {
    const cases: Array<[string, string]> = [
      ['See EC decision of 24 March 2004, Microsoft, COMP/C-3/37.792, para. 841.', '2004-03-24'],
      ['Commission Decision of 4 March 2024, Case AT.40437 – Apple – App Store Practices (music streaming), recital 512.', '2024-03-04'],
      ['Décision de la Commission du 24 mars 2004, affaire COMP/C-3/37.792, point 841.', '2004-03-24'],
      ['Commission Decision C(2018) 4761 final of 18 July 2018, AT.40099 – Google Android, recital 749.', '2018-07-18'],
      ['See Commission Decision of 13.05.2009 in Case COMP/C-3/37.990 – Intel, see paragraph 852.', '2009-05-13'],
      ['Commission decision of October 16, 2000 in Case COMP/M.2072, Philip Morris/Nabisco, para. 25.', '2000-10-16'],
    ];
    for (const [text, date] of cases) {
      const found = detectCitations(text).find((citation) => citation.source === 'commission' && /AT\.|COMP\//.test(citation.value));
      assert.equal(found?.decisionDate, date, text);
    }
  });

  test('is not taken from a judgment, or across another authority', () => {
    const judgment = detectCitations('Judgment of 17 September 2007, Microsoft v Commission, T-201/04, EU:T:2007:289; AT.37792, para. 841.');
    assert.equal(judgment.find((citation) => citation.value === 'AT.37792')?.decisionDate, undefined);
    const across = detectCitations('Decision of 24 March 2004 in Case M.3333 and Case AT.37792, para. 841.');
    assert.equal(across.find((citation) => citation.value === 'AT.37792')?.decisionDate, undefined);
    const nextSentence = detectCitations('Case COMP/M.4533, SCA/P&G, Commission decision of 5 September 2007, para. 118. See, more recently, the Merger Brief discussing M.10920 – Amazon/iRobot.');
    assert.equal(nextSentence.find((citation) => citation.value === 'M.10920')?.decisionDate, undefined);
  });
});

describe('a case name with a bracket after it and no "v"', () => {
  test('keeps the name and the bracket together', () => {
    // "Post Danmark (II), C-23/14" (Latham & Watkins, on Article 102) was titled "II)".
    for (const [text, name] of [
      ['See CJEU, judgment of 6 October 2015, Post Danmark (II), C-23/14, EU:C:2015:651, paras. 59 and 60.', 'Post Danmark (II)'],
      ['Judgment of 27 March 2012, Post Danmark (I), C-209/10, EU:C:2012:172.', 'Post Danmark (I)'],
      ['Judgment of 14 February 1978, United Brands (Chiquita), 27/76, EU:C:1978:22.', 'United Brands (Chiquita)'],
      ['Judgment of 13 February 2014, Commission v Italy (Grand Chamber), C-1/13, EU:C:2014:1.', 'Commission v Italy'],
    ] as const) {
      assert.equal(detectCitations(text)[0]?.caseName, name, text);
    }
  });
});

test('a bracketed name after a date is the name, without the bracket', () => {
  assert.equal(detectCitations('Judgment of 14 September 2022 (Google Android), T-604/18, EU:T:2022:541.')[0]?.caseName, 'Google Android');
});

describe('what is not a case, in the Commission\'s tax-ruling decisions', () => {
  // Apple (2017/1283), Amazon (2018/859) and Starbucks (2017/502): each of these was reported
  // to the reviewer as an unconfirmed short form of a judgment.
  const unconfirmed = (note: string) => detectCitationsAcrossFootnotes([note])[0].filter((citation) => citation.status !== 'resolved');
  test('a word opening the sentence', () => {
    assert.deepEqual(unconfirmed('However, paragraph 4.9 of the 1995 OECD TP Guidelines refer to situations where an honest mistake is made.'), []);
  });
  test('a paragraph numbered with a decimal, which no judgment has', () => {
    assert.deepEqual(unconfirmed('CSA, paragraph 1.13 on the ‘Licensed Purpose’.'), []);
    assert.deepEqual(unconfirmed('Service Agreement between Amazon.fr. Sarl and LuxOpCo, paragraphs 2.2 (Fulfillment Services) and 2.3 (Customer and Merchant Services).'), []);
    assert.deepEqual(unconfirmed('Starbucks specified that the agreements are standardised, cf. observations of Starbucks, recital 6.14.'), []);
  });
  test('recitals, which no judgment has', () => {
    assert.deepEqual(unconfirmed('Cf. the answer of Melitta at recitals 207 to 209.'), []);
    assert.deepEqual(unconfirmed('This was also the case for AOE. See recital 101.'), []);
  });
  test('a name that could be a case is still reported', () => {
    assert.equal(unconfirmed('Akzo Nobel, paragraph 40.').length, 1);
  });
});

test('an act defined outside the notes, cited by recital, is still reported', () => {
  // The merger guidelines define "EUMR" in their body text, which the notes do not show:
  // "EUMR, recital 28" is a citation Ibid cannot identify, and has to say so.
  const [found] = detectCitationsAcrossFootnotes(['EUMR, recital 28.']);
  assert.equal(found.length, 1);
});

test('an article of a national code named in an act\'s title is not the act\'s', () => {
  // Amazon (2018/859), footnote 320: "Commission Decision 2007/256/EC … on the aid scheme
  // implemented by France under Article 39 CA of the General Tax Code" opened the decision at
  // an Article 39 it was never cited for.
  const [act] = detectCitations('Commission Decision 2007/256/EC of 20 December 2006 on the aid scheme implemented by France under Article 39 CA of the General Tax Code — State aid C 46/2004 (OJ L 112, 30.4.2007, p. 41), paragraph 86.');
  assert.equal(act.celex, '32007D0256');
  assert.notEqual(act.locator?.kind, 'article');
});

describe('a term defined the French way, and the English', () => {
  // Kokott's opinion in Towercast (C-449/21), in French: footnote 38 defines the judgment, and
  // footnotes 39, 40 and 42 cite it by the term, which resolved to nothing.
  const notes = [
    'Arrêt du 21 février 1973, Europemballage et Continental Can/Commission (6/72, ci-après l’« arrêt Continental Can », EU:C:1973:22).',
    'Arrêt Continental Can, points 25 et 26.',
  ];

  test('"ci-après l\'« … »" declares the term, and the case keeps its number and name', () => {
    const [first, second] = detectCitationsAcrossFootnotes(notes);
    assert.equal(first[0].caseNumber, 'C-6/72');
    assert.equal(first[0].caseName, 'Europemballage et Continental Can/Commission');
    assert.equal(second[0]?.ecli, 'ECLI:EU:C:1973:22');
    assert.deepEqual(second[0]?.pinpoint?.paragraphs, [25, 26]);
  });

  test('"hereinafter \'…\'" in English', () => {
    const [, second] = detectCitationsAcrossFootnotes([
      'Judgment of 21 February 1973, Europemballage and Continental Can v Commission (6/72, hereinafter ‘the Continental Can judgment’, EU:C:1973:22).',
      'The Continental Can judgment, paragraph 25.',
    ]);
    assert.equal(second[0]?.ecli, 'ECLI:EU:C:1973:22');
  });
});

describe('an opinion or an order cited in French, with the apostrophe EUR-Lex prints', () => {
  // The French of the Court's texts writes "l’avocat", not "l'avocat", and every French citation
  // of an opinion was read as the judgment: "point 131 de mes conclusions dans l’affaire
  // C‑124/21 P", in Rantos' opinion in Super League, derived the judgment's CELEX.
  for (const [text, type] of [
    ['Voir point 131 de mes conclusions dans l’affaire C‑124/21 P (International Skating Union/Commission).', 'opinion'],
    ['Conclusions de l’avocate générale Kokott dans l’affaire Towercast (C‑449/21, EU:C:2022:777, point 20).', 'opinion'],
    ['Conclusions de l’avocat général Wahl dans l’affaire Intel/Commission (C‑413/14 P, EU:C:2016:788, point 73).', 'opinion'],
    ['Ordonnance dans l’affaire C‑639/23 P(R), point 4.', 'order'],
  ] as const) {
    test(text.slice(0, 60), () => {
      assert.equal(detectCitations(text)[0]?.documentType, type);
    });
  }
});

describe('found by reading the same opinions in English and in French', () => {
  const INTEL_GC = 'Arrêt du 12 juin 2014, Intel/Commission (T‑286/09, EU:T:2014:547, ci-après l’« arrêt attaqué »).';
  const HLR = 'Arrêt du 13 février 1979, Hoffmann-La Roche/Commission (85/76, ci-après l’« arrêt Hoffmann-La Roche », EU:C:1979:36).';

  test('a pinpoint is not read from the next sentence', () => {
    // Wahl in Intel, footnote 14 in French: "Points 76 et 77 de l’arrêt attaqué. Voir également
    // arrêt Hoffmann‑La Roche, point 89" gave the judgment under appeal point 89.
    const [, , third] = detectCitationsAcrossFootnotes([INTEL_GC, HLR, 'Points 76 et 77 de l’arrêt attaqué. Voir également arrêt Hoffmann‑La Roche, point 89.']);
    const underAppeal = third.find((citation) => citation.ecli === 'ECLI:EU:T:2014:547');
    assert.deepEqual(underAppeal?.pinpoint?.paragraphs, [76, 77]);
    const hlr = third.find((citation) => citation.ecli === 'ECLI:EU:C:1979:36');
    assert.deepEqual(hlr?.pinpoint?.paragraphs, [89], 'and the name with a non-breaking hyphen is the same name');
  });

  test('"points … de l’arrêt attaqué", and "paragraphs … of the judgment under appeal"', () => {
    const [, fr] = detectCitationsAcrossFootnotes([INTEL_GC, 'Voir, également, points 40 à 42 de l’arrêt attaqué.']);
    assert.deepEqual(fr[0]?.pinpoint?.paragraphs, [40, 41, 42]);
    const [, en] = detectCitationsAcrossFootnotes(['Judgment of 12 June 2014, Intel v Commission (T‑286/09, EU:T:2014:547, ‘the judgment under appeal’).', 'See also paragraphs 40 to 42 of the judgment under appeal.']);
    assert.deepEqual(en[0]?.pinpoint?.paragraphs, [40, 41, 42]);
  });

  test('a pinpoint in brackets after the name', () => {
    // Rantos in Super League: "Judgment in MOTOE (paragraphs 51 and 52)" resolved in French, not in English.
    const [, found] = detectCitationsAcrossFootnotes(['Judgment of 1 July 2008, MOTOE (C‑49/07, EU:C:2008:376).', 'Judgment in MOTOE (paragraphs 51 and 52).']);
    assert.deepEqual(found[0]?.pinpoint?.paragraphs, [51, 52]);
  });

  test('a term EUR-Lex prints without its guillemets', () => {
    // EUR-Lex's French prints "(C‑209/10, ci-après l’ arrêt Post Danmark I , EU:C:2012:172)".
    const [, found] = detectCitationsAcrossFootnotes(['Voir arrêt du 27 mars 2012, Post Danmark (C‑209/10, ci-après l’ arrêt Post Danmark I , EU:C:2012:172, point 21).', 'Arrêt Post Danmark I, points 21 et 22.']);
    assert.equal(found[0]?.ecli, 'ECLI:EU:C:2012:172');
    assert.deepEqual(found[0]?.pinpoint?.paragraphs, [21, 22]);
  });
});

describe('terms as the Court\'s texts define them, found in Super League, Google Shopping and Intel', () => {
  test('closing the bracket past a semicolon, and cited by the name alone', () => {
    const [, a, b] = detectCitationsAcrossFootnotes([
      'Judgment of 1 July 2008 (C‑49/07, EU:C:2008:376, paragraphs 51 and 52; ‘the judgment in MOTOE’).',
      'Judgment in MOTOE (paragraphs 51 and 52).',
      'See the judgments in MOTOE (paragraph 51).',
    ]);
    assert.equal(a[0]?.ecli, 'ECLI:EU:C:2008:376');
    assert.equal(b[0]?.ecli, 'ECLI:EU:C:2008:376');
  });

  test('EUR-Lex\'s French, which drops the closing guillemet', () => {
    const [, found] = detectCitationsAcrossFootnotes(['C‑7/97, ci-après l’« arrêt Bronner , EU:C:1998:569, points 37 et suiv.', 'Arrêt Bronner (points 37 et suiv.).']);
    assert.equal(found[0]?.ecli, 'ECLI:EU:C:1998:569');
  });

  test('"arrêt TeliaSonera" cited as "TeliaSonera"', () => {
    const [, found] = detectCitationsAcrossFootnotes([
      'Voir arrêt du 17 février 2011, TeliaSonera Sverige (C‑52/09, ci-après l’« arrêt TeliaSonera », EU:C:2011:83, point 22).',
      'Voir arrêts Deutsche Telekom, point 175 ; TeliaSonera, point 76.',
    ]);
    const telia = found.find((citation) => citation.ecli === 'ECLI:EU:C:2011:83');
    assert.deepEqual(telia?.pinpoint?.paragraphs, [76]);
  });
});

describe('"cited in note N" naming a document rather than the case in that note', () => {
  // Wahl's opinion in Intel, in French, footnote 97: "Document de réflexion de la Commission sur
  // l’application de l’article [102 TFUE], cité à la note 78, p. 18, 19 et 41." Note 78 cites
  // Post Danmark II alone, and the paper was answered with Post Danmark II, point 55.
  const notes = ['Arrêt du 6 octobre 2015, Post Danmark (C‑23/14, EU:C:2015:651, point 55).'];
  test('is not answered with that case', () => {
    for (const reference of [
      'Document de réflexion de la Commission sur l’application de l’article [102 TFUE], cité à la note 1, p. 18, 19 et 41.',
      'Commission Guidance on enforcement priorities, cited in footnote 1, paragraph 20.',
    ]) {
      const [, found] = detectCitationsAcrossFootnotes([...notes, reference]);
      assert.ok(!found.some((citation) => citation.ecli === 'ECLI:EU:C:2015:651'), reference);
    }
  });
  test('still answered where it names nothing else, or the case', () => {
    const [, bare] = detectCitationsAcrossFootnotes([...notes, 'Cited in footnote 1, paragraph 56.']);
    assert.equal(bare[0]?.ecli, 'ECLI:EU:C:2015:651');
  });
  test('a page it gives is not the paragraph of the note it points at', () => {
    const [, found] = detectCitationsAcrossFootnotes([...notes, 'Cité à la note 1, p. 18.']);
    assert.equal(found[0]?.pinpoint, undefined);
  });
});

test('a Treaty article bracketed in an act\'s title is not the act\'s', () => {
  // "règlement no 17 du Conseil … : premier règlement d'application des articles 85 et 86 [CEE]"
  // (Emiliou in Illumina/Grail, in French) opened Regulation No 17 at an Article 85 it has not.
  const found = detectCitations('In primis, règlement no 17 du Conseil, du 6 février 1962 : premier règlement d’application des articles 85 et 86 [CEE] (JO 1962, no 13, p. 204).');
  const act = found.find((citation) => citation.celex === '31962R0017');
  assert.ok(act);
  assert.equal(act?.locator, undefined);
});

describe('found running Wahl\'s opinion in Intel, in French, against the live texts', () => {
  test('a definition written with a non-breaking hyphen, "ci‑après"', () => {
    const [first, second] = detectCitationsAcrossFootnotes(['Voir, notamment, arrêt du 14 juillet 1972, Imperial Chemical Industries/Commission (48/69, ci‑après l’ arrêt ICI , EU:C:1972:70, points 65 à 68).', 'Arrêt ICI, point 70.']);
    assert.equal(first[0]?.caseNumber, 'C-48/69');
    assert.equal(second[0]?.ecli, 'ECLI:EU:C:1972:70');
  });

  test('a bracketed citation does not take the pinpoint of what follows its bracket', () => {
    // "… Mayras dans l’affaire … (48/69, EU:C:1972:32) ainsi que points 19 et suiv. des
    // conclusions de l’avocat général Darmon …": point 19 is Darmon's, not Mayras'.
    const found = detectCitations('Voir points 693 et suiv. des conclusions de l’avocat général Mayras dans l’affaire Imperial Chemical Industries/Commission (48/69, EU:C:1972:32) ainsi que points 19 et suiv. des conclusions de l’avocat général Darmon dans les affaires jointes Ahlström Osakeyhtiö e.a./Commission (89/85, EU:C:1988:258).');
    const mayras = found.find((citation) => citation.ecli === 'ECLI:EU:C:1972:32');
    assert.ok(mayras);
    assert.notDeepEqual(mayras?.pinpoint?.paragraphs, [19]);
    const adjacent = detectCitations('Judgment in Intel (C‑413/14 P, EU:C:2017:632), paragraph 138.');
    assert.deepEqual(adjacent[0]?.pinpoint?.paragraphs, [138], 'a pinpoint straight after the bracket is still its own');
  });

  test('the name heading a full citation is not a second citation', () => {
    // "Conclusions de l’avocat général Kokott dans l’affaire Solvay/Commission (C‑109/10 P,
    // EU:C:2011:256, point 193)" also gave a short form "Solvay" of the judgment, at point 193.
    const [, found] = detectCitationsAcrossFootnotes([
      'Arrêt du 25 octobre 2011, Solvay/Commission (C‑109/10 P, EU:C:2011:686).',
      'Conclusions de l’avocat général Kokott dans l’affaire Solvay/Commission (C‑109/10 P, EU:C:2011:256, point 193).',
    ]);
    assert.deepEqual(found.map((citation) => citation.ecli), ['ECLI:EU:C:2011:256']);
  });
});

test('the bare name of a defined term is a citation only with a pinpoint', () => {
  // Schrems II, in French: "arrêt PNR" defined, and then "l’avis 1/15 (Accord PNR UE‑Canada)"
  // was given a citation of the PNR judgment, at "article 7" — "PNR" is an ordinary word there.
  const notes = [
    'Voir arrêt du 30 mai 2006, Parlement/Conseil et Commission (C‑317/04 et C‑318/04, EU:C:2006:346, ci‑après l’« arrêt PNR », point 56).',
    'De la même manière, dans l’avis 1/15 (Accord PNR UE‑Canada), du 26 juillet 2017 (EU:C:2017:592), la Cour a examiné la conformité aux articles 7, 8 et 47 de la Charte.',
    'Voir PNR, point 57.',
  ];
  const [, second, third] = detectCitationsAcrossFootnotes(notes);
  assert.ok(!second.some((citation) => citation.ecli === 'ECLI:EU:C:2006:346'));
  assert.equal(third[0]?.ecli, 'ECLI:EU:C:2006:346', 'with its pinpoint it still is');
});

test('"article 94, paragraphe 2, du RGPD": the French way of writing Article 94(2)', () => {
  // Schrems II, in French: the paragraph written out lost the article altogether.
  const def = 'Règlement (UE) 2016/679 du Parlement européen et du Conseil du 27 avril 2016 (ci‑après le « RGPD »).';
  for (const [text, start, paragraph] of [['Voir article 94, paragraphe 2, du RGPD.', 94, 2], ['Voir l’article 45, paragraphe 3, du RGPD.', 45, 3]] as const) {
    const [, found] = detectCitationsAcrossFootnotes([def, text]);
    assert.deepEqual([found[0]?.locator?.start, found[0]?.locator?.paragraph], [start, paragraph], text);
  }
  const [act] = detectCitations('conformément à l’article 26, paragraphe 4, de la directive 95/46/CE.');
  assert.deepEqual([act.locator?.kind, act.locator?.start, act.locator?.paragraph], ['article', 26, 4]);
});

describe('a provision cited down to its point', () => {
  // "Article 107(3)(c) TFEU" was not detected at all, and "Article 6(1)(f) of Regulation (EU)
  // 2016/679" lost its whole pinpoint: the point letter after the paragraph stopped both.
  for (const [text, start, paragraph, point] of [
    ['Article 107(3)(c) TFEU.', 107, 3, 'c'],
    ['Article 6(1)(f) of Regulation (EU) 2016/679.', 6, 1, 'f'],
    ['Article 3(1)(b) of Regulation (EC) No 139/2004.', 3, 1, 'b'],
    ['Regulation (EU) 2022/1925, Article 5(2)(b).', 5, 2, 'b'],
    ['Article 9(1) of Council Regulation (EC) No 1/2003.', 9, 1, undefined],
    ['Voir article 6, paragraphe 1, sous f), du règlement (UE) 2016/679.', 6, 1, 'f'],
  ] as const) {
    test(text, () => {
      const [citation] = detectCitations(text);
      assert.deepEqual([citation?.locator?.kind, citation?.locator?.start, citation?.locator?.paragraph, citation?.locator?.point], ['article', start, paragraph, point]);
    });
  }
  test('"Articles 101(1)(a) and 102(b) TFEU"', () => {
    const found = detectCitations('Articles 101(1)(a) and 102(b) TFEU.');
    assert.deepEqual(found.map((citation) => [citation.locator?.start, citation.locator?.paragraph, citation.locator?.point]), [[101, 1, 'a'], [102, undefined, 'b']]);
  });
});

describe('the date a footnote gives a court document', () => {
  const dates = (text: string) => detectCitations(text).filter((found) => found.source === 'curia').map((found) => found.statedDate);

  test('is read where it stands before the identifier', () => {
    assert.deepEqual(dates('Judgment of 26 January 2022, Intel v Commission, T-286/09, paragraph 100.'), ['2022-01-26']);
    assert.deepEqual(dates('Arrêt du 1er août 2018, Alpha/Commission, T-1/16, point 3.'), ['2018-08-01']);
    assert.deepEqual(dates('Judgment of 8 April 2014, Digital Rights Ireland, C-293/12 and C-594/12, EU:C:2014:238.'), ['2014-04-08']);
  });

  test('in every spelling that can only be one day', () => {
    // "Judgment of 12.05.2022" is how German lawyers write every date: 76 citations of one reply
    // to the 2024 draft guidelines, none of which could be told from another judgment in the case.
    for (const written of ['26 January 2022', '26th January 2022', '26th of January 2022', '26 Jan. 2022', '26 Jan 2022', 'January 26, 2022', 'Jan. 26th, 2022', '26.01.2022', '26. 1. 2022']) {
      const [found, ...others] = detectCitations(`Judgment of ${written}, Intel v Commission, T-286/09, paragraph 5.`);
      assert.deepEqual([others.length, found.statedDate, found.documentTypeStated, found.caseName, found.locator?.start], [0, '2022-01-26', true, 'Intel v Commission', 5], written);
    }
    for (const written of ['12 juillet 2005', '12 juill. 2005', '12.7.2005']) {
      assert.deepEqual(dates(`Arrêt du ${written}, Commission/France, C-304/02, point 5.`), ['2005-07-12'], written);
    }
    // Its year is held against the ECLI's as well.
    assert.deepEqual(detectCitations('Judgment of 26.01.2021, Intel v Commission, T-286/09, EU:T:2022:19.')[0].drafting, [{ kind: 'date', written: '26.01.2021', ecli: 'ECLI:EU:T:2022:19' }]);
  });

  test('and not where it could be two, or is none', () => {
    // A day in December or in June, according to who wrote it.
    for (const written of ['06/12/2017', '45 January 2022', '0 January 2022', '26.13.2022', '26.01.22', '26 January 22', 'January 2022']) {
      assert.deepEqual(dates(`Judgment of ${written}, Intel v Commission, T-286/09, paragraph 5.`), [undefined], written);
    }
    assert.deepEqual(dates('Judgment of 26 January 2022; Intel v Commission, T-286/09, paragraph 5.'), [undefined]);
  });

  test('a document is what it is called, whichever way its date is written', () => {
    // Each opened point 5 of the judgment.
    const kinds = (text: string) => detectCitations(text).map((found) => [found.celex, found.caseName, found.statedDate]);
    for (const written of ['9 December 2021', '9.12.2021', 'December 9, 2021', '9th December 2021', '9 Dec. 2021']) {
      assert.deepEqual(kinds(`Opinion of ${written}, Servizio Elettrico Nazionale, C-377/20, point 5.`), [['62020CC0377', 'Servizio Elettrico Nazionale', '2021-12-09']], written);
      assert.deepEqual(kinds(`Order of ${written}, Servizio Elettrico Nazionale, C-377/20, point 5.`), [['62020CO0377', 'Servizio Elettrico Nazionale', '2021-12-09']], written);
    }
  });

  test('and the day of the next decision is no paragraph of this one', () => {
    for (const written of ['9 November 1983', '9 Nov. 1983', '09.11.1983', '9th of November 1983']) {
      const [akzo] = detectCitations(`Case C-62/86, AKZO v Commission, EU:C:1991:286, paragraph 72, and ${written}, Michelin, C-322/81, paragraph 5.`);
      assert.deepEqual(akzo.pinpoint?.paragraphs, [72], written);
    }
  });

  test('and never taken from another authority, or from a date that is not a decision\'s', () => {
    assert.deepEqual(dates('Judgment of 3 May 2001, Alpha, C-1/99, and Beta, C-2/00.'), ['2001-05-03', undefined]);
    assert.deepEqual(dates('Judgment of 3 May 2001, Alpha, C-1/99; Beta, C-2/00.'), ['2001-05-03', undefined]);
    assert.deepEqual(dates('As the Commission said on 3 May 2001, see Alpha, C-1/99.'), [undefined]);
  });

  test('nor from a decision named before this one, by its name or by another court\'s number', () => {
    // Each of these put "This is cited with the date 14 February 1978, but the document shown is
    // dated 3 July 1991" above the right judgment. What separates the two decisions is a second
    // decision word, "and Case", "on appeal", the first one's pinpoint, or the end of a sentence.
    for (const text of [
      'Judgment of 14 February 1978, United Brands v Commission, and Case C-62/86, AKZO v Commission, paragraph 60.',
      'Case T-286/09, Intel v Commission, judgment of 12 June 2014, on appeal Case C-413/14 P.',
      'Judgment of 14 October 2010, Deutsche Telekom v Commission. See also Case C-52/09, TeliaSonera, paragraph 24.',
      'Judgment of 14 October 2010, Deutsche Telekom, paragraph 80, and TeliaSonera, C-52/09, paragraph 31.',
      'By judgment of 6 September 2017, the Court of Justice set aside the judgment of the General Court in Case T-286/09.',
      'European Court of Human Rights, judgment of 27 September 2011, Menarini v Italy, no 43509/08, and Chalkor v Commission, C-386/10 P.',
      'Arrêt du 14 février 1978, United Brands/Commission, et affaire C-62/86, AKZO/Commission, point 60.',
      'Arrêt du 12 juin 2014, Intel/Commission, annulé sur pourvoi dans l’affaire C-413/14 P, point 138.',
    ]) assert.equal(dates(text).at(-1), undefined, text);
    // The same rule for the older check of a date against the ECLI's year.
    const [akzo] = detectCitations('Judgment of 14 February 1978, United Brands v Commission, and Case C-62/86, AKZO v Commission, EU:C:1991:286, paragraph 60.');
    assert.equal(akzo.drafting, undefined);
  });

  test('nor from an "order", an "opinion" or a "judgment" that is not an EU court\'s', () => {
    for (const text of [
      'In order to implement the agreement of 1 January 1994, see Case C-1/99.',
      'The Commission issued a reasoned opinion of 5 October 2017, which led to Case C-78/18, Commission v Hungary, paragraph 97.',
      'The judgment upholding the Commission decision of 27 June 2017, Case T-612/17, Google and Alphabet v Commission.',
      'See the judgment of the Bundesgerichtshof of 12 July 2018, and now Meta Platforms, C-252/21, paragraph 47.',
      'European Council conclusions of 21 July 2020, and Hungary v Parliament and Council, C-156/21.',
      'The order for reference of 4 May 2018 in Case C-311/18.',
    ]) assert.equal(dates(text).at(-1), undefined, text);
  });

  test('and is still read across what the Court and its citers write around it', () => {
    assert.deepEqual(dates('Judgment of the Court (Grand Chamber) of 27 March 2012, Post Danmark, C-209/10, paragraph 44.'), ['2012-03-27']);
    assert.deepEqual(dates('Order of the President of the General Court of 12 July 2024, Alpha v Commission, T-511/24 R.'), ['2024-07-12']);
    assert.deepEqual(dates('Opinion of Advocate General Kokott delivered on 29 April 2010, Akzo Nobel, C-550/07 P, point 5.'), ['2010-04-29']);
    assert.deepEqual(dates('Conclusions de l’avocat général Kokott du 29 avril 2010, Akzo Nobel, C-550/07 P, point 5.'), ['2010-04-29']);
    assert.deepEqual(dates('Judgments of 3 May 2001, Alpha v Commission, C-1/99, and of 4 June 2002, Beta v Commission, C-2/00.'), ['2001-05-03', '2002-06-04']);
    assert.deepEqual(dates('Judgment of 12 June 2014, Intel Corp. v. Commission, T-286/09.'), ['2014-06-12']);
    assert.deepEqual(dates('Judgment of 14 September 2010, Akzo Nobel N.V. and Others v Commission (hereinafter ‘the Akzo judgment’), C-550/07 P.'), ['2010-09-14']);
    // Initials are no sentence end, and a pinpoint between a case number and its ECLI is this citation's own.
    assert.deepEqual(dates('Judgment of 2 May 2018, K. and H. F. (Right of residence and alleged war crimes), C-331/16 and C-366/16, EU:C:2018:296, paragraph 40.'), ['2018-05-02']);
    assert.deepEqual(dates('Judgment of 19 January 2023, Unilever Italia, C-680/20, para 37, EU:C:2023:33.'), ['2023-01-19']);
    // The Court dates each of a list, and says "judgments" once, a paragraph before the last.
    assert.deepEqual(dates('See, to that effect, judgments of 13 March 2007, Unibet, C-432/05, EU:C:2007:163, paragraphs 37 to 42 and the case-law cited, of 16 July 2020, Facebook Ireland and Schrems, C-311/18, EU:C:2020:559, paragraph 187 and the case-law cited, and of 19 November 2019, A. K. and Others (Independence of the Disciplinary Chamber of the Supreme Court), C-585/18, C-624/18 and C-625/18, EU:C:2019:982, paragraph 120.'),
      ['2007-03-13', '2020-07-16', '2019-11-19']);
  });

  test('and is not lent by a judgment to the Opinion given in the same case', () => {
    // One case number, two documents: the Opinion was told that its year is not its ECLI's.
    const found = detectCitations('Judgment of 21 May 2015, CDC Hydrogen Peroxide, C-352/13, EU:C:2015:335, paragraph 57, where the Court did not follow point 124 of the Opinion of Advocate General Jääskinen in CDC Hydrogen Peroxide, C-352/13, EU:C:2014:2443.');
    assert.deepEqual(found.map((citation) => [citation.celex, citation.statedDate, citation.drafting]), [['62013CJ0352', '2015-05-21', undefined], ['62013CC0352', undefined, undefined]]);
  });

  test('is this footnote\'s own: another footnote\'s is not compared with a citation in full', () => {
    // The Commission's Intel decision misdates C-202/07 P once, and every later footnote that
    // cited the judgment without a date was told that it was cited with the wrong one.
    const notes = detectCitationsAcrossFootnotes([
      'Judgment of 2 April 2008, France Télécom v Commission, C-202/07 P, paragraph 107.',
      'Case C-202/07 P, France Télécom v Commission, paragraph 108.',
      'Judgment of 2 April 2009, France Télécom v Commission, C-202/07 P, paragraph 109.',
      'France Télécom v Commission, paragraph 110.',
    ]);
    assert.deepEqual(notes.map(([found]) => found.statedDate), ['2008-04-02', undefined, '2009-04-02', '2009-04-02']);
  });

  test('is a short form\'s or a back-reference\'s own where it writes one', () => {
    const notes = detectCitationsAcrossFootnotes([
      'Judgment of 2 April 2008, France Télécom v Commission, C-202/07 P, paragraph 107.',
      'Judgment of 2 April 2009, France Télécom v Commission, paragraph 108.',
      'Judgment of 2 April 2009 in France Télécom v Commission, paragraph 109.',
      'Judgment of 2 April 2009, supra note 1, paragraph 110.',
      // Another decision's date, named before it, is not this one's: the carried date stands.
      'Judgment of 12 June 2014, Intel v Commission, paragraph 5, and France Télécom v Commission, paragraph 111.',
    ]);
    assert.deepEqual(notes.slice(1, 4).map(([found]) => found.statedDate), ['2009-04-02', '2009-04-02', '2009-04-02']);
    assert.equal(notes[4].find((found) => found.celex === '62007CJ0202')?.statedDate, '2008-04-02');
  });

  test('stays with the authority through a short form and an Ibid.', () => {
    const notes = detectCitationsAcrossFootnotes([
      'Judgment of 26 January 2022, Intel v Commission, T-286/09, paragraph 100.', 'Ibid., paragraph 101.', 'Intel v Commission, paragraph 102.',
    ]);
    assert.deepEqual(notes.map(([found]) => found.statedDate), ['2022-01-26', '2022-01-26', '2022-01-26']);
  });
});

describe('a paragraph written out after its article, before the act', () => {
  // "Art. 6 para. 1 f. GDPR" opened recitals 1 and 2 as the passage cited: the paragraph was
  // read as the act's own, and an act's own numbered passages are its recitals.
  const provision = (text: string) => {
    const [found] = detectCitationsAcrossFootnotes(['Regulation (EU) 2016/679 (the “GDPR”).', text])[1];
    return [found?.celex, found?.locator?.kind, found?.locator?.start, found?.locator?.paragraph, found?.locator?.end, found?.pinpoint?.paragraphs];
  };
  for (const [text, start, paragraph] of [
    ['Art. 28 para. 3 GDPR.', 28, 3],
    ['Article 28, paragraph 3 of the GDPR.', 28, 3],
    ['Article 28 § 3 of Regulation (EU) 2016/679.', 28, 3],
    // Several paragraphs, or one and what follows it: the whole article, which holds them all.
    ['Art. 6 para. 1 f. GDPR.', 6, undefined],
    ['Article 6 § 1 f. of the GDPR.', 6, undefined],
    ['Art. 6 para. 1 f. of Regulation (EU) 2016/679.', 6, undefined],
    ['Art. 9 para. 2 ff. GDPR.', 9, undefined],
    ['Art. 6 paras 1 and 4 GDPR.', 6, undefined],
  ] as const) {
    test(text, () => assert.deepEqual(provision(text), ['32016R0679', 'article', start, paragraph, undefined, undefined]));
  }

  test('a recital, or an article\'s paragraph in brackets, is read as before', () => {
    assert.deepEqual(provision('recital 47 f. GDPR.'), ['32016R0679', 'point', 47, undefined, undefined, [47, 48]]);
    assert.deepEqual(provision('Art. 6(1) f. GDPR.'), ['32016R0679', 'article', 6, 1, undefined, undefined]);
  });
});

describe('an article cited with the one after it', () => {
  const provision = (text: string) => detectCitationsAcrossFootnotes(['Regulation (EU) 2022/1925 (the “DMA”).', text])[1][0]?.locator;

  test('is both articles', () => {
    // The pane showed Article 5 as the passage cited, and nothing said Article 6 was cited too.
    const both = { kind: 'article', start: 5, paragraph: undefined, end: 6 };
    assert.deepEqual(provision('Art. 5 f. DMA.'), both);
    assert.deepEqual(provision('Articles 5 f. of Regulation (EU) 2022/1925.'), both);
    assert.deepEqual(provision('Regulation (EU) 2022/1925, Articles 5 f.'), both);
  });

  test('but a letter written against the number is not "and the next"', () => {
    assert.equal(provision('DMA, Article 6(1)f.'), undefined);
    assert.deepEqual(provision('DMA, Article 6(1) f.'), { kind: 'article', start: 6, paragraph: 1, end: undefined });
  });
});

describe('a list of paragraphs and the date written after it', () => {
  const paragraphs = (text: string) => detectCitations(text)[0]?.pinpoint?.paragraphs;

  test('the next judgment\'s day is not one of the paragraphs', () => {
    // "paragraph 149, and 27 April 1994" opened AKZO at paragraph 27, then 149.
    assert.deepEqual(paragraphs('EU:C:1991:286, paragraph 149, and 27 April 1994, Almelo, C-393/92.'), [149]);
    assert.deepEqual(paragraphs('EU:C:2023:33, paras 129-131 and 24 October 2024, Intel, C-240/22 P.'), [129, 130, 131]);
    assert.deepEqual(paragraphs('EU:C:1991:286, paragraph 149 f., and 27 April 1994, Almelo.'), [149, 150]);
    assert.deepEqual(paragraphs('EU:C:1991:286, points 12 et 14, 1er août 2018, Alpha.'), [12, 14]);
    assert.deepEqual(paragraphs('EU:C:1991:286, paragraph 149 – 27 April 1994, Almelo.'), [149]);
  });

  test('and a number followed by a word that is only sometimes a month is', () => {
    assert.deepEqual(paragraphs('EU:C:1991:286, paragraphs 12 and 13 may be read together.'), [12, 13]);
  });
});

describe('a paragraph of the citing document, written before the one cited', () => {
  const paragraphs = (text: string) => detectCitations(text)[0]?.pinpoint?.paragraphs;

  test('is stepped over', () => {
    // How the General Court refers a reader back: 73 citations of its Intel judgment opened the
    // cross-reference, paragraph 71 of the citing judgment, instead of the paragraph cited.
    assert.deepEqual(paragraphs('Case C-549/10 P, Tomra Systems v Commission, paragraph 73 above, paragraph 68.'), [68]);
    assert.deepEqual(paragraphs('Case C-549/10 P, Tomra Systems v Commission, paragraph 73 above, paragraphs 73, 74 and 77.'), [73, 74, 77]);
    assert.deepEqual(paragraphs('Case C-549/10 P, para 73 above, para 68.'), [68]);
    assert.deepEqual(paragraphs('Affaire C-549/10 P, Tomra Systems/Commission, point 73 ci-dessus, point 68.'), [68]);
    const notes = detectCitationsAcrossFootnotes([
      'Case 85/76, Hoffmann-La Roche v Commission, EU:C:1979:36, paragraph 38.', 'Hoffmann-La Roche v Commission, paragraph 71 above, paragraph 89.',
      'Hoffmann-La Roche v Commission, paragraph 71 above, and the judgment under appeal, paragraph 12.',
    ]);
    assert.deepEqual(notes[1][0].pinpoint?.paragraphs, [89]);
    assert.equal(notes[2][0].pinpoint, undefined, 'what follows in the sentence is not beside the name');
  });

  test('and is no pinpoint where it stands alone', () => {
    assert.equal(paragraphs('Case C-549/10 P, Tomra Systems v Commission, paragraph 73 above.'), undefined);
    assert.equal(paragraphs('Case C-549/10 P, Tomra Systems v Commission (see points 37 and 38 of the present Opinion).'), undefined);
    assert.equal(paragraphs('Affaire C-549/10 P, Tomra Systems/Commission (voir point 37 du présent arrêt).'), undefined);
  });

  test('while a paragraph of the judgment cited is still read', () => {
    assert.deepEqual(paragraphs('Case C-549/10 P, Tomra Systems v Commission, paragraphs 40 and above.'), [40]);
    // "my Opinion" is the one cited; and "this order" is as often the one cited as the one in hand.
    assert.deepEqual(paragraphs('Case C-567/14, Genentech, points 59 to 62 of my Opinion.'), [59, 60, 61, 62]);
    assert.deepEqual(paragraphs('Case C-275/13, Elcogás, EU:C:2014:2314. At paragraph 23 of this order, the Court answered.'), [23]);
  });
});

describe('the kind of document, where the footnote goes on to mention another', () => {
  const kinds = (text: string) => detectCitations(text).map((found) => [found.documentType, found.celex]);

  test('is the word before the citation, not a nearer one after it', () => {
    // Each of these derived the Advocate General's Opinion and put it on screen as the judgment.
    assert.deepEqual(kinds('Judgment of the Court (Third Chamber) of 11 September 2014, MasterCard and Others v Commission, C-382/12 P, para. 166. See also Advocate General Kokott in the Opinion in Google Shopping.'),
      [['judgment', '62012CJ0382']]);
    assert.deepEqual(kinds('C-274/99 P Connolly v Commission, paragraph 39 and Opinion of Advocate General Kokott in Satakunnan.'), [['judgment', '61999CJ0274']]);
    assert.deepEqual(kinds('Case C-549/10 P, Tomra Systems v Commission, paragraphs 73 and 74, and the Opinion of Advocate General Mazák in that case.'), [['judgment', '62010CJ0549']]);
  });

  test('and still the word after it, where that is what names it', () => {
    assert.deepEqual(kinds('Case C-413/14 P, Intel v Commission, Opinion of Advocate General Wahl, point 73.'), [['opinion', '62014CC0413']]);
    assert.deepEqual(kinds('Case T-511/24 R, Alpha v Commission, Order of 12 July 2024.'), [['order', '62024TO0511']]);
    // The pinpoint can stand inside the name — "point 73 of the Opinion" — and otherwise ends it.
    assert.deepEqual(kinds('Case C-413/14 P, Intel v Commission, point 73 of the Opinion of Advocate General Wahl.'), [['opinion', '62014CC0413']]);
    for (const points of ['points 59 to 62', 'points 59–62', 'points 59 ff.', 'points 59, 61 to 63 and 65']) {
      assert.deepEqual(kinds(`Case C-567/14, Genentech, ${points} of my Opinion.`), [['opinion', '62014CC0567']], points);
    }
    assert.deepEqual(kinds('Case C-413/14 P, Intel v Commission, paragraph 71 above, point 73 of the Opinion of Advocate General Wahl.'), [['opinion', '62014CC0413']]);
    assert.deepEqual(kinds('Case C-413/14 P, Intel v Commission, paragraph 138, contrary to the Opinion of Advocate General Wahl.'), [['judgment', '62014CJ0413']]);
    assert.deepEqual(kinds('Case C-413/14 P, Intel v Commission, paragraphs 138 to 140, contrary to the Opinion of Advocate General Wahl.'), [['judgment', '62014CJ0413']]);
  });

  test('and not the word before it, where that names another document', () => {
    // Another case's Opinion, one that cites this case, and a judgment an earlier sentence is about.
    assert.deepEqual(kinds('Opinion of Advocate General Kokott in British Airways, point 28, and Case C-62/86, AKZO v Commission, paragraph 60.'), [['judgment', '61986CJ0062']]);
    assert.deepEqual(kinds('Case C-413/14 P, Intel v Commission, point 40 of the Opinion of Advocate General Wahl (citing Case C-62/86, AKZO v Commission, paragraph 60).'),
      [['opinion', '62014CC0413'], ['judgment', '61986CJ0062']]);
    assert.deepEqual(kinds('In the judgment of 4 July 2023 the Court disagreed. See C-252/21, Opinion of Advocate General Rantos, point 12.'), [['opinion', '62021CC0252']]);
  });

  test('"Opinion of" and a date is an Opinion, and an Opinion of the Court on an agreement is not', () => {
    assert.deepEqual(kinds('Opinion of 9 December 2021, Servizio Elettrico Nazionale and Others, C-377/20, paragraph 48.'), [['opinion', '62020CC0377']]);
    assert.deepEqual(kinds('Opinion 1/15 of 26 July 2017, and Schrems v Data Protection Commissioner, C-362/14.'), [['judgment', '62014CJ0362']]);
    for (const lead of ['As noted in the', 'See', 'In', 'Compare', 'Cf.', 'See, in particular,']) {
      assert.deepEqual(kinds(`${lead} Opinion of 23 February 2006 in British Airways v Commission, C-95/04 P, point 76.`), [['opinion', '62004CC0095']], lead);
    }
    assert.deepEqual(kinds('Case C-377/20, Servizio Elettrico Nazionale, Opinion of 9 December 2021, point 48.'), [['opinion', '62020CC0377']]);
  });

  test('nor is an opinion another body gave', () => {
    // The Commission opens an infringement with a reasoned opinion, and courts cite the Venice
    // Commission's and EFSA's. Each of these opened the Advocate General's Opinion in the case.
    for (const [text, celex] of [
      ['The Commission issued a reasoned opinion of 5 October 2017, which led to Case C-78/18, Commission v Hungary, paragraph 97.', '62018CJ0078'],
      ['Reasoned Opinion of 5 October 2017, Commission v Hungary, C-78/18, paragraph 97.', '62018CJ0078'],
      ['See the Venice Commission’s opinion of 11 December 2017, Commission v Poland, C-619/18, paragraph 71.', '62018CJ0619'],
      ['EFSA Opinion of 5 June 2019, relied on in Bayer CropScience v Commission, C-499/18 P, paragraph 50.', '62018CJ0499'],
      ['Commission v Hungary, C-78/18, preceded by a reasoned opinion of 5 October 2017.', '62018CJ0078'],
    ] as const) {
      assert.deepEqual(kinds(text), [['judgment', celex]], text);
      assert.deepEqual(detectCitations(text).map((found) => found.statedDate), [undefined], text);
    }
  });
});

describe('a range of paragraphs whose end is shortened', () => {
  // British drafting writes paragraphs 938 to 942 as "938–42". The end was read as it stands, so
  // the pane showed paragraph 42 of Microsoft beside paragraph 938, both as the passage cited.
  const paragraphs = (text: string) => detectCitations(text)[0]?.pinpoint?.paragraphs;

  test('is completed from its start', () => {
    assert.deepEqual(paragraphs('Case C-48/22 P, Google v Commission, EU:C:2024:726, paragraphs 141, 160, 171-2.'), [141, 160, 171, 172]);
    assert.deepEqual(paragraphs('T-201/04, EU:T:2007:289, paras 938–42.'), [938, 939, 940, 941, 942]);
    assert.deepEqual(paragraphs('C-8/08, EU:C:2009:343, paras 110, 115–20.'), [110, 115, 116, 117, 118, 119, 120]);
    assert.deepEqual(paragraphs('C-8/08, EU:C:2009:343, paras 45-6.'), [45, 46]);
    assert.deepEqual(detectCitations('T-201/04, EU:T:2007:289, paras 938–42.')[0].locator, { kind: 'point', start: 938, paragraph: undefined, end: 942 });
    assert.deepEqual(paragraphs('Case M.7932 – Dow/DuPont, recitals 1165-7.'), [1165, 1166, 1167]);
    assert.deepEqual(detectCitations('C-377/20, EU:C:2022:379, paras 171-2 ff.')[0].pinpoint, { paragraphs: [171, 172], following: [172] });
  });

  test('and is left as written where that makes no range, or no dash is there to shorten', () => {
    assert.deepEqual(paragraphs('C-8/08, EU:C:2009:343, paras 115-12.'), [115, 12]);
    assert.deepEqual(paragraphs('C-8/08, EU:C:2009:343, paras 50-40.'), [50, 40]);
    assert.deepEqual(paragraphs('C-8/08, EU:C:2009:343, paras 171 to 2.'), [171, 2]);
    // An article numbered with a hyphen is a national code's, and no range.
    assert.equal(detectCitations('Directive 2014/104/EU, Article 45-6.')[0].locator?.start, 45);
    assert.notEqual(detectCitations('Directive 2014/104/EU, Article 45-6.')[0].locator?.end, 46);
  });
});

describe('the letters after a case number', () => {
  const read = (text: string) => detectCitations(text).map((found) => [found.value, found.documentType, found.celex, found.caseName]);

  test('an application for interim measures does not open the judgment in the case', () => {
    // It is decided by an order, and a case can hold several: T-201/04 R has two, and the first
    // number CELLAR gives is the one on the interventions. Which is meant is not written down.
    assert.deepEqual(read('Case T-201/04 R Microsoft v Commission [2004] ECR II-4463, paragraph 100.'), [['T-201/04 R', 'order', undefined, 'Microsoft v Commission']]);
    assert.deepEqual(read('Case C-639/23 P(R) Commission v Bytedance, paragraph 20.'), [['C-639/23 P(R)', 'order', undefined, 'Commission v Bytedance']]);
    assert.deepEqual(read('Case C-404/04 P‑R Technische Glaswerke Ilmenau v Commission [2005] ECR I-3539, paragraph 10.'),
      [['C-404/04 P-R', 'order', undefined, 'Technische Glaswerke Ilmenau v Commission']]);
  });

  test('and the order is still opened where the footnote says it is one', () => {
    assert.deepEqual(read('Order of the President of the General Court of 2 July 2024, Aylo Freesites v Commission, T-138/24 R, paragraph 5.').map(([, type, celex]) => [type, celex]), [['order', '62024TO0138']]);
    assert.deepEqual(read('Order in Case C-404/04 P-R, Technische Glaswerke Ilmenau v Commission, paragraph 10.').map(([, type, celex]) => [type, celex]), [['order', '62004CO0404']]);
  });

  test('costs awarded on an appeal are not the appeal', () => {
    assert.deepEqual(read('Case C-38/09 P-DEP Schräder v CPVO, paragraph 12.'), [['C-38/09 P-DEP', 'judgment', undefined, 'Schräder v CPVO']]);
    const [, costs] = detectCitationsAcrossFootnotes([
      'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', 'Case T-286/09 DEP Intel v Commission, paragraph 5.',
    ]);
    assert.deepEqual(costs.map((found) => [found.celex, found.ecli]), [[undefined, undefined]], 'nor given the judgment\'s ECLI by an earlier footnote');
  });

  test('an urgent reference and a review are the case itself, and no part of its name', () => {
    assert.deepEqual(read('Case C-404/15 PPU Aranyosi and Căldăraru, paragraph 80.'), [['C-404/15 PPU', 'judgment', '62015CJ0404', 'Aranyosi and Căldăraru']]);
    assert.deepEqual(read('Case C-542/18 RX-II Simpson v Council, paragraph 50.'), [['C-542/18 RX-II', 'judgment', '62018CJ0542', 'Simpson v Council']]);
    const [, bare] = detectCitationsAcrossFootnotes(['Aranyosi and Căldăraru, C-404/15 PPU, EU:C:2016:198.', 'Case C-404/15, Aranyosi and Căldăraru, paragraph 80.']);
    assert.equal(bare[0].ecli, 'ECLI:EU:C:2016:198', 'and the same case without the letters');
  });
});

describe('an opinion or an order that is no document of the case', () => {
  const read = (text: string) => detectCitations(text).map((found) => [found.documentType, found.celex, found.statedDate]);

  test('"in my opinion" is the writer\'s, not an Advocate General\'s', () => {
    assert.deepEqual(read('In my opinion, that follows from Case C-252/21, Meta Platforms, paragraph 47.'), [['judgment', '62021CJ0252', undefined]]);
    assert.deepEqual(read('It is, in their opinion, settled by Case C-252/21, Meta Platforms, paragraph 47.'), [['judgment', '62021CJ0252', undefined]]);
    for (const text of ['See my Opinion in Meta Platforms, C-252/21, point 12.', 'As he said in his opinion in Case C-252/21, Meta Platforms, point 12.', 'See my opinion in Meta Platforms (C-252/21, point 12).']) {
      assert.deepEqual(read(text), [['opinion', '62021CC0252', undefined]], text);
    }
    assert.deepEqual(read('A different opinion in Bronner, C-7/97, paragraph 41.'), [['judgment', '61997CJ0007', undefined]]);
    assert.deepEqual(read('The opinion in Bronner, C-7/97, point 41.'), [['opinion', '61997CC0007', undefined]]);
  });

  test('nor is a legal order an order', () => {
    // It derived 61962CO0026 for Van Gend en Loos.
    assert.deepEqual(read('The Court established a new legal order in Case 26/62, Van Gend en Loos, paragraph 3.'), [['judgment', '61962CJ0026', undefined]]);
    assert.deepEqual(read('See the order in Case C-557/07, LSG, paragraph 3.'), [['order', '62007CO0557', undefined]]);
  });

  test('nor is the order by which a national court referred the case, nor its date the judgment\'s', () => {
    for (const text of [
      'By order of 24 March 2021 the Oberlandesgericht Düsseldorf referred the question that became Case C-252/21, Meta Platforms, paragraph 47.',
      'By order of 24 March 2021, received at the Court on 22 April 2021, the Oberlandesgericht Düsseldorf made the reference in Case C-252/21, Meta Platforms, paragraph 47.',
      'The order of 24 March 2021 of the Higher Regional Court, Düsseldorf, led to Case C-252/21, Meta Platforms, paragraph 47.',
      'By order of 24 March 2021 the Court of Appeal of Paris referred the question in Case C-252/21, Meta Platforms, paragraph 47.',
      'Par ordonnance du 24 mars 2021, la Cour de cassation a posé la question de l’affaire C-252/21, Meta Platforms, point 47.',
    ]) assert.deepEqual(read(text), [['judgment', '62021CJ0252', undefined]], text);
    assert.deepEqual(read('By judgment of 24 March 2021 the Bundesgerichtshof stayed the case that became C-252/21, Meta Platforms, paragraph 47.'), [['judgment', '62021CJ0252', undefined]]);
  });

  test('while an order of an EU court stays one, its date before the court or after it', () => {
    assert.deepEqual(read('By order of 12 July 2023, the President of the General Court dismissed the application in Case T-511/23, Alpha v Commission, paragraph 5.'), [['order', '62023TO0511', '2023-07-12']]);
    assert.deepEqual(read('Order of 12 July 2023 of the General Court, Alpha v Commission, T-511/23, paragraph 5.'), [['order', '62023TO0511', '2023-07-12']]);
    assert.deepEqual(read('Par ordonnance du 12 juillet 2023, le président du Tribunal a rejeté la demande, T-511/23, point 5.'), [['order', '62023TO0511', '2023-07-12']]);
    // A party can be called "The", or be written "the".
    assert.deepEqual(read('Judgment of 26 February 2015, The Kennel Club v OHIM, T-511/13, paragraph 5.'), [['judgment', '62013TJ0511', '2015-02-26']]);
    assert.deepEqual(read('Judgment of 26 February 2015, the Kennel Club v OHIM, T-511/13, paragraph 5.'), [['judgment', '62013TJ0511', '2015-02-26']]);
    assert.deepEqual(read('Order of 5 May 2015, the Kennel Club v OHIM, T-511/13, paragraph 5.'), [['order', '62013TO0511', '2015-05-05']]);
  });
});

describe('a case number written twice in one footnote', () => {
  const read = (text: string) => detectCitations(text).map((found) => [found.celex, found.ecli, found.pinpoint?.paragraphs]);
  const INTEL = 'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547';

  test('is a second citation where it says so: another decision, another document, another passage', () => {
    // The second was dropped wherever the first had an ECLI, and its paragraph went with it, or
    // was given to the first.
    assert.deepEqual(read(`${INTEL}, paragraph 100; judgment of 26 January 2022, Intel v Commission, T-286/09, paragraph 5.`),
      [['62009TJ0286', 'ECLI:EU:T:2014:547', [100]], ['62009TJ0286', undefined, [5]]]);
    assert.deepEqual(read('Case C-413/14 P, Intel v Commission, EU:C:2017:632, paragraph 138, and Opinion of Advocate General Wahl in Case C-413/14 P, point 75.'),
      [['62014CJ0413', 'ECLI:EU:C:2017:632', [138]], ['62014CC0413', undefined, [75]]]);
    assert.deepEqual(read('Case C-413/14 P, Intel v Commission, EU:C:2017:632, and Opinion of Advocate General Wahl in Case C-413/14 P, point 75.'),
      [['62014CJ0413', 'ECLI:EU:C:2017:632', undefined], ['62014CC0413', undefined, [75]]]);
    assert.deepEqual(read('Case 85/76, Hoffmann-La Roche v Commission, paragraph 38, and Opinion of Advocate General Reischl in Case 85/76, point 5.'),
      [['61976CJ0085', undefined, [38]], ['61976CC0085', undefined, [5]]]);
    // Weck's reply, on the draft guidelines: "(like (b))" is the same judgment at another paragraph.
    assert.deepEqual(read('(b): ECJ, Judgment of 25.03.2021, C-165/19 P – Slovak Telekom, ECLI:EU:C:2021:239, paras 54-59; (c): C-165/19 P – Slovak Telekom (like (b)), para. 50.').map(([, , at]) => at),
      [[54, 55, 56, 57, 58, 59], [50]]);
  });

  test('and is not where it only names the one just cited', () => {
    // Baker McKenzie's reply defines each case so, in quotation marks.
    assert.equal(read('Judgment of 18 November 2020, Lietuvos geležinkeliai v Commission, Case T-814/17, EU:T:2020:545, paragraph 80 (“Case T-814/17 - Lithuanian Railways”).').length, 1);
    assert.equal(read(`${INTEL}, paragraph 100. Case T-286/09 was brought in 2009.`).length, 1);
    // The ECLI first and the number after it is one citation, and the paragraph is its own.
    assert.deepEqual(read('Judgment of 16 March 2000, Compagnie maritime belge transports and Others v Commission, EU:C:2000:132, Joined Cases C-395/96 P and C-396/96 P, paragraph 45 and judgment of 25 March 1999, Gencor v Commission, T-102/96, EU:T:1999:65, paragraph 273.'),
      [['61996CJ0395', 'ECLI:EU:C:2000:132', [45]], ['61996TJ0102', 'ECLI:EU:T:1999:65', [273]]]);
  });
});

describe('a number at the edge of what is read for a pinpoint', () => {
  test('is read whole or not at all', () => {
    // The text was cut 160 characters after the citation and read as cut: "paras 146 f." was
    // paragraph 146 alone, or 14, or 1.
    const filler = ', not yet published in the European Court Reports as such, although a provisional version has been on the website of the Court since the day of delivery and is cited here';
    for (let length = 100; length <= filler.length; length += 1) {
      const text = `${filler.slice(0, length)}, paras 146 f.`;
      for (const cited of ['Case T-286/09', 'Case AT.37990 – Intel']) {
        const [found] = detectCitations(cited + text);
        assert.ok([undefined, '146,147'].includes(found.pinpoint?.paragraphs.join(',')), `${cited}, ${length} characters on: ${found.pinpoint?.paragraphs}`);
      }
    }
  });
});

describe('what stands after a court citation, and is not its own', () => {
  const read = (text: string) => detectCitations(text).map((found) => [found.documentType, found.celex, found.pinpoint?.paragraphs]);

  test('the paragraph of a document the next sentence names', () => {
    assert.deepEqual(read('Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632. See also the Opinion of Advocate General Kokott in Google Shopping, point 73.'),
      [['judgment', '62014CJ0413', undefined]]);
    // The Commission's Intel decision cites the parties' pleadings so.
    assert.deepEqual(read('Case T-457/08. Summary of the Application, p. 2, paragraph 98.'), [['judgment', '62008TJ0457', undefined]]);
    assert.deepEqual(read('Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, and the Opinion of Advocate General Kokott in Google Shopping, point 73.'),
      [['judgment', '62014CJ0413', undefined]]);
  });

  test('while a sentence that opens with the paragraph is still about the case', () => {
    assert.deepEqual(read('Order of the Court, Case C-275/13, Elcogás, EU:C:2014:2314. At paragraph 23 of this order, the Court answered.'), [['order', '62013CO0275', [23]]]);
    assert.deepEqual(read('Case C-413/14 P, Intel v Commission. See, in particular, paragraphs 138 and 139.'), [['judgment', '62014CJ0413', [138, 139]]]);
    assert.deepEqual(read('Joined Cases T-25/95 etc. Cimenteries CBR and Others v Commission, paragraph 5.'), [['judgment', '61995TJ0025', [5]]], '"etc." ends no sentence');
  });

  test('the Advocate General\'s Opinion it is contrasted with', () => {
    assert.deepEqual(read('See Case C-413/14 P Intel v Commission, contrary to the Opinion of Advocate General Wahl in that case.'), [['judgment', '62014CJ0413', undefined]]);
    assert.deepEqual(read('Case C-413/14 P, Intel v Commission (Opinion of Advocate General Wahl), point 73.'), [['opinion', '62014CC0413', [73]]]);
    assert.deepEqual(read('Case C-413/14 P – Intel v Commission – Opinion of Advocate General Wahl, point 73.'), [['opinion', '62014CC0413', [73]]]);
  });

  test('and a date after an Opinion is another decision\'s', () => {
    assert.deepEqual(read('See Case C-413/14 P Intel v Commission, Opinion of Advocate General Wahl, and 3 July 1991, AKZO v Commission, C-62/86, paragraph 60.'),
      [['opinion', '62014CC0413', undefined], ['judgment', '61986CJ0062', [60]]]);
  });
});

describe('a pinpoint read past its own end, or short of it', () => {
  test('a lettered article after a defined term is not the article its number names', () => {
    const [found] = detectCitations('Regulation (EU) 2016/679 (the “GDPR”), Article 6(1)e.');
    assert.equal(found.celex, '32016R0679');
    assert.equal(found.locator, undefined);
    assert.deepEqual(detectCitations('Regulation (EU) 2016/679 (the “GDPR”), Article 6(1)(e).')[0].locator, { kind: 'article', start: 6, paragraph: 1, end: undefined, point: 'e' });
  });

  test('"344 f." keeps its next paragraph where it ends the sentence', () => {
    assert.deepEqual(detectCitations('Case M.7278 – General Electric/Alstom, recitals 344 f. See also Case M.8084.')[0].pinpoint?.paragraphs, [344, 345]);
  });
});

describe('a case name', () => {
  test('is not the date of a German judgment, and stands without its number', () => {
    // A reply to the 2024 draft guidelines cites 192 judgments so, and none had a name.
    const name = (text: string) => detectCitations(text).map((found) => found.caseName).join();
    assert.equal(name('EuGH, Urt. v. 14.02.1978, 27/76 – United Brands, ECLI:EU:C:1978:22, Rz. 65.'), 'United Brands');
    assert.equal(name('EuGH, Urt. v. 10.09.2024, C-48/22 P – Google und Alphabet/Kommission (Google Shopping), ECLI:EU:C:2024:726, Rz. 171.'), 'Google und Alphabet/Kommission (Google Shopping)');
    assert.equal(name('ECJ, Judgment of 10.09.2024, C-48/22 P – Google and Alphabet/Commission (Google Shopping), ECLI:EU:C:2024:726, para. 171.'), 'Google and Alphabet/Commission (Google Shopping)');
    assert.equal(name('EuG, Urt. v. 30. September 2003, T-191/98, ECLI:EU:T:2003:245, Rz. 1124.'), '');
  });

  test('does not begin in the sentence before', () => {
    // Akman and others' reply. The name was "Post Danmark I (n 35) para. 22. See also Case …".
    const [found] = detectCitations('Post Danmark I (n 35) para. 22. See also Case 280/08 P Deutsche Telekom v Commission EU:C:2010:603 (Deutsche Telekom I) para. 177.');
    assert.equal(found.caseName, 'Deutsche Telekom v Commission');
  });
});
