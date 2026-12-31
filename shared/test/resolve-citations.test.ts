import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  citationSegments, citedAuthorities, detectCitations, detectCitationsAcrossFootnotes, normaliseCaseNumber,
  parsePinpoint, reresolveBackReferences, shortNameVariants, FREQUENT_CASES, type CitationMatch,
} from '../src/index.ts';

const only = (matches: CitationMatch[]): CitationMatch => {
  assert.equal(matches.length, 1, `expected exactly one citation, got ${matches.map((m) => m.value).join(' | ') || 'none'}`);
  return matches[0];
};

const at = (footnotes: string[], index: number): CitationMatch[] => detectCitationsAcrossFootnotes(footnotes)[index];

describe('Layer 1 — pinpoint grammar', () => {
  test('parses a single paragraph', () => {
    assert.deepEqual(parsePinpoint('x, para. 40.', 1)?.pinpoint, { paragraphs: [40] });
  });

  test('expands a consecutive range', () => {
    assert.deepEqual(parsePinpoint('x, paras 40–44.', 1)?.pinpoint, { paragraphs: [40, 41, 42, 43, 44] });
  });

  test('parses a mixed list of ranges and single paragraphs', () => {
    // A pinpoint is a list, not a number. Reporting only "40" here would understate what
    // the drafter actually cited by six paragraphs.
    assert.deepEqual(parsePinpoint('x, paras 40–44, 46 and 48.', 1)?.pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46, 48] });
  });

  test('accepts the §§ convention for the same list', () => {
    assert.deepEqual(parsePinpoint('x, §§ 40-44, 46.', 1)?.pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46] });
  });

  test('still reports the first range through `locator`, which is what the source lookup narrows to', () => {
    assert.deepEqual(parsePinpoint('x, paras 40–44, 46 and 48.', 1)?.locator, { kind: 'point', start: 40, paragraph: undefined, end: 44 });
  });

  test('does not run a range across an implausible span', () => {
    // A typo must not expand into thousands of paragraph numbers; the endpoints are kept.
    assert.deepEqual(parsePinpoint('x, paras 40–4000.', 1)?.pinpoint, { paragraphs: [40, 4000] });
  });

  test('reads the provision-then-act form, where the pinpoint precedes the citation', () => {
    const citation = only(detectCitations('Article 6(5) of Regulation (EU) 2022/1925 applies.'));
    assert.equal(citation.celex, '32022R1925');
    assert.deepEqual(citation.locator, { kind: 'article', start: 6, paragraph: 5, end: undefined });
  });

  test('reads a recital cited by the same form', () => {
    const citation = only(detectCitations('See recital 65 of Regulation (EU) 2022/1925.'));
    assert.equal(citation.celex, '32022R1925');
    // 'point' is how the EUR-Lex adapter is told to anchor on a recital heading rather
    // than an article heading; only `kind: 'article'` takes the article path.
    assert.deepEqual(citation.locator, { kind: 'point', start: 65, paragraph: undefined, end: undefined });
  });

  test('does not attach a provision belonging to an earlier act in the same sentence', () => {
    const citations = detectCitations('Article 5 of Regulation (EU) 2016/679 and Regulation (EU) 2022/1925.');
    const dma = citations.find((citation) => citation.celex === '32022R1925');
    assert.equal(dma?.locator, undefined);
  });
});

describe('Layer 1 — case number spellings', () => {
  test('accepts the non-breaking hyphen CURIA itself renders', () => {
    // Confirmed live: CELLAR's XHTML of C-131/12 writes "C‑131/12" with U+2011. A pattern
    // accepting only "-" reads that footnote as containing no citation at all.
    const citation = only(detectCitations('Case C‑131/12 concerned the right to be forgotten.'));
    assert.equal(citation.caseNumber, 'C-131/12');
    assert.equal(citation.celex, '62012CJ0131');
  });

  test('keeps the appeal suffix, and does not let it change the derived CELEX', () => {
    const citation = only(detectCitations('Case C-550/07 P is the leading authority.'));
    assert.equal(citation.caseNumber, 'C-550/07 P');
    assert.equal(citation.celex, '62007CJ0550');
  });

  test('keeps a General Court referral-back suffix', () => {
    assert.equal(only(detectCitations('Case T-286/09 RENV.')).caseNumber, 'T-286/09 RENV');
  });

  test('normalises every accepted spelling to one identity', () => {
    assert.equal(normaliseCaseNumber('c–550/07 p'), 'C-550/07 P');
    assert.equal(normaliseCaseNumber('C550/07'), 'C-550/07');
  });

  test('does not mistake an abbreviated name for a case suffix', () => {
    assert.equal(only(detectCitations('Case C-1/10 Para 5 is unrelated.')).caseNumber, 'C-1/10');
  });
});

describe('Layer 1 — case names', () => {
  test('reads the party-versus-party name preceding an identifier', () => {
    const citation = only(detectCitations('Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 40.'));
    assert.equal(citation.caseName, 'Akzo Nobel Chemicals and Akcros Chemicals v Commission');
  });

  test('reads a name stated after a joined-cases group', () => {
    const citation = only(detectCitations('Joined Cases C-293/12 and C-594/12 Digital Rights Ireland, ECLI:EU:C:2014:238.'));
    assert.equal(citation.caseName, 'Digital Rights Ireland');
  });

  test('does not invent a case name out of surrounding prose', () => {
    assert.equal(only(detectCitations('Judgment in ECLI:EU:C:2014:317.')).caseName, undefined);
    assert.equal(only(detectCitations('Case C-293/12 concerned data retention.')).caseName, undefined);
  });
});

describe('Layer 1 — footnote segment splitting', () => {
  test('splits a footnote on the semicolon separating independent authorities', () => {
    assert.deepEqual(citationSegments('a; b; c').map((segment) => segment.end), [1, 4, 7]);
  });

  test('never lets one authority take the next authority\'s pinpoint', () => {
    // Without segment bounds the forward scan from the ECLI runs straight past the
    // semicolon and reports paragraph 25 — the second authority's pinpoint — as this
    // judgment's. That is a wrong paragraph shown with full confidence.
    const citations = detectCitations('See Akzo Nobel, ECLI:EU:C:2010:512; and Case C-1/10, paras 25–27.');
    const akzo = citations.find((citation) => citation.ecli === 'ECLI:EU:C:2010:512');
    assert.equal(akzo?.locator, undefined);
    assert.deepEqual(citations.find((citation) => citation.caseNumber === 'C-1/10')?.pinpoint, { paragraphs: [25, 26, 27] });
  });
});

describe('Layer 2 — short-name variant generation', () => {
  test('drops the defendant and the secondary applicant, keeping shortening prefixes', () => {
    const variants = shortNameVariants('Akzo Nobel Chemicals and Akcros Chemicals v Commission');
    assert.ok(variants.includes('Akzo Nobel'));
    assert.ok(variants.includes('Akzo Nobel Chemicals'));
    assert.ok(variants.includes('Akzo'));
  });

  test('never emits a generic institutional defendant as a short form', () => {
    // "v Commission" ends hundreds of unrelated cases, so it can shorten none of them.
    const variants = shortNameVariants('Akzo Nobel Chemicals v Commission');
    assert.ok(!variants.some((variant) => variant.toLowerCase() === 'commission'));
  });

  test('never emits a bare Member State name', () => {
    assert.ok(!shortNameVariants('Spain v Commission').includes('Spain'));
  });

  test('skips a one-word variant that is a generic company-name opener', () => {
    // A document citing Digital Rights Ireland must not treat every later "Digital" as a
    // reference back to it.
    assert.ok(!shortNameVariants('Digital Rights Ireland and Seitlinger and Others').includes('Digital'));
  });

  test('strips corporate suffixes before shortening', () => {
    assert.ok(shortNameVariants('Google Spain SL v AEPD').includes('Google Spain'));
  });
});

describe('Layer 2 — ambiguity policy', () => {
  test('reports a short form matching two different authorities as ambiguous, with both candidates', () => {
    const citation = only(at([
      'Judgment of 17 September 2007, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:T:2007:287.',
      'Judgment of 10 September 2009, Akzo Nobel and Others v Commission, ECLI:EU:C:2009:536.',
      'Akzo Nobel, para. 58.',
    ], 2));
    assert.equal(citation.status, 'unresolved_ambiguous');
    assert.equal(citation.ecli, undefined, 'an ambiguous span must never carry one candidate\'s identifier');
    assert.equal(citation.celex, undefined);
    assert.deepEqual(citation.candidates?.map((candidate) => candidate.ecli).sort(), ['ECLI:EU:C:2009:536', 'ECLI:EU:T:2007:287']);
  });

  test('an explicitly declared short form overrides the ambiguity, because the drafter said which one', () => {
    const citation = only(at([
      'Judgment of 17 September 2007, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:T:2007:287.',
      'Judgment of 10 September 2009, Akzo Nobel and Others v Commission, ECLI:EU:C:2009:536 ("Akzo Nobel").',
      'Akzo Nobel, para. 58.',
    ], 2));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.resolutionMethod, 'explicit_alias');
    assert.equal(citation.ecli, 'ECLI:EU:C:2009:536');
  });

  test('the same authority cited twice is not ambiguous', () => {
    const citation = only(at([
      'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512.',
      'Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 12.',
      'Akzo Nobel, para. 58.',
    ], 2));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.ecli, 'ECLI:EU:C:2010:512');
  });

  test('a later redefinition of a declared short form governs from that point on', () => {
    const [, beforeRedefinition, redefinition, afterRedefinition] = detectCitationsAcrossFootnotes([
      'ECLI:EU:C:2010:512 ("Leading Case").',
      'Leading Case, para. 40.',
      'ECLI:EU:C:2017:632 ("Leading Case").',
      'Leading Case, para. 41.',
    ]);
    assert.equal(only(beforeRedefinition).ecli, 'ECLI:EU:C:2010:512', 'the footnote before the redefinition keeps the original');
    assert.equal(only(redefinition).ecli, 'ECLI:EU:C:2017:632', 'the redefining footnote is not matched against the term it replaces');
    assert.equal(only(afterRedefinition).ecli, 'ECLI:EU:C:2017:632');
  });
});

describe('Layer 1 — the modern CJEU citation style', () => {
  // Since 2014 the Court and its Advocates General write the identifier bare and
  // parenthesised — "Judgment in Achmea (C-284/16, EU:C:2018:158, paragraph 35)" — rather
  // than with the `ECLI:` prefix. Requiring the prefix missed the ECLI in the dominant form
  // of modern EU legal writing. Found across 14 real Advocate General opinions.
  test('reads an ECLI written without its prefix, as the Court itself writes it', () => {
    const citation = only(detectCitations('Judgment in Achmea (C-284/16, EU:C:2018:158, paragraph 35).'));
    assert.equal(citation.ecli, 'ECLI:EU:C:2018:158', 'normalised to carry the prefix');
    assert.equal(citation.value, 'EU:C:2018:158', 'while the value keeps what the document wrote');
    assert.equal(citation.caseNumber, 'C-284/16');
    assert.equal(citation.celex, '62016CJ0284');
  });

  test('the prefixed spelling still reads as one citation, not two', () => {
    const citation = only(detectCitations('Case C-131/12, ECLI:EU:C:2014:317, para. 80.'));
    assert.equal(citation.ecli, 'ECLI:EU:C:2014:317');
  });

  test('a joined-cases group in that style is one authority, not one per case number', () => {
    // The consequence of missing the bare ECLI: with no identifier tying them together,
    // "(C-293/12 and C-594/12, EU:C:2014:238)" read as two separate authorities — one case
    // reported as two, and every short form referring to it ambiguous between a case and
    // its own sibling.
    const citation = only(detectCitations('Judgment in Digital Rights Ireland and Others (C‑293/12 and C‑594/12, EU:C:2014:238, paragraph 46).'));
    assert.equal(citation.caseNumber, 'C-293/12');
    assert.equal(citation.celex, '62012CJ0293');
    assert.deepEqual(citation.pinpoint, { paragraphs: [46] });
  });

  test('and an Ibid. after it resolves instead of asking which sibling was meant', () => {
    const citation = only(at([
      'Judgment in Digital Rights Ireland and Others (C‑293/12 and C‑594/12, EU:C:2014:238, paragraph 46).',
      'Ibid., paragraph 53.',
    ], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.celex, '62012CJ0293');
    assert.deepEqual(citation.pinpoint, { paragraphs: [53] });
  });

  test('a cross-reference to the opinion\'s own points is not an authority', () => {
    // "Above, point 19." — the same family as "See paragraph 41 above", found four times in
    // one opinion. A position word can never begin a case name.
    for (const prose of ['Above, point 19.', 'Above, points 76 to 82 of this Opinion.', 'Below, paragraph 12.']) {
      assert.deepEqual(at(['Judgment in Achmea (C-284/16, EU:C:2018:158, paragraph 35).', prose], 1), [], prose);
    }
  });
});

describe('Layer 1 — the European Court Reports era', () => {
  // Pre-2012 drafting cites the report volume rather than an ECLI: "Case C-558/08 Portakabin
  // [2010] ECR I-6963". Found across 12 real Advocate General opinions from 1998 to 2011.
  test('does not swallow the report reference into the case name', () => {
    // It was registering the case under "Portakabin [2010] ECR I-6963", a key no later short
    // form could ever match — so every case name in a pre-2012 document was unreachable.
    assert.equal(only(detectCitations('Case C-558/08 Portakabin [2010] ECR I-6963, paragraph 25.')).caseName, 'Portakabin');
  });

  test('reads the name of a joined-cases group stated after its last number', () => {
    const citation = only(detectCitations('Joined Cases C-236/08 to C-238/08 Google France and Google [2010] ECR I-2417.'));
    assert.equal(citation.caseName, 'Google France and Google');
    assert.equal(citation.caseNumber, 'C-236/08');
  });

  test('a joined-cases range is one judgment, not one authority per endpoint', () => {
    const citations = detectCitations('Joined Cases C-87/90 to C-89/90 Verholen and Others [1991] ECR I-3757, paragraph 13.');
    assert.equal(citations.length, 1, `expected one citation, got ${citations.map((c) => c.value).join(' | ')}`);
    assert.deepEqual(citations[0].pinpoint, { paragraphs: [13] });
  });

  test('reads a mixed list-and-range group, which begins with a comma', () => {
    const citation = only(detectCitations('Joined Cases C-49/98, C-50/98, C-52/98 to C-54/98 and C-68/98 to C-71/98 Finalarte and Others [2001] ECR I-7831, paragraph 33.'));
    assert.equal(citation.caseName, 'Finalarte and Others');
  });

  test('two genuinely separate cases are still two authorities', () => {
    // The range forms must not collapse citations that merely sit next to each other.
    assert.deepEqual(detectCitations('See Case C-1/10, para. 5; and Case C-2/11, para. 8.').map((c) => c.caseNumber),
      ['C-1/10', 'C-2/11']);
  });

  test('and the short form of a joined group resolves later in the document', () => {
    const citation = only(at([
      'Joined Cases C-236/08 to C-238/08 Google France and Google [2010] ECR I-2417.',
      'See Google France and Google, paragraph 23.',
    ], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.caseNumber, 'C-236/08');
  });

  test('a report volume number is not an authority', () => {
    // "ECHR 2002-VII, §§ 45 to 48" put a capitalised Roman numeral in front of a pinpoint —
    // the shape of a short-form citation — and reported "VII" as something to resolve.
    assert.deepEqual(at(['Case C-131/12, ECLI:EU:C:2014:317, para. 20.',
      'ECtHR Meftah and Others v. France (Application No 32911/96, ECHR 2002-VII, §§ 45 to 48).'], 1), []);
  });

  test('a case name ending in a Roman numeral is untouched', () => {
    const citation = only(at(['Case T-203/01 Michelin v Commission, ECLI:EU:T:2003:250, para. 10 ("Michelin II").',
      'Michelin II, para. 58.'], 1));
    assert.equal(citation.status, 'resolved');
  });

  test('pre-1989 numbering is detected, and derives the right CELEX', () => {
    // Contrary to a stale note in the handoff, "Case 13/68" is read — the keyword carries it.
    // The number is normalised to the modern C- spelling, which the era did not use; the
    // CELEX, which is what retrieval turns on, is correct.
    const citation = only(detectCitations('Case 13/68 Salgoil [1968] ECR 679.'));
    assert.equal(citation.celex, '61968CJ0013');
    assert.equal(citation.caseNumber, 'C-13/68');
  });
});

describe('Layer 2 — declared short forms, in the quotation marks drafters use', () => {
  // The Court declares its short forms in single quotation marks — "(‘Hoffmann-La Roche’)" —
  // as does most EU and British drafting. Recognising only double quotes made every declared
  // short form in every Court document invisible. It was the single largest gap in a corpus
  // of 26 real Advocate General opinions: fixing it resolved 81 further citations.
  test('accepts the single quotation marks the Court itself uses', () => {
    const citation = only(at([
      'See judgment of 13 February 1979, Hoffmann-La Roche v Commission, 85/76, EU:C:1979:36 (‘Hoffmann-La Roche’).',
      'See Hoffmann-La Roche, paragraph 90.',
    ], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.resolutionMethod, 'explicit_alias');
    assert.equal(citation.ecli, 'ECLI:EU:C:1979:36');
  });

  test('still accepts double quotation marks', () => {
    assert.equal(only(at(['ECLI:EU:C:2010:512 ("Leading Case").', 'Leading Case, para. 40.'], 1)).resolutionMethod, 'explicit_alias');
  });

  test('reads a declared name that contains an apostrophe', () => {
    // "(‘L’Oréal’)" — the apostrophe is the same character as the closing quotation mark, so
    // stopping at the first one would register the case under "L".
    const citation = only(at([
      'Judgment of 12 July 2011, L’Oréal and Others, C-324/09, EU:C:2011:474 (‘L’Oréal’).',
      'See L’Oréal, paragraph 60.',
    ], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.caseNumber, 'C-324/09');
  });

  test('reads the numbering a drafter assigns to distinguish two judgments in one case', () => {
    // "Post Danmark I" and "Post Danmark II" are the drafter's labels, not the Court's, and
    // exist precisely because the bare name is ambiguous — so they have to be resolvable.
    const footnotes = [
      'Judgment of 27 March 2012, Post Danmark, C-209/10, EU:C:2012:172 (‘Post Danmark I’).',
      'Judgment of 6 October 2015, Post Danmark, C‑23/14, EU:C:2015:651 (‘Post Danmark II’), paragraph 68.',
      'See Post Danmark II, paragraph 47.',
      'See Post Danmark I, paragraph 22.',
    ];
    assert.equal(only(at(footnotes, 2)).caseNumber, 'C-23/14');
    assert.equal(only(at(footnotes, 3)).caseNumber, 'C-209/10');
  });

  test('a parenthetical that merely contains a quotation is not a declaration', () => {
    // The declaration has to open with the quotation mark. Otherwise any quoted word in a
    // parenthetical would become an alias for the citation next to it, and a later mention
    // of that ordinary word would be reported as a citation of the case.
    const citation = only(at([
      'Judgment of 12 July 2011, L’Oréal and Others, C-324/09, EU:C:2011:474 (see also the discussion of ‘use’ and ‘sign’).',
      'See Sign, paragraph 60.',
    ], 1));
    assert.equal(citation.status, 'unresolved_not_found', 'flagged as a gap, never resolved to L’Oréal');
    assert.equal(citation.caseNumber, undefined);
  });

  test('reads a name in brackets straight after the citation, with no quotation marks', () => {
    // The Commission's second GDPR report (COM(2024) 357), footnotes 153 to 157: each later
    // "Schrems II" was asked of the reviewer as a suggestion from the frequent-case table.
    const footnotes = ['Case C-311/18, ECLI:EU:C:2020:559 (Schrems II).', 'Schrems II, point 93.', 'Schrems II, points 96 and 105.'];
    const citation = only(at(footnotes, 2));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.resolutionMethod, 'explicit_alias');
    assert.equal(citation.celex, '62018CJ0311');
    assert.deepEqual(citation.pinpoint?.paragraphs, [96, 105]);
  });

  test('does not take a formation or a remark in brackets for a name', () => {
    const formation = only(at(['Judgment of 13 May 2014, Google Spain, C-131/12, EU:C:2014:317 (Grand Chamber).', 'Grand Chamber, paragraph 5.'], 1));
    assert.notEqual(formation.status, 'resolved');
    const remark = at(['Case C-131/12, EU:C:2014:317 (Below).', 'Below, paragraph 5.'], 1);
    assert.ok(remark.every((citation) => citation.status !== 'resolved'), remark.map((citation) => citation.value).join(' | '));
  });
});

describe('Layer 3 — back-references (Ibid., Id., supra note n)', () => {
  const LEAD = 'Case C-293/12 Digital Rights Ireland, ECLI:EU:C:2014:238, para. 40.';

  test('reads Ibid. as the authority the preceding footnote established', () => {
    const citation = only(at([LEAD, 'Ibid., para. 44.'], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.caseNumber, 'C-293/12');
    assert.equal(citation.celex, '62012CJ0293');
    assert.equal(citation.resolutionMethod, 'preceding_citation');
    assert.equal(citation.backReference?.footnote, 1);
  });

  test('is not a prompt: the resolution is stated, not put to the reviewer', () => {
    // The distinction this layer turns on. `Ibid.` naming the authority cited immediately
    // before it is what the word means, so confirming it would ask the reviewer to sign off
    // on what the document says outright — the reflex-prompt this tool refuses to become.
    const citation = only(at([LEAD, 'Ibid., para. 44.'], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.candidates, undefined);
  });

  test('a bare Ibid. repeats the pinpoint as well as the authority', () => {
    assert.deepEqual(only(at([LEAD, 'Ibid.'], 1)).pinpoint, { paragraphs: [40] });
  });

  test('an Ibid. carrying its own pinpoint keeps the authority and states a new one', () => {
    assert.deepEqual(only(at([LEAD, 'Ibid., para. 44.'], 1)).pinpoint, { paragraphs: [44] });
  });

  test('inherits the locator and the pinpoint as a pair, never mixing a new one with a stale one', () => {
    // A new locator carrying the previous citation's paragraph list would report paragraphs
    // the footnote does not cite — a wrong pinpoint shown with full confidence.
    const citation = only(at([LEAD, 'Ibid., paras 51–53.'], 1));
    assert.deepEqual(citation.locator, { kind: 'point', start: 51, paragraph: undefined, end: 53 });
    assert.deepEqual(citation.pinpoint, { paragraphs: [51, 52, 53] });
  });

  test('carries an article locator across, for legislation as much as case law', () => {
    const footnotes = ['Regulation (EU) 2016/679, Article 6(1).', 'Ibid., Article 9(2).', 'Ibid.'];
    assert.deepEqual(only(at(footnotes, 1)).locator, { kind: 'article', start: 9, paragraph: 2, end: undefined });
    assert.deepEqual(only(at(footnotes, 2)).locator, { kind: 'article', start: 9, paragraph: 2, end: undefined },
      'the bare Ibid. repeats the article the one before it stated, not the one the act opened with');
  });

  test('chains: each Ibid. resolves against the one before it, pinpoint and all', () => {
    // The common shape in real drafting, and the reason resolution has to run in document
    // order — footnote 4 is three steps from the only footnote that names the case.
    const footnotes = [LEAD, 'Ibid., para. 44.', 'Ibid.', 'Id., para. 51.'];
    for (const index of [1, 2, 3]) {
      assert.equal(only(at(footnotes, index)).caseNumber, 'C-293/12', `footnote ${index + 1}`);
    }
    assert.deepEqual(only(at(footnotes, 2)).pinpoint, { paragraphs: [44] }, 'the bare Ibid. inherits from the Ibid. before it');
    assert.deepEqual(only(at(footnotes, 3)).pinpoint, { paragraphs: [51] });
  });

  test('accepts the spellings drafters actually use, including the French', () => {
    for (const form of ['Ibid., para. 44.', 'Ibidem, para. 44.', 'Id., para. 44.', 'Idem, para. 44.', 'See ibid., para. 44.', 'Cf. ibid., para. 44.']) {
      assert.equal(only(at([LEAD, form], 1)).caseNumber, 'C-293/12', form);
    }
  });

  test('resolves against the preceding citation in its own footnote before the preceding footnote', () => {
    const citations = at([LEAD, 'See Case C-131/12 Google Spain, para. 5; ibid., para. 9.'], 1);
    assert.equal(citations.length, 2);
    assert.equal(citations[1].caseNumber, 'C-131/12', 'the nearest citation is the one in the same footnote, not the one before it');
    assert.deepEqual(citations[1].pinpoint, { paragraphs: [9] });
  });

  test('reports an Ibid. after a multi-authority footnote as ambiguous, nearest candidate first', () => {
    // The one case the handoff flagged as genuinely undecidable. Convention reads Ibid. as
    // the last authority cited, and the ordering says so — but ordering is offered, never
    // applied, because a convention this tool decided to trust is still a guess.
    const citation = only(at(['Case C-293/12, para. 40; Case C-131/12, para. 20.', 'Ibid., para. 44.'], 1));
    assert.equal(citation.status, 'unresolved_ambiguous');
    assert.deepEqual(citation.candidates?.map((candidate) => candidate.caseNumber), ['C-131/12', 'C-293/12']);
    assert.equal(citation.celex, undefined, 'an unresolved back-reference carries no identifier to fetch on');
    assert.equal(citation.backReference?.footnote, 1, 'it still says where it looked');
  });

  test('never resolves against an authority the document itself never established', () => {
    // The preceding footnote holds a frequent-case suggestion, which is Ibid's own outside
    // knowledge rather than something the document said. An Ibid. inheriting it would
    // present that guess one step further from the doubt that produced it.
    const suggestion = only(at(['Van Gend en Loos, para. 12.'], 0));
    assert.equal(suggestion.status, 'unconfirmed_suggestion');

    const citation = only(at(['Van Gend en Loos, para. 12.', 'Ibid., para. 14.'], 1));
    assert.equal(citation.status, 'unresolved_not_found');
    assert.equal(citation.celex, undefined);
  });

  test('an Ibid. with nothing above it is reported, not silently dropped', () => {
    const citation = only(at(['Ibid., para. 12.'], 0));
    assert.equal(citation.status, 'unresolved_not_found');
    assert.ok(citation.backReference, 'still marked a back-reference, so a confirmation stays scoped to it');
    assert.equal(citation.backReference?.footnote, undefined, 'there is no footnote 0 for the reviewer to look at');
  });

  test('supra note n reads the footnote it names, across intervening footnotes', () => {
    const citation = only(at([LEAD, 'Commentary carrying no citation at all.', 'Supra note 1, para. 33.'], 2));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.caseNumber, 'C-293/12');
    assert.equal(citation.resolutionMethod, 'numbered_footnote');
    assert.equal(citation.backReference?.footnote, 1);
    assert.deepEqual(citation.pinpoint, { paragraphs: [33] });
  });

  test('accepts the abbreviated note forms', () => {
    for (const form of ['Supra note 1, para. 33.', 'Supra n. 1, para. 33.', 'Supra n 1, para. 33.', 'Above n 1, para. 33.']) {
      assert.equal(only(at([LEAD, form], 1)).caseNumber, 'C-293/12', form);
    }
  });

  test('refuses a forward or self reference, because supra means above', () => {
    const [, forward, self] = detectCitationsAcrossFootnotes([LEAD, 'Supra note 3, para. 5.', 'Supra note 3, para. 5.']);
    assert.equal(only(forward).status, 'unresolved_not_found', 'footnote 2 cannot cite footnote 3');
    assert.equal(only(self).status, 'unresolved_not_found', 'footnote 3 cannot cite itself');
  });

  test('a supra note trailing the name it repeats is one citation, not two', () => {
    const citations = at([LEAD, 'Digital Rights Ireland, supra note 1, para. 44.'], 1);
    assert.equal(citations.length, 1, `expected one citation, got ${citations.map((match) => match.value).join(' | ')}`);
    assert.equal(citations[0].caseNumber, 'C-293/12');
  });

  test('the name in front of a supra note is not separately reported as an unresolved gap', () => {
    // The reference did resolve — just not by the name — so reporting the name as a gap
    // would send the reviewer to check something that is already settled.
    const citations = at([LEAD, 'Some Unregistered Name, supra note 1, para. 44.'], 1);
    assert.equal(citations.length, 1, `expected one citation, got ${citations.map((match) => match.value).join(' | ')}`);
    assert.equal(citations[0].status, 'resolved');
  });

  test('a supra note pointing at a multi-authority footnote is ambiguous too', () => {
    const citation = only(at(['Case C-293/12, para. 40; Case C-131/12, para. 20.', 'Supra note 1, para. 5.'], 1));
    assert.equal(citation.status, 'unresolved_ambiguous');
    assert.equal(citation.candidates?.length, 2);
  });

  test('every back-reference is marked as one, whatever came of it', () => {
    // What confirmation scope keys on: `Ibid.` means something different at every
    // occurrence, so a reviewer settling one must not settle the rest. An unresolved
    // back-reference has no resolution method to infer that from, hence the marker.
    const footnotes = [LEAD, 'Ibid.', 'Supra note 9, para. 3.', 'Case C-293/12, para. 1; Case C-131/12, para. 2.', 'Ibid.'];
    const statuses = [1, 2, 4].map((index) => only(at(footnotes, index)));
    assert.deepEqual(statuses.map((citation) => citation.status), ['resolved', 'unresolved_not_found', 'unresolved_ambiguous']);
    for (const citation of statuses) assert.ok(citation.backReference, citation.value);
  });

  test('does not read the words out of ordinary prose', () => {
    // The tokens are short and common; only their position makes them citations. A footnote
    // that merely contains them is narrating, and putting a source panel behind that would
    // be the confidently-wrong reference this tool exists to prevent.
    for (const prose of [
      'The applicant did not identify the id. of the record, nor was ibid relevant.',
      'The Commission considered this identical to the earlier finding.',
      'That reasoning applies a fortiori to the present case, see above.',
    ]) {
      assert.deepEqual(at([LEAD, prose], 1), [], prose);
    }
  });

  test('a confirmation settles the back-references that depend on it', () => {
    // The reviewer confirms the ambiguous short form in footnote 3. Footnote 4's `Ibid.`
    // resolved against detection, where footnote 3 established nothing — so without this
    // pass the pane shows footnote 3 resolved and footnote 4 still saying footnote 3 has
    // nothing to point at, two statements contradicting each other on screen.
    const detected = detectCitationsAcrossFootnotes([
      'Judgment of 6 October 2015, Schrems, Case C-362/14, ECLI:EU:C:2015:650, para. 94.',
      'Judgment of 16 July 2020, Schrems, Case C-311/18, ECLI:EU:C:2020:559, para. 168.',
      'Schrems, para. 94.',
      'Ibid., para. 95.',
    ]);
    assert.equal(only(detected[2]).status, 'unresolved_ambiguous');
    assert.equal(only(detected[3]).status, 'unresolved_not_found', 'nothing to point at, before the confirmation');

    const confirmed = detected.map((citations, index) => (index === 2
      ? citations.map((citation) => ({ ...citation, caseNumber: 'C-362/14', celex: '62014CJ0362', status: 'resolved' as const, resolutionMethod: 'user_confirmed' as const, candidates: undefined }))
      : citations));

    const settled = reresolveBackReferences(confirmed);
    assert.equal(only(settled[3]).status, 'resolved');
    assert.equal(only(settled[3]).caseNumber, 'C-362/14');
    assert.equal(only(settled[3]).resolutionMethod, 'confirmed_back_reference');
    assert.deepEqual(only(settled[3]).pinpoint, { paragraphs: [95] }, 'its own pinpoint is kept');
  });

  test('one confirmation carries down a whole chain', () => {
    const detected = detectCitationsAcrossFootnotes([
      'Judgment of 6 October 2015, Schrems, Case C-362/14, ECLI:EU:C:2015:650, para. 94.',
      'Judgment of 16 July 2020, Schrems, Case C-311/18, ECLI:EU:C:2020:559, para. 168.',
      'Schrems, para. 94.',
      'Ibid.',
      'Ibid., para. 96.',
    ]);
    const confirmed = detected.map((citations, index) => (index === 2
      ? citations.map((citation) => ({ ...citation, caseNumber: 'C-362/14', celex: '62014CJ0362', status: 'resolved' as const, resolutionMethod: 'user_confirmed' as const, candidates: undefined, locator: { kind: 'point' as const, start: 94 }, pinpoint: { paragraphs: [94] } }))
      : citations));

    const settled = reresolveBackReferences(confirmed);
    assert.equal(only(settled[3]).caseNumber, 'C-362/14', 'footnote 4 follows the confirmation');
    assert.deepEqual(only(settled[3]).pinpoint, { paragraphs: [94] }, 'a bare Ibid. still inherits the pinpoint');
    assert.equal(only(settled[4]).caseNumber, 'C-362/14', 'footnote 5 follows footnote 4');
    assert.deepEqual(only(settled[4]).pinpoint, { paragraphs: [96] });
  });

  test('a confirmation elsewhere never licenses reading forwards', () => {
    // `supra note 3` in footnote 2 is a drafting error whichever way the document is read,
    // and a confirmation in footnote 3 must not turn it into a resolvable reference.
    const detected = detectCitationsAcrossFootnotes([
      'Case C-293/12 Digital Rights Ireland, ECLI:EU:C:2014:238, para. 40.',
      'Supra note 3, para. 5.',
      'Schrems, para. 94.',
    ]);
    const confirmed = detected.map((citations, index) => (index === 2
      ? citations.map((citation) => ({ ...citation, caseNumber: 'C-362/14', status: 'resolved' as const, candidates: undefined }))
      : citations));
    assert.equal(only(reresolveBackReferences(confirmed)[1]).status, 'unresolved_not_found');
  });

  test('leaves a back-reference alone while its target is still ambiguous', () => {
    const detected = detectCitationsAcrossFootnotes(['Case C-293/12, para. 40; Case C-131/12, para. 20.', 'Ibid., para. 44.']);
    const settled = reresolveBackReferences(detected);
    assert.equal(only(settled[1]).status, 'unresolved_ambiguous');
    assert.equal(only(settled[1]).celex, undefined);
  });

  test('changes nothing when the reviewer has confirmed nothing', () => {
    const detected = detectCitationsAcrossFootnotes([
      'Case C-293/12 Digital Rights Ireland, ECLI:EU:C:2014:238, para. 40.',
      'Ibid., para. 44.',
      'Van Gend en Loos, para. 12.',
      'Ibid., para. 14.',
    ]);
    assert.deepEqual(reresolveBackReferences(detected), detected);
  });

  test('a cross-reference to the document\'s own text is not an authority', () => {
    // From AG Jääskinen's opinion in Google Spain, which says this three times. "See" is
    // capitalised and carries what looks like a pinpoint, so the short-form scan reported
    // it as an unidentified authority and sent the reviewer off to resolve a phantom.
    assert.deepEqual(at(['Case C-131/12 Google Spain, ECLI:EU:C:2014:317, para. 20.', 'See paragraph 41 above.'], 1), []);
    for (const lead of ['Cf. paragraph 41 above.', 'Voir point 41 ci-dessus.', 'Compare paragraph 41 above.']) {
      assert.deepEqual(at(['Case C-131/12 Google Spain, ECLI:EU:C:2014:317, para. 20.', lead], 1), [], lead);
    }
  });

  test('the real document is unaffected: it makes no back-reference', () => {
    // REAL_DOCUMENT is transcribed verbatim from the sample docx and contains none of these
    // forms, so this layer must add nothing to it.
    for (const citations of detectCitationsAcrossFootnotes(REAL_DOCUMENT)) {
      for (const citation of citations) assert.equal(citation.backReference, undefined, citation.value);
    }
  });
});

describe('Layer 5 — frequent-case fallback table', () => {
  test('offers a landmark case as a suggestion to confirm, never as an established citation', () => {
    // Everything else Ibid reports is the reviewer's own document read back to them.
    // This is Ibid volunteering something the document never said, from a hand-kept
    // list, so it is deliberately not presented the same way.
    const citation = only(at(['Van Gend en Loos, para. 12.'], 0));
    assert.equal(citation.status, 'unconfirmed_suggestion');
    assert.equal(citation.resolutionMethod, 'fallback_table');
    assert.equal(citation.celex, undefined, 'a suggestion must not carry an identifier that could be fetched');
    assert.equal(citation.caseNumber, undefined);
    assert.deepEqual(citation.candidates?.map((candidate) => candidate.caseNumber), ['C-26/62']);
    assert.equal(citation.candidates?.[0].celex, '61962CJ0026');
  });

  test('the suggestion carries no ECLI, because the table deliberately stores none', () => {
    // An ECLI cannot be derived from anything else, so a hand-entered one would be
    // unchecked data presented as fact. The case number is enough — the CELEX derives
    // from it and the source lookup confirms the document.
    assert.equal(only(at(['Van Gend en Loos, para. 12.'], 0)).candidates?.[0].ecli, undefined);
  });

  test('applies the ambiguity policy to the table too, rather than picking the more famous case', () => {
    const citation = only(at(['Schrems, para. 94.'], 0));
    assert.equal(citation.status, 'unresolved_ambiguous');
    assert.deepEqual(citation.candidates?.map((candidate) => candidate.caseNumber).sort(), ['C-311/18', 'C-362/14']);
  });

  test('an in-document citation always beats the table', () => {
    const citation = only(at([
      'Judgment of 6 October 2015, Schrems v Data Protection Commissioner, ECLI:EU:C:2015:650.',
      'Schrems, para. 94.',
    ], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.resolutionMethod, 'generated_variant');
    assert.equal(citation.ecli, 'ECLI:EU:C:2015:650');
  });

  test('every table entry has a derivable CELEX', () => {
    // Guards against a typo in a hand-maintained case number going unnoticed: a case
    // number the derivation rejects would silently resolve to a citation with no source.
    for (const entry of FREQUENT_CASES) {
      assert.ok(normaliseCaseNumber(entry.caseNumber) === entry.caseNumber, `${entry.caseNumber} is not in canonical form`);
      assert.ok(only(detectCitations(`Case ${entry.caseNumber}.`)).celex, `${entry.caseNumber} yields no CELEX`);
    }
  });
});

/**
 * The acceptance set: the citation patterns collected from real drafting, run end to end
 * through document-level resolution. Each is written the way a lawyer actually writes it.
 */
describe('acceptance — the collected citation patterns', () => {
  test('1. plain judgment cite', () => {
    const citation = only(detectCitations('Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, C-550/07 P, ECLI:EU:C:2010:512.'));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.caseNumber, 'C-550/07 P');
    assert.equal(citation.documentType, 'judgment');
    assert.equal(citation.documentTypeStated, true);
  });

  test('2. ECLI only', () => {
    const citation = only(detectCitations('ECLI:EU:C:2010:512.'));
    assert.equal(citation.ecli, 'ECLI:EU:C:2010:512');
    assert.equal(citation.celex, undefined, 'no case number stated, so no CELEX is invented');
  });

  test('3. ECLI with a pinpoint and nothing else', () => {
    const citation = only(detectCitations('ECLI:EU:C:2010:512, para. 40.'));
    assert.deepEqual(citation.pinpoint, { paragraphs: [40] });
  });

  test('4. case-number form', () => {
    assert.equal(only(detectCitations('Case C-550/07 P, para. 40.')).celex, '62007CJ0550');
  });

  test('5. case-name only, resolved from the document', () => {
    const citation = only(at([
      'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, C-550/07 P, ECLI:EU:C:2010:512.',
      'Akzo Nobel Chemicals and Akcros Chemicals v Commission, para. 40.',
    ], 1));
    assert.equal(citation.status, 'resolved');
    assert.equal(citation.ecli, 'ECLI:EU:C:2010:512');
  });

  test('6. shortened drafting', () => {
    const citation = only(at([
      'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, C-550/07 P, ECLI:EU:C:2010:512.',
      'Akzo Nobel, para. 40.',
    ], 1));
    assert.equal(citation.resolutionMethod, 'generated_variant');
    assert.equal(citation.caseNumber, 'C-550/07 P');
  });

  test('7. consecutive paragraph range', () => {
    assert.deepEqual(only(detectCitations('ECLI:EU:C:2010:512, paras 40–44.')).pinpoint, { paragraphs: [40, 41, 42, 43, 44] });
  });

  test('8. mixed paragraph range', () => {
    assert.deepEqual(only(detectCitations('ECLI:EU:C:2010:512, paras 40–44, 46 and 48.')).pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46, 48] });
  });

  test('9. alternative punctuation', () => {
    assert.deepEqual(only(detectCitations('ECLI:EU:C:2010:512, §§ 40-44, 46.')).pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46] });
  });

  test('10. defined reference, first mention', () => {
    const first = only(at(['Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512 ("Akzo Nobel").', 'Akzo Nobel, para. 40.'], 0));
    assert.equal(first.ecli, 'ECLI:EU:C:2010:512');
    assert.equal(first.status, 'resolved');
  });

  test('11. defined reference, later mention', () => {
    const later = only(at(['Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512 ("Akzo Nobel").', 'Akzo Nobel, para. 40.'], 1));
    assert.equal(later.resolutionMethod, 'explicit_alias');
    assert.deepEqual(later.pinpoint, { paragraphs: [40] });
  });

  test('12. defined reference carrying a pinpoint in the first mention', () => {
    const [first, later] = detectCitationsAcrossFootnotes([
      'ECLI:EU:C:2010:512, para. 40 ("Akzo Nobel").',
      'Akzo Nobel, para. 45.',
    ]);
    assert.deepEqual(only(first).pinpoint, { paragraphs: [40] }, 'the definition itself keeps its own pinpoint');
    assert.deepEqual(only(later).pinpoint, { paragraphs: [45] });
  });

  test('13. Advocate General opinion in the same case', () => {
    const citation = only(detectCitations('Opinion of Advocate General Kokott of 29 April 2010 in Case C-550/07 P, ECLI:EU:C:2010:229, point 45.'));
    assert.equal(citation.documentType, 'opinion');
    assert.equal(citation.documentTypeStated, true);
  });

  test('14. an opinion the text never labels as one is reported as an assumption, not a fact', () => {
    // The ECLI's ordinal segment is a per-court sequential counter — it encodes nothing
    // about document type, so nothing here can tell that this is an opinion. The type
    // defaults to 'judgment' because that is what retrieval needs, but `documentTypeStated`
    // says the text never confirmed it, which is what the source lookup is for.
    const citation = only(detectCitations('AG Kokott, ECLI:EU:C:2010:229, point 45.'));
    assert.equal(citation.documentType, 'judgment');
    assert.notEqual(citation.documentTypeStated, true);
  });

  test('15. order in the same case', () => {
    const citation = only(detectCitations('Order of 17 November 2009, Akzo Nobel v Commission, ECLI:EU:C:2009:712, para. 15.'));
    assert.equal(citation.documentType, 'order');
    assert.equal(citation.documentTypeStated, true);
  });

  test('16. legislation cited in full', () => {
    assert.equal(only(detectCitations('Regulation (EU) 2022/1925 of the European Parliament and of the Council.')).celex, '32022R1925');
  });

  test('17. legislation shorthand', () => {
    const citation = only(at(['Regulation (EU) 2022/1925 (the "DMA").', 'DMA, Article 6(5).'], 1));
    assert.equal(citation.celex, '32022R1925');
    assert.deepEqual(citation.locator, { kind: 'article', start: 6, paragraph: 5, end: undefined });
  });

  test('18. legislation recital', () => {
    const citation = only(at(['Regulation (EU) 2022/1925 (the "DMA").', 'DMA, recital 65.'], 1));
    assert.equal(citation.celex, '32022R1925');
    assert.deepEqual(citation.locator, { kind: 'point', start: 65, paragraph: undefined, end: undefined });
  });

  test('19. citation embedded in substantive text', () => {
    const citation = only(detectCitations('The Court has consistently held that legal professional privilege does not extend to in-house counsel (see Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 44), which is decisive here.'));
    assert.equal(citation.caseName, 'Akzo Nobel Chemicals and Akcros Chemicals v Commission');
    assert.deepEqual(citation.pinpoint, { paragraphs: [44] });
  });

  test('20. two authorities in one footnote', () => {
    const citations = detectCitations('See Akzo Nobel, ECLI:EU:C:2010:512, para. 40; and Case C-1/10, Second Authority, paras 25–27.');
    assert.equal(citations.length, 2);
    assert.deepEqual(citations[0].pinpoint, { paragraphs: [40] });
    assert.deepEqual(citations[1].pinpoint, { paragraphs: [25, 26, 27] });
  });

  test('21. the deliberately insufficient citation stays unresolved', () => {
    // The pass condition for this one is that it is *not* resolved. "Intel" names more
    // than one EU competition case and this document says nothing that picks between
    // them, so it is surfaced for the lawyer with both candidates.
    const citation = only(at(['Intel, para. 132.'], 0));
    assert.equal(citation.status, 'unresolved_ambiguous');
    assert.equal(citation.celex, undefined);
    assert.equal(citation.caseNumber, undefined);
    assert.deepEqual(citation.candidates?.map((candidate) => candidate.caseNumber).sort(), ['C-413/14 P', 'T-286/09']);
  });

  test('a name that matches nothing at all is reported as a gap, not dropped', () => {
    const citation = only(at(['Some Unknown Authority, para. 4.'], 0));
    assert.equal(citation.status, 'unresolved_not_found');
    assert.equal(citation.value, 'Some Unknown Authority');
  });
});

/**
 * The footnotes of `samples/ibid-demo-docx/eu-case-law-citation-test.docx`, in document
 * order, transcribed verbatim (curly quotes and all). Running the real document surfaced
 * four defects the hand-written cases above all missed, which is why it is pinned here
 * rather than left as a manual check:
 *
 *  1. The same case stated by ECLI in one footnote and by case number in another read as
 *     two different authorities, so footnotes 5–7 — the plain "shortened drafting" case
 *     this work exists for — were all reported ambiguous between a case and itself.
 *  2. "Akzo Nobel v Commission" resolved to nothing: shortened-applicant-with-defendant
 *     was not a generated variant, and the span scan started at the defendant.
 *  3. That left "Commission" reported as an unidentified authority needing review.
 *  4. An ECLI stated as an AG opinion in one footnote reverted to 'judgment' when cited
 *     bare in the next.
 */
const REAL_DOCUMENT = [
  'Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 40.',
  'ECLI:EU:C:2010:512, para. 40.',
  'Case C-550/07 P, Akzo Nobel Chemicals and Akcros Chemicals v Commission, para. 40.',
  'Akzo Nobel v Commission, para. 40.',
  'Akzo Nobel, para. 40.',
  'Akzo Nobel, paras 40–44.',
  'Akzo Nobel, paras 40–44, 46 and 48.',
  'Akzo Nobel (C-550/07 P), §§ 40-44, 46.',
  'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512 (“Akzo Nobel”).',
  'Akzo Nobel, paras 40–44.',
  'Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, para. 40 (“Akzo Nobel”).',
  'Akzo Nobel, para. 45.',
  'Opinion of Advocate General Kokott of 29 April 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:229, paras 60–63.',
  'Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:229, para. 60.',
  'Order of 17 November 2009, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2009:712, para. 15.',
  'Regulation (EU) 2022/1925 (Digital Markets Act), Article 6(5).',
  'Regulation (EU) 2022/1925 (the “DMA”).',
  'DMA, Article 6(5).',
  'Regulation (EU) 2022/1925, recital 65.',
  'See, in that regard, Judgment of 14 September 2010, Akzo Nobel Chemicals and Akcros Chemicals v Commission, ECLI:EU:C:2010:512, paras 40–44, in particular para. 41.',
  'See Akzo Nobel, ECLI:EU:C:2010:512, para. 40; and [second authority], paras 25–27.',
  'Intel, para. 132.',
];

describe('regression — samples/ibid-demo-docx/eu-case-law-citation-test.docx', () => {
  const resolved = detectCitationsAcrossFootnotes(REAL_DOCUMENT);
  const footnote = (number: number) => resolved[number - 1];

  test('every footnote yields exactly one citation', () => {
    // Not a formality: footnote 3 used to yield two (the case number, plus a short form
    // resolving to the same case by a different identifier) and footnote 4 used to yield
    // a citation of "Commission".
    for (const [index, citations] of resolved.entries()) {
      assert.equal(citations.length, 1, `footnote ${index + 1}: ${citations.map((c) => `"${c.value}"`).join(', ') || 'nothing detected'}`);
    }
  });

  test('every footnote resolves except the deliberately ambiguous last one', () => {
    for (const [index, citations] of resolved.entries()) {
      const expected = index === REAL_DOCUMENT.length - 1 ? 'unresolved_ambiguous' : 'resolved';
      assert.equal(citations[0].status, expected, `footnote ${index + 1} "${citations[0].value}"`);
    }
  });

  test('the same case stated two ways is one authority, not an ambiguity', () => {
    // Footnote 1 gives only the ECLI, footnote 3 only the case number. Every later short
    // form must resolve to the single case both describe.
    for (const number of [4, 5, 6, 7]) {
      const [citation] = footnote(number);
      assert.equal(citation.status, 'resolved', `footnote ${number}`);
      assert.equal(citation.ecli, 'ECLI:EU:C:2010:512', `footnote ${number}`);
      assert.equal(citation.caseNumber, 'C-550/07 P', `footnote ${number}`);
    }
  });

  test('a footnote citing only an ECLI still gains the CELEX another footnote supplied', () => {
    // An ECLI derives to no CELEX on its own, so without this these footnotes could only
    // ever offer a search link instead of the judgment text.
    assert.equal(footnote(2)[0].celex, undefined, 'reading order is respected: the case number has not been stated yet');
    assert.equal(footnote(20)[0].celex, '62007CJ0550');
    assert.equal(footnote(21)[0].celex, '62007CJ0550');
  });

  test('an ECLI stated once as an AG opinion stays an opinion when cited bare later', () => {
    assert.equal(footnote(13)[0].documentType, 'opinion');
    assert.equal(footnote(14)[0].documentType, 'opinion');
    assert.equal(footnote(14)[0].documentTypeStated, true);
    // The opinion's own CELEX, borrowed from the case number the judgment footnotes state:
    // `CC` for an Advocate General opinion, never the judgment's `CJ`.
    assert.equal(footnote(14)[0].celex, '62007CC0550');
    assert.notEqual(footnote(14)[0].celex, footnote(20)[0].celex, 'the opinion is not the judgment');
  });

  test('the opinion and the order are not merged into the judgment', () => {
    assert.equal(footnote(15)[0].documentType, 'order');
    assert.equal(footnote(15)[0].ecli, 'ECLI:EU:C:2009:712');
    assert.notEqual(footnote(13)[0].ecli, footnote(20)[0].ecli);
  });

  test('the pinpoint patterns all parse', () => {
    assert.deepEqual(footnote(6)[0].pinpoint, { paragraphs: [40, 41, 42, 43, 44] });
    assert.deepEqual(footnote(7)[0].pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46, 48] });
    assert.deepEqual(footnote(8)[0].pinpoint, { paragraphs: [40, 41, 42, 43, 44, 46] });
    assert.deepEqual(footnote(19)[0].locator, { kind: 'point', start: 65, paragraph: undefined, end: undefined });
  });

  test('the final footnote is ambiguous and carries no identifier of its own', () => {
    const [citation] = footnote(22);
    assert.equal(citation.status, 'unresolved_ambiguous');
    assert.equal(citation.celex, undefined);
    assert.equal(citation.ecli, undefined);
    assert.equal(citation.caseNumber, undefined);
  });
});

describe('citedAuthorities — what a reviewer can pick from', () => {
  test('lists each authority once, however many footnotes cite it', () => {
    const authorities = citedAuthorities(detectCitationsAcrossFootnotes(REAL_DOCUMENT));
    // The judgment, the AG opinion, the order, and the DMA — four distinct authorities
    // across twenty-two footnotes.
    assert.equal(authorities.length, 4);
    assert.deepEqual(authorities.map((authority) => authority.ecli ?? authority.celex), [
      'ECLI:EU:C:2010:512', 'ECLI:EU:C:2010:229', 'ECLI:EU:C:2009:712', '32022R1925',
    ]);
  });

  test('a case stated by ECLI in one footnote and by case number in another appears once, holding both', () => {
    const [judgment] = citedAuthorities(detectCitationsAcrossFootnotes(REAL_DOCUMENT));
    assert.equal(judgment.ecli, 'ECLI:EU:C:2010:512');
    assert.equal(judgment.caseNumber, 'C-550/07 P');
    assert.equal(judgment.celex, '62007CJ0550');
  });

  test('never offers an unconfirmed citation as something to pick', () => {
    // The pick-list exists to resolve uncertainty, so it must not be built out of it.
    const authorities = citedAuthorities(detectCitationsAcrossFootnotes(['Intel, para. 132.', 'Van Gend en Loos, para. 12.']));
    assert.deepEqual(authorities, []);
  });
});

describe('acceptance — trailing cases', () => {
  test('a name that matches nothing at all is still reported as a gap', () => {
    const citation = only(at(['Some Unknown Authority, para. 4.'], 0));
    assert.equal(citation.status, 'unresolved_not_found');
    assert.equal(citation.value, 'Some Unknown Authority');
  });
});

/**
 * The footnotes of `samples/ibid-demo-docx/back-reference-test.docx`, in document order.
 * That document is the manual Word check for back-references; pinning its footnotes here
 * is what stops the two drifting apart, the same arrangement as REAL_DOCUMENT above.
 *
 * Generated by `samples/ibid-demo-docx/build-back-reference-test.py` — change that and this
 * together, and keep the expected-results table in that folder's README.md in step.
 */
const BACK_REFERENCE_DOCUMENT = [
  "Regulation (EU) 2016/679 of the European Parliament and of the Council of 27 April 2016 (the “GDPR”), Article 17.",
  "GDPR, Article 17(1).",
  "Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD and Costeja González, Case C-131/12, ECLI:EU:C:2014:317, paras 80–82.",
  "Ibid., para. 97.",
  "Ibid.",
  "Id., para. 99.",
  "Judgment of 8 April 2014, Digital Rights Ireland and Seitlinger and Others, Joined Cases C-293/12 and C-594/12, ECLI:EU:C:2014:238, paras 57–65.",
  "Supra note 3, para. 80.",
  "",
  "Supra note 7, paras 62 and 65.",
  "Ibid.",
  "Judgment of 6 October 2015, Schrems v Data Protection Commissioner, Case C-362/14, ECLI:EU:C:2015:650, para. 94; and Judgment of 16 July 2020, Data Protection Commissioner v Facebook Ireland and Schrems, Case C-311/18, ECLI:EU:C:2020:559, para. 168.",
  "Ibid., para. 94.",
  "CJUE, 21 décembre 2016, Tele2 Sverige AB et Watson e.a., affaires jointes C-203/15 et C-698/15, ECLI:EU:C:2016:970, point 112.",
  "Ibidem, point 119.",
  "See paragraph 12 above.",
  "Judgment of 6 September 2017, Intel Corp. v Commission, Case C-413/14 P, ECLI:EU:C:2017:632, paras 138–139.",
  "Opinion of Advocate General Wahl of 20 October 2016 in Intel, ECLI:EU:C:2016:788, §§ 73-75.",
  "Ibid., point 74.",
  "Supra note 25, para. 5.",
  "Post Danmark, para. 44.",
  "Ibid., para. 45.",
];

describe('a back-reference behind a control character', () => {
  test("Word's footnote reference mark does not stop `Ibid.` meaning what it means", () => {
    // The pane strips these before detection ever sees them, and this is the second lock on
    // the same door. A word whose entire meaning is "the authority above" failing to be
    // recognised is indistinguishable, on screen, from a footnote that cites nothing — so
    // of everything a stray character could break, this is the one worth pinning twice.
    const mark = String.fromCharCode(2);
    const resolved = detectCitationsAcrossFootnotes([
      'Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD, Case C-131/12, ECLI:EU:C:2014:317, paras 80-82.',
      mark + 'Ibid., para. 97.',
      mark + 'Ibidem, point 119.',
    ]);

    assert.equal(resolved[1][0]?.status, 'resolved');
    assert.equal(resolved[1][0]?.celex, '62012CJ0131');
    // `Ibidem` is not in the not-a-case-name list, so when the anchor failed it came back as
    // a short form the document never defines — a different wrong answer from the same bug.
    assert.equal(resolved[2][0]?.status, 'resolved');
    assert.equal(resolved[2][0]?.celex, '62012CJ0131');
  });
});

describe('regression — samples/ibid-demo-docx/back-reference-test.docx', () => {
  const resolved = detectCitationsAcrossFootnotes(BACK_REFERENCE_DOCUMENT);
  const footnote = (number: number) => resolved[number - 1];
  const single = (number: number) => {
    const citations = footnote(number);
    assert.equal(citations.length, 1, `footnote ${number}: expected one citation, got ${citations.map((c) => c.value).join(' | ') || 'none'}`);
    return citations[0];
  };

  test('the chain resolves three deep, inheriting the pinpoint where none is stated', () => {
    assert.equal(single(4).celex, '62012CJ0131');
    assert.deepEqual(single(4).pinpoint, { paragraphs: [97] });
    assert.deepEqual(single(5).pinpoint, { paragraphs: [97] }, 'the bare Ibid. inherits');
    assert.deepEqual(single(6).pinpoint, { paragraphs: [99] }, 'and a stated pinpoint wins');
    assert.equal(single(6).celex, '62012CJ0131');
  });

  test('numbering survives the empty footnote at 9', () => {
    // The whole reason the document has an empty footnote. If empties were dropped before
    // resolution, footnote 10 would count to the seventh *non-empty* footnote and resolve
    // to Google Spain instead — a different case, reported with full confidence.
    assert.deepEqual(footnote(9), [], 'footnote 9 establishes nothing');
    assert.equal(single(10).celex, '62012CJ0293', 'Digital Rights Ireland, not Google Spain');
    assert.equal(single(10).backReference?.footnote, 7);
    assert.equal(single(8).celex, '62012CJ0131', 'and the supra before the gap is unaffected');
  });

  test('a back-reference to an opinion stays with the opinion', () => {
    assert.equal(single(18).celex, '62014CC0413');
    assert.equal(single(19).celex, '62014CC0413', 'not the judgment CELEX, 62014CJ0413');
    assert.deepEqual(single(19).pinpoint, { paragraphs: [74] });
  });

  test('the refusals are refusals', () => {
    assert.equal(single(13).status, 'unresolved_ambiguous');
    assert.deepEqual(single(13).candidates?.map((c) => c.caseNumber), ['C-311/18', 'C-362/14']);
    assert.equal(single(20).status, 'unresolved_not_found', 'there is no footnote 25');
    assert.equal(single(22).status, 'unresolved_not_found', 'and no guess is inherited from 21');
    for (const number of [13, 20, 21, 22]) assert.equal(single(number).celex, undefined, `footnote ${number}`);
  });

  test('a cross-reference to the document\'s own text yields nothing', () => {
    assert.deepEqual(footnote(16), []);
  });

  test('every other footnote resolves', () => {
    const undecided = resolved.flat().filter((citation) => citation.status !== 'resolved');
    assert.deepEqual(undecided.map((citation) => citation.value), ['Ibid.', 'Supra note 25', 'Post Danmark', 'Ibid.']);
  });
});

/**
 * References to documents, which wear the shape of a citation without being one.
 *
 * A capitalised name in front of a pinpoint is how a short-form citation looks, and it is
 * also how a Commission decision refers to its own case file. On the real decision behind this
 * the second outnumbered the first: 173 of 266 detections, 171 of them the same phrase, each
 * one offered to the reviewer as an authority to go and identify.
 *
 * The pair that matters is the last two tests. Suppressing a real unresolved short form
 * would be the worse bug of the two, because Ibid saying nothing is how it says a citation
 * is fine.
 */
describe('regression — a case file is not a table of authorities', () => {
  const unresolved = (text: string) => detectCitationsAcrossFootnotes([text])[0];

  test('a document behind a definite article is not an authority', () => {
    assert.deepEqual(unresolved('Reply to the Preliminary Findings, paragraph 47.'), []);
    assert.deepEqual(unresolved('See the Data Room Rules, paragraph 14.'), []);
  });

  test('a document named for what it is is not an authority', () => {
    // No article to go on here — these open the footnote outright.
    assert.deepEqual(unresolved('Designation Decision, recital 8.'), []);
    assert.deepEqual(unresolved('Data Room Rules, paragraph 14.'), []);
    assert.deepEqual(unresolved('Technical Analysis, section 1.1, paragraph 4.'), []);
  });

  test('the whole shape, as the decision actually writes it', () => {
    const footnotes = [
      'Reply to the Preliminary Findings, paragraphs 102-103, see also paragraphs 94, 96-101.',
      'Reply to the Preliminary Findings, paragraph 198.',
      'Judgment of 19 February 2002, Wouters and Others, C-309/99, EU:C:2002:98, paragraph 46.',
    ];
    const found = detectCitationsAcrossFootnotes(footnotes);
    assert.deepEqual(found[0], []);
    assert.deepEqual(found[1], []);
    // ...while the citation sitting among them is untouched.
    assert.equal(only(found[2]).celex, '61999CJ0309');
  });

  test('an authority the document never defines is still reported', () => {
    // The point of the filter is to remove noise, not to fall silent. "Post Danmark" has
    // no article and names no document, so it stays exactly as unresolved as before.
    const found = only(unresolved('Post Danmark, para. 44.'));
    assert.equal(found.status, 'unresolved_not_found');
    assert.equal(found.value, 'Post Danmark');
  });

  test('a name that merely follows the word "the" in prose is still reported', () => {
    // The article has to sit directly in front of the name. A sentence that happens to
    // contain "the" earlier must not buy a short form immunity.
    const found = only(unresolved('See the discussion in Post Danmark, para. 44.'));
    assert.equal(found.value, 'Post Danmark');
    assert.equal(found.status, 'unresolved_not_found');
  });
});

describe('a back-reference with a pinpoint Ibid cannot read', () => {
  const INTEL = 'Case C-413/14 P, Intel v Commission, EU:C:2017:632, para. 40.';
  const paragraphs = (reference: string) => {
    const found = only(at([INTEL, reference], 1));
    assert.equal(found.celex, '62014CJ0413');
    return [found.locator?.start, found.pinpoint?.paragraphs];
  };

  test('a footnote number after the paragraph is not "and the next"', () => {
    // "f.n." lost paragraph 12, and paragraph 40 — the footnote before's — was shown as cited.
    assert.deepEqual(paragraphs('Ibid., para. 12 f.n. 3.'), [12, [12]]);
    assert.deepEqual(paragraphs('Ibid., para. 12 f. n. 3.'), [12, [12]]);
    assert.deepEqual(paragraphs('Ibid., para. 12 f.'), [12, [12, 13]]);
  });

  test('is not given the earlier footnote\'s paragraph in its place', () => {
    for (const reference of ['Ibid. at 12.', 'Ibid., Rz. 12.', 'Ibid., 12-14.', 'Ibid. [12].', 'Ibid., paragraph 12a.', 'Supra note 1, Rz. 12.']) {
      assert.deepEqual(paragraphs(reference), [undefined, undefined], reference);
    }
    // Bare, or with only words after it, it still repeats the paragraph.
    assert.deepEqual(paragraphs('Ibid.'), [40, [40]]);
    assert.deepEqual(paragraphs('Ibid. See also the reply of 2010.'), [40, [40]]);
  });

  test('nor once the reviewer has confirmed what the earlier footnote cites', () => {
    const detected = detectCitationsAcrossFootnotes(['AKZO, para. 71.', 'Ibid. at 12.', 'Supra note 1.']);
    const akzo = { ...only(detected[0]), status: 'resolved' as const, celex: '61986CJ0062', caseNumber: 'C-62/86', resolutionMethod: 'user_confirmed' as const };
    const settled = reresolveBackReferences([[akzo], ...detected.slice(1)]);
    assert.deepEqual(settled.slice(1).map((found) => [only(found).celex, only(found).locator?.start]), [['61986CJ0062', undefined], ['61986CJ0062', 71]]);
  });
});

describe('a joined case cited again without its numbers', () => {
  // CELLAR files a joined judgment under one of its numbers, and a back-reference carried only
  // the first one written: `Ibid.` to Digital Rights Ireland gave a link instead of paragraph 54.
  const notes = detectCitationsAcrossFootnotes([
    'Joined Cases C-594/12 and C-293/12, Digital Rights Ireland and Seitlinger, paragraph 54.', 'Ibid.', 'Digital Rights Ireland, paragraph 55.', 'Supra note 1, paragraph 56.',
  ]);

  test('carries the other numbers the judgment may be filed under', () => {
    for (const note of notes) assert.deepEqual([only(note).celex, only(note).alternativeCelexes], ['62012CJ0594', ['62012CJ0293']]);
  });

  test('also to the list a reviewer picks from', () => {
    assert.deepEqual(citedAuthorities(notes).map((candidate) => candidate.alternativeCelexes), [['62012CJ0293']]);
  });

  test('and only beside the identifier they belong to', () => {
    // The ECLI names one document; the joined numbers of another citation are not its names.
    const [, opinion] = detectCitationsAcrossFootnotes([
      'Joined Cases C-594/12 and C-293/12, Digital Rights Ireland, paragraph 54.', 'Case C-131/12, Google Spain, EU:C:2014:317, paragraph 80.',
    ]);
    assert.equal(only(opinion).alternativeCelexes, undefined);
  });
});

describe('an authority mentioned inside "(citing …)"', () => {
  test('is not what a later Id. means', () => {
    // The Id. is a paper Ibid does not read, and AKZO is only what the paper cites: the five
    // footnotes after it each opened AKZO at the paper's paragraph number.
    const notes = detectCitationsAcrossFootnotes([
      'Draft Guidelines on exclusionary abuses, ¶ 20.',
      'Id. ¶ 26 (citing Case C-62/86, AKZO v Commission, EU:C:1991:286, ¶ 60).', 'Id. ¶ 35.', 'Id. ¶ 56.', 'Supra note 2, ¶ 57.',
    ]);
    assert.equal(notes[1].find((found) => found.celex === '61986CJ0062')?.status, 'resolved', 'the bracketed citation itself is still one');
    for (const note of notes.slice(2)) assert.equal(only(note).status, 'unresolved_not_found');
    // The pane settles back-references again after a confirmation, and must not undo this.
    assert.deepEqual(reresolveBackReferences(notes)[2].map((found) => found.status), ['unresolved_not_found']);
  });

  test('leaves the authority the footnote does cite as the one meant', () => {
    const cited = 'Case C-413/14 P, Intel v Commission, paragraph 138';
    for (const bracket of ['(citing Case C-62/86, AKZO v Commission, paragraph 60)', '(quoting AKZO v Commission, C-62/86, paragraph 60)', '(citant l’affaire C-62/86, AKZO/Commission, point 60)']) {
      const found = only(at([`${cited} ${bracket}.`, 'Ibid., paragraph 139.'], 1));
      assert.deepEqual([found.status, found.celex, found.locator?.start], ['resolved', '62014CJ0413', 139], bracket);
    }
    // Nor does the reference take the bracket's paragraph for its own: `Id.` alone repeats 138.
    const bracket = '(citing Case C-62/86, AKZO v Commission, EU:C:1991:286, ¶ 60)';
    const notes = detectCitationsAcrossFootnotes([`${cited}.`, `Id. ¶ 26 ${bracket}.`, 'Id. ¶ 30.', `Id. ${bracket}.`]);
    assert.deepEqual(notes.map(([first]) => [first.celex, first.locator?.start]), [['62014CJ0413', 138], ['62014CJ0413', 26], ['62014CJ0413', 30], ['62014CJ0413', 30]]);
    // An ordinary bracket is how a footnote cites, and stays one.
    assert.equal(only(at(['The burden is on the Commission (see Case C-62/86, AKZO v Commission, paragraph 60).', 'Ibid., paragraph 61.'], 1)).celex, '61986CJ0062');
  });

  test('is still found where a later footnote says it was cited there', () => {
    const [, , again] = detectCitationsAcrossFootnotes([
      'Case C-62/86, AKZO v Commission, paragraph 60.', 'Case C-413/14 P, Intel v Commission, paragraph 138 (citing Case C-62/86, AKZO v Commission, paragraph 60).',
      'AKZO v Commission, cited in footnote 2, paragraph 71.',
    ]);
    assert.deepEqual(only(again).citedIn, { footnote: 2, agrees: true });
  });
});

describe('a term that says what kind of document it names', () => {
  test('"Opening Decision" is not the Treaty article cited just before it', () => {
    // The Commission's Antin decision: eleven footnotes opened Article 108 TFEU as the decision
    // they cite, each at a recital a Treaty article does not have.
    const prose = 'By letter of 1 October 2014, the Commission informed Spain that it had decided to initiate the procedure laid down in Article 108(2) TFEU in respect of the Award (the ‘Opening Decision’).';
    const inProse = detectCitationsAcrossFootnotes(['See Opening Decision, recital (88).', 'Ibid., recital (90).'], { definitions: [prose] });
    const inNote = detectCitationsAcrossFootnotes([prose, 'See Opening Decision, recital (88).', 'Ibid., recital (90).']).slice(1);
    for (const notes of [inProse, inNote]) {
      assert.deepEqual(notes.flat().filter((found) => found.status === 'resolved'), []);
      assert.equal(only(notes[1]).status, 'unresolved_not_found', 'and the Ibid. after it says so');
    }
  });

  test('nor an act of another kind', () => {
    const defined = (text: string, later: string) => at([text, later], 1).filter((found) => found.status === 'resolved').map((found) => found.celex);
    assert.deepEqual(defined('Approved under Regulation (EU) 2015/1589 (the ‘Final Decision’).', 'Final Decision, recital 12.'), []);
    assert.deepEqual(defined('Adopted under Article 103 TFEU (the ‘Damages Directive’).', 'Damages Directive, Article 5.'), []);
    assert.deepEqual(defined('Adoptée au titre de l’article 108 TFUE (la « décision d’ouverture »).', 'Décision d’ouverture, considérant 12.'), []);
  });

  test('while an act\'s own name, and a court\'s "decision", are kept', () => {
    const defined = (text: string, later: string) => only(at([text, later], 1)).celex;
    assert.equal(defined('Regulation (EU) 2015/1589 (the ‘Procedural Regulation’).', 'Procedural Regulation, Article 6.'), '32015R1589');
    assert.equal(defined('Commission Decision 2012/21/EU (the ‘SGEI Decision’).', 'SGEI Decision, Article 2.'), '32012D0021');
    assert.equal(defined('Case C-26/62, van Gend en Loos (the ‘Van Gend decision’).', 'Van Gend decision, paragraph 5.'), '61962CJ0026');
  });
});

describe('a case\'s short name after the word for one of its documents', () => {
  const LOREAL = 'Judgment of 12 July 2011, L’Oréal and Others, C-324/09, EU:C:2011:474.';
  const read = (citation: CitationMatch) => [citation.status, citation.documentType, citation.celex, citation.ecli, citation.locator?.start];

  test('"my Opinion in L\'Oréal" is the Opinion, where the document cites only the judgment', () => {
    // Jääskinen's opinion in Google Spain does this three times, and each opened the judgment.
    for (const reference of ['See, in this respect, my opinion in L’Oréal and Others, points 54 et seq.', 'My Opinion in L’Oréal and Others, point 54.',
      'Opinion of Advocate General Jääskinen in L’Oréal and Others, point 54.', 'Advocate General Jääskinen’s Opinion in L’Oréal and Others, point 54.',
      'Opinion of Advocate General Jääskinen of 9 December 2010 in L’Oréal and Others, point 54.', 'Conclusions de l’avocat général Jääskinen dans l’affaire L’Oréal and Others, point 54.',
      'Opinion of the Advocate General in L’Oréal and Others, point 54.', 'AG Jääskinen Opinion in L’Oréal and Others, point 54.', 'The Opinion delivered in L’Oréal and Others, point 54.',
      'My Opinion in, inter alia, L’Oréal and Others, point 54.', 'Conclusions de l’avocat général M. Jääskinen sous l’arrêt L’Oréal and Others, point 54.', 'Conclusions dans l’affaire L’Oréal and Others, point 54.']) {
      const found = only(at([LOREAL, reference], 1));
      assert.deepEqual(read(found), ['resolved', 'opinion', '62009CC0324', undefined, 54], reference);
      assert.notEqual(found.statedDate, '2011-07-12', 'and not dated as the judgment');
    }
    const joined = only(at(['Joined Cases C-293/12 and C-594/12 Digital Rights Ireland and Others, EU:C:2014:238.', 'Opinion of Advocate General Cruz Villalón in Digital Rights Ireland and Others, point 5.'], 1));
    assert.deepEqual([...read(joined), joined.alternativeCelexes], ['resolved', 'opinion', '62012CC0293', undefined, 5, ['62012CC0594']]);
  });

  test('and a case known only from the table is proposed as the document named', () => {
    // Nothing is fetched on a proposal, but confirming this one used to open the judgment.
    const proposed = only(at(['Opinion of Advocate General Cruz Villalón in Digital Rights Ireland, point 5.'], 0));
    assert.deepEqual([proposed.status, proposed.candidates?.map((candidate) => [candidate.celex, candidate.documentType])], ['unconfirmed_suggestion', [['62012CC0293', 'opinion']]]);
    const judgment = only(at(['Judgment in Digital Rights Ireland, paragraph 5.'], 0));
    assert.deepEqual(judgment.candidates?.map((candidate) => [candidate.celex, candidate.documentType]), [['62012CJ0293', 'judgment']]);
  });

  test('and the one the document cites itself, where it does', () => {
    const notes = [LOREAL, 'Opinion of Advocate General Jääskinen in L’Oréal and Others, C-324/09, EU:C:2010:757.'];
    assert.deepEqual(read(only(at([...notes, 'My Opinion in L’Oréal and Others, point 54.'], 2))), ['resolved', 'opinion', '62009CC0324', 'ECLI:EU:C:2010:757', 54]);
    assert.deepEqual(read(only(at([...notes, 'Judgment in L’Oréal and Others, paragraph 54.'], 2))), ['resolved', 'judgment', '62009CJ0324', 'ECLI:EU:C:2011:474', 54]);
    // Cited with its number in the same footnote, it is that citation and no second one.
    assert.deepEqual(at(['Case C-377/20, Servizio Elettrico Nazionale (‘SEN’), paragraph 79.', 'Opinion of Advocate General Rantos in SEN, Case C-377/20, points 70 and 71.'], 1).map((found) => found.celex), ['62020CC0377']);
  });

  test('is unresolved where no document of that kind can be told', () => {
    for (const reference of ['Order of the President of the General Court in Intel v Commission, paragraph 5.', 'Order of 5 May 2010, Intel v Commission, paragraph 5.',
      'The order made in Intel v Commission, paragraph 5.', 'Ordonnance Intel v Commission, point 5.', 'The order for reference in Intel v Commission, paragraph 5.']) {
      const orders = at(['Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', reference], 1);
      assert.deepEqual([only(orders).status, only(orders).celex, only(orders).otherDocument], ['unresolved_not_found', undefined, 'order'], reference);
      // The same after another citation: what follows a semicolon opens with a space, and the
      // word was then not read as opening it.
      const [, listed] = at(['Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', `Case C-236/08 Google France, paragraph 5; ${reference}`], 1);
      assert.deepEqual([listed.status, listed.otherDocument], ['unresolved_not_found', 'order'], reference);
    }
    const opinions = at(['Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', 'Opinion of Advocate General Wahl in Intel v Commission, point 5.'], 1);
    assert.deepEqual([only(opinions).status, only(opinions).celex, only(opinions).otherDocument], ['unresolved_not_found', undefined, 'opinion']);
  });

  test('is the Opinion or the judgment where only an Advocate General is named, and neither is chosen', () => {
    // "the minimum threshold proposed by AG Wahl in Intel" is in Google's reply to the 2024 draft
    // guidelines. "The Court followed AG Wahl in Intel, paragraph 138" is the judgment, in the same words.
    const offered = (found: CitationMatch) => [found.status, found.otherDocument, found.candidates?.map((candidate) => candidate.celex), found.pinpoint?.paragraphs[0]];
    for (const reference of ['See Advocate General Jääskinen in L’Oréal and Others, point 54.', 'As AG Jääskinen explained in L’Oréal and Others, point 54.', 'As the Advocate General noted in L’Oréal and Others, point 54.',
      'The Court did not follow its Advocate General in L’Oréal and Others, paragraph 54.', 'Jääskinen AG in L’Oréal and Others, point 54.', 'Comme l’avocat général M. Jääskinen l’a relevé dans l’affaire L’Oréal and Others, point 54.']) {
      assert.deepEqual(offered(only(at([LOREAL, reference], 1))), ['unresolved_ambiguous', 'opinion', ['62009CC0324', '62009CJ0324'], 54], reference);
    }
    const known = only(at(['As AG Cruz Villalón explained in Digital Rights Ireland, point 54.'], 0));
    assert.deepEqual(offered(known), ['unresolved_ambiguous', 'opinion', ['62012CC0293', '62012CJ0293'], 54]);
    // Settled where the document says more: it cites the Opinion alone, or the General Court's judgment, which had none.
    const opinion = 'Opinion of Advocate General Jääskinen in L’Oréal and Others, C-324/09, EU:C:2010:757.';
    assert.deepEqual(read(only(at([opinion, 'As AG Jääskinen explained in L’Oréal and Others, point 54.'], 1))), ['resolved', 'opinion', '62009CC0324', 'ECLI:EU:C:2010:757', 54]);
    const [appealed] = at(['Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', 'AG Wahl in Intel v Commission, point 54.'], 1);
    assert.deepEqual(offered(appealed), ['unresolved_not_found', 'opinion', undefined, 54]);
  });

  test('is the judgment where the word is someone else\'s, or not beside the name', () => {
    for (const reference of ['Contrary to the Advisory Committee’s opinion, L’Oréal and Others, paragraph 54, holds so.', 'In my opinion L’Oréal and Others, paragraph 54, settles it.', 'L’Oréal and Others, paragraph 54.',
      'A different opinion in L’Oréal and Others, paragraph 54.', 'The new legal order in L’Oréal and Others, paragraph 54.', 'They are taken in that order in L’Oréal and Others, paragraph 54.',
      'The Opinion of Advocate General Jääskinen and the judgment in L’Oréal and Others, paragraph 54.', 'Les conclusions de la Commission dans l’affaire L’Oréal and Others, point 54.',
      'Contrary to the Advocate General, L’Oréal and Others, paragraph 54, holds so.', 'So the Advocate General. In L’Oréal and Others, paragraph 54, it is left open.', 'The clause used by Hilti AG was unlike that in L’Oréal and Others, paragraph 54.']) {
      assert.deepEqual(read(only(at([LOREAL, reference], 1))), ['resolved', 'judgment', '62009CJ0324', 'ECLI:EU:C:2011:474', 54], reference);
    }
  });
});

describe('two decisions given in one case under one number', () => {
  const read = (citation: CitationMatch) => [citation.celex, citation.ecli, citation.statedDate];

  test('and a year that is only mistyped costs a citation nothing', () => {
    // The ECLI is all there is to open this one by, and the footnote gives it beside the wrong year twice.
    const akzo = 'Judgment of 14 September 2021, Akzo Nobel Chemicals v Commission, EU:C:2010:512, paragraph 40.';
    assert.equal(only(at([akzo, akzo, 'Akzo Nobel Chemicals v Commission, paragraph 42.'], 2)).ecli, 'ECLI:EU:C:2010:512');
  });

  test('do not lend each other their ECLI', () => {
    // Judged again after the appeal: the second footnote opened the other judgment by its ECLI.
    assert.deepEqual(read(only(at(['Judgment of 26 January 2022, Intel v Commission, T-286/09, EU:T:2022:19, paragraph 5.', 'Judgment of 12 June 2014, Intel v Commission, T-286/09, paragraph 100.'], 1))),
      ['62009TJ0286', undefined, '2014-06-12']);
    assert.deepEqual(read(only(at(['Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547, paragraph 5.', 'Judgment of 26 January 2022, Intel v Commission, T-286/09, paragraph 100.'], 1))),
      ['62009TJ0286', undefined, '2022-01-26']);
  });

  test('while the same decision is given its ECLI, dated or not', () => {
    const first = 'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547, paragraph 5.';
    assert.equal(only(at([first, 'Judgment of 12 June 2014, Intel v Commission, T-286/09, paragraph 100.'], 1)).ecli, 'ECLI:EU:T:2014:547');
    assert.equal(only(at([first, 'Case T-286/09, Intel v Commission, paragraph 100.'], 1)).ecli, 'ECLI:EU:T:2014:547');
  });
});

describe('the kind of document another footnote states', () => {
  test('is that document\'s, and not every citation\'s of the case', () => {
    // "The footnote calls this an Advocate General's Opinion" was shown over the judgment, for a
    // footnote that calls it nothing of the kind.
    const notes = detectCitationsAcrossFootnotes([
      'Opinion of Advocate General Mazák in Case C-549/10 P Tomra Systems and Others v Commission, point 10.',
      'Case C-549/10 P Tomra Systems and Others v Commission, EU:C:2012:221, paragraph 80.', 'Case C-549/10 P, paragraph 81.',
    ]);
    assert.deepEqual(notes.slice(1).map((note) => [only(note).documentType, only(note).documentTypeStated, only(note).celex]), [['judgment', undefined, '62010CJ0549'], ['judgment', undefined, '62010CJ0549']]);
  });
});

describe('the date of a decision the reviewer picks by hand', () => {
  test('goes with it, so the document shown can be held against it', () => {
    assert.deepEqual(citedAuthorities(detectCitationsAcrossFootnotes(['Judgment of 12 June 2014, Intel v Commission, T-286/09, paragraph 100.'])).map((candidate) => candidate.statedDate), ['2014-06-12']);
    const [, , ambiguous] = detectCitationsAcrossFootnotes([
      'Judgment of 6 October 2015, Schrems v Data Protection Commissioner, C-362/14.', 'Judgment of 16 July 2020, Data Protection Commissioner v Facebook Ireland and Schrems, C-311/18.', 'Schrems, paragraph 94.',
    ]);
    assert.deepEqual(only(ambiguous).candidates?.map((candidate) => candidate.statedDate), ['2015-10-06', '2020-07-16']);
  });
});
