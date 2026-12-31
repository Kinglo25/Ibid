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

  test('reports an Ibid. behind a citation that is a question still, and does not read on past it', () => {
    // "Intel" is two judgments here, and nothing says which. The "ibid." behind it opened what the
    // footnote above cites, or the other authority in its own: AKZO, at a paragraph 55 of Intel.
    const above = ['Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraph 138.', 'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', 'Case C-62/86 AKZO v Commission, EU:C:1991:286, para. 71.'];
    const ibid = (...notes: string[]) => {
      const found = at([...above, ...notes], above.length + notes.length - 1).at(-1)!;
      return [found.status, found.celex, found.candidates?.map((candidate) => candidate.celex), found.backReference?.footnote, found.pinpoint?.paragraphs];
    };
    const nothing = ['unresolved_not_found', undefined, undefined, 4, [55]];
    for (const question of ['Intel, para. 54', 'AG Wahl in Intel (n 1), point 54', 'Order in Intel, para. 54']) {
      assert.deepEqual(ibid(`${question}; ibid., para. 55.`), nothing, question);
      assert.deepEqual(ibid(`${question}.`, 'Ibid., para. 55.'), nothing, question);
    }
    const oneOf = (...candidates: string[]) => ['unresolved_ambiguous', undefined, candidates, 4, [55]];
    for (const notes of [['AKZO, para. 71; Intel, para. 54; ibid., para. 55.'], ['AKZO, para. 71; Intel, para. 54.', 'Ibid., para. 55.'], ['AKZO, para. 71; Intel, para. 54.', 'Supra note 4, para. 55.']]) {
      assert.deepEqual(ibid(...notes), oneOf('62009TJ0286', '62014CJ0413', '61986CJ0062'), notes.join(' | '));
    }
    assert.deepEqual(ibid('AKZO, para. 71; AG Wahl in Intel (n 1), point 54.', 'Ibid., point 55.'), oneOf('62014CJ0413', '62014CC0413', '61986CJ0062'));
    // So it is behind a name that nothing in the document defines.
    assert.deepEqual(ibid('AKZO, para. 71; Bronner, para. 54.', 'Ibid., para. 55.'), oneOf('61986CJ0062'));
    // "Ibid., recital 5" has nothing to do with a judgment where nothing says that one is meant.
    assert.equal(at([...above, 'Bronner, recital 5.', 'Ibid., recital 6.'], 4)[0].pinpointMismatch, undefined);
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

  test('and so it does within the footnote, but not where that cites something else as well', () => {
    const above = ['Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraph 138.', 'Case C-62/86 AKZO v Commission, EU:C:1991:286, para. 71.'];
    const settledAs = (celex: string | undefined, ...notes: string[]) => reresolveBackReferences(detectCitationsAcrossFootnotes([...above, ...notes]).map((citations) => citations.map((citation) => (
      celex && citation.otherDocument === 'opinion' ? { ...citation, ...citation.candidates!.find((candidate) => candidate.celex === celex), status: 'resolved' as const, resolutionMethod: 'user_confirmed' as const, candidates: undefined } : citation)))).at(-1)!.at(-1)!;
    const chosen = settledAs('62014CC0413', 'AG Wahl in Intel (n 1), point 54; ibid., point 55.');
    assert.deepEqual([chosen.status, chosen.celex, chosen.resolutionMethod, chosen.pinpoint?.paragraphs], ['resolved', '62014CC0413', 'confirmed_back_reference', [55]]);
    // Unanswered, the question stands in the way here too, and AKZO is no answer to it.
    for (const celex of [undefined, '62014CC0413']) assert.equal(settledAs(celex, 'AKZO, para. 71; AG Wahl in Intel (n 1), point 54.', 'Ibid., point 55.').status, 'unresolved_ambiguous');
    assert.equal(settledAs(undefined, 'Order in Intel, para. 54.', 'Ibid., para. 55.').status, 'unresolved_not_found');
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
      'The Court did not follow its Advocate General in L’Oréal and Others, paragraph 54.', 'Jääskinen AG in L’Oréal and Others, point 54.', 'AG Jääskinen, L’Oréal and Others, point 54.', 'See Advocate General Jääskinen, L’Oréal and Others, point 54.', 'So said AG Jääskinen (L’Oréal and Others, point 54).', 'In the opinion of AG Jääskinen (L’Oréal and Others, point 54).', 'L’avocat général M. Jääskinen (L’Oréal and Others, point 54).', 'Comme l’avocat général M. Jääskinen l’a relevé dans l’affaire L’Oréal and Others, point 54.']) {
      assert.deepEqual(offered(only(at([LOREAL, reference], 1))), ['unresolved_ambiguous', 'opinion', ['62009CC0324', '62009CJ0324'], 54], reference);
    }
    const known = only(at(['As AG Cruz Villalón explained in Digital Rights Ireland, point 54.'], 0));
    assert.deepEqual(offered(known), ['unresolved_ambiguous', 'opinion', ['62012CC0293', '62012CJ0293'], 54]);
    // Settled where the document says more: whose the passage is, that it cites the Opinion alone, or the General Court's judgment, which had none.
    assert.deepEqual(read(only(at([LOREAL, 'L’Oréal and Others, point 54, per AG Jääskinen.'], 1))).slice(0, 3), ['resolved', 'opinion', '62009CC0324']);
    const opinion = 'Opinion of Advocate General Jääskinen in L’Oréal and Others, C-324/09, EU:C:2010:757.';
    assert.deepEqual(read(only(at([opinion, 'As AG Jääskinen explained in L’Oréal and Others, point 54.'], 1))), ['resolved', 'opinion', '62009CC0324', 'ECLI:EU:C:2010:757', 54]);
    const [appealed] = at(['Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547.', 'AG Wahl in Intel v Commission, point 54.'], 1);
    assert.deepEqual(offered(appealed), ['unresolved_not_found', 'opinion', undefined, 54]);
  });

  test('is the judgment where the word is someone else\'s, or not beside the name', () => {
    for (const reference of ['Contrary to the Advisory Committee’s opinion, L’Oréal and Others, paragraph 54, holds so.', 'In my opinion L’Oréal and Others, paragraph 54, settles it.', 'L’Oréal and Others, paragraph 54.',
      'A different opinion in L’Oréal and Others, paragraph 54.', 'The new legal order in L’Oréal and Others, paragraph 54.', 'They are taken in that order in L’Oréal and Others, paragraph 54.',
      'The Opinion of Advocate General Jääskinen and the judgment in L’Oréal and Others, paragraph 54.', 'Les conclusions de la Commission dans l’affaire L’Oréal and Others, point 54.',
      'Contrary to the Advocate General, L’Oréal and Others, paragraph 54, holds so.', 'So the Advocate General. In L’Oréal and Others, paragraph 54, it is left open.', 'The clause used by Hilti AG was unlike that in L’Oréal and Others, paragraph 54.',
      'Unlike Hilti AG, L’Oréal and Others, paragraph 54, had no such clause.', 'The supplier was Hilti AG (L’Oréal and Others, paragraph 54).']) {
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

describe('the name a case has beside its own number', () => {
  const opened = (matches: CitationMatch[]) => matches.map((citation) => [citation.value, citation.celex ?? citation.caseNumber, citation.pinpoint?.paragraphs]);

  test('is not another case of that name, behind the number of a Commission decision', () => {
    // Baker McKenzie on the 2024 draft guidelines cites the decision and the judgments on it, and "Case
    // COMP/C-3/39.391 EFIM, paragraph 16" opened the Court's as well, at a paragraph of the decision.
    const efim = 'Judgment of 19 September 2013, EFIM v Commission, Case C-56/12 P, ECLI:EU:C:2013:575, paragraph 12.';
    for (const reference of ['Case COMP/C-3/39.391 EFIM, paragraph 16.', 'Case COMP/C-3/39.391, EFIM, paragraph 16.', 'Case COMP/C-3/39.391: ‘EFIM’, paragraph 16.', 'Case COMP/C-3/39.391 – EFIM, paragraph 16.', 'Case COMP/C-3/39.391 Complaint EFIM, paragraph 16.']) {
      assert.deepEqual(opened(at([efim, reference], 1)), [['COMP/C-3/39.391', 'AT.39391', [16]]], reference);
    }
    assert.deepEqual(opened(at([efim, 'Case AT.39391 EFIM, paragraph 16, and EFIM, paragraph 12.'], 1)), [['AT.39391', undefined, [16]], ['EFIM', '62012CJ0056', [12]]]);
    // Nor is either party of a merger: "COMP/M.2125, HypoVereinsbank/Bank Austria" in the Austrian banks decision.
    const banks = 'Judgment of 30 May 2006, Bank Austria v Commission, T-198/03, EU:T:2006:136, paragraph 40.';
    assert.deepEqual(opened(at([banks, 'Case COMP/M.2125, HypoVereinsbank/Bank Austria, paragraph 21.'], 1)), [['COMP/M.2125', undefined, [21]]]);
    // A name that is not directly behind it, and one with both parties, which no decision has.
    for (const reference of ['Case COMP/C-3/39.391, upheld in EFIM, paragraph 12.', 'Case COMP/C-3/39.391 and EFIM, paragraph 12.', 'Case COMP/C-3/39.391. EFIM, paragraph 12, upheld it.', 'Case COMP/C-3/39.391 Ink Cartridges. EFIM, paragraph 12, upheld it.', 'Case COMP/C-3/39.391 Ink Cartridges and EFIM, paragraph 12.', 'Case COMP/C-3/39.391, EFIM v Commission, paragraph 12.']) {
      assert.deepEqual(opened(at([efim, reference], 1)).at(-1)?.slice(1), ['62012CJ0056', [12]], reference);
    }
  });

  test('nor between the number of a judgment and its own ECLI', () => {
    // Halbach's reply to the same consultation repeats its footnotes in German, where the parties are
    // not read, and defines "Intel" as the judgment of 2017.
    const defined = 'CJEU, C-413/14 P, Intel Corp v Commission, EU:C:2017:632 (Intel), § 134.';
    for (const reference of ['EuGH, C-240/22 P, Kommission gegen Intel, ECLI:EU:C:2024:915, § 343.', 'EuGH, C-240/22 P, Urteil vom 24. Oktober 2024, Kommission gegen Intel, ECLI:EU:C:2024:915, § 343.', 'Case C-240/22 P, Intel, ECLI:EU:C:2024:915, para. 343.']) {
      assert.deepEqual(opened(at([defined, reference], 1)), [['ECLI:EU:C:2024:915', '62022CJ0240', [343]]], reference);
    }
    // Nor with the passage written before the ECLI, as the Commission does once for Covestro.
    for (const reference of ['Case C-240/22 P, Intel, para. 343, ECLI:EU:C:2024:915.', 'Joined Cases C-240/22 P and C-241/22 P, Intel, para. 343, ECLI:EU:C:2024:915.']) {
      assert.deepEqual(opened(at([defined, reference], 1)).map(([value, celex]) => [value, celex]), [['ECLI:EU:C:2024:915', '62022CJ0240']], reference);
    }
    // A name with a passage or a footnote of its own, further on in the sentence, is a reference of its own.
    for (const reference of ['In Case C-240/22 P the Court applied Intel, para. 138, to the rebates (ECLI:EU:C:2024:915, para. 181).', 'In Case C-240/22 P the Court applied Intel (n 1) to the rebates (ECLI:EU:C:2024:915, para. 181).',
      'Case C-240/22 P, ECLI:EU:C:2024:915, and Intel, para. 138.']) {
      assert.ok(opened(at([defined, reference], 1)).some(([value, celex]) => value === 'Intel' && celex === '62014CJ0413'), reference);
    }
    // And where the number is the judgment's that the name stands for, it can be the ECLI that is wrong.
    assert.deepEqual(opened(at([defined, 'Case C-413/14 P, Intel, ECLI:EU:C:2024:915, para. 138.'], 1)).map(([value]) => value), ['Intel', 'ECLI:EU:C:2024:915']);
  });

  test('while a number that stands alone can be the mistake, and the name what is right', () => {
    // Weck's reply to the consultation, on Servizio Elettrico Nazionale, which is C-377/20; and the Commission's Intel decision.
    const sen = 'ECJ, Judgment of 12.05.2022, C-377/20 – SEN, ECLI:EU:C:2022:379, para. 77.';
    assert.deepEqual(opened(at([sen, 'Case C-377/22 – SEN, paras 77-78.'], 1)), [['C-377/22', '62022CJ0377', [77, 78]], ['SEN', '62020CJ0377', [77, 78]]]);
    const roche = 'Case 85/76 Hoffmann-La Roche v Commission [1979] ECR 461, paragraph 91.';
    assert.deepEqual(opened(at([roche, 'Case 86/76 Hoffmann-La Roche, paragraph 71.'], 1)), [['C-86/76', '61976CJ0086', [71]], ['Hoffmann-La Roche', '61976CJ0085', [71]]]);
  });
});

describe('a case cited back by the number of its footnote: "Intel (n 5), para 54"', () => {
  const INTEL = 'Judgment of 6 September 2017, Intel v Commission, C-413/14 P, EU:C:2017:632, paragraphs 138 and 139.';
  const INTEL_GC = 'Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547, paragraph 76.';
  const AKZO = 'Judgment of 3 July 1991, AKZO v Commission, C-62/86, EU:C:1991:286, paragraph 60.';
  const read = (citation: CitationMatch) => [citation.status, citation.celex, citation.pinpoint?.paragraphs, citation.citedIn];
  const opened = (matches: CitationMatch[]) => matches.filter((citation) => citation.status === 'resolved').map((citation) => citation.value);

  test('is that case, at the paragraph the reference gives', () => {
    for (const reference of ['Intel (n 1), para 54.', 'Intel (n 1) para 54.', 'Intel (n. 1) para. 54.', 'Intel (fn 1), para 54.', 'Intel (fn. 1), paragraph 54.', 'Intel (note 1), para 54.',
      'Intel (footnote 1), para 54.', 'Intel (see footnote 1), paragraph 54.', 'Intel (n 1 above), para 54.', 'Intel (cited in n 1), para 54.', 'Intel [n 1], para 54.', 'Intel (n 1) at para 54.',
      'Intel (n 1, para 54).', 'Intel, n 1, para 54.', 'Intel, n. 1, para. 54.', 'Intel, fn 1, para 54.', 'Intel v Commission (n 1), para 54.', 'See Intel (n 1), para 54; see also Lianos (n 3) 12.',
      'Intel (op cit n 1) para 54.', 'Intel (op. cit., n 1), para 54.', '“Intel” (n 1), para 54.', '‘Intel’ (n 1), para 54.', '« Intel » (n 1), para 54.']) {
      assert.deepEqual(read(only(at([INTEL, 'Commentary.', reference], 2))), ['resolved', '62014CJ0413', [54], { footnote: 1, agrees: true }], reference);
    }
    // Akman, Fumagalli and Motta on the 2024 draft guidelines, who cite so throughout.
    const sen = 'Case C-377/20 Servizio Elettrico Nazionale SpA and others v Autorità Garante della Concorrenza e del Mercato and others ECLI:EU:C:2022:379, para. 61.';
    assert.deepEqual(read(only(at([sen, 'See, e.g., Servizio Elettrico Nazionale (n 1) paras 44-47, 59, 64, 73, 85.'], 1))),
      ['resolved', '62020CJ0377', [44, 45, 46, 47, 59, 64, 73, 85], { footnote: 1, agrees: true }]);
  });

  test('in French too', () => {
    const intel = 'Arrêt du 6 septembre 2017, Intel/Commission, C-413/14 P, EU:C:2017:632, points 138 et 139.';
    for (const reference of ['Arrêt Intel (note 1), point 54.', 'Intel/Commission (voir note 1), point 54.', 'Intel (v. note 1), point 54.', 'Intel (note de bas de page 1), point 54.', 'Intel (précité, note 1), point 54.', 'Intel, précité (note 1), point 54.', 'Intel (préc. note 1), point 54.']) {
      assert.deepEqual(read(only(at([intel, reference], 1))), ['resolved', '62014CJ0413', [54], { footnote: 1, agrees: true }], reference);
    }
  });

  test('and not at the paragraph footnote 5 gives, which "(supra n 5), para 54" opened', () => {
    for (const reference of ['Intel (supra n 1), para 54.', 'Intel (above n 1), para 54.', 'Intel (supra, note 1) para 54.']) {
      assert.deepEqual(read(only(at([INTEL, reference], 1))), ['resolved', '62014CJ0413', [54], { footnote: 1, agrees: true }], reference);
    }
  });

  test('reads a paragraph in square brackets, and no other bare number', () => {
    // "Unilever (n 34) [52]", in the same reply, is paragraph 52, which its footnote 34 cites too.
    for (const [reference, paragraphs] of [['Intel (n 1) [54].', [54]], ['Intel (n 1), [54]-[56].', [54, 55, 56]], ['Intel (n 1) at [54] and [60].', [54, 60]], ['Intel (n 1) [54–55].', [54, 55]]] as const) {
      assert.deepEqual(read(only(at([INTEL, reference], 1))).slice(0, 3), ['resolved', '62014CJ0413', paragraphs], reference);
    }
    // A page of the report, which the reviewer is told was not read; or nothing at all.
    for (const reference of ['Intel (n 1) 54.', 'Intel (n 1), 54-55.', 'Intel (n 1) at 54.', 'Intel (n 1) p. 54.', 'Intel (n 1) [2017] ECR 632.']) {
      assert.deepEqual(read(only(at([INTEL, reference], 1))), ['resolved', '62014CJ0413', undefined, { footnote: 1, agrees: true, unreadPinpoint: true }], reference);
    }
    for (const reference of ['Intel (n 1).', 'Intel (n 1) and the literature, paragraph 12 of which is wrong.']) {
      assert.deepEqual(read(only(at([INTEL, reference], 1))), ['resolved', '62014CJ0413', undefined, { footnote: 1, agrees: true }], reference);
    }
  });

  test('takes the document of the case that the words before it name', () => {
    // The Commission's French beef decision: "opinion of Advocate-General Tesauro in Oude Luttikhuis (see footnote 184)".
    const opinion = only(at([INTEL, 'Opinion of Advocate General Wahl in Intel (n 1), point 54.'], 1));
    assert.deepEqual([...read(opinion), opinion.documentType], ['resolved', '62014CC0413', [54], { footnote: 1, agrees: true }, 'opinion']);
    const defined = 'Case C-413/14 P Intel v Commission, EU:C:2017:632 (‘Intel’).';
    const wahl = 'Opinion of Advocate General Wahl in Intel v Commission, C-413/14 P, EU:C:2016:788, point 73.';
    assert.deepEqual(read(only(at([defined, wahl, 'Opinion of Advocate General Wahl in Intel (n 2), point 54.'], 2))), ['resolved', '62014CC0413', [54], { footnote: 2, agrees: true }]);
    assert.deepEqual(read(only(at([defined, wahl, 'Intel (n 1), para 54.'], 2))), ['resolved', '62014CJ0413', [54], { footnote: 1, agrees: true }]);
  });

  test('is the Opinion or the judgment where only an Advocate General is named, for the number says no more than which case', () => {
    // Footnote 1 cites the judgment, as the footnote that cites a case in full mostly does, and "AG
    // Wahl in Intel (n 1), point 54" opened it at a point 54 of its own. Without the number both are offered.
    const asked = (found: CitationMatch) => [found.status, found.otherDocument, found.candidates?.map((candidate) => candidate.celex), found.pinpoint?.paragraphs, found.citedIn];
    const both = ['62014CC0413', '62014CJ0413'];
    for (const reference of ['AG Wahl in Intel (n 1), point 54.', 'As Advocate General Wahl explained in Intel (n 1), point 54.', 'So, per AG Wahl in Intel (n 1), point 54.', 'The Advocate General in Intel (n 1), point 54.',
      'Advocate General Wahl in Intel v Commission (n 1), para 54.', 'AG Wahl in Intel, cited in footnote 1, point 54.', 'AG Wahl in Intel, supra note 1, point 54.', 'The Court followed AG Wahl in Intel (n 1), para 54.',
      'AG Wahl, Intel (n 1), point 54.', 'So said AG Wahl (Intel (n 1), point 54).', 'L’avocat général Wahl dans l’affaire Intel (note 1), point 54.']) {
      assert.deepEqual(asked(only(at([INTEL, AKZO, reference], 2))), ['unresolved_ambiguous', 'opinion', both, [54], { footnote: 1, agrees: true }], reference);
    }
    const bronner = 'Case C-7/97, Oscar Bronner v Mediaprint, EU:C:1998:569, paragraph 41.';
    assert.deepEqual(asked(only(at([bronner, 'AG Jacobs in Bronner (n 1), point 57.'], 1))), ['unresolved_ambiguous', 'opinion', ['61997CC0007', '61997CJ0007'], [57], { footnote: 1, agrees: true }]);
    // Of two cases of the name, it is a document of the one the footnote cites.
    const appeal = 'Judgment of 24 October 2024, Commission v Intel, C-240/22 P, EU:C:2024:915, paragraph 181.';
    assert.deepEqual(asked(only(at([INTEL, appeal, 'AG Wahl in Intel (n 1), point 54.'], 2))), ['unresolved_ambiguous', 'opinion', both, [54], { footnote: 1, agrees: true }]);
    assert.deepEqual(asked(only(at([INTEL, appeal, 'AG Medina in Intel (n 2), point 54.'], 2)))[2], ['62022CC0240', '62022CJ0240']);
    // Unless the numbers in the document lead elsewhere, or this one does.
    assert.deepEqual(asked(at([INTEL, appeal, AKZO, 'AG Wahl in Intel (n 1), point 54; AKZO (n 2), para 71.'], 3)[0]),
      ['unresolved_ambiguous', 'opinion', [...both, '62022CC0240', '62022CJ0240'], [54], { footnote: 1, agrees: true, doubt: 'numbers' }]);
    assert.deepEqual(asked(only(at([INTEL, AKZO, 'AG Wahl in Intel (n 2), point 54.'], 2))), ['unresolved_ambiguous', 'opinion', both, [54], { footnote: 2, agrees: false }]);
  });

  test('and is the Opinion where the footnote named cites that and not the judgment', () => {
    const wahl = 'Opinion of Advocate General Wahl in Intel v Commission, C-413/14 P, EU:C:2016:788, point 73.';
    const defined = 'Case C-413/14 P Intel v Commission, EU:C:2017:632 (‘Intel’).';
    for (const judgment of [INTEL, defined]) {
      for (const reference of ['AG Wahl in Intel (n 2), point 54.', 'AG Wahl in Intel, cited in footnote 2, point 54.', 'AG Wahl, Intel (n 2), point 54.']) {
        assert.deepEqual(read(only(at([judgment, wahl, reference], 2))), ['resolved', '62014CC0413', [54], { footnote: 2, agrees: true }], reference);
      }
      assert.deepEqual(only(at([judgment, wahl, 'AG Wahl in Intel (n 1), point 54.'], 2)).candidates?.map((candidate) => candidate.celex), ['62014CC0413', '62014CJ0413']);
      // "The judgment in Intel (n 2)" is not a number to correct: footnote 2 is the first to cite that case.
      assert.deepEqual(read(only(at([judgment, wahl, 'The judgment in Intel (n 2), para 54.'], 2))), ['resolved', '62014CJ0413', [54], { footnote: 2, agrees: true }]);
    }
  });

  test('is the document of the case that footnote cites, where another case of the name has one cited', () => {
    const wahl = 'Opinion of Advocate General Wahl in Intel v Commission, C-413/14 P, EU:C:2016:788, point 73.';
    const appeal = 'Judgment of 24 October 2024, Commission v Intel, C-240/22 P, EU:C:2024:915, paragraph 181.';
    const medina = 'Opinion of Advocate General Medina in Commission v Intel, C-240/22 P, point 50.';
    // Wahl's Opinion was opened, in the other Intel, and the number was what the pane doubted.
    assert.deepEqual(read(only(at([INTEL, wahl, appeal, 'Opinion of Advocate General Medina in Intel (n 3), point 54.'], 3))), ['resolved', '62022CC0240', [54], { footnote: 3, agrees: true }]);
    assert.deepEqual(read(only(at([INTEL, wahl, appeal, 'Opinion of Advocate General Wahl in Intel (n 1), point 54.'], 3))), ['resolved', '62014CC0413', [54], { footnote: 1, agrees: true }]);
    assert.deepEqual(read(only(at([INTEL, medina, 'The judgment in Intel (n 2), para 54.'], 2))), ['resolved', '62022CJ0240', [54], { footnote: 2, agrees: true }]);
    // Not by numbers that lead elsewhere in the document, nor by one that does.
    const [asked] = at([INTEL, wahl, appeal, AKZO, 'Opinion of Advocate General Medina in Intel (n 3), point 54; AKZO (n 2), para 71.'], 4);
    assert.deepEqual([asked.status, asked.candidates?.map((candidate) => candidate.celex), asked.citedIn], ['unresolved_ambiguous', ['62014CC0413', '62022CC0240'], { footnote: 3, agrees: true, doubt: 'numbers' }]);
    assert.deepEqual(read(only(at([INTEL, wahl, appeal, AKZO, 'Opinion of Advocate General Wahl in Intel (n 4), point 54.'], 4))), ['resolved', '62014CC0413', [54], { footnote: 4, agrees: false }]);
  });

  test('or that the words after it name, which is where UK practice puts an Advocate General', () => {
    for (const reference of ['Intel (n 1), Opinion of AG Wahl, para 54.', 'Intel (n 1), Opinion of Advocate General Wahl, point 54.', 'Intel (n 1) (Opinion of AG Wahl), para 54.', 'Intel (n 1), AG Wahl, para 54.',
      'Intel (n 1), AG Opinion, para 54.', 'Intel, n 1, Opinion of AG Wahl, para 54.', 'Intel, cited in footnote 1, Opinion of AG Wahl, para 54.', 'Intel (n 1), para 54 (AG Wahl).', 'Intel (n 1), para 54 of the Opinion of AG Wahl.',
      'Intel (n 1) [54] (AG Wahl).', 'Intel (n 1), Opinion of AG Wahl [54].', 'Intel (n 1), Opinion of AG Wahl at [54].', 'Intel (n 1), para 54, per AG Wahl.', 'Intel (n 1), para 54 per Advocate General Wahl; see also below.']) {
      const opinion = only(at([INTEL, reference], 1));
      assert.deepEqual([...read(opinion), opinion.documentType], ['resolved', '62014CC0413', [54], { footnote: 1, agrees: true }, 'opinion'], reference);
    }
    for (const reference of ['Intel (n 1), para 54, contrary to the Opinion of AG Wahl.', 'Intel (n 1), para 54, and AG Wahl in that case, para 73.', 'Intel (n 1), para 54 (AG Wahl had proposed otherwise).',
      'Intel (n 1), para 54, per AG Wahl’s reading of it.']) {
      assert.deepEqual(read(at([INTEL, reference], 1)[0]), ['resolved', '62014CJ0413', [54], { footnote: 1, agrees: true }], reference);
    }
    // Names of more than one word, and of a lower-case one.
    for (const name of ['Campos Sánchez-Bordona', 'van Gerven', 'VerLoren van Themaat', 'Saugmandsgaard Øe']) {
      assert.equal(only(at([INTEL, `Intel (n 1), Opinion of AG ${name}, para 54.`], 1)).celex, '62014CC0413', name);
    }
    // An Advocate General the sentence goes on to speak of, who may have written in another case, and an Opinion it says something of.
    const defined = 'Case C-413/14 P Intel v Commission, EU:C:2017:632 (‘Intel’).';
    for (const sentence of ['Unlike in Intel, AG Kokott, in her Opinion in Post Danmark II, took another view.', 'Unlike in Intel (n 1), AG Kokott, in her Opinion in Post Danmark II, took another view.',
      'In Intel (n 1), the Opinion of AG Wahl has been followed.', 'In Intel (n 1), the Opinion of AG Wahl was not followed.', 'Intel (n 1), Opinion of the Advisory Committee, para 54.']) {
      assert.equal(at([defined, sentence], 1)[0].celex, '62014CJ0413', sentence);
    }
  });

  test('is found by any word of its name, where the footnote named cites that case', () => {
    const bronner = 'Case C-7/97 Oscar Bronner GmbH & Co KG v Mediaprint Zeitungs- und Zeitschriftenverlag GmbH & Co KG and others ECLI:EU:C:1998:569.';
    for (const [reference, paragraphs] of [['Bronner (n 1), para 41.', [41]], ['See Bronner (n 1).', undefined], ['Bronner v Mediaprint (n 1) para 41.', [41]]] as const) {
      const found = only(at([bronner, reference], 1));
      assert.deepEqual([...read(found), found.resolutionMethod], ['resolved', '61997CJ0007', paragraphs, { footnote: 1, agrees: true }, 'numbered_footnote'], reference);
    }
    assert.equal(only(at([bronner, 'Opinion of Advocate General Jacobs in Bronner (n 1), point 54.'], 1)).celex, '61997CC0007');
    // By another number the name is not enough, and no paragraph is needed to say so: Akman's footnote 43 is only "Bronner (n 44)".
    for (const reference of ['Bronner (n 2), para 41.', 'Bronner (n 2).']) {
      const asked = only(at([bronner, AKZO, reference], 2));
      assert.deepEqual([asked.status === 'resolved', asked.celex, asked.citedIn], [false, undefined, { footnote: 2, agrees: false }], reference);
    }
    // The same parties the other way round are another case.
    const germany = 'Case C-240/90 Germany v Commission, EU:C:1992:408, paragraph 5.';
    assert.equal(only(at([germany, 'Germany v Commission (n 1), para 6.'], 1)).celex, '61990CJ0240');
    for (const notes of [[germany, 'Commission v Germany (n 1), para 6.'], [bronner, 'Mediaprint v Bronner (n 1), para 41.']]) {
      assert.deepEqual([only(at(notes, 1)).status, only(at(notes, 1)).celex], ['unresolved_not_found', undefined], notes[1]);
    }
    // A paper by someone of that name.
    assert.deepEqual(at([bronner, 'Bronner, ‘Essential facilities’ (2001) 22 ECLR 1.', 'Bronner (n 2) 4.'], 2), []);
    // Two cases of that name, and in the second document a number that no longer holds.
    const another = 'Case C-100/99 Maria Bronner v Commission, EU:C:2001:1, paragraph 3.';
    assert.equal(only(at([bronner, another, 'Bronner (n 2), para 4.'], 2)).celex, '61999CJ0100');
    const [asked] = at([bronner, another, AKZO, 'Bronner (n 2), para 4; AKZO (n 1), para 71.'], 3);
    assert.deepEqual([asked.status, asked.candidates?.map((candidate) => candidate.celex)], ['unresolved_ambiguous', ['61997CJ0007', '61999CJ0100']]);
  });

  test('is what a later Ibid. means', () => {
    assert.deepEqual(at([INTEL, AKZO, 'Intel (n 1), para 54.', 'Ibid., para 55.'], 3).map((found) => [found.celex, found.pinpoint?.paragraphs]), [['62014CJ0413', [55]]]);
  });

  test('is settled by the number where two cases have the name', () => {
    const settled = at([INTEL, INTEL_GC, 'Intel (n 2), para 54; Intel (n 1), para 55.'], 2);
    assert.deepEqual(settled.map((found) => [found.celex, found.pinpoint?.paragraphs, found.resolutionMethod]), [['62009TJ0286', [54], 'numbered_footnote'], ['62014CJ0413', [55], 'numbered_footnote']]);
  });

  test('and is a question where the number settles nothing, which says what the number was', () => {
    const asked = (notes: string[], index: number) => { const found = only(at(notes, index)); return [found.status, found.candidates?.length, found.citedIn]; };
    assert.deepEqual(asked([INTEL, INTEL_GC, AKZO, 'Intel (n 3), para 54.'], 3), ['unresolved_ambiguous', 2, { footnote: 3, agrees: false }]);
    assert.deepEqual(asked([`${INTEL} ${INTEL_GC}`, 'Intel (n 1), para 54.'], 1), ['unresolved_ambiguous', 2, { footnote: 1, agrees: true }]);
  });

  test('and a shorter one where the footnote cites some of the cases it can be', () => {
    const appeal = 'Judgment of 24 October 2024, Commission v Intel, C-240/22 P, EU:C:2024:915, paragraph 181.';
    const asked = (notes: string[]) => { const [found] = at(notes, notes.length - 1); return [found.status, found.candidates?.map((candidate) => candidate.celex), found.citedIn]; };
    assert.deepEqual(asked([`${INTEL} ${INTEL_GC}`, appeal, 'Intel (n 1), para 54.']), ['unresolved_ambiguous', ['62014CJ0413', '62009TJ0286'], { footnote: 1, agrees: true }]);
    assert.deepEqual(asked([`${INTEL} ${INTEL_GC}`, appeal, AKZO, 'Intel (n 1), para 54; AKZO (n 2), para 71.']), ['unresolved_ambiguous', ['62014CJ0413', '62009TJ0286', '62022CJ0240'], { footnote: 1, agrees: true, doubt: 'numbers' }]);
  });

  test('is a reference of its own in a footnote that cites a case of that name in full as well', () => {
    // Taken for the full citation's own name, it is dropped, or reported as one footnote 1 does not cite.
    const appeal = 'Judgment of 24 October 2024, Commission v Intel, C-240/22 P, EU:C:2024:915, paragraph 181.';
    const inFull = 'Case C-240/22 P, Commission v Intel, EU:C:2024:915, paragraph 181';
    const again = 'Case C-413/14 P, Intel v Commission, EU:C:2017:632, paragraph 138';
    const short = (note: string) => { const found = at([INTEL, appeal, note], 2); assert.equal(found.length, 2, note); return found.find((citation) => citation.citedIn)!; };
    for (const name of ['Intel', 'Intel v Commission']) {
      for (const note of [`${inFull}; ${name} (n 1), para 54.`, `${name} (n 1), para 54; ${inFull}.`, `${again}; ${name} (n 1), para 54.`, `${name} (n 1), para 54, and ${again}.`]) {
        assert.deepEqual(read(short(note)), ['resolved', '62014CJ0413', [54], { footnote: 1, agrees: true }], note);
      }
    }
    for (const name of ['Intel', 'Commission v Intel']) assert.deepEqual(read(short(`${inFull}; ${name} (n 2), para 54.`)), ['resolved', '62022CJ0240', [54], { footnote: 2, agrees: true }], name);
    for (const note of [`${again}; AG Wahl in Intel (n 1), point 54.`, `AG Wahl in Intel (n 1), point 54; ${inFull}.`]) {
      assert.deepEqual(short(note).candidates?.map((candidate) => candidate.celex), ['62014CC0413', '62014CJ0413'], note);
      assert.deepEqual(short(note).citedIn, { footnote: 1, agrees: true }, note);
    }
    // Beside its own identifier it is that citation, once.
    for (const note of ['Intel (n 1), EU:C:2017:632, para 54.', 'Intel (n 1), Case C-413/14 P, EU:C:2017:632, para 54.', 'Case C-413/14 P, Intel (n 1), EU:C:2017:632, para 54.', 'Case C-413/14 P, Intel v Commission (n 1), EU:C:2017:632, para 54.']) {
      const found = only(at([INTEL, appeal, note], 2));
      assert.deepEqual([found.status, found.celex, found.pinpoint?.paragraphs], ['resolved', '62014CJ0413', [54]], note);
    }
  });

  test('but not by a footnote that is a question itself, though its number is right', () => {
    const appeal = 'Judgment of 24 October 2024, Commission v Intel, C-240/22 P, EU:C:2024:915, paragraph 181.';
    const wahl = 'AG Wahl in Intel (n 1), point 54.';
    const asked = (notes: string[]) => { const [found] = at(notes, notes.length - 1); return [found.status, found.candidates?.map((candidate) => candidate.celex), found.citedIn]; };
    for (const question of ['Intel, para 54.', wahl]) {
      assert.deepEqual(asked([INTEL, INTEL_GC, appeal, question, 'Intel (n 4), para 55.']), ['unresolved_ambiguous', ['62014CJ0413', '62009TJ0286', '62022CJ0240'], { footnote: 4, agrees: true }], question);
    }
    assert.deepEqual(asked([INTEL, appeal, wahl, 'AG Wahl in Intel (n 3), point 55.']), ['unresolved_ambiguous', ['62014CC0413', '62014CJ0413', '62022CC0240', '62022CJ0240'], { footnote: 3, agrees: true }]);
    assert.deepEqual(read(only(at([INTEL, AKZO, wahl, 'Intel (n 3), para 55.'], 3))), ['resolved', '62014CJ0413', [55], { footnote: 3, agrees: true }]);
    // Nor where it cites the other case outright, beside the question; but that question is of no other case.
    const full = { appeal: 'Case C-240/22 P, Commission v Intel, EU:C:2024:915, paragraph 181.', intel: 'Case C-413/14 P, Intel v Commission, EU:C:2017:632, paragraph 138.' };
    const both = ['62014CJ0413', '62022CJ0240'];
    for (const [name, celexes] of [['Intel', both], ['Opinion of Advocate General Wahl in Intel', ['62014CC0413', '62022CC0240']]] as const) {
      assert.deepEqual(asked([INTEL, appeal, `AG Wahl in Intel (n 1), point 54; ${full.appeal}`, `${name} (n 3), para 55.`]), ['unresolved_ambiguous', celexes, { footnote: 3, agrees: true }], name);
    }
    assert.deepEqual(read(only(at([INTEL, appeal, `AG Wahl in Intel (n 1), point 54; ${full.intel}`, 'Intel (n 3), para 55.'], 3))), ['resolved', '62014CJ0413', [55], { footnote: 3, agrees: true }]);
    // The one Opinion cited by that name is in the other case, and was opened as the one footnote 4 has.
    const medina = 'Opinion of Advocate General Medina in Case C-240/22 P, Commission v Intel, point 10.';
    assert.equal(only(at([INTEL, appeal, medina, 'Opinion of the Advocate General in Intel, point 11.'], 3)).celex, '62022CC0240');
    assert.deepEqual(asked([INTEL, appeal, medina, wahl, 'Opinion of AG Wahl in Intel (n 4), point 55.']), ['unresolved_ambiguous', ['62022CC0240', '62014CC0413'], { footnote: 4, agrees: true }]);
    // Least of all by what Ibid proposed there: neither Akzo Nobel is cited in this document.
    assert.equal(only(at([INTEL, 'Akzo Nobel, para. 40.'], 1)).candidates?.length, 2);
    for (const reference of ['Akcros (n 2), para 41.', 'Akzo Nobel (n 2), para 41.']) assert.notEqual(only(at([INTEL, 'Akzo Nobel, para. 40.', reference], 2)).status, 'resolved', reference);
  });

  test('says so where the number is of a footnote that does not cite the case', () => {
    assert.deepEqual(read(only(at([INTEL, AKZO, 'Intel (n 2), para 54.'], 2))), ['resolved', '62014CJ0413', [54], { footnote: 2, agrees: false }]);
    // Its own number and a later one: a conversion that numbers the notes afresh leaves both. What a
    // later footnote cites has not been read, so it is not said to cite something else.
    for (const number of [2, 9]) assert.deepEqual(only(at([INTEL, `Intel (n ${number}), para 54.`], 1)).citedIn, { footnote: number, agrees: false, notAbove: true });
  });

  test('chooses between two cases only while the numbers in the document hold', () => {
    // Converted from PDF, most of the replies number their notes afresh: "European Superleague Company
    // (n 9)" is cited in full in Word's footnote 8. There the number is another footnote's, and the
    // other Intel can be in it.
    const drifted = [INTEL_GC, INTEL, AKZO, 'AKZO (n 4), para 71.', 'Intel (n 2), para 54.'];
    assert.deepEqual(read(only(at(drifted, 3))), ['resolved', '61986CJ0062', [71], { footnote: 4, agrees: false, notAbove: true }]);
    const undecided = (notes: string[], index: number) => { const [found] = at(notes, index); return [found.status, found.celex, found.candidates?.length, found.citedIn]; };
    assert.deepEqual(undecided(drifted, 4), ['unresolved_ambiguous', undefined, 2, { footnote: 2, agrees: true, doubt: 'numbers' }]);
    // The number that shows it can come after the choice: a footnote added at the top of a draft moves them all.
    const moved = [INTEL_GC, INTEL, 'Intel (n 2), para 54.', AKZO, 'AKZO (n 3), para 71.'];
    assert.deepEqual(undecided(moved, 2), ['unresolved_ambiguous', undefined, 2, { footnote: 2, agrees: true, doubt: 'numbers' }]);
    assert.deepEqual(read(only(at([...moved.slice(0, 4), 'AKZO (n 4), para 71.'], 2))), ['resolved', '62014CJ0413', [54], { footnote: 2, agrees: true }]);
    // A paper shows it as well as a case: Colangelo's reply cites back thirty of them, and one case.
    const paper = 'Pinar Akman, ‘Competition Policy in a Globalized, Digitalized Economy’ (2019) 12.';
    const papers = (reference: string) => at([INTEL_GC, INTEL, paper, `Intel (n 2), para 54. ${reference}`], 3).find((found) => found.value === 'Intel')?.status;
    for (const reference of ['See Akman (n 2) 5.', 'Akman, n 1, 5.', 'Although Akman (n 1) disagrees.', 'Akman (n 4) 5.', 'Akman (n 80) 5.']) assert.equal(papers(reference), 'unresolved_ambiguous', reference);
    // Not a title, which is given in other words than the footnote's.
    for (const reference of ['See Akman (n 3) 5.', 'Although Akman (n 3) disagrees.', 'Guidance Paper (n 3) 5.', 'See (n 1).', 'European Commission (n 3) 20.', 'Akman (n 0) 5.']) assert.equal(papers(reference), 'resolved', reference);
  });

  test('is a question where the footnote cites another case by the name the document defines', () => {
    const [found] = at([INTEL_GC, 'Case C-413/14 P Intel v Commission, EU:C:2017:632 (‘Intel’).', 'Intel (n 1), para 54.'], 2);
    assert.deepEqual([found.status, found.candidates?.map((candidate) => candidate.celex), found.citedIn],
      ['unresolved_ambiguous', ['62014CJ0413', '62009TJ0286'], { footnote: 1, agrees: true, doubt: 'definition' }]);
    assert.equal(only(at([INTEL_GC, 'Case C-413/14 P Intel v Commission, EU:C:2017:632 (‘Intel’).', 'Intel (n 2), para 54.'], 2)).celex, '62014CJ0413');
  });

  test('opens no judgment for a paper, a set of guidelines or a page number', () => {
    // From the same reply, and from Colangelo's on the technology transfer rules.
    const guidelines = 'European Commission, Communication from the Commission, “Guidelines on the application of Article 102 of the Treaty on the Functioning of the European Union to abusive exclusionary conduct by dominant undertakings” 2024 (Draft Guidelines) (hereafter DGs) para. 8.';
    const quoted = guidelines.replace('(hereafter DGs)', '(‘DGs’)');
    const cases = 'Case C-170/13, Huawei Technologies Co Ltd v. ZTE Corp, EU:C:2015:477; Case C-240/22 P European Commission v Intel, EU:C:2024:915.';
    for (const reference of ['DGs (n 1) para. 51 (footnotes omitted).', 'Note that the DGs (n 1) define both (para 167).', 'DGs (n 1) at paras 57 and 144(b)(ii).', 'See DGs (n 1) fn 41 and para 57.',
      'European Commission (n 2) 20-21 and 80; Group of Experts on Licensing and Valuation of Standard Essential Patents (n 1) 170.', 'European Commission (n 2) para. 248.',
      'See the discussion in Akman (n 1) 429-432.', 'Guidance Paper (n 1) para. 14.', 'Guidance (n 1) para. 14.', 'See e.g. Call for Evidence (n 1), paragraph 3.', 'Guidelines on Vertical Restraints (n 1), para 14.', 'Draft Guidelines (footnote 1), paragraph 14.',
      // The last words of a title, one of them a party's name.
      'Akman, ‘Competition Policy in a Globalized Economy’ (n 1), para 3.', 'Akman, “Competition Policy in a Globalized Economy” (n 1), para 3.', '‘On the Road from Huawei’ (n 1), para 3.', '“On the Road from Huawei” (n 1), para 3.']) {
      for (const first of [guidelines, quoted]) assert.deepEqual(at([first, cases, reference], 2), [], reference);
    }
  });

  test('nor for a party\'s own paper, or the Commission\'s decision of the same name', () => {
    const meta = 'Case C-252/21 Meta Platforms and Others v Bundeskartellamt, EU:C:2023:537, paragraph 47.';
    const paper = 'Bundeskartellamt, ‘Case summary: Facebook, Exploitative business terms’ (2019).';
    assert.equal(only(at([meta, paper, 'Bundeskartellamt (n 1), para 48.'], 2)).celex, '62021CJ0252');
    for (const reference of ['Bundeskartellamt (n 2) 7.', 'Bundeskartellamt (n 2), para 7.']) assert.deepEqual(at([meta, paper, AKZO, reference], 3), [], reference);
    // By a number that no longer holds it is the case or the paper, and the reviewer is told.
    assert.deepEqual(read(only(at([meta, paper, AKZO, 'Bundeskartellamt (n 3), para 7.'], 3))), ['unresolved_not_found', undefined, [7], { footnote: 3, agrees: false }]);
    const decision = 'Commission Decision of 13 May 2009, Case COMP/C-3/37.990 – Intel, recital 1000.';
    for (const [reference, footnote] of [['Intel (n 2), para 1000.', 2], ['Intel (n 2).', 2], ['Intel (n 3), para 1000.', 3]] as const) {
      const found = only(at([INTEL, decision, AKZO, reference], 3));
      assert.deepEqual([found.status, found.celex, found.candidates, found.citedIn], ['unresolved_not_found', undefined, undefined, { footnote, agrees: false }], reference);
    }
    // A decision is a gap by its own name too, and by the whole of it: "Google Shopping", not "Shopping".
    const shopping = only(at(['Commission Decision of 27 June 2017, Case AT.39740 – Google Search (Shopping), recital 344.', 'Google Shopping (n 1), recital 345.'], 1));
    assert.deepEqual([shopping.value, shopping.status, shopping.citedIn], ['Google Shopping', 'unresolved_not_found', { footnote: 1, agrees: false }]);
  });

  test('nor for a case Ibid does not read, where a number that no longer holds could mean it', () => {
    const court = 'Case T-201/04 Microsoft v Commission, EU:T:2007:289, paragraph 563.';
    const american = 'United States v. Microsoft Corp., 253 F.3d 34 (D.C. Cir. 2001).';
    for (const [reference, footnote] of [['Microsoft (n 2) 58-59.', 2], ['Microsoft (n 3) 58-59.', 3]] as const) {
      const found = only(at([court, american, AKZO, reference], 3));
      assert.deepEqual([found.status, found.celex, found.citedIn], ['unresolved_not_found', undefined, { footnote, agrees: false }], reference);
    }
    assert.equal(only(at([court, american, AKZO, 'Microsoft (n 1), para 563.'], 3)).celex, '62004TJ0201');
    assert.equal(only(at([court, american, AKZO, 'Microsoft v Commission (n 3), para 563.'], 3)).celex, '62004TJ0201');
    // A name with both parties in it is one case's, unless the footnote it names has it for another.
    const spain = 'Case C-240/97 Spain v Commission, EU:C:1999:479, paragraph 80.';
    assert.equal(only(at([spain, AKZO, 'Spain v Commission (n 2), para 81.'], 2)).celex, '61997CJ0240');
    assert.equal(only(at([spain, 'Spain v Commission, a judgment of 2004 on fisheries.', 'Spain v Commission (n 2), para 81.'], 2)).status, 'unresolved_not_found');
    // The case itself, named in passing, is no other.
    for (const passing of ['That was the argument in Microsoft v Commission.', 'As the Commission argued in Commission v Microsoft.']) {
      assert.deepEqual(read(only(at([court, passing, AKZO, 'Microsoft (n 3), para 563.'], 3))), ['resolved', '62004TJ0201', [563], { footnote: 3, agrees: false }], passing);
    }
  });

  test('is not the case of one of its parties', () => {
    // The International Bar Association on the 2024 draft guidelines: "Commission v. Intel, para. 181",
    // which is C-240/22 P, opened the General Court's Intel v Commission at that paragraph.
    const defined = 'Case C-413/14 P Intel v Commission, EU:C:2017:632 (‘Intel’).';
    for (const first of [INTEL, defined]) {
      for (const other of ['Commission v Intel', 'Commission v. Intel', 'AMD v Intel', 'Intel v AMD', 'Commission/Intel']) {
        for (const rest of [' (n 1), para 50.', ', paragraph 50.']) {
          const gap = only(at([first, `${other}${rest}`], 1));
          assert.deepEqual([gap.status.startsWith('unresolved'), gap.celex, gap.pinpoint?.paragraphs], [true, undefined, [50]], `${other}${rest}`);
        }
      }
      for (const same of ['Intel v Commission (n 1), para 50.', 'Intel v European Commission (n 1), para 50.', 'Intel Corp v Commission (n 1), para 50.', 'Intel v. Commission (n 1), para 50.']) {
        assert.deepEqual(read(only(at([first, same], 1))).slice(0, 3), ['resolved', '62014CJ0413', [50]], same);
      }
    }
    // Where the document cites both, each is found by its own name.
    const second = 'Case C-240/22 P European Commission v Intel Corporation, EU:C:2024:915, paragraph 5.';
    assert.equal(only(at([INTEL, second, 'Commission v Intel, paragraph 181.'], 2)).celex, '62022CJ0240');
    assert.equal(only(at([INTEL, second, 'Intel v Commission, paragraph 139.'], 2)).celex, '62014CJ0413');
    // A party can be written in short, and a case defined under a name neither party has.
    const sen = 'Case C-377/20 Servizio Elettrico Nazionale and Others v Autorità Garante della Concorrenza e del Mercato, EU:C:2022:379 (‘SEN’).';
    const facebook = 'Case C-252/21 Meta Platforms and Others v Bundeskartellamt, EU:C:2023:537 (‘Facebook’).';
    for (const [first, reference, celex] of [[sen, 'SEN v AGCM, para. 50.', '62020CJ0377'], [facebook, 'Facebook v Bundeskartellamt, para. 50.', '62021CJ0252'], [defined, 'Intel v EC, para. 50.', '62014CJ0413'], [defined, 'Intel v. Comm’n, para. 50.', '62014CJ0413']]) {
      assert.equal(only(at([first, reference], 1)).celex, celex, reference);
    }
    assert.deepEqual(opened(at([facebook, 'Bundeskartellamt v Facebook, para. 50.'], 1)), [], 'the Bundesgerichtshof’s');
    // And said to be missing, by its whole name and whatever else the sentence cites.
    for (const [reference, name] of [['Case C-413/14 P Intel v Commission, para. 138 and Commission v Intel, para. 181.', 'Commission v Intel'], ['Intel, para. 138 and Commission v. Intel, para. 181.', 'Commission v. Intel'], ['Voir Commission/Intel, point 181.', 'Commission/Intel']]) {
      const gap = at([defined, reference], 1).at(-1)!;
      assert.deepEqual([gap.value, gap.status, gap.pinpoint?.paragraphs], [name, 'unresolved_not_found', [181]], reference);
    }
    // Baker McKenzie on the 2024 draft guidelines: the Commission's decision, which opened the judgment.
    const michelin = 'Case 322/81 Michelin v Commission, EU:C:1983:313, paragraph 57.';
    assert.deepEqual(opened(at([michelin, 'Commission Decision of 7 October 1981 relating to a proceeding under Article 86 of the EEC Treaty (IV.29.491 - Bandengroothandel Frieschebrug BV/NV Nederlandsche Banden-Industrie Michelin), para. 45.'], 1)), []);
    // Joined cases keep a name each, and a party's legal form can stand behind a comma.
    const joined = 'Joined Cases C-403/08 and C-429/08 Football Association Premier League v QC Leisure and Murphy v Media Protection Services, EU:C:2011:631, paragraph 105.';
    for (const same of ['Murphy v Media Protection Services (n 1), para 50.', 'Premier League, Ltd v QC Leisure, para. 50.', 'Premier League v QC Leisure (n 1), para 50.']) {
      assert.equal(only(at([joined, same], 1)).celex, '62008CJ0403', same);
    }
    for (const other of ['QC Leisure v Murphy (n 1), para 50.', 'Media Protection Services v Murphy, para. 50.', 'Commission v Media Protection Services, para. 50.']) {
      assert.deepEqual(opened(at([joined, other], 1)), [], other);
    }
    // Two names side by side are two cases.
    for (const reference of ['Microsoft v Commission and Intel, para. 50.', 'Case C-1/10 Commission v Council and Intel v Commission, para. 50.']) {
      assert.equal(at([INTEL, reference], 1).at(-1)!.celex, '62014CJ0413', reference);
    }
  });

  test('nor the next one of a list, which took the name of the one before it', () => {
    // The International Chamber of Commerce on the 2024 draft guidelines cites two so, and the Opinion
    // in Digital Rights Ireland four. "Commission v Belgium (n 1)" opened Commission v Greece.
    const lists: Array<[string, Array<[string, string]>]> = [
      ['See Cases C-375/04 Commission v Luxembourg, C-376/04 Commission v Belgium and C-475/04 Commission v Greece.',
        [['Commission v Luxembourg', '62004CJ0375'], ['Commission v Belgium', '62004CJ0376'], ['Commission v Greece', '62004CJ0475']]],
      ['Case C-333/21 European Superleague and Case C-377/20 Servizio Elettrico Nazionale, paragraph 45.', [['European Superleague', '62021CJ0333'], ['Servizio Elettrico Nazionale', '62020CJ0377']]],
      ['Case C-52/09, TeliaSonera, Case C-209/10, Post Danmark, and Case C-413/14 P, Intel, paragraph 5.', [['TeliaSonera', '62009CJ0052'], ['Post Danmark', '62010CJ0209'], ['Intel', '62014CJ0413']]],
      ['Case 26/62 Van Gend en Loos and Case 6/64 Costa v ENEL.', [['Van Gend en Loos', '61962CJ0026'], ['Costa v ENEL', '61964CJ0006']]],
      // The name first, and the number after it.
      ['TeliaSonera v Konkurrensverket, C-52/09, Post Danmark v Konkurrencerådet, C-209/10 and Intel v Commission, C-413/14 P.',
        [['TeliaSonera', '62009CJ0052'], ['Post Danmark', '62010CJ0209'], ['Intel', '62014CJ0413']]],
    ];
    for (const [list, cases] of lists) {
      for (const [name, celex] of cases) assert.deepEqual(read(only(at([list, `${name} (n 1), para 6.`], 1))), ['resolved', celex, [6], { footnote: 1, agrees: true }], `${name} in ${list}`);
    }
    // Witt on the same draft, and the ICC again: the name is over where its bracket or its sentence is.
    const names = (text: string) => at([text], 0).map((citation) => citation.caseName);
    assert.deepEqual(names('(T-30/89 Hilti v Commission and T-83/91 Tetra Pak v Commission). The appeal in Google Android was heard.'), ['Hilti v Commission', 'Tetra Pak v Commission']);
    assert.deepEqual(names('Case C-333/21 European Superleague and Case C-377/20 Servizio Elettrico Nazionale. 13 Draft Guidelines, paragraph 8.'), ['European Superleague', 'Servizio Elettrico Nazionale']);
    // With no name of its own it keeps that one, as the appeal in "Case T-286/09 Intel v Commission, C-413/14 P" does.
    assert.equal(only(at(['Case T-286/09 Intel v Commission, C-413/14 P.', 'Intel (n 1), para 6.'], 1)).candidates?.length, 2);
  });

  test('nor the one before the next, where the names of a list come first', () => {
    // CMS on the 2024 draft guidelines, "Post Danmark, C-209/10, Unilever Italia C-680/20, and Intel 2",
    // and BEUC's list: the judgment in Post Danmark was titled "Unilever Italia", and opened for it.
    const lists: Array<[string, Array<[string, string]>]> = [
      ['For example, Post Danmark, C-209/10, Unilever Italia C-680/20, and Intel 2.', [['Unilever Italia', '62010CJ0209']]],
      ['TeliaSonera, C-52/09, Post Danmark, C-209/10, Intel, C-413/14 P.', [['Post Danmark', '62009CJ0052'], ['Intel', '62010CJ0209']]],
      ['This follows from the judgments in Post Danmark v Konkurrencerådet, C-209/10, Intel v Commission, C-413/14 P, and others.', [['Intel', '62010CJ0209']]],
      ['Such as Google Shopping - from Case AT.39740 to Case C-48/22 P, Google Android - from AT. 40099 to Case C-738/22 P, Apple App Store Practices (Music Streaming) - Case AT. 40437, Amazon.',
        [['Google Android', '62022CJ0048'], ['Apple App Store Practices', '62022CJ0738']]],
    ];
    for (const [list, cases] of lists) {
      for (const [name, itsNeighbour] of cases) {
        const [back] = at([list, `${name} (n 1), para 6.`], 1);
        assert.notEqual(back.celex, itsNeighbour, `${name} in ${list}`);
        assert.ok(!(back.candidates ?? []).some((candidate) => candidate.celex === itsNeighbour), `${name} in ${list}`);
      }
    }
    // Nor is what the sentence goes on to say: "Google" was a name for the judgment in Intel.
    const [google] = at(['As the judgment in Intel v Commission, C-413/14 P, Google and Alphabet argued, has settled.', 'Google (n 1), para 6.'], 1);
    assert.notEqual(google.celex, '62014CJ0413');
    // What is no name in front of its number: "Pending" (Opinion of Advocate General Saugmandsgaard Øe in Schrems II), or a court.
    assert.equal(only(at(['Pending Case T-738/16, La Quadrature du Net and Others v Commission (OJ 2017 C 6, p. 39).'], 0)).caseName, 'La Quadrature du Net and Others v Commission');
    for (const court of ['CJEU', 'See CJEU', 'GC', 'EuGH', 'Court of Justice', 'Moreover']) {
      assert.deepEqual(at([`${court}, C-52/09, TeliaSonera, para 28.`], 0).map((citation) => citation.caseName), ['TeliaSonera'], court);
      assert.deepEqual(at([`${court}, C-52/09, TeliaSonera, C-209/10, Post Danmark, para 22.`], 0).map((citation) => citation.caseName), ['TeliaSonera', 'Post Danmark'], court);
    }
  });

  test('is a gap the reviewer can see where nothing in the document has the name', () => {
    const unknown = only(at([AKZO, 'See Hoffmann (n 1), para 89.'], 1));
    assert.deepEqual([unknown.value, ...read(unknown)], ['Hoffmann', 'unresolved_not_found', undefined, [89], { footnote: 1, agrees: false }]);
    // What the footnote says the name is comes before Ibid's own list of cases.
    const [listed] = at(['Bundesgerichtshof, 6 May 2020, KZR 36/17 (FRAND-Einwand), on the Intel licence.', 'Intel (n 1), para 54.'], 1);
    assert.deepEqual([listed.status, listed.candidates], ['unresolved_not_found', undefined]);
    assert.equal(only(at([AKZO, 'Intel (n 1), para 54.'], 1)).status, 'unresolved_ambiguous');
    // Unless it has no more than the name, and Ibid suggested the case there too.
    const suggested = only(at(['Van Gend en Loos, para. 12.', 'Van Gend en Loos (n 1), para 14.'], 1));
    assert.deepEqual([suggested.status, suggested.candidates?.map((candidate) => candidate.celex), suggested.citedIn], ['unconfirmed_suggestion', ['61962CJ0026'], { footnote: 1, agrees: true }]);
  });

  test('takes no number that is not a footnote of the document', () => {
    // A State aid case, a number, and a footnote of the Opinion itself.
    for (const reference of ['Intel, N 5/2008, para 54.', 'Intel, No 5, para 54.', 'Intel, n° 5, para 54.']) assert.deepEqual(opened(at([INTEL, reference], 1)), [], reference);
    const place = at([INTEL, 'Opinion of Advocate General Wahl in Intel v Commission, footnote 5.'], 1);
    assert.ok(place.every((found) => found.citedIn === undefined));
    // Nor the number of a protocol or a question referred, written with an n.
    for (const reference of ['Protocol n 2, para 4.', 'Question n 2, para 5.']) assert.deepEqual(at([INTEL, AKZO, reference], 2), [], reference);
  });

  test('is found by the name given in brackets after the case, with its paragraph behind it', () => {
    // Also from that reply, which names four of its cases so.
    const notes = [
      'as held by the Court of Justice in Case C-413/14 P Intel Corp. v European Commission ECLI:EU:C:2017:632 (Intel I) para. 138.',
      'See most recently Case C-240/22 P Commission v Intel Corporation Inc (Intel II) para. 179.',
      'Intel I (n 1) para. 133. See also Intel II (n 2) paras 176, 177.',
    ];
    assert.deepEqual(at(notes, 2).map(read), [['resolved', '62014CJ0413', [133], { footnote: 1, agrees: true }], ['resolved', '62022CJ0240', [176, 177], { footnote: 2, agrees: true }]]);
    // The same name defined outright later on is the drafter's word, paragraph or no paragraph.
    const later = [...notes.slice(0, 2), 'Case C-240/22 P Commission v Intel Corporation Inc, EU:C:2024:915 (‘Intel II’).', 'This was not argued in Intel II.'];
    assert.deepEqual(at(later, 3).map((found) => [found.status, found.celex]), [['resolved', '62022CJ0240']]);
  });

  test('is found by the name of a case the footnote speaks of, or whose name has a comma in it', () => {
    const notes = [
      'See also e.g., the draft guidelines, para. 69 referring to Case C-680/20 Unilever Italia Mkt. Operations Srl v Autorità Garante della Concorrenza e del Mercato ECLI:EU:C:2023:33, para. 52.',
      'Case C-333/21 European Superleague Company, SL v Fédération internationale de football association (FIFA) and Union of European Football Associations (UEFA) ECLI:EU:C:2023:1011, paras 124 and 131.',
      'Unilever (n 1) para. 37; European Superleague Company (n 2) para. 129.',
    ];
    assert.deepEqual(at(notes, 2).map(read), [['resolved', '62020CJ0680', [37], { footnote: 1, agrees: true }], ['resolved', '62021CJ0333', [129], { footnote: 2, agrees: true }]]);
  });
});
