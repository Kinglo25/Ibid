export type EuSource = 'curia' | 'eur-lex' | 'commission';

/**
 * Only meaningful for `source: 'curia'`. `celex` is always derived as if the
 * citation were the main judgment (CJEU CELEX sectors distinguish judgments,
 * AG opinions, and orders); when context signals it is actually an opinion or
 * an order, that derived CELEX would name the wrong document, so callers must
 * not use it to fetch or link to text and should fall back to the official
 * case-record search instead.
 */
export type CuriaDocumentType = 'judgment' | 'opinion' | 'order';

/**
 * Whether a citation names a document Ibid can actually go and fetch.
 *
 *  - `resolved` — an ECLI, case number, or CELEX is known for this span, either
 *    because the span states it or because the span was resolved back to a full
 *    citation stated earlier in the same document.
 *  - `unresolved_ambiguous` — the span is a short form that matches more than
 *    one candidate authority and the document contains nothing that picks
 *    between them. Deliberately never guessed at: a wrong citation shown with
 *    full confidence is worse than a flagged gap, so this is surfaced for the
 *    lawyer to confirm.
 *  - `unresolved_not_found` — the span reads like a short-form reference (a name
 *    carrying a pinpoint) but nothing in the document, and nothing in the
 *    frequent-case table, matches it.
 *  - `unconfirmed_suggestion` — the document itself says nothing about this span,
 *    but the frequent-case table proposes one authority. That is Ibid asserting
 *    outside knowledge, which is a different thing from reading the document, so
 *    it is offered as a suggestion to confirm rather than presented as
 *    established. The proposal is in `candidates`.
 *
 * Only `resolved` may carry an identifier. Every other status leaves `celex`,
 * `ecli`, and `caseNumber` undefined, so nothing downstream can fetch a document
 * on the strength of a guess — the identifiers live in `candidates` until a
 * person picks one.
 */
export type CitationStatus = 'resolved' | 'unresolved_ambiguous' | 'unresolved_not_found' | 'unconfirmed_suggestion';

/**
 * How a short form was tied back to a full citation, in descending confidence.
 * Absent on a citation that states its own identifier — nothing was resolved.
 * `user_confirmed` is set by the client when a reviewer picks a candidate.
 *
 * The two back-reference methods are positional rather than name-based: they come
 * from where the reference sits, not from what it is called. They carry more
 * warrant than `generated_variant`, not less — `Ibid.` naming the authority cited
 * immediately before it is what the word means, whereas a generated variant rests
 * on a drafter plausibly shortening a case name the way we guessed they would.
 */
export type ResolutionMethod = 'explicit_alias' | 'generated_variant' | 'fallback_table' | 'user_confirmed'
  | 'preceding_citation' | 'numbered_footnote' | 'confirmed_back_reference';

/**
 * The single passage the source adapters narrow a fetched document to. This is
 * deliberately *not* the full pinpoint: a citation to "paras 40–44, 46 and 48"
 * is one retrieval anchored at 40, with the rest reported to the reader through
 * `pinpoint`.
 */
export type CitationLocator = {
  kind: 'point' | 'article' | 'section';
  start: number;
  paragraph?: number;
  /**
   * The lettered point within the article's paragraph: "Article 6(1)(f)" is Article 6,
   * paragraph 1, point (f). An article's alone; a judgment's paragraphs have none.
   */
  point?: string;
  end?: number;
  /**
   * The numbered sections a Commission decision is cited by — `section 9.1.3.3.7`, `Sections
   * 7.5-7.7`, `sections 8.3.4.1 and 8.4.4.1` — as written, since `9.1.3.3.7` is not a number.
   * Set only with `kind: 'section'`, whose `start` is then the leading component.
   */
  sections?: Array<{ from: string; to?: string }>;
};

/**
 * Every paragraph the span actually pinpoints, ranges expanded.
 *
 * `following` is the paragraphs the drafter cited "et seq." — the passage they point the
 * reader to begins there and runs on for as long as the drafter judged it to. Where it ends
 * is not written down, so nothing fetches past the named paragraph on the strength of it;
 * it is kept so the reviewer can be told that what they are shown is where the passage
 * starts, not all of it. It stays in the pane and is not part of any lookup.
 */
export type Pinpoint = { paragraphs: number[]; following?: number[] };

/** One of the authorities a short form could be referring to; only populated for `unresolved_ambiguous`. */
export type CitationCandidate = {
  label: string;
  source: EuSource;
  caseName?: string;
  caseNumber?: string;
  celex?: string;
  ecli?: string;
  /** As on `CitationMatch`: without it, a joined case confirmed by hand opened nothing. */
  alternativeCelexes?: string[];
  documentType?: CuriaDocumentType;
  /** As on `CitationMatch`: without it, nothing held the document opened by hand against its date. */
  statedDate?: string;
};

export type CitationMatch = {
  label: string;
  value: string;
  index: number;
  source: EuSource;
  status: CitationStatus;
  celex?: string;
  /**
   * Other CELEX identifiers naming the same document, to be tried where `celex` turns out
   * to name nothing CELLAR holds.
   *
   * A joined judgment or opinion is one document filed under one of its case numbers, and
   * which one is not derivable — CELLAR holds `62012CJ0293` and has never heard of
   * `62012CJ0594`, though the judgment covers both cases. So where a footnote states the
   * group, every member's CELEX is carried, and the reviewer reads the passage whichever
   * number the drafter happened to put first. These name the *same* document, not a related
   * one: nothing here can substitute another authority for the one cited.
   */
  alternativeCelexes?: string[];
  /**
   * The group's other case numbers, where this citation is a joined case — the fact read
   * from the text, as against the identifiers derived from it in `alternativeCelexes`.
   *
   * A collapsed group reports one citation covering several numbers, so anything counting
   * what a document cites needs to know which numbers this one accounts for. Without it the
   * corpus harness reads `C-121/06 P` in the text, finds no citation carrying it, and calls
   * a correctly collapsed group a missed citation.
   */
  joinedCaseNumbers?: string[];
  /**
   * For a Commission case, the date the footnote gives the decision it cites, as `YYYY-MM-DD`:
   * "EC decision of 24 March 2004, Microsoft, COMP/C-3/37.792" is `2004-03-24`. A case holds
   * many decisions — Microsoft's register lists ten — and the date is the drafter's own word
   * on which one is meant. A date and not the words written, so what crosses the wire is the
   * fact, like the case number, and not a piece of the footnote.
   */
  decisionDate?: string;
  ecli?: string;
  caseNumber?: string;
  caseName?: string;
  documentType?: CuriaDocumentType;
  /**
   * True only when the text itself said so ("Judgment of 14 September 2010",
   * "Opinion of Advocate General …", "Order of …"). `documentType` otherwise
   * falls back to 'judgment', which is the right default for retrieval but is
   * an assumption, not a fact — an ECLI's ordinal segment is a per-court
   * sequential counter and encodes nothing about document type, so it is never
   * used to infer one. Confirmation comes from the source lookup.
   */
  documentTypeStated?: boolean;
  /**
   * The date the footnote gives a court document, as `YYYY-MM-DD`: "Judgment of 26 January
   * 2022, Intel v Commission, T-286/09". A case number can carry more than one judgment, and
   * the date is then the drafter's only word on which. It never leaves the pane, which holds
   * it against the date of the document retrieved.
   *
   * On a short form or a back-reference that writes no date, the one the document last gave
   * the same decision. On a citation in full, this footnote's own or none: the Commission's
   * Intel decision misdates C-202/07 P once, and carried into every later footnote that cites
   * the judgment, the wrong date was reported against citations that gave no date at all.
   */
  statedDate?: string;
  /**
   * True for an authority mentioned inside a "(citing …)" or "(quoting …)" bracket. It is a
   * citation like any other, and it is not what a later `Ibid.` or `supra` means: that is the
   * authority doing the citing. In a document that cites a paper Ibid does not read, "Id. ¶ 26
   * (citing Case C-62/86, AKZO …, ¶ 60)" had the next five footnotes open AKZO.
   */
  parenthetical?: true;
  locator?: CitationLocator;
  pinpoint?: Pinpoint;
  resolutionMethod?: ResolutionMethod;
  candidates?: CitationCandidate[];
  /**
   * Present on a back-reference — `Ibid.`, `Id.`, `supra note 4` — whatever came of it,
   * including when nothing did. `footnote` is the 1-based footnote it was read against,
   * absent only where there was none to read.
   *
   * A consumer needs this marker rather than inferring one from `resolutionMethod`, which
   * says nothing on a reference that did not resolve. What turns on it is scope: a name
   * means the same thing throughout a document, so confirming it once settles every use,
   * whereas `Ibid.` means whatever precedes it and means something different each time it
   * appears. Carrying one reviewer's confirmation across them would be exactly the
   * confidently-wrong citation the rest of this module refuses to produce.
   *
   * `unreadPinpoint` is set where the reference is followed by a number that was not read as a
   * pinpoint — "Ibid. at 12", "Ibid., Rz. 12". It cites a passage of its own, so the earlier
   * footnote's is never shown in its place.
   */
  backReference?: { footnote?: number; unreadPinpoint?: true };
  /**
   * The footnote a short form says its authority was cited in — "Intel v Commission, cited in
   * footnote 2" — and whether that footnote does cite it. Set only where the text names one.
   *
   * The name is what resolves the citation; the number is the drafter's cross-reference, and
   * it goes wrong on its own when footnotes are added or moved. A number pointing at a
   * footnote that cites something else is not a reason to doubt the name, but it is a
   * drafting error the reviewer will want to hear about. `notAbove` is set where the number is of
   * this footnote or a later one, which nothing here has read.
   *
   * On a citation that is not resolved, `agrees` says whether that footnote cites one of the
   * candidates, or several. Where it cites only some of them, those are the ones offered, or `doubt`
   * says why not: the numbers in this document lead to other footnotes than they say, or the
   * document defines the name for another case. `unreadPinpoint` is as above: "Intel (n 5) 54" can
   * be a page of the report, and is not read as paragraph 54.
   */
  citedIn?: { footnote: number; agrees: boolean; notAbove?: true; doubt?: 'numbers' | 'definition'; unreadPinpoint?: true };
  /**
   * Where the footnote contradicts the identifier it gives: a date whose year is not the
   * ECLI's, or a case number of one court beside an ECLI of the other. The identifier is what
   * was retrieved by — an ECLI is the court's own name for the document — so these change
   * nothing about what is shown; they are drafting errors, reported for the reviewer to fix.
   * The Commission's 2026 draft merger guidelines carry nine in 478 footnotes.
   */
  drafting?: DraftingProblem[];
  /**
   * Set on a short form or back-reference left unresolved because what it cites cannot be in
   * the authority its name or position points to: a recital or an article, where the only
   * authority there is a judgment, which has neither. "Intel, recital 920", in a document
   * citing both the General Court's Intel judgment and the Commission's Intel decision, means
   * the decision — and was opened as the judgment's paragraph 920.
   */
  pinpointMismatch?: 'recital' | 'article';
  /**
   * Set on a short form left unresolved because the words before it name a document of the case
   * other than the one this document cites, and which it is cannot be told: "Order of the President
   * of the General Court in Intel v Commission, paragraph 5", where only the judgment is cited. A
   * case can hold several orders, and the General Court's hold no Opinion.
   *
   * With candidates beside it, the words name an Advocate General and no document: see
   * `ADVOCATE_GENERAL_IN`.
   */
  otherDocument?: CuriaDocumentType;
};

export type DraftingProblem =
  | { kind: 'date'; written: string; ecli: string }
  | { kind: 'court'; written: string; ecli: string };

export type CitationContext = CitationMatch & { context: string };

/**
 * A footnote routinely carries several independent authorities separated by a
 * semicolon ("See Akzo Nobel, ECLI:…, para. 40; and Case C-1/10, paras 25–27").
 * Every scan that reaches *outward* from a citation — its pinpoint, its case
 * name, its defined-term parenthetical — is bounded by the segment it sits in,
 * so one authority can never pick up the neighbouring authority's pinpoint. A
 * pinpoint stolen from the next citation in the list is a wrong paragraph shown
 * with full confidence, which is exactly the failure mode this tool exists to
 * prevent.
 */
export function citationSegments(text: string): Array<{ start: number; end: number }> {
  const segments: Array<{ start: number; end: number }> = [];
  let start = 0;
  for (const separator of text.matchAll(/;/g)) {
    const end = separator.index ?? 0;
    segments.push({ start, end });
    start = end + 1;
  }
  segments.push({ start, end: text.length });
  return segments;
}

function segmentAt(segments: Array<{ start: number; end: number }>, index: number): { start: number; end: number } {
  return segments.find((segment) => index >= segment.start && index <= segment.end) ?? segments[segments.length - 1];
}

/**
 * Recognises the common abbreviations and symbols lawyers actually use for a
 * point/paragraph or article locator, not just the spelled-out words — found
 * missing against a real client document: "para. 1(c)", "Art. 8(5)", "§128",
 * "¶87" all went undetected before, each silently losing the locator (the
 * citation itself was still found; only the "jump to the cited point" part
 * failed). "art"/"para" without a period are deliberately not matched, to
 * avoid colliding with the ordinary English/French words. "paras." (plural
 * abbreviation) is also required, not just "para." — found missing against a
 * second real citation ("paras. 35-36"), which silently fell through to no
 * locator at all since neither "para\." nor the spelled-out "paragraphs?"
 * matches it.
 *
 * Plural "paras" is additionally matched without a trailing period at all —
 * unlike singular "para", it is not an ordinary English/French word on its
 * own, and real drafting uses it often ("paras 40-44"). Found missing when a
 * citation's actually-cited range was silently dropped in favour of a later,
 * unrelated "para. 41" mention that happened to carry a period the range
 * didn't — a wrong pinpoint shown with full confidence, not just a missing
 * one.
 *
 * `§§`/`¶¶` (the doubled form conventionally marking a plural reference) are
 * matched as one keyword rather than left to match on the second symbol alone.
 */
/**
 * English and French only, deliberately. Support for the other official languages was
 * built and then removed: the scope is English, with French kept because it predates this
 * work and real client documents are drafted in it. Every extra keyword widens the surface
 * on which a pinpoint can be matched wrongly, and breadth that is not needed buys nothing
 * while costing precision.
 *
 * Bare "para" (no period) stays excluded here even though a mandatory digit follows it — it
 * is an ordinary word, and the scan reaches 160 characters past the citation, so prose could
 * produce a confident wrong paragraph. A missing pinpoint costs a click; a wrong one is
 * what this tool exists to prevent. Directly after the citation it is read, by
 * `ADJACENT_BARE_PARA`, because there it cannot be anything but the citation's paragraph.
 */
const PINPOINT_KEYWORD = String.raw`(?:\b(?:points?|paragraphs?|paras\.?|para\.|pt\.?|articles?|art\.|recitals?|consid[ée]rants?)|§{1,2}|¶{1,2})`;
/** A month as English or French writes it. */
const MONTH = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December|janvier|f[ée]vrier|mars|avril|mai|juin|juillet|ao[ûu]t|septembre|octobre|novembre|d[ée]cembre)`;
/** Or cut short, with its stop or without. */
const SHORT_MONTH = String.raw`(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec|janv|f[ée]vr|avr|juill|d[ée]c)\b\.?`;
/** An English date with the month first, up to its year: "January 26, ", "Jan. 26th ". */
const MONTH_THEN_DAY = String.raw`(?:${MONTH}|${SHORT_MONTH})\s+\d{1,2}(?:st|nd|rd|th)?,?\s+`;
/**
 * A date in every spelling that can only be one day: "26 January 2022", "1er août 2018", "26th of
 * January 2022", "26 Jan. 2022", "January 26, 2022", "26.01.2022". Never "06/12/2017", which is a
 * day in December or in June according to who wrote it.
 *
 * Everything that reads a date reads this. The patterns each had their own, knew the first two
 * spellings alone, and in the others "Opinion of 9.12.2021, Servizio Elettrico Nazionale,
 * C-377/20, point 5" opened point 5 of the judgment, and "paragraph 72, and 09.11.1983, Michelin"
 * cited a paragraph 9.
 */
const WRITTEN_DATE = String.raw`(?:\d{1,2}(?:st|nd|rd|th|er)?\s+(?:of\s+)?(?:${MONTH}|${SHORT_MONTH})\s+\d{4}|${MONTH_THEN_DAY}\d{4}|\d{1,2}\.\s?\d{1,2}\.\s?\d{4})`;
/**
 * Set before a number that would continue a list of paragraphs, where it may instead be the day
 * the next decision was given: "paragraph 149, and 27 April 1994, Almelo" opened AKZO at a
 * paragraph 27 nobody cited, and then at 149. The year is asked for because the patterns ignore
 * case, and "paragraphs 12 and 13 may be read together" would otherwise lose its 13.
 */
const NOT_A_DAY = String.raw`(?!${WRITTEN_DATE}\b)`;
const PINPOINT_RANGE = String.raw`(?:\s*(?:[–—‑-]|\bto\b|à)\s*${NOT_A_DAY}\d+)?`;
/**
 * "et seq." after a paragraph, and the forms it takes: `et seqq.`, `ff.`, and the French
 * `et s.` and `et suiv.`. It has to be part of the list grammar rather than something read
 * afterwards, because it sits *between* the items: "paragraphs 189 et seq., 1324 et seq. and
 * 1398 et seq." was read as paragraph 189 alone, the list stopping at the first "et seq.",
 * and the pane put recital 189 on screen as the whole of what a footnote citing three
 * passages of Tata Steel/thyssenkrupp had cited.
 *
 * The German `f.` is here for the grammar alone. It means the one paragraph following, so
 * "paras 173 f." is 173 and 174 and nothing is left open; see `expandPinpointList`. Only after a
 * space, since a letter against the number belongs to it ("Article 6(1)f."), and never the "f."
 * of a footnote's number: "para. 12 f.n. 3" is paragraph 12.
 */
const FOLLOWING_WORDS = String.raw`(?:\s*(?:\bet\s+seqq?\b\.?|\bet\s+s(?:uiv)?\.|\bff\b\.?)|\s+f\.(?!\s*nn?\b|[a-z]))`;
const PINPOINT_FOLLOWING = `(?:${FOLLOWING_WORDS})?`;
// ", and" as one joiner, not a comma followed by a word the list cannot read: US drafting
// closes a list with a serial comma, and "paras 56, 78, and 88" was read as 56 and 78 — the
// last paragraph dropped without a word (Latham & Watkins, on CD Tondela, C-133/24).
const PINPOINT_JOINER = String.raw`(?:\s*(?:,\s*(?:and|et)\b|,|\band\b|\bet\b|&)\s*${NOT_A_DAY}\d+${PINPOINT_RANGE}${PINPOINT_FOLLOWING})*`;
/**
 * Real pinpoints are lists, not single numbers: "paras 40–44, 46 and 48",
 * "§§ 40-44, 46". Parsing only the first number reports one paragraph as the
 * whole of what the drafter cited, which understates the citation; parsing the
 * list needs its own small grammar — a number, an optional range, joined by
 * commas and/or "and".
 */
const PINPOINT_PATTERN = new RegExp(`${PINPOINT_KEYWORD}\\s*(\\d+(?:\\(\\d+\\))?(?:\\([a-z]{1,3}\\))?${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER})`, 'i');
/**
 * The other half of how legislation is actually cited: the provision comes
 * first and the act follows it ("Article 6(5) of Regulation (EU) 2022/1925",
 * "recital 65 of the DMA"). Only accepted when the "of" runs straight into the
 * citation, so a provision belonging to some earlier act in the same sentence
 * can never be attached to this one.
 */
// "of Council Regulation (EC) No 1/2003", "of Commission Regulation …": the institution
// stands between the "of" and the act's own name.
const PINPOINT_BEFORE = new RegExp(`${PINPOINT_KEYWORD}\\s*(\\d+(?:\\(\\d+\\))?(?:\\([a-z]{1,3}\\))?${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER})\\s*(?:of|de\\s+la|de|du)\\s+(?:the\\s+)?(?:(?:Council|Commission)(?:\\s+(?:Implementing|Delegated))?\\s+)?$`, 'i');
/**
 * Bare "para", taken only where it follows the citation directly: ", para 62", ", at para 62".
 * UK and Brussels drafting writes it without a full stop, and `PINPOINT_KEYWORD` refuses it
 * because the scan reaches 160 characters on, where "para" could be prose. Straight after
 * the citation it can only be the citation's paragraph, so there it is read — and read
 * first, since it is the pinpoint nearest the citation.
 */
const ADJACENT_BARE_PARA = new RegExp(`^[\\s,;:]*(?:at\\s+)?para\\s+(\\d+(?:\\(\\d+\\))?${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER})`, 'i');
/** A pinpoint directly after a name or a bracket, bare "para" included for the same reason. */
const PINPOINT_NEXT = String.raw`\s*,?\s*(?:at\s+)?(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d`;
const PINPOINT_ITEM = /^(\d+)(?:\((\d+)\))?(?:\(([a-z]{1,3})\))?(?:\s*(?:[–—‑-]|\bto\b|à)\s*(\d+))?/i;
/** How far after a citation its pinpoint may begin. */
const PINPOINT_SCAN_WINDOW = 160;
/** How much further one that begins there is read, so that a list which crosses the window's edge is read to its end. */
const PINPOINT_LIST_REACH = 400;
const PINPOINT_BEFORE_WINDOW = 80;

/**
 * The text a pinpoint is read from, never cut inside a number. A match counts only where it begins
 * within the window (see `beginsInWindow`).
 *
 * Cut at the window's edge, "paras 146 f." read as paragraph 146 alone, or 14, or 1, according to
 * the length of the case name before it, and an "Article 82 of the EC Treaty" cut before its "of"
 * was the act's own article 82.
 */
function pinpointWindow(text: string, from: number, limit: number): string {
  let to = Math.min(limit, from + PINPOINT_SCAN_WINDOW + PINPOINT_LIST_REACH);
  while (to < limit && /\d/.test(text[to - 1]) && /\d/.test(text[to])) to += 1;
  return text.slice(from, to);
}

const beginsInWindow = <T extends { index: number }>(match: T | null): T | undefined => (match && match.index < PINPOINT_SCAN_WINDOW ? match : undefined);

/** Guards against a mistyped or malformed range expanding into an absurd list. */
const MAX_RANGE_SPAN = 200;

/** How many articles a Treaty-article range is expanded into before only its ends are reported. */
const TREATY_RANGE_MAX = 12;

/** One item of a pinpoint list: a number, a sub-paragraph or a range, and an "et seq.". */
const PINPOINT_LIST_ITEM = new RegExp(String.raw`(\d+)(?:\((\d+)\))?(?:\s*(?:[–—‑-]|\bto\b|à)\s*(\d+))?(${FOLLOWING_WORDS})?`, 'gi');

/**
 * The number a range ends on. British drafting leaves out the digits the end shares with the start:
 * "938–42" is paragraphs 938 to 942, "171-2" is 171 and 172. Read as they stand, Microsoft was shown
 * at paragraphs 938 and 42 (Werden and others, on the 2024 draft guidelines, who write every range
 * so). Only where a dash was written, and only where the end so completed comes after the start:
 * "115-12" stays the two numbers it is.
 */
function rangeEnd(start: string, end: string, written: string): number {
  const asWritten = Number(end);
  if (end.length >= start.length || asWritten >= Number(start) || !/[–—‑-]/.test(written)) return asWritten;
  const completed = Number(start.slice(0, start.length - end.length) + end);
  return completed > Number(start) && completed - Number(start) <= MAX_RANGE_SPAN ? completed : asWritten;
}

/**
 * The list read item by item rather than split on its joiners, because French "et" is both
 * a joiner ("points 40 et 45") and the start of "et s." — splitting on it left "s." and
 * "seq." as items of their own and lost which paragraph they belonged to.
 */
function expandPinpointList(list: string): Pinpoint {
  const paragraphs: number[] = [];
  const following: number[] = [];
  for (const item of list.matchAll(PINPOINT_LIST_ITEM)) {
    const from = Number(item[1]);
    const to = item[3] ? rangeEnd(item[1], item[3], item[0]) : from;
    const after = item[4]?.trim();
    // Lower case only: "paragraph 12 F. Hoffmann-La Roche" is a party's initial.
    const andTheNext = after === 'f.';
    if (after && after.toLowerCase() !== 'f.') following.push(to);
    if (to < from || to - from > MAX_RANGE_SPAN) {
      paragraphs.push(from);
      if (item[3]) paragraphs.push(to);
      continue;
    }
    for (let paragraph = from; paragraph <= to; paragraph += 1) paragraphs.push(paragraph);
    if (andTheNext) paragraphs.push(to + 1);
  }
  const pinpoint: Pinpoint = { paragraphs: [...new Set(paragraphs)] };
  if (following.length) pinpoint.following = [...new Set(following)];
  return pinpoint;
}

/**
 * Parses the pinpoint that follows a citation, bounded by `limit` — normally
 * the end of the citation's own segment, so a scan never reaches across a
 * semicolon into the next authority's pinpoint.
 */
export type ParsedPinpoint = { locator: CitationLocator; pinpoint?: Pinpoint };

/**
 * `recitals (344) to (350)` read as `recitals 344 to 350`.
 *
 * A Commission decision numbers its recitals in brackets, and cites them — its own and other
 * decisions' — the same way, so "Case AT.39740 – Google Search (Shopping), recital (344)" is
 * how the Commission writes it. The pinpoint grammar reads a bare number, and a bracketed one
 * after "recital" is not the sub-paragraph `(3)` of `Article 2(3)`, so the brackets are taken
 * off where they stand for the recital's own number and nowhere else.
 */
function unbracketRecitals(text: string): string {
  return text.replace(
    /\b(recitals?|consid[ée]rants?)(\s+)((?:\(\d+\)(?:\s*(?:,|and|et|&|to|à|[–—‑-])\s*)?)+)/gi,
    (_, word: string, space: string, list: string) => `${word}${space}${list.replace(/\((\d+)\)/g, '$1')}`,
  );
}

/**
 * A paragraph of the citing document itself: "paragraph 71 above", "point 71 ci-dessus",
 * "paragraph 71 of the present judgment". Not "of this order", which after a citation is as
 * often the order cited: "Case C-275/13, EU:C:2014:2314. At paragraph 23 of this order, …".
 *
 * The General Court refers back to where it first cited a judgment, and then gives the paragraph
 * cited: "Hoffmann-La Roche, paragraph 71 above, paragraph 89". Read as the pinpoint, the first
 * number opened Hoffmann-La Roche at paragraph 71, a place in the judgment doing the citing — 73
 * times in the General Court's Intel judgment alone, with nothing to say so. No comma may stand
 * before the word: "paragraph 38, above" can be paragraph 38 of the judgment cited above.
 */
const OWN_PARAGRAPH = String.raw`(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d+${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER}\s+(?:(?:above|below|ci-dessus|ci-dessous)(?![\p{L}-])|of\s+the\s+present\s+(?:judgment|opinion|order|decision)\b|du\s+pr[ée]sent\s+arr[êe]t(?!\p{L})|des\s+pr[ée]sentes\s+conclusions\b|de\s+la\s+pr[ée]sente\s+(?:ordonnance|d[ée]cision)\b)`;

const OWN_PARAGRAPHS = new RegExp(OWN_PARAGRAPH, 'giu');
const LEADING_OWN_PARAGRAPH = new RegExp(String.raw`^[\s,;:(\[]*${OWN_PARAGRAPH}`, 'iu');

/** The text with every `OWN_PARAGRAPH` blanked out, so that no other position in it moves. */
function withoutOwnParagraphs(text: string): string {
  return text.replace(OWN_PARAGRAPHS, (reference) => ' '.repeat(reference.length));
}

export function parsePinpoint(text: string, index: number, limit = text.length): ParsedPinpoint | undefined {
  const tail = withoutOwnParagraphs(unbracketRecitals(pinpointWindow(text, index, limit)));
  const match = ADJACENT_BARE_PARA.exec(tail) ?? beginsInWindow(PINPOINT_PATTERN.exec(tail));
  if (match && endsOnLetteredNumber(tail, match)) return undefined;
  return fromPinpointMatch(match);
}

/**
 * Whether the list a pinpoint pattern matched stops on a number that carries a letter.
 *
 * `paragraph 1605a` is its own paragraph, inserted between 1605 and 1606 when a decision was
 * amended, and `Article 8a` is its own article. The pattern reads digits only, so it matched
 * `paragraph 1605` and the pane would have put paragraph 1605 on screen as the passage cited —
 * the Commission's 2026 draft merger guidelines cite Orange/MásMóvil this way three times.
 * Refused rather than read, because nothing downstream can locate a lettered paragraph: a
 * missing pinpoint shows the document, a wrong one shows the wrong passage.
 *
 * Lower case and alone, so `Article 101TFEU` written without its space still reads.
 */
function endsOnLetteredNumber(tail: string, match: RegExpExecArray): boolean {
  return /^[a-z](?![A-Za-z])/.test(tail.slice((match.index ?? 0) + match[0].length));
}

/** See `PINPOINT_BEFORE`: the provision-then-act form, e.g. "Article 6(5) of Regulation (EU) 2022/1925". */
export function parsePinpointBefore(text: string, index: number, floor = 0): ParsedPinpoint | undefined {
  const head = text.slice(Math.max(floor, index - PINPOINT_BEFORE_WINDOW), index);
  return fromProvisionBefore(head, PINPOINT_BEFORE.exec(head)) ?? frenchArticleBefore(head);
}

/**
 * A provision before its act, where the last keyword is a paragraph's: "Art. 28 para. 3 GDPR",
 * "Article 6 § 1 of Regulation (EU) 2016/679".
 *
 * The paragraph is the article's. Read by itself it was the act's own, and an act's own numbered
 * passages are its recitals, so the pane put recital 3 on screen as the passage cited. One
 * paragraph narrows the article to it; a list, or one "and following", leaves the article
 * whole, which holds them all — "Art. 6 para. 1 f." is as often Article 6(1)(f). Where several
 * articles have each their paragraph ("Articles 6 para. 1 and 9 para. 2") the first is shown,
 * as it is for any list of articles.
 */
const ARTICLE_THEN_PARAGRAPH = /\b(?:articles?|art\.)\s+(\d+)(?:\((\d+)\))?(?:\(([a-z]{1,3})\))?((?:[\s\d(),§¶&]|\b(?:paras?\b\.?|paragraphs?|points?|pt\b\.?|and|et|ff?\.))*)$/i;

function fromProvisionBefore(head: string, match: RegExpExecArray | null): ParsedPinpoint | undefined {
  const article = match && !/^(?:art|recital|consid)/i.test(match[0]) ? ARTICLE_THEN_PARAGRAPH.exec(head.slice(0, match.index)) : null;
  if (!match || !article) return fromPinpointMatch(match);
  const [, number, ownParagraph, ownPoint, between] = article;
  const direct = /^\s*,?\s*$/.test(between);
  // "Article 102 and paragraph 40 of …": what stands before the paragraph is no article's number.
  if (!direct && !/[\d)]\s*,?\s*$/.test(between)) return fromPinpointMatch(match);
  const cited = PINPOINT_ITEM.exec(match[1].trim());
  const alone = direct && !ownParagraph && cited && !cited[2] && !cited[4] && cited[0].length === match[1].trim().length ? cited : undefined;
  const point = ownPoint ?? alone?.[3];
  return {
    locator: {
      kind: 'article', start: Number(number), paragraph: ownParagraph ? Number(ownParagraph) : alone ? Number(alone[1]) : undefined, end: undefined,
      ...(point ? { point: point.toLowerCase() } : {}),
    },
  };
}

/**
 * Article 94(2) as French writes it: "article 94, paragraphe 2, du RGPD", "l’article 26,
 * paragraphe 4, de la directive 95/46". The paragraph written out between the article and the
 * act lost the article altogether (Schrems II, in French).
 */
const FRENCH_ARTICLE_BEFORE = /\barticles?\s+(\d+)\s*,\s*paragraphes?\s+(\d+)(?:\s*,\s*(?:sous|point)\s+([a-z]{1,3}|\d{1,3})\)?)?\s*,?\s*(?:du|de\s+la|de\s+l['’]|des)\s*$/i;

function frenchArticleBefore(head: string): ParsedPinpoint | undefined {
  const match = FRENCH_ARTICLE_BEFORE.exec(head);
  if (!match) return undefined;
  const point = match[3] && /^[a-z]+$/i.test(match[3]) ? match[3].toLowerCase() : undefined;
  return { locator: { kind: 'article', start: Number(match[1]), paragraph: Number(match[2]), end: undefined, ...(point ? { point } : {}) } };
}

function fromPinpointMatch(match: RegExpExecArray | null | undefined): ParsedPinpoint | undefined {
  if (!match) return undefined;

  const kind: CitationLocator['kind'] = /^(?:articles?|art\.)/i.test(match[0]) ? 'article' : 'point';
  const first = PINPOINT_ITEM.exec(match[1].trim());
  if (!first) return undefined;

  const locator: CitationLocator = {
    kind,
    start: Number(first[1]),
    // A parenthesised number directly after an article number is a paragraph
    // within that article, not a range — "Art. 8(5)" means Article 8,
    // paragraph 5. Without this the excerpt shows the whole article when the
    // lawyer asked for one paragraph of it.
    paragraph: first[2] ? Number(first[2]) : undefined,
    // An article's range is never completed: "Article 45-6" is how a national code numbers one.
    end: first[4] ? (kind === 'point' ? rangeEnd(first[1], first[4], first[0]) : Number(first[4])) : undefined,
  };
  if (kind === 'article' && first[3]) locator.point = first[3].toLowerCase();
  // "Art. 5 f." is Article 5 and the one after it. Shown alone, nothing said that Article 6 was
  // cited too: `following` is a list of paragraphs, and an article has none.
  if (kind === 'article' && /^\d+\s+f\./.test(match[1].trim())) locator.end = locator.start + 1;
  // An article locator's own sub-numbering is already carried by `paragraph`;
  // `pinpoint` is the judgment-paragraph list, so it would be meaningless here.
  return { locator, pinpoint: kind === 'point' ? expandPinpointList(match[1]) : undefined };
}

const CURIA_FOUNDING_YEAR = 1952;

const COMMISSION_NAME_WINDOW = 160;

const SECTION_NUMBER = String.raw`\d+(?:\.\d+)*`;
const SECTION_ITEM = String.raw`${SECTION_NUMBER}(?:\s*[–—‑-]\s*${SECTION_NUMBER})?`;
const SECTION_PINPOINT = new RegExp(
  String.raw`\b(Annex\s+[\w.]+\s*,?\s*)?sections?\s+(${SECTION_ITEM}(?:\s*(?:,|\band\b|\bet\b|&)\s*${SECTION_ITEM})*)`,
  'i',
);

/**
 * A Commission decision cited by its numbered sections rather than its recitals.
 *
 * Merger decisions are structured into numbered sections, and a drafter pointing at an
 * argument rather than a sentence cites the section: 13 of the 385 case pinpoints across the
 * Commission's two 2026 sets of guidelines do, as `section 9.1.3.3.7`, `Sections 7.5-7.7` and
 * `sections 8.3.4.1 and 8.4.4.1`. Read only as far as the next case the text cites, so one
 * case never takes another's section.
 *
 * An annex's section is refused: `Annex 5, Section 6` is section 6 of an annex, and the
 * decision's own section 6 is a different passage that would be shown under it.
 */
function parseSectionPinpoint(own: string): CitationLocator | undefined {
  const window = pinpointWindow(own, 0, own.length);
  const match = beginsInWindow(SECTION_PINPOINT.exec(window));
  // An annex anywhere before the section, not only directly before it: in `Annex A,
  // paragraphs 96-100 and Section 3.1` the section is the annex's as much as the paragraphs are.
  if (!match || match[1] || /\bannex\b/i.test(window.slice(0, match.index))) return undefined;
  const sections = [...match[2].matchAll(new RegExp(String.raw`(${SECTION_NUMBER})(?:\s*[–—‑-]\s*(${SECTION_NUMBER}))?`, 'g'))]
    .map((item) => (item[2] ? { from: item[1], to: item[2] } : { from: item[1] }));
  if (!sections.length) return undefined;
  return { kind: 'section', start: Number(sections[0].from.split('.')[0]), sections };
}

/**
 * The name a citation gives a Commission case, as the drafter wrote it: `Ball/Rexam` in
 * `Case M.7967 – Ball/Rexam, paragraph 12`.
 *
 * Kept because the number is not always right, and the name is the check on it. The
 * Commission's 2026 draft merger guidelines cite `M.7967 – Ball/Rexam`, and M.7967 is Apax
 * Partners / Neuberger Berman / Engineering; Ball/Rexam is M.7567. Five of their 204 case
 * citations carry a number of another case or of none, and every one of them names the case
 * correctly.
 *
 * Read as those guidelines write it, measured across both sets: a dash and the name (460 of
 * 466, one with no space after the dash), or the name straight after the number (5, every one
 * a merger's `Party/Party`, so without a dash a name is only taken where it has a slash). It
 * ends where the citation moves on — a comma or semicolon, a bracket, a full stop ending the
 * sentence, `and Case …`, or the pinpoint.
 */
function commissionCaseName(tail: string): string | undefined {
  const match = /^(?:\s*[–—-]\s*|\s+)([^,;()\n]+?)(?=\s*(?:[,;()\n]|\.(?:\s|$)|$)|\s+(?:and|et)\s+(?:Cases?\b|(?:COMP\/)?(?:AT|SA|M)\.(?:\d|\s\d{5}))|\s+(?:paragraphs?|paras?\.?|recitals?|points?|sections?|footnotes?|considérants?)\b)/i.exec(tail);
  if (!match) return undefined;
  const dashed = /^\s*[–—-]/.test(tail);
  const name = match[1].trim().replace(/\.$/, '');
  if (!/\p{L}/u.test(name) || name.length > 100) return undefined;
  if (!dashed && !name.includes('/')) return undefined;
  return name;
}

/**
 * Case numbers carry a two-digit year with no century marker. The Court has
 * only existed since 1952, so any year up to the current one resolves to this
 * century and any later year must fall in the previous one — there is no
 * real ambiguity within that ~100-year span. Deriving this from the real
 * clock (rather than a fixed cutoff) keeps the resolution correct as time
 * passes, without ever needing to be updated by hand.
 */
export function resolveTwoDigitYear(twoDigitYear: string, referenceYear = new Date().getFullYear()): number {
  const century = referenceYear - (referenceYear % 100);
  const candidate = century + Number(twoDigitYear);
  return candidate > referenceYear ? candidate - 100 : candidate;
}

/**
 * The letters that follow a case number and say what kind of proceeding it is. `P` (appeal) is by
 * far the most common and appears in the everyday form of many leading citations ("C-550/07 P");
 * dropping it silently reports a different-looking case number than the one the drafter wrote.
 * `P`, `PPU` (an urgent reference) and `RX` (a review) are the case itself. The others are decided
 * by a document of their own, filed under the case's number: see `proceedingOf` and `celexForCase`.
 */
const CASE_SUFFIX = String.raw`P\s?\(\s?R\s?\)|P[-‑–](?:R|DEP|REV|OP)|PPU|RX(?:[-‑–]II)?|RENV|DEP|REV|INTP?|OP|P|R`;
/**
 * What shows that the letters are not a suffix: more of a word; "R v Secretary of State" and "P v S",
 * where they are a party ("Case C-5/94 R v MAFF, ex parte Hedley Lomas" is no application for
 * interim measures); "p. 5"; and "op. cit.".
 */
const CASE_SUFFIX_ENDS = String.raw`(?![\w(]|\.?\s+v\.?\s|\s*\(\s*(?:on\s+the\s+application|ex\s+p)|\.\s*\d|\.?\s*cit\b)`;
/**
 * Real documents do not use a plain ASCII hyphen consistently: CURIA's own
 * XHTML renders "C‑131/12" with a non-breaking hyphen (U+2011), and en-dashes
 * turn up wherever a word processor has autocorrected one. Confirmed live
 * against the CELLAR rendering of C-131/12. A pattern accepting only `-` misses
 * the citation entirely, which reads as "no citation in this footnote".
 */
const CASE_HYPHENS = String.raw`[-‑–—]`;
/*
 * A PDF conversion breaks a case number across a line after its hyphen, leaving "C- 265/17",
 * and the number was then not read at all; one space after the hyphen is allowed.
 *
 * The suffix may follow with no space — "C‑413/14P" is common enough in drafts — and then
 * the letter was dropped from the number and read as the start of the case name instead:
 * "P Intel v Commission".
 */
/**
 * Where a court's case number cannot be, however much it looks like one.
 *
 * DG Competition numbered its antitrust files by directorate until 2012 —
 * `COMP/C-3/37.990` is Intel, `COMP/C-3/37.792` Microsoft — and the directorate
 * reads as a case number of the Court: `C-3/37`, a case from 1937, resolved and
 * handed a recital as its paragraph. A court's number is never the middle of a
 * path, and its year is never the front of a decimal, so either is refused.
 */
const NOT_A_CASE_NUMBER_BEFORE = String.raw`(?<!\/)`;
const NOT_A_CASE_NUMBER_AFTER = String.raw`(?!\d|[.,]\d)`;
const CASE_NUMBER_SOURCE = String.raw`${NOT_A_CASE_NUMBER_BEFORE}\b([CT])(?:${CASE_HYPHENS}\s?)?(\d{1,4})\/(\d{2})${NOT_A_CASE_NUMBER_AFTER}(?:\s*(${CASE_SUFFIX})${CASE_SUFFIX_ENDS})?`;
/** The same pattern with no capture groups, so it can be embedded in a larger one. */
const CASE_NUMBER_INLINE = String.raw`${NOT_A_CASE_NUMBER_BEFORE}\b[CT](?:${CASE_HYPHENS}\s?)?\d{1,4}\/\d{2}${NOT_A_CASE_NUMBER_AFTER}(?:\s*(?:${CASE_SUFFIX})${CASE_SUFFIX_ENDS})?`;

// The separator list includes the range forms, because a joined-cases group is routinely
// written as a span rather than a list — "Joined Cases C-87/90 to C-89/90 Verholen and
// Others" is one judgment, and without `to` its endpoints read as two unrelated
// authorities, leaving any `Ibid.` after them ambiguous between a case and its own
// sibling. Found in real Advocate General opinions; the same defect as the parenthetical
// form, in the spelling that carries no shared ECLI to fall back on.
/**
 * The two ways a group joins one member to the next, kept apart because only one of them
 * can follow a party name. A range written as a bare dash — "C-236/08–C-238/08" — joins two
 * numbers directly and nothing else, whereas a word connector is what a name is followed by.
 * Allowed together, the dash lets a name run on into the hyphen of the number after it: the
 * group "C-293/12 and C-594/12" then reads its second member as the name "C" plus the
 * connector "-", and ends mid-identifier.
 */
const GROUP_WORD_CONNECTOR = String.raw`\s*(?:,|and|et|to|à)\s*`;
const GROUP_RANGE_CONNECTOR = String.raw`\s*[-–]\s*`;

/**
 * The party name a member of a joined-cases group may carry before the connector to the
 * next one: "Joined Cases C-293/12 Digital Rights Ireland and C-594/12 Seitlinger and
 * Others" is one judgment, written the way the Court and its Advocates General routinely
 * write it when the members have different parties.
 *
 * Without this the group ends at its first number and every later member is reported as its
 * own authority — and each one then derives a CELEX naming no document at all, because
 * CELLAR files a joined judgment under its lead case number alone. Measured live on
 * 2026-08-25: `62012CJ0594` (Digital Rights Ireland's second number), `62008CJ0237` and
 * `62008CJ0238` (Google France), and `61990CJ0088` and `61990CJ0089` (Verholen) each answer
 * `Resource [system 'celex' - id '…'] not found` in both languages and both formats, while
 * their groups' lead numbers serve the judgment normally.
 *
 * Bounded on every side that could let a group swallow the citation after it: letters only,
 * so it can never contain another case number or a pinpoint; at most six words; and no word
 * that starts a citation of its own. "…C-594/12 Seitlinger and Others, para. 65; Case
 * C-362/14 Schrems" therefore ends where the group really ends.
 */
const GROUP_MEMBER_NAME = String.raw`(?:\s+(?!(?:cases?|affaires?|jointes?|see|voir|cf|judgments?|orders?|opinions?|arr[êe]ts?|ordonnances?|conclusions|paras?|paragraphs?|points?|recitals?)\b)[A-Za-zÀ-ÖØ-öø-ÿ][A-Za-zÀ-ÖØ-öø-ÿ'’&.-]*){1,6}`;
const GROUP_SEPARATOR = String.raw`(?:(?:${GROUP_MEMBER_NAME})?${GROUP_WORD_CONNECTOR}|${GROUP_RANGE_CONNECTOR})`;

/**
 * The "Case" a group sometimes restates in front of its own later members: AG Poiares
 * Maduro's opinion in Digital Rights writes "Joined Cases C‑120/06 P and Case C-121/06 P
 * FIAMM and Others v Council and Commission", which is one judgment saying the word twice.
 *
 * Read only where a connector has just been crossed, which is what keeps it from reaching
 * into the citation *after* a group: "…, para. 65; Case C-362/14 Schrems" puts a pinpoint
 * and a semicolon in the way, and neither is a connector. Without this the group ends at its
 * first member and the second derives `62006CJ0121` — confirmed live on 2026-08-25 to be an
 * identifier CELLAR has never heard of, while the group's lead `62006CJ0120` serves the
 * judgment.
 */
const GROUP_RESTATED_KEYWORD = String.raw`(?:(?:joined\s+)?(?:cases?|affaires?(?:\s+jointes?)?)\s+)?`;
const JOINED_GROUP = new RegExp(
  String.raw`\b(?:joined\s+cases?|affaires?\s+jointes?)\s+((?:${CASE_NUMBER_INLINE}(?:${GROUP_SEPARATOR}${GROUP_RESTATED_KEYWORD})?)+)`,
  'gi',
);

/** Rewrites any accepted spelling of a case number to the single canonical form used as its identity. */
export function normaliseCaseNumber(caseNumber: string): string {
  const match = new RegExp(`^${CASE_NUMBER_SOURCE}$`, 'i').exec(caseNumber.trim());
  if (!match) return caseNumber.trim().toUpperCase();
  const [, court, number, year, suffix] = match;
  return `${court.toUpperCase()}-${number}/${year}${suffix ? ` ${normaliseSuffix(suffix)}` : ''}`;
}

/** `P (R)` as `P(R)`, and any hyphen in `P-R` as the plain one. */
const normaliseSuffix = (suffix: string) => suffix.toUpperCase().replace(/[‑–]/g, '-').replace(/\s+/g, '');

/**
 * The proceeding a case number names beside the case itself, or nothing: `R` for interim measures
 * (`T-201/04 R`, `C-639/23 P(R)`, `C-404/04 P-R`), `RENV`, `DEP`, and so on. `P`, `PPU` and `RX` say
 * how the case came to the Court, and name no other document.
 */
function proceedingOf(caseNumber: string): string | undefined {
  const suffix = new RegExp(`^${CASE_NUMBER_SOURCE}$`, 'i').exec(caseNumber.trim())?.[4];
  const kind = suffix && normaliseSuffix(suffix).replace(/^P(?:-(?=.)|\(R\)$)/, (appeal) => (appeal === 'P(R)' ? 'R' : ''));
  return kind && !/^(?:P|PPU|RX(?:-II)?)$/.test(kind) ? kind : undefined;
}

/** An application for interim measures is decided by an order, whether or not the footnote says so. */
const isInterimMeasures = (caseNumber: string) => proceedingOf(caseNumber) === 'R';

/**
 * A case number identifies the *case*; the CELEX sector identifies which document within
 * it. Confirmed live against CELLAR: `62012CC0131` is Advocate General Jääskinen's opinion
 * in Google Spain and `62014CO0413` is an order in Intel, both fetching normally and both
 * using the same `id="pointN"` paragraph markup as a judgment.
 *
 * This is why an opinion or an order is no longer link-only. The original rule — derive the
 * judgment sector always, then refuse to fetch whenever the citation was not a judgment —
 * was the right call while `CJ` was the only sector derived, since the CELEX would have
 * named a different document. It was a limitation of the derivation, not a fact about what
 * can be retrieved.
 *
 * General Court Advocate General opinions are not derived: they barely exist in practice
 * and no sector for them has been confirmed, so nothing is guessed.
 */
const CELEX_SECTORS: Record<string, Partial<Record<CuriaDocumentType, string>>> = {
  C: { judgment: 'CJ', opinion: 'CC', order: 'CO' },
  T: { judgment: 'TJ', order: 'TO' },
};

/** Exported for direct, deterministic testing of century resolution and the founding-year floor; detectCitations is the intended public entry point. */
export function celexForCase(
  caseNumber: string,
  { documentType = 'judgment', referenceYear, court: statedCourt }: {
    documentType?: CuriaDocumentType;
    referenceYear?: number;
    /**
     * The court an ECLI names, where the citation carries one. It overrides the letter on
     * the case number, which is typed by whoever drafted the footnote and is not always
     * right: this decision cites `C511/24, ECLI:EU:T:2024:431` — a Court of Justice case
     * number against a General Court ECLI. Deriving from the case number gave `62024CJ0511`,
     * which is a real identifier for a different case, so a wrong CELEX here does not fail
     * loudly; it retrieves someone else's judgment and presents it as the source.
     */
    court?: string;
  } = {},
): string | undefined {
  const match = new RegExp(`^${CASE_NUMBER_SOURCE}$`, 'i').exec(caseNumber.trim());
  if (!match) return undefined;
  const [, court, number, twoDigitYear, suffix] = match;
  const year = resolveTwoDigitYear(twoDigitYear, referenceYear);
  if (year < CURIA_FOUNDING_YEAR) return undefined;
  const sector = CELEX_SECTORS[(statedCourt ?? court).toUpperCase()]?.[documentType];
  if (!sector) return undefined;
  const celex = `6${year}${sector}${number.padStart(4, '0')}`;
  // A case sent back after an appeal keeps its number, and the judgment given on it is filed
  // beside the first one with `(01)` after it: `T-286/09 RENV` is `62009TJ0286(01)`, and
  // `62009TJ0286` is the 2014 judgment the Court of Justice set aside. Derived bare, every
  // RENV judgment the Commission's Antin decision cites (T-219/10 RENV, T-399/11 RENV,
  // T-624/15 RENV) named the judgment its own appeal had annulled — measured against
  // CELLAR's declared ECLIs on 24 November 2026. A judgment only: anything else given on a
  // renvoi is numbered among the case's other documents, and which one is not written down.
  const kind = suffix ? proceedingOf(caseNumber) : undefined;
  if (kind === 'RENV') return documentType === 'judgment' ? `${celex}(01)` : undefined;
  // Interim measures are ordered, never adjudged: `T-201/04 R` as a judgment opened the 2007
  // judgment in Microsoft for the order of 2004. The order's own sector is right where a footnote
  // calls it one (measured on seven such cases on 30 December 2026), but not always: `62004TO0201`
  // is the order on the interventions, and the measures are in `(02)`. So it is derived only for a
  // stated order, whose date is then held against the document's.
  if (kind === 'R') return documentType === 'order' ? celex : undefined;
  // Costs, revision, interpretation and opposition are proceedings on a case already decided, under
  // its number, and their documents are filed among its own the same way. No rule says where, so
  // none is guessed: the ECLI, where the footnote gives one, or the CURIA link.
  if (kind) return undefined;
  return celex;
}

/** The CELEX of a citation as `documentTypeNear` read it: an order nobody called one is not derived. */
const celexForStated = (caseNumber: string, { stated, ...options }: { documentType: CuriaDocumentType; stated: boolean; court?: string }) =>
  (isInterimMeasures(caseNumber) && !stated ? undefined : celexForCase(caseNumber, options));

/** The court an ECLI names: `ECLI:EU:T:2024:431` is the General Court, whatever the prose says. */
function courtFromEcli(ecli: string): string | undefined {
  const match = /^ECLI:EU:([A-Z]):/i.exec(ecli);
  return match ? match[1].toUpperCase() : undefined;
}

// French as EUR-Lex prints it: "l’avocat", the typographic apostrophe, and "l’avocate générale";
// "mes conclusions" as well as "ses". Read for the straight apostrophe alone, every French
// citation of an opinion was a judgment, and one without its ECLI opened the judgment.
const OPINION_SIGNAL = /\bopinion of (?:the )?(?:advocate general|AG)\b|\b(?:advocate general|AG)(?:(?:\s+[\p{L}’'-]+){1,3}['’]s|['’]?s?)\s+opinion\b|\bconclusions?\s+de\s+l['’]\s*avocate?\s+g[ée]n[ée]rale?\b|\b(?:mes|ses|nos|leurs)\s+conclusions\b/iu;
/**
 * What can stand before "order" or a small "opinion" that is a document. "The Court established a
 * new legal order in Case 26/62" is none, and derived an order of the Court's for Van Gend en Loos;
 * nor is "a different opinion in Bronner, C-7/97".
 */
const BEFORE_A_DOCUMENT = String.raw`(?<=(?:^\s*|[^\p{L}\d\s]\s*|(?:^|[^\p{L}])(?:[Tt]he|[Aa]n|[Ii]ts|[Hh]is|[Hh]er|[Tt]heir|[Mm]y|s|[Bb]y|[Ii]n|[Tt]o|[Oo]f|[Ss]ee|[Aa]lso|[Aa]nd|[Oo]r|[Cc]f|[Ff]rom|[Ww]ith|[Cc]ompare|[Cc]ontrast|[Ii]nterim|[Mm]easures|[Cc]osts|[Rr]easoned|[Ss]uspension)\s+))`;
/**
 * An opinion that does not name the office. An Advocate General writes "my Opinion in Cartes
 * Bancaires"; everyone else writes "his Opinion in", "her Opinion in", or just "Opinion in". Read
 * for the office alone, one cited that way derived the judgment's CELEX — a well-formed identifier
 * for the very document the citation was distinguishing itself from. Four of these were found by
 * running detection over the Court's own drafting and asking CELLAR what each derived identifier
 * really was.
 *
 * "In my opinion, that follows from Case C-252/21" is the writer's own view, and opened the Opinion
 * for the judgment. So the word has its capital — as every such opinion in the 95 documents read
 * does but one — or is followed by the case it was given in. Never "its": that is the Court's own
 * ("its Opinion 1/20"), a committee's or an authority's.
 */
const OPINION_IN_A_CASE = new RegExp(
  String.raw`\b(?:[Mm]y|[Hh]is|[Hh]er|[Tt]heir)\s+(?:Opinions?\b|opinions?(?=\s+(?:in\s+(?:the\s+)?(?:(?:[Jj]oined\s+)?[Cc]ases?\s|["“‘«]?\p{Lu})|(?:of|dated|delivered)\s+(?:on\s+)?\d)))`
  + String.raw`|\bOpinions?\s+in\s+(?=(?:the\s+)?(?:(?:[Jj]oined\s+)?[Cc]ases?\s|["“‘«]?\p{Lu}))`
  + String.raw`|${BEFORE_A_DOCUMENT}(?<!\b(?:of|reasoned)\s|['’]s\s)opinion\s+in\s+(?=["“‘«]?(?!Cases?\b|Joined\b)\p{Lu})`,
  'u',
);
/**
 * "Opinion of 9 December 2021, Servizio Elettrico Nazionale, C-377/20": an Advocate General's,
 * dated the way a judgment is. Read as a judgment, it opened paragraph 48 of the judgment.
 *
 * Other bodies give opinions too, and none of theirs is a document of the case: "the Commission
 * issued a reasoned opinion of 5 October 2017, which led to Case C-78/18", "the Venice
 * Commission's opinion of 11 December 2017". So it has its capital, no word before it to say
 * whose it is, and straight after the date the case, a pinpoint or the end: all six dated
 * opinions in the 95 documents read are written so. "Opinion 1/15 of 26 July 2017" is the
 * Court's own, and has its number before the "of".
 */
const DATED_OPINION = new RegExp(
  String.raw`(?<=(?:^|[^\p{L}\d\s]|\/\d{2}(?:\s?P)?|:\d+)\s*|\b(?:[Ii]n|[Tt]he|[Aa]n|[Ss]ee|[Aa]lso|[Aa]nd|[Cc]f|[Hh]is|[Hh]er|[Tt]o|[Bb]y|[Ww]ith|[Ff]rom|[Oo]r|[Cc]ompare|[Cc]ontrast)\s+)`
  + String.raw`\bOpinions? (?:of|dated) (?:\d{1,2}\s+\p{L}+\s+\d{4}|${WRITTEN_DATE})`
  + String.raw`(?=\s*(?:$|[.;:)\]]|[,(]?\s*(?:in\s+)?(?:["“‘«]?\p{Lu}|(?:joined\s+)?cases?\b|(?:points?|paras?|paragraphs?)\b)))`,
  'u',
);
const DATED_OPINION_AT = new RegExp(DATED_OPINION.source, 'uy');
/** Whether the "opinion of" a date that starts at `index` is an Advocate General's. */
function isDatedOpinionAt(text: string, index: number): boolean {
  DATED_OPINION_AT.lastIndex = index;
  return DATED_OPINION_AT.test(text);
}
// "Order of the Court" is only one drafting convention; "Order of [date]" — the same
// dating convention "Judgment of [date]" uses — is at least as common and was previously
// unrecognised, so an order cited that way was silently mislabelled as a judgment.
//
// Interim measures are ordered by the President, and that is how they are cited: "Order of
// the President of the General Court of 12 July 2024". Without the office in this pattern
// the citation read as a judgment, the derived CELEX named `TJ` where the document is `TO`,
// and a document CELLAR does hold came back as nothing but a link to the case record.
// "Order in Case C-639/23 P(R)" is the third convention in this one decision, alongside
// "Order of the President of…" and "Order of [date]". A citation is named for its document
// in whatever way the drafter reached for, and each way missed is a whole class of orders
// derived under the judgment sector.
const ORDER_SIGNAL = new RegExp(
  String.raw`\border of (?:the (?:(?:vice-?)?president of the )?(?:court|general court)|\d{1,2}\s+\S+\s+\d{4}|${WRITTEN_DATE})\b`
  + String.raw`|(?<!\b(?:legal|public|that|this|same|chronological|numerical|alphabetical|reverse) )\border in (?:joined )?cases?\b`
  + String.raw`|\bordonnance\s+(?:du\s+(?:vice-)?pr[ée]sident|de\s+la\s+cour|dans\s+l['’]affaire|du\s+\d{1,2})\b`,
  'i',
);
// The affirmative counterpart. It records that the type was *stated*, and it stands in the way
// of a word further off: "judgments of 6 September 2017, Intel, C-413/14 P, contrary to the
// Opinion of Advocate General Wahl" is the judgment.
const JUDGMENT_SIGNAL = new RegExp(
  String.raw`\bjudgments? of (?:the (?:court|general court)|\d{1,2}\s+\S+\s+\d{4}|${WRITTEN_DATE})\b`
  + String.raw`|\bjudgments? in (?:joined )?cases?\b|\barr[êe]t\s+(?:de\s+la\s+cour|du\s+\d{1,2})\b`,
  'i',
);
const DOCUMENT_SIGNALS = ([['opinion', OPINION_SIGNAL], ['opinion', OPINION_IN_A_CASE], ['opinion', DATED_OPINION], ['order', ORDER_SIGNAL], ['judgment', JUDGMENT_SIGNAL]] as const)
  .map(([type, pattern]) => [type, new RegExp(pattern.source, `${pattern.flags}g`)] as const);

/** An EU court or institution named after "the", as against "the Court of Appeal", "the High Court", "le Tribunal de commerce". */
const EU_COURT_AFTER_ARTICLE = new RegExp(
  String.raw`^(?:(?:(?:Vice-?\s?)?Pr[ée]sidente?\s+(?:of\s+(?:the\s+)?|du\s+|de\s+la\s+))?(?:\p{L}+\s+Chamber\s+of\s+the\s+)?`
  + String.raw`(?:General\s+Court|Court(?:\s+of\s+(?:Justice|First\s+Instance))?|Cour(?:\s+de\s+justice)?|Tribunal(?:\s+de\s+premi[èe]re\s+instance)?|Civil\s+Service\s+Tribunal|CJEU|ECJ|CFI|CJUE|CJCE|TUE|TPI(?:CE)?)`
  + String.raw`(?!\p{L}|\s+(?:\p{Lu}|of\s+\p{Lu}|d['’]|de\s+(?:commerce|cassation|grande|\p{Lu})|du\s+travail|(?:supr[êe]me|constitutionnel|administrati|judiciaire|f[ée]d[ée]ral|sup[ée]rieur|cantonal|arbitral)))`
  + String.raw`|(?:Vice-?\s?)?Pr[ée]sidente?(?!\s+(?:of|du|de)\b)|(?:Grand|Full|\p{L}+)\s+Chamber\b|Judge\s+hearing|Registrar|Advocates?[-\s]General|(?:European\s+)?(?:Commission|Council|Parliament|Union)\b|EU\b)`,
  'u',
);
const REST_OF_A_DATE = new RegExp(String.raw`^(?:(?:er)?\s+(?:${MONTH}|${SHORT_MONTH})\s+|\.\s?\d{1,2}\.\s?)\d{4}`, 'i');
/** What follows the date of an order for reference, or of a national court's other decisions. */
const REFERRED_AFTER_DATE = /^[\s,(]*(?:(?:which\s+was|qui\s+(?:a\s+[ée]t[ée]|est))\s+)?(?:received|lodged|registered|referred|parvenue?s?|re[çc]ue?s?|d[ée]pos[ée]e?s?|enregistr[ée]e?s?)(?!\p{L})/iu;
const COURT_AFTER_DATE = /^[\s,(]*(?:(?:made|given|delivered|handed\s+down|issued|adopted|rendue?s?|prononc[ée]e?s?)\s+)?(?:(?:of|by|de|par)\s+)?(?:(?:the|la|le|du)\s+|l['’]\s*)/u;
const NATIONAL_COURT = /^(?:(?:national|referring)\s+court|juridiction\s+(?:nationale|de\s+renvoi)|cour\s+(?:d['’]appel|de\s+cassation|supr[êe]me)|tribunal\s+(?:de\s+(?:commerce|grande\s+instance)|administratif|judiciaire))(?!\p{L})/u;

/**
 * Whether the words of a decision that end at `end` — on its date, or on its court — go on to say
 * that a national court gave it.
 *
 * "By order of 24 March 2021 the Oberlandesgericht Düsseldorf referred the question that became Case
 * C-252/21": the order made the citation one of an order of the Court of Justice, and its date the
 * date of the document cited. Every judgment on a reference opens so ("By order of 31 January 1990,
 * which was received at the Court Registry on 14 February 1990, the Oberlandesgericht Muenchen …").
 */
function isANationalCourts(text: string, end: number): boolean {
  // French signals stop at the day: "ordonnance du 24" of "ordonnance du 24 mars 2021, la Cour de cassation".
  const after = text.slice(end, end + 140).replace(REST_OF_A_DATE, '');
  if (/\bcourt?$/i.test(text.slice(Math.max(0, end - 6), end)) && /^\s+(?:of\s+(?!Justice\b|First\s+Instance\b)\p{Lu}|d['’]appel|de\s+cassation|supr[êe]me)/u.test(after)) return true;
  if (REFERRED_AFTER_DATE.test(after)) return true;
  const article = COURT_AFTER_DATE.exec(after);
  if (!article) return false;
  const named = after.slice(article[0].length);
  if (NATIONAL_COURT.test(named)) return true;
  // "12 June 2014, the Intel judgment" names the decision, and "the Kennel Club v OHIM" the case.
  return /^\p{Lu}/u.test(named) && !EU_COURT_AFTER_ARTICLE.test(named) && !/^(?:(?:\p{Lu}[\p{L}\d’'.-]*|and|of|de|du)\s+){1,6}(?:(?:judgment|order|ruling|decision|opinion|case)\b|v\.?\s)/u.test(named);
}

/** The words in `text` between `from` and `to` that say what kind of court document is meant, in order. */
function documentSignals(text: string, from: number, to: number): Array<{ type: CuriaDocumentType; at: number; end: number }> {
  // Read with a little of what stands on either side, which is where it shows whose opinion it is.
  const lead = Math.max(0, from - 20);
  const window = text.slice(lead, to + 20);
  return DOCUMENT_SIGNALS
    .flatMap(([type, pattern]) => [...window.matchAll(pattern)].map((hit) => ({ type, at: lead + (hit.index ?? 0), end: lead + (hit.index ?? 0) + hit[0].length })))
    .filter((signal) => signal.at >= from && signal.end <= to && (signal.type === 'opinion' || !isANationalCourts(text, signal.end)))
    .sort((a, b) => a.at - b.at);
}

/**
 * Whether a case other than the one being read is named in `text`: an ECLI, or a case number that
 * is not among `own`. Of up to five digits, because Strasbourg's ("no 43509/08") name another
 * court's decision as surely as Luxembourg's do.
 */
function namesAnotherCase(text: string, own: readonly string[]): boolean {
  const known = caseDigits(own);
  return /\b(?:ECLI:)?EU:[CT]:\d/i.test(text) || [...text.matchAll(NUMBER_AND_YEAR)].some((number) => !known.has(number[0]));
}

/** Where a case number that is among `own` is first written in `text`, or `undefined`. */
function ownNumberIn(text: string, own: readonly string[]): number | undefined {
  const known = caseDigits(own);
  return [...text.matchAll(NUMBER_AND_YEAR)].find((number) => known.has(number[0]))?.index;
}

const NUMBER_AND_YEAR = /\b\d{1,5}\/\d{2}(?!\d)/g;
const caseDigits = (numbers: readonly string[]) => new Set(numbers.map((number) => /\d{1,5}\/\d{2}(?!\d)/.exec(number)?.[0]));

/**
 * Where a sentence ends in `text`, or -1.
 *
 * A full stop before a capital is not enough: case names are full of them ("Imperial Chemical
 * Mkt. Operations", "Alpha GmbH & Co. KG", "Intel Corp. v. Commission"). After something that
 * could be an abbreviation, the next word has to be one that opens a sentence.
 */
const OPENS_A_SENTENCE = /^(?:Judgments?|Orders?|Opinions?|Arr[êe]ts?|Ordonnances?|Conclusions|Voir|Le|La|Les|Dans|Par|Compare|Advocates?|Likewise)$/;

/** Where the last sentence of `text` begins. */
function lastSentenceStart(text: string): number {
  let start = 0;
  for (let end = sentenceEndIn(text); end >= 0; end = sentenceEndIn(text.slice(start))) start += end + 1;
  return start;
}

function sentenceEndIn(text: string): number {
  for (const stop of text.matchAll(/([\p{L}\d.’']*)[.!?]["”’')\]]*\s+(?=["“‘'(]?(\p{Lu}[\p{L}’']*))/gu)) {
    const [, before, next] = stop;
    if (/^(?:vs?|c)$/i.test(before) || /^(?:Co|Corp|Inc|Ltd|LLC|KG|GmbH)$/.test(next)) continue;
    const abbreviated = /^(?:\p{L}|etc|.*\.\p{L}+|\p{Lu}\p{Ll}{1,3})$/u.test(before);
    if (abbreviated && !OPENS_A_SENTENCE.test(next) && !SENTENCE_OPENER.test(next)) continue;
    return (stop.index ?? 0) + before.length;
  }
  return -1;
}

/** The next document a footnote moves on to, after the one being read: "…, paragraph 39 and Opinion of Advocate General Kokott in Satakunnan". */
const NEXT_DOCUMENT = /;|\b(?:ECLI:)?EU:[CT]:\d{4}:\d+|\b[CT][-‑–—]?\d{1,4}\/\d{2}(?!\d)|\b(?:and|et)\s+(?:(?:in|dans|the|les|des|aux|joined)\s+)*(?:opinions?|conclusions|orders?|ordonnances?|judgments?|arr[êe]ts?|cases?|affaires?)\b/i;
/**
 * A pinpoint, which is where a citation ends — "paragraph 138, contrary to the Opinion of Advocate
 * General Wahl" — unless it is "point 73 of the Opinion of Advocate General Wahl". Taken whole (a
 * lookahead's match is not gone back into): what follows "points 59 to 62 of my Opinion" is the
 * "of", and "points 59", given up as a match for the shorter one, is followed by none.
 */
const CITED_PASSAGE_SOURCE = String.raw`(?=(?<passage>(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d+${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER}))\k<passage>(?!\s+(?:of|in|de|des|du)\b)`;
const CITED_PASSAGE = new RegExp(CITED_PASSAGE_SOURCE, 'i');
/** "and Case C-62/86", "et dans l'affaire", or a new sentence that opens with "Case". */
const NEXT_CASE_SOURCE = String.raw`(?:\b(?:and|et)|\.)\s+(?:(?:in|dans)\s+)?(?:l['’]\s*|les\s+)?(?:(?:joined\s+)?cases?|affaires?)\b`;
/**
 * The brackets in which a footnote says what its authority cites: "(citing Case C-62/86, AKZO
 * …)", "(quoting …)", "(citant l'affaire …)". See `CitationMatch.parenthetical`. An ordinary
 * "(see Case C-62/86, AKZO …)" is how a footnote cites, and is none of these.
 */
const CITING_BRACKET_SOURCE = String.raw`[(\[]\s*(?:citing|quoting|referring\s+to|(?:as\s+)?(?:cited|quoted)\s+(?:in|by)|citant|cit[ée]e?s?\s+(?:dans|par))(?!\p{L})`;
/** Between a word and a citation, what gives the word to an authority cited by name in between: "Opinion of Advocate General Kokott in British Airways, point 28, and Case C-62/86, AKZO". */
const ANOTHER_AUTHORITY_BETWEEN = new RegExp(String.raw`;|${NEXT_CASE_SOURCE}|${CITING_BRACKET_SOURCE}|${CITED_PASSAGE_SOURCE}\s*,?\s*\b(?:and|et)\b`, 'iu');

const ANOTHER_DATE_LISTED = new RegExp(String.raw`\b(?:and|et)\s+(?:(?:of|du)\s+)?${WRITTEN_DATE}`, 'i');
/** A passage said to be of the document named next: "points 59 to 62 of the" before "Opinion of Advocate General Wahl". */
const PASSAGE_OF = new RegExp(String.raw`(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d+${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER}\s+(?:of|in|de|des|du)\s+(?:the\s+|l['’]\s*|la\s+)?$`, 'i');
/**
 * Whether a word written after a citation is said of it: set off from it by a comma, a bracket or a
 * dash — "C-413/14 P (Opinion of Advocate General Wahl)" — or named as what a passage is of. In
 * "Case C-413/14 P Intel v Commission, contrary to the Opinion of Advocate General Wahl in that
 * case" it is not, and the judgment was opened as the Opinion it departs from.
 */
const saidOfTheCitation = (between: string) => /[,([–—-]\s*(?:the\s+|l['’]\s*)?$/i.test(between) || PASSAGE_OF.test(between);

/**
 * Scans the text immediately around a case citation for wording that
 * identifies it as an Advocate General opinion or a procedural order rather
 * than the judgment itself. Defaults to 'judgment' when no such signal is
 * found — the common case, and the only one for which the derived CELEX
 * reliably names the cited document — but reports whether the text actually
 * said so, so a caller can distinguish a stated type from that default.
 *
 * A word written before the citation is taken first, the nearest of them, and one written after
 * it only where there is none. Each is this citation's only as far as the next authority: the
 * nearest word of any kind on either side used to win, so "Judgment of 11 September 2014,
 * MasterCard, C-382/12 P, para. 166. See also … the Opinion in Google Shopping" opened point 166
 * of MasterCard's Opinion as the passage cited, and "Order … in Case C-137/95 P SPO …; Case
 * C-219/95 P Ferriere Nord" derived an order for Ferriere Nord. `own` is the case numbers the
 * citation is known by, which may stand between its word and itself.
 */
function documentTypeNear(text: string, index: number, matchLength: number, own: readonly string[]): { documentType: CuriaDocumentType; stated: boolean } {
  const before = documentSignals(text, Math.max(0, index - 200), index + matchLength).filter((signal) => signal.at <= index).at(-1);
  if (before) {
    const between = text.slice(before.end, index);
    // "Opinion of Advocate General Wahl, and 3 July 1991, AKZO": the date opens another decision,
    // which one opinion or one order is not.
    const listed = before.type !== 'judgment' && ANOTHER_DATE_LISTED.test(between);
    if (!listed && !ANOTHER_AUTHORITY_BETWEEN.test(between) && sentenceEndIn(between) < 0 && !namesAnotherCase(between, own)) return { documentType: before.type, stated: true };
  }

  const end = index + matchLength;
  const after = text.slice(end, end + 100);
  const stops = [after.search(NEXT_DOCUMENT), withoutOwnParagraphs(after).search(CITED_PASSAGE), sentenceEndIn(after)].filter((stop) => stop >= 0);
  const [next] = documentSignals(text, end, end + Math.min(after.length, ...stops));
  if (next && saidOfTheCitation(text.slice(end, next.at))) return { documentType: next.type, stated: true };
  return { documentType: own.some(isInterimMeasures) ? 'order' : 'judgment', stated: false };
}

function labelForDocumentType(documentType: CuriaDocumentType, defaultLabel: string): string {
  if (documentType === 'opinion') return 'CJEU Advocate General opinion';
  if (documentType === 'order') return 'CJEU order';
  return defaultLabel;
}

/**
 * "Akzo Nobel Chemicals and Akcros Chemicals v Commission" — the party-versus-party
 * name, which is what a drafter actually shortens to when citing the case again.
 * Only these separators are accepted; a bare "c." (French) is too easily an
 * initial or an abbreviation to be worth the false positives.
 */
// Not the "v." of a German judgment's date: "Urt. v. 10.09.2024, C-48/22 P – Google und Alphabet/Kommission".
const PARTY_SEPARATOR = /\s+(?:v\.?(?!\s*\d{1,2}\.\s?(?:\d|\p{L}))|vs\.?|contre)\s+/iu;
const PARTY_SEPARATORS = new RegExp(PARTY_SEPARATOR.source, 'giu');
/** A bracket after a case name that says which formation sat, not what the case is called. */
const COURT_FORMATION = /\b(?:chambers?|chambres?|full\s+court|court|cour|tribunal|pl[ée]ni[èe]re|assembl[ée]e|formation)\b/i;
/** The French form of the separator: `Intel/Commission`, `Commission/Italie`. One slash, between two names. */
const FRENCH_PARTY_SEPARATOR = /(?<=[\p{L}.)])\s?\/\s?(?=\p{Lu})/u;
const FRENCH_PARTY_SEPARATORS = new RegExp(FRENCH_PARTY_SEPARATOR.source, 'gu');
const CASE_GROUP_PREFIX = new RegExp(
  String.raw`^(?:(?:joined\s+)?(?:cases?|affaires?(?:\s+jointes?)?)\s+)?(?:(?:${CASE_NUMBER_INLINE}|\d{1,3}\/\d{2}(?![\d\/])(?:\s*(?:${CASE_SUFFIX})${CASE_SUFFIX_ENDS})?)(?:\s*(?:,|and|et|&|to|à)\s*)?)+(?:\s*[–—-]\s*)?`,
  'i',
);
const DOCUMENT_PREFIX = /^(?:judgments?|orders?|opinions?|arr[êe]ts?|ordonnances?|conclusions)\b/i;
const CITATION_LEAD_IN = /^(?:see(?:\s+also)?|cf\.?|voir|but\s+see|compare|e\.g\.?|accord|in|from)\s+/i;
/**
 * Words that begin a comma-delimited fragment which is structure, not a case
 * name. Kept broad on purpose: registering a non-name as a case name would
 * generate short-form variants that go on to match ordinary prose elsewhere in
 * the document.
 *
 * The signal words at the end are here because `CITATION_LEAD_IN` cannot strip them in
 * this position: it requires trailing whitespace, and a lead-in immediately followed by
 * the pinpoint keyword has none to give ("See paragraph 41 above" leaves the bare word
 * "See"). Found in a real Advocate General opinion, which used that exact sentence three
 * times to cross-refer to its own text and had each one reported as an unidentified
 * authority for the reviewer to go and resolve.
 *
 * Only words that cannot begin a real case name are listed. "Accord" is deliberately
 * absent even though it is a citation signal, because Accord Healthcare is a real
 * litigant — excluding it would lose a genuine case name to spare a rarer false positive.
 */
const NOT_A_CASE_NAME = /^(?:ecli|celex|case|cases|joined|affaire|affaires|judgment|order|opinion|arr[êe]t|ordonnance|conclusions|regulation|directive|decision|d[ée]cision|r[èe]glement|recommendation|article|articles|art|paragraph|paragraphs|para|paras|point|points|recital|annex|chapter|section|title|part|ibid|id|supra|infra|the|this|that|these|those|it|its|at|and|but|for|january|february|march|april|may|june|july|august|september|october|november|december|see|cf|voir|compare|above|below)\b/i;

function looksLikeCaseName(candidate: string): boolean {
  if (candidate.length < 3 || candidate.length > 120) return false;
  // A party that writes its own name in lower case — thyssenkrupp, bpost, eDreams — still
  // names a case where "v" follows it straight away; anywhere else a lower-case start is prose.
  if (!/^[A-ZÀ-Þ]/.test(candidate) && !/^[a-zà-ÿ][\p{L}\d'’&.-]*\s+v\.?\s+[A-ZÀ-Þ]/u.test(candidate)) return false;
  // A bare Roman numeral names no case. Reached through Strasbourg reports cited in EU
  // pleadings — "ECHR 2002-VII, §§ 45 to 48" put a capitalised "VII" in front of a pinpoint,
  // the exact shape of a short-form citation, and reported it as an authority to resolve.
  // Case names *ending* in one ("Michelin II") are untouched: this matches the whole span.
  if (/^[IVXLCDM]+$/.test(candidate)) return false;
  // Nor does a German judgment's date: "Urt. v. 16.09.2008".
  if (/\sv\.\s*\d/.test(candidate)) return false;
  if (DOCUMENT_PREFIX.test(candidate) || NOT_A_CASE_NAME.test(candidate)) return false;
  // "Commission", "Council", a bare Member State: these end hundreds of cases and name
  // none of them. Reached via a real document, where "Akzo Nobel v Commission, para. 40"
  // reported "Commission" as an unidentified authority needing review.
  if (GENERIC_PARTY_NAMES.has(candidate.toLowerCase())) return false;
  return /[A-Za-zÀ-ÿ]{2}/.test(candidate);
}

function tidyCaseName(candidate: string): string {
  return candidate.trim().replace(CITATION_LEAD_IN, '').replace(/[\s,;:.–—-]+$/, '').trim();
}

/**
 * The case name normally sits in the comma-delimited fragment immediately
 * before the identifier ("Judgment of 14 September 2010, Akzo Nobel … v
 * Commission, ECLI:EU:C:2010:512") or immediately after a case number
 * ("Case C-131/12 Google Spain, ECLI:…"). A fragment is only accepted as a name
 * when something corroborates it: a party separator, a case number it directly
 * follows, or a document-type prefix on the fragment before it. A fragment that
 * is merely capitalised is left alone.
 */
/**
 * A citation routinely states its identifiers *between* the name and the ECLI
 * ("…v Commission, C-550/07 P, ECLI:EU:C:2010:512"), so the fragment directly
 * before the identifier is frequently another identifier rather than the name.
 * Those are stepped over rather than treated as the name — and stepping over one
 * is itself corroboration that what precedes it is a case name.
 */
const BARE_IDENTIFIER_FRAGMENT = new RegExp(
  String.raw`^(?:(?:joined\s+)?(?:cases?|affaires?(?:\s+jointes?)?)\s+)?(?:${CASE_NUMBER_INLINE}|\d{1,3}\/\d{2}|(?:ECLI:)?EU:[CT]:\d{4}:\d+)(?:\s*(?:,|and|et|&)\s*(?:${CASE_NUMBER_INLINE}|\d{1,3}\/\d{2}|(?:ECLI:)?EU:[CT]:\d{4}:\d+))*$`,
  'i',
);

/**
 * The lead-in left behind when the scan stops immediately before a case number:
 * "…v Commission, Case T-125/03" cuts at the match, so the fragment in hand is the bare
 * word "Case". Without stepping over it the case name is lost outright — and that shape,
 * name followed by its case number with no ECLI after it, is one of the commonest ways a
 * judgment is cited. It also silently weakened the appeal-versus-first-instance guard,
 * since a citation that registers no name can never reach the name-based merge it exists
 * to protect.
 */
const CASE_KEYWORD_ONLY = /^(?:joined\s+)?(?:cases?|affaires?(?:\s+jointes?)?)$/i;

const CASE_GROUPS = new RegExp(String.raw`\b(?:joined\s+)?(?:cases?|affaires?(?:\s+jointes?)?)\s+(?=${CASE_NUMBER_INLINE}|\d{1,3}\/\d{2}(?![\d\/]))`, 'gi');
/**
 * A piece of a sentence from its last "Case C-209/10" on. What stands between a case's number and
 * its ECLI is its name, and what comes before the number is no part of it: "The DGs refer to Case
 * 75/84 Metro v Commission", "see e.g. Case C-209/10 Post Danmark v Konkurrencerådet" had no name.
 */
const fromItsNumber = (piece: string) => piece.slice([...piece.matchAll(CASE_GROUPS)].at(-1)?.index ?? 0);

const LEGAL_FORM_NEXT = /^\s*(?:S\.?L\.?U?|S\.?A\.?(?:S\.?|R\.?L\.?)?|S\.?p\.?A|S\.?r\.?l|Inc|Ltd|Limited|LLC|LP|plc|Corp|Co|AG|SE|GmbH|KG|N\.?V|B\.?V|A\/?S|AB|Oy|Lda)\.?\s+(?:v\.?|vs\.?|and|&|contre|et)\s/;
const NAME_ONLY = /^(?:(?:[\p{Lu}\d&][\p{L}\d.'’&-]*|and|of|the|for|d[eiu]|de[lrs]|l[ae]s?|et|[ey]|v[ao]n)(?:\s+|$))+$/u;
/**
 * The pieces a sentence's commas, semicolons and brackets cut it into, with a company's legal form
 * left on its name: "European Superleague Company, SL v Fédération internationale de football
 * association" was titled "SL v Fédération …", and nothing found it by its name. Only behind a
 * name: "Judgment of 2 March 2021, AB v Commission" is an anonymised party, whole.
 */
function piecesOf(sentence: string, nameIn: (piece: string) => string): string[] {
  const pieces: string[] = [];
  let start = 0;
  for (const { index, 0: mark } of sentence.matchAll(/[,;(]/g)) {
    if (mark === ',' && LEGAL_FORM_NEXT.test(sentence.slice(index + 1))) {
      const party = nameIn(/[^,;(]*$/.exec(sentence.slice(0, index))![0]);
      if (NAME_ONLY.test(party) && looksLikeCaseName(party) && !COURT_FORMATION.test(party)) continue;
    }
    pieces.push(sentence.slice(start, index));
    start = index + 1;
  }
  return [...pieces, sentence.slice(start)];
}

function caseNameBefore(text: string, index: number, segmentStart: number): string | undefined {
  // A term defined between the case number and the ECLI is not the name: "(6/72, ci-après
  // l’« arrêt Continental Can », EU:C:1973:22)" names its case before the number.
  const reached = text.slice(Math.max(segmentStart, index - 240), index).replace(/[\s,;:]+$/, '')
    .replace(new RegExp(`${DEFINITION_CLAUSE_SOURCE}$`, 'i'), '').replace(/[\s,;:]+$/, '');
  // Nor is it in the sentence before: "Post Danmark I (n 35) para. 22. See also Case 280/08 P
  // Deutsche Telekom v Commission EU:C:2010:603" was one name from "Post Danmark" on (Akman and
  // others, on the 2024 draft guidelines).
  const sentence = reached.slice(lastSentenceStart(reached)).trimStart();
  // "Order of December 9, 2021, Servizio Elettrico Nazionale": the date's comma parts nothing.
  const before = sentence.replace(new RegExp(`\\b${MONTH_THEN_DAY}(?=\\d{4})`, 'gi'), (date) => date.replace(',', ' '));
  // A number cited alone can have its name on either side, and in "Case C-375/04 Commission v
  // Luxembourg and Case C-376/04 Commission v Belgium" the one before it is the other case's.
  const byEcli = /^(?:ECLI:)?EU:/i.test(text.slice(index, index + 8));
  const nameIn = (piece: string) => (byEcli ? tidyCaseName(tidyCaseName(fromItsNumber(piece)).replace(CASE_GROUP_PREFIX, '')) : tidyCaseName(piece));
  const raw = piecesOf(before, nameIn);
  const fragments = raw.map((fragment) => fragment.trim());

  let cursor = fragments.length - 1;
  let steppedOverIdentifier = false;
  while (cursor >= 0 && (!fragments[cursor] || BARE_IDENTIFIER_FRAGMENT.test(fragments[cursor]) || CASE_KEYWORD_ONLY.test(fragments[cursor]))) {
    if (fragments[cursor]) steppedOverIdentifier = true;
    cursor -= 1;
  }
  if (cursor < 0) return undefined;

  // "Google and Alphabet v Commission (Google Android), T-604/18" — the split at the bracket
  // leaves the nickname on its own, and read alone it was the case's name, closing bracket and
  // all. The parties are the name; the nickname is kept with it, because it is what the rest
  // of the document calls the case (see `shortNameVariants`).
  // A bracket naming the formation that sat — "(Grand Chamber)" — is not a nickname, and the
  // parties alone are the name.
  const nickname = /^([^()]+)\)$/.exec(fragments[cursor]);
  // "… v Fédération internationale de football association (FIFA), Union of European Football
  // Associations (UEFA), C-333/21": the last fragment is a party's abbreviation, and the name
  // runs back to the fragment holding the "v". Read alone it titled the judgment "UEFA)".
  if (nickname && cursor > 1 && !PARTY_SEPARATOR.test(fragments[cursor - 1])) {
    for (let at = cursor - 1; at >= Math.max(0, cursor - 6); at -= 1) {
      const parties = nameIn(fragments[at]);
      if (!PARTY_SEPARATOR.test(parties)) continue;
      const from = before.lastIndexOf(parties);
      const to = before.lastIndexOf(fragments[cursor].trim()) + fragments[cursor].trim().length;
      const whole = from >= 0 && to > from ? tidyCaseName(before.slice(from, to)) : '';
      if (whole && looksLikeCaseName(whole)) return whole;
      return looksLikeCaseName(parties) ? parties : undefined;
    }
  }
  if (nickname && cursor > 0) {
    const parties = tidyCaseName(tidyCaseName(fragments[cursor - 1]).replace(CASE_GROUP_PREFIX, ''));
    if (PARTY_SEPARATOR.test(parties) && looksLikeCaseName(parties)) {
      return COURT_FORMATION.test(nickname[1]) ? parties : `${parties} (${nickname[1].trim()})`;
    }
    // A name written without a "v" keeps its bracket as well: "Post Danmark (II), C-23/14" was
    // titled "II)", and "United Brands (Chiquita)" "Chiquita)". Where the fragment before it is
    // not a name — "judgment of 14 September 2022 (Google Android)" — the bracket's content is,
    // without the bracket.
    if (looksLikeCaseName(parties) && !DOCUMENT_PREFIX.test(parties)) {
      return COURT_FORMATION.test(nickname[1]) ? parties : `${parties} (${nickname[1].trim()})`;
    }
    const inner = tidyCaseName(nickname[1]);
    return !COURT_FORMATION.test(inner) && looksLikeCaseName(inner) && !/^[IVX]+$/.test(inner) ? inner : undefined;
  }

  // "LSEGH (Luxembourg) and London Stock Exchange Group Holdings (Italy) v Commission and
  // Others, C-564/22 P": a party whose own name holds brackets is cut at each of them, and the
  // last piece read alone titled the judgment "Italy) v Commission and Others". A piece closing
  // a bracket it did not open is read back to where that bracket was opened.
  const unmatched = (piece: string) => (piece.match(/\)/g)?.length ?? 0) - (piece.match(/\(/g)?.length ?? 0);
  const startOf = (at: number) => raw.slice(0, at).reduce((length, piece) => length + piece.length + 1, 0);
  const end = startOf(cursor) + raw[cursor].length;
  let first = cursor;
  while (unmatched(before.slice(startOf(first), end)) > 0 && first > 0 && cursor - first < 6) first -= 1;
  if (first < cursor && unmatched(before.slice(startOf(first), end)) === 0) fragments[cursor] = before.slice(startOf(first), end).trim();
  const previous = fragments[first - 1] ?? '';
  // "Opinion of Advocate General Jääskinen of 25 June 2013 in Google Spain" — the whole
  // fragment is a document-type preamble, so it is rejected outright as a case name, but
  // what follows the "in" is the case. Without this an opinion carries no case name, and
  // therefore no route to the case number that makes it fetchable. French says it with
  // "dans l'affaire": "Conclusions de l'avocat général Wahl dans l'affaire Intel/Commission".
  const preamble = DOCUMENT_PREFIX.test(tidyCaseName(fragments[cursor]))
    ? /\b(?:in|dans\s+(?:l['’]affaire|les\s+affaires(?:\s+jointes)?))\s+(.+)$/i.exec(fragments[cursor]) : null;
  const stated = preamble ? preamble[1] : fragments[cursor];
  const fragment = tidyCaseName(byEcli && !steppedOverIdentifier ? fromItsNumber(stated) : stated);
  const followsCaseNumber = steppedOverIdentifier || CASE_GROUP_PREFIX.test(fragment);
  const parties = tidyCaseName(fragment.replace(CASE_GROUP_PREFIX, ''));
  // Past the length of a name with every party's abbreviation in brackets, and a name without them.
  const candidate = parties.length > 120 ? tidyCaseName(parties.split('(')[0]) : parties;

  if (!looksLikeCaseName(candidate)) return undefined;
  if (PARTY_SEPARATOR.test(candidate) || followsCaseNumber || preamble || DOCUMENT_PREFIX.test(previous)) return candidate;
  return undefined;
}

/**
 * The rest of a joined-cases group, when the name is being read from after its first case
 * number. "Joined Cases C-236/08 to C-238/08 Google France and Google" states its name once,
 * after the last number — so a group read from its head has to step over the remaining
 * numbers to find it, or it finds nothing and the case goes nameless. Nameless means no
 * short-form variants, so every later "Google France and Google, paragraph 23" in the
 * document stops resolving. Found in AG Jääskinen's opinion in Google Spain.
 */
const GROUP_CONTINUATION = new RegExp(String.raw`^(?:\s*(?:,|and|et|to|à|-|–)\s*${CASE_NUMBER_INLINE})+`, 'i');

function caseNameAfter(text: string, endIndex: number, segmentEnd: number): string | undefined {
  // The group continuation runs first, while its leading separator is still there: a mixed
  // group ("C-49/98, C-50/98, C-52/98 to C-54/98 and C-68/98 to C-71/98") begins with a
  // comma, and stripping punctuation before matching leaves the pattern facing a bare case
  // number it cannot recognise as a continuation.
  const after = text.slice(endIndex, Math.min(segmentEnd, endIndex + 160))
    .replace(GROUP_CONTINUATION, '').replace(/^[\s,:]+/, '');
  // Split on `[` as well as the sentence punctuation: pre-2012 citations carry a European
  // Court Reports reference immediately after the name ("Portakabin [2010] ECR I-6963"),
  // and swallowing it into the name registers the case under a key no later short form can
  // match. Every case name in a pre-2012 document was affected.
  //
  // A case number ends the name for the same reason, and the trailing connector left in
  // front of it goes with it: in a group whose members each carry their own parties —
  // "C-293/12 Digital Rights Ireland and C-594/12 Seitlinger and Others" — the text after
  // the first number runs straight into the next one with no punctuation between them, and
  // taking it whole registered the judgment as "Digital Rights Ireland and C-594/12
  // Seitlinger and Others". A name holding an identifier is a name no short form in the
  // document can ever match, so the case goes unresolvable everywhere it is referred to
  // again.
  // So do the "Case" in front of one, "Case C-333/21 European Superleague and Case C-377/20 …", and
  // the end of the sentence or of the bracket the case is cited in.
  const untilNextNumber = after.split(CASE_GROUPS)[0].split(new RegExp(CASE_NUMBER_INLINE, 'i'))[0];
  const inItsClause = untilNextNumber.split(/[,;([)]|\.\s+(?=\d)/)[0];
  const sentenceEnd = sentenceEndIn(inItsClause);
  const candidate = tidyCaseName((sentenceEnd < 0 ? inItsClause : inItsClause.slice(0, sentenceEnd)).replace(/\s+(?:and|et|&|to|à)\s*$/i, ''));
  return looksLikeCaseName(candidate) ? candidate : undefined;
}

const ANY_CASE_NUMBER = String.raw`(?:${CASE_NUMBER_INLINE}|\b\d{1,3}\/\d{2}(?![\d\/])(?:\s*(?:${CASE_SUFFIX})${CASE_SUFFIX_ENDS})?|\bAT\.?\s?\d{5})`;
const NUMBER_IN_FRONT = new RegExp(String.raw`${ANY_CASE_NUMBER}([\s,:–—-]*)$`, 'i');
/** A name past a comma, with a number of its own next: "C-209/10, Unilever Italia C-680/20". */
const NAME_AND_ITS_NUMBER = new RegExp(String.raw`^\s*,\s*([^,;()]{2,120}?)(?:\s*\([^()]*\))?(\s*,)?[\s–—-]*(?:from\s+)?(?:(?:cases?|affaires?)\s+)?${ANY_CASE_NUMBER}`, 'i');
/** What stands in front of a case number and names no case: "CJEU, C-52/09", "Pending Case T-738/16". */
const NO_CASE_IN_FRONT = /^(?:CJEU|ECJ|CJEC|CFI|GC|GCEU|CJUE|CJCE|TUE|TPI(?:CE)?|EuGH?)$|\b(?:cases?|affaires?)$/i;

/** The name a case number has in front of it: "TeliaSonera, C-52/09", "the judgment in Intel v Commission (C-413/14 P". */
function nameInFront(text: string, index: number, floor: number): { name: string; at: number } | undefined {
  const from = Math.max(floor, index - 200);
  const found = NAME_IN_FRONT.exec(text.slice(from, index));
  const name = tidyCaseName(found?.[1] ?? '');
  if (!found || !looksLikeCaseName(name) || NO_CASE_IN_FRONT.test(name) || SENTENCE_OPENER.test(name) || COURT_FORMATION.test(name)) return undefined;
  return { name, at: from + found.index };
}

/**
 * Whether the name that begins at `at` is the one of the case number in front of it: "C-375/04
 * Commission v Luxembourg, C-376/04 …". Between commas it can be either's, and what stands in front
 * of the list's first number says which way round it is written: "Case C-52/09, TeliaSonera, Case
 * C-209/10, Post Danmark", or "TeliaSonera, C-52/09, Post Danmark, C-209/10".
 */
function isOfTheNumberInFront(text: string, at: number, floor: number): boolean {
  const from = Math.max(floor, at - 40);
  const number = at < floor ? null : NUMBER_IN_FRONT.exec(text.slice(from, at));
  if (!number) return false;
  const itsOwn = number[1].includes(',') ? nameInFront(text, from + number.index, floor) : undefined;
  return !itsOwn || isOfTheNumberInFront(text, itsOwn.at, floor);
}

/** The name of a case cited by its number alone, which stands on either side of it. */
function caseNameBeside(text: string, index: number, end: number, segment: { start: number; end: number }): string | undefined {
  const before = caseNameBefore(text, index, segment.start);
  const after = caseNameAfter(text, end, segment.end);
  if (!after) return before;
  if (before) return isOfTheNumberInFront(text, text.lastIndexOf(before, index), segment.start) ? after : before;
  const next = NAME_AND_ITS_NUMBER.exec(text.slice(end, segment.end).replace(GROUP_CONTINUATION, ''));
  const hasItsOwn = next !== null && after.startsWith(tidyCaseName(next[1]));
  if (hasItsOwn && !next[2]) return undefined;
  if (isOfTheNumberInFront(text, text.indexOf(after, end), segment.start)) return after;
  // "the judgment in Intel v Commission, C-413/14 P, Google and Alphabet argued": the parties are in front.
  return hasItsOwn || partiesOf(nameInFront(text, index, segment.start)?.name).length ? undefined : after;
}

// English and French only — see PINPOINT_KEYWORD for why the other official languages were
// removed rather than kept.
const DIRECTIVE_WORDS = /directive/i;
const REGULATION_WORDS = /regulation|règlement/i;
const RECOMMENDATION_WORDS = /recommendation|recommandation/i;
const ACT_KEYWORDS = 'Directive|Regulation|Règlement|Decision|Décision|Recommendation|Recommandation';

/**
 * The letter a kind of act has in its CELEX. Confirmed live: recommendations use 'H' (e.g.
 * 32003H0361 resolves; the 'D' used for decisions 404s for the same number/year).
 */
const actSector = (kind: string): string => (DIRECTIVE_WORDS.test(kind) ? 'L' : REGULATION_WORDS.test(kind) ? 'R'
  : RECOMMENDATION_WORDS.test(kind) ? 'H' : 'D');

const celexForAct = (kind: string, year: string, number: string): string => `3${year}${actSector(kind)}${number.padStart(4, '0')}`;

const TREATY_CELEX_YEAR = '2016';

/**
 * Individual treaty articles carry their own dedicated CELEX identifier,
 * distinct from the whole-treaty document — confirmed live: `12016E101`
 * (TFEU Article 101), `12016M006` (TEU Article 6), and `12016P047` (Charter
 * Article 47) each resolve to a small single-article document, using the
 * exact same "Article N" heading and "N.   text" paragraph markup as
 * ordinary legislation, so the existing extraction machinery applies
 * unchanged. This matters because the whole-treaty CELEX (`12016E` etc.) was
 * tried first and turned out to be a dead end: CELLAR splits it across
 * several undiscoverable parts, and the part a plain fetch returns is only
 * the table of contents and protocols — not the article text at all.
 * '2016' is the year of the current consolidated republication (OJ C 202,
 * 7.6.2016, after Croatia's accession) — still the version in force.
 */
/** How a Treaty is named in a citation: its short form in either language, or the Charter's. */
const TREATY_NAMES = String.raw`TFEU|TFUE|TEU|TUE|CFR|CDFUE|Charter(?:\s+of\s+Fundamental\s+Rights)?|Charte(?:\s+des\s+droits\s+fondamentaux)?`;

/**
 * A Treaty is named in a citation by its short form or by its full title, and the rest of
 * this module only ever needs to know which of the three it is.
 */
function treatyCode(treaty: string): string {
  if (/^(?:TFEU|TFUE|Treaty\s+on\s+the\s+Functioning)/i.test(treaty)) return 'TFEU';
  if (/^(?:TEU|TUE|Treaty\s+on\s+European)/i.test(treaty)) return 'TEU';
  return treaty;
}

const treatyArticleLabel = (treaty: string): string => {
  const code = treatyCode(treaty);
  return code === 'TFEU' ? 'TFEU article' : code === 'TEU' ? 'TEU article' : 'Charter article';
};

/**
 * How an article is written where the citation did not write it out: one of several in a list,
 * or one of the articles a range names. The Treaty keeps the preposition its own name takes.
 */
const treatyArticleValue = (written: string, treaty: string): string => {
  const code = treatyCode(treaty);
  const named = /^Charter\b/i.test(code) ? `of the ${code}` : /^Charte\b/i.test(code) ? `de la ${code}` : code;
  return `Article ${written} ${named}`;
};

function celexForTreatyArticle(treaty: string, articleNumber: string): string {
  const docType = /^(?:TFEU|TFUE)$/i.test(treaty) ? 'E' : /^(?:TEU|TUE)$/i.test(treaty) ? 'M' : 'P';
  return `1${TREATY_CELEX_YEAR}${docType}${articleNumber.padStart(3, '0')}`;
}

/**
 * EU acts are cited in two numbering conventions, and regulations reverse the
 * number order relative to directives/decisions within the pre-2015 one:
 *  - Pre-2015 directives/decisions: year/number with a trailing sector suffix
 *    ("Directive 2002/58/EC").
 *  - Pre-2015 regulations: number/year, marked by a literal "No" — with or
 *    without the sector bracket ("Regulation (EC) No 1049/2001", or just
 *    "Regulation No 1049/2001").
 *  - Post-2015, all act types: year/number, with or without the leading
 *    bracket and no trailing suffix ("Regulation (EU) 2016/679", or the
 *    bracket dropped in an informal short form — "Implementing Regulation
 *    2023/814" is a real citation confirmed against a live document; the
 *    keyword plus an unambiguous 4-digit year is enough on its own).
 * The keyword itself (Directive/Regulation/etc.) is what rules out a bare
 * pair of numbers being mistaken for a citation — the bracket is only needed
 * to disambiguate the "No" case above, which reverses the number order.
 *
 * Four digits are not a year on that account alone. The merger guidelines cite
 * `Council Regulation 4064/89` — the 1989 Merger Regulation, number 4064, with
 * no "No" — and reading the first number as the year produced `34064R0089`,
 * reported as resolved. So a year has to be one an act could carry, and a
 * regulation's year comes first only in the convention that began in 2015:
 * before it the number led, so `Regulation 1998/2006` — the de minimis
 * regulation of 2006 — must not be read as a regulation of 1998, which would
 * be another document entirely. Neither is reported at all (see "known detection gaps" in the
 * tests): with no "No" and no suffix to say which number is the year, it is not guessed at. A
 * two-digit year is read only where one of them does — see `twoDigitActYear`.
 */
const FIRST_ACT_YEAR = 1952;
const CURRENT_CONVENTION_FROM = 2015;

/**
 * The two-digit year of an act adopted before 1999, as a year, or nothing.
 *
 * Until the end of 1998 an act's year was written in two digits — `Directive 95/46/EC`,
 * `Regulation (EEC) No 4064/89` — and all of them are this century's predecessor: the first
 * acts date from 1958 and the four-digit form began in 1999. Read only where the text itself
 * says which number is the year, which is the suffix after a directive's or decision's
 * numbers (year first) or the "No" before a regulation's (year second); a bare `4064/89` says
 * neither, and stays unread.
 */
function twoDigitActYear(value: string): string | undefined {
  if (!/^\d{2}$/.test(value)) return undefined;
  const year = 1900 + Number(value);
  return year >= 1958 && year <= 1998 ? String(year) : undefined;
}

/**
 * The year of a regulation cited with its bracket but without the "No", where the bracket
 * says its number came first; or nothing.
 *
 * A bracket dates a regulation even where the "No" that marks the number-first order is left
 * out — `Regulation (EC) 1/2003`, `Commission Regulation (EC) 773/2004`, the Commission's own
 * reports writing them so, and practitioners more often than not. `(EC)` and `(EEC)` ended with
 * the Lisbon Treaty in 2009, so a regulation bracketed with either was numbered before its
 * year, whatever the drafter left out: `(EC) 1998/2006` is the de minimis regulation of 2006,
 * not a regulation of 1998. `(EU)` spans both conventions, so only a year it could still have
 * carried number-first — 2009 to 2014 — is read second; from 2015 the year leads, and that is
 * the reading below this one.
 */
function bracketedRegulationYear(bracket: string, second: string): string | undefined {
  const eu = /^(?:EU|UE)$/i.test(bracket);
  if (second.length === 4) {
    const year = Number(second);
    return year >= (eu ? 2009 : FIRST_ACT_YEAR) && year < (eu ? CURRENT_CONVENTION_FROM : 2010) ? second : undefined;
  }
  // `Regulation (EEC) 4064/89`: a two-digit year after an `(EEC)` regulation's number is its year.
  return eu ? undefined : twoDigitActYear(second);
}

function parseActNumbers(kind: string, hasSuffix: boolean, hasNo: boolean, first: string, second: string, bracket?: string): { year: string; number: string } | undefined {
  const isYear = (value: string, from = FIRST_ACT_YEAR) =>
    value.length === 4 && Number(value) >= from && Number(value) <= new Date().getFullYear();
  if (hasSuffix && hasNo) return isYear(first) ? { year: first, number: second } : undefined;
  if (hasSuffix) {
    if (isYear(first)) return { year: first, number: second };
    const old = twoDigitActYear(first);
    return old ? { year: old, number: second } : undefined;
  }
  if (hasNo) {
    if (isYear(second)) return { year: second, number: first };
    const old = twoDigitActYear(second);
    return old ? { year: old, number: first } : undefined;
  }
  const from = REGULATION_WORDS.test(kind) ? CURRENT_CONVENTION_FROM : FIRST_ACT_YEAR;
  if (isYear(first, from)) return { year: first, number: second };
  const dated = bracket && REGULATION_WORDS.test(kind) ? bracketedRegulationYear(bracket, second) : undefined;
  if (dated) return { year: dated, number: first };
  // With neither a bracket nor "No" to say which convention it is, the numbers can still say
  // it themselves: where the first cannot be a year and the second can, it is the older
  // convention, the number before the year. "Regulation 1/2003" is how practitioners write the
  // Council regulation that governs antitrust procedure — the City of London Law Society's
  // reply quotes its Article 2 that way — and it was read as no citation at all.
  //
  // Refused where both numbers could be a year, as in "Regulation 2003/2004": the shape then
  // does not say which of the two it is, and guessing would name a different act. And only
  // where no bracket was written, because a bracket is information: `(EU)` says the act is of
  // 2009 or later, so "Regulation (EU) 999/2008" is a contradiction rather than a citation and
  // stays refused — reading it the older way here would resolve it to some other regulation.
  if (!bracket && !isYear(first) && isYear(second)) return { year: second, number: first };
  return undefined;
}

/** Detects EU legal references and attaches the official-source identifier where it can be derived safely. */
/**
 * Where the next authority begins: another Commission case, a court citation, or an act.
 *
 * Built here rather than beside `SECTION_PINPOINT` because the patterns it is made of are
 * declared further down the module than that.
 */
const NEXT_AUTHORITY = new RegExp(
  String.raw`\b(?:COMP\/)?(?:AT|SA|M)[.:]\s?\d{3,6}\b|\b(?:COMP|IV)\/(?:[A-H]-?\d\/)?\d{2}\.\d{3}(?![\d.])|${CASE_NUMBER_INLINE}|\b(?:ECLI:)?EU:[CT]:\d{4}:\d+\b|\b(?:${ACT_KEYWORDS})\s*(?:\((?:EU|EC|CE|EEC|UE|CEE)\)\s*)?(?:No\.?\s*)?\d{1,4}\/\d{1,4}`,
  'i',
);

/**
 * The part of a footnote that belongs to one Commission case: from its number to wherever the
 * next authority starts, with the parentheses that qualify it blanked out.
 *
 * Both halves were found in the Commission's 2026 draft merger guidelines, and both put a
 * passage the drafter never cited on screen under a case they did cite.
 *
 * `Case M.7278 – General Electric/Alstom (…), Section 8.7.3 and Case M.11177 – Pfizer/Seagen,
 * paragraph 183.` A footnote holding no semicolon is one segment, so GE/Alstom's scan ran on
 * into Pfizer/Seagen's `paragraph 183` and took it, before its own section was ever read.
 * The section reader already stopped at the next case; the paragraph reader did not.
 *
 * `Case M.1616 – BSCH/Champalimaud (Article 21(3) decision of 20.07.1999), paragraphs 65-67.`
 * The parenthesis says which of the case's decisions is meant, and `Article 21(3)` in it is
 * the Merger Regulation's — but it was the first locator after the number, so the decision
 * was to be searched for an Article 21(3) and the paragraphs cited were dropped. A
 * parenthesis after a case describes the case: its sector, its date, its kind of decision.
 * Blanked rather than cut out, so every index inside the tail stays the index it was.
 */
function commissionCaseTail(text: string, from: number, limit: number): string {
  // A recital's own bracketed number is the pinpoint, not an aside, so it is unbracketed before
  // the asides are blanked. `(344)` would otherwise go with them.
  const rest = unbracketRecitals(text.slice(from, limit));
  const next = rest.search(NEXT_AUTHORITY);
  const own = next >= 0 ? rest.slice(0, next) : rest;
  let depth = 0;
  let blanked = '';
  for (const character of own) {
    if (character === '(') depth += 1;
    blanked += depth > 0 ? ' ' : character;
    if (character === ')' && depth > 0) depth -= 1;
  }
  // And no further than the sentence: `Case M.567 – Lyonnaise des Eaux / Northumbrian Water.
  // The application of Article 21 EUMR has also been considered …` gave the 1995 decision the
  // Merger Regulation's Article 21. Read after the blanking, so a date inside a parenthesis
  // (`decision of 20.07.1999`) does not end it. The full stop is kept, because it can be the
  // pinpoint's own: "recitals 344 f. See also Case M.8084" is recitals 344 and 345.
  const sentence = blanked.search(new RegExp(SENTENCE_BREAK.source));
  return sentence >= 0 ? blanked.slice(0, sentence + 1) : blanked;
}


const DECISION_MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  janvier: 1, 'février': 2, fevrier: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, 'août': 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, 'décembre': 12, decembre: 12,
};

/** The day a `WRITTEN_DATE` names, as `YYYY-MM-DD`, or nothing where there is no such day. */
function isoDate(written: string | undefined): string | undefined {
  const [first, ...rest] = written?.match(/\d+/g) ?? [];
  const word = written && /\p{L}{3,}/u.exec(written)?.[0].toLowerCase();
  const month = word ? DECISION_MONTHS[Object.keys(DECISION_MONTHS).find((name) => name.startsWith(word)) ?? ''] : Number(rest[0]);
  const [day, year] = [Number(first), rest.at(-1)];
  if (year?.length !== 4 || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) return undefined;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * "decision of 24 March 2004", "Decision C(2018) 4761 final of 18 July 2018", "décision de la
 * Commission du 24 mars 2004": the decision's own date, where the words naming it stand before
 * the case number with no other authority between. A judgment's date is never read — the word
 * has to be "decision" — and nor is a decision's across another case: "Decision of 24 March
 * 2004 in Case M.3333 and Case AT.37792" dates M.3333, not AT.37792.
 */
const COMMISSION_DECISION_DATE = new RegExp(String.raw`\b(?:decision|d[ée]cision)\b[^;]{0,80}?\b(?:of|du)\s+(${WRITTEN_DATE})\b`, 'gi');

function decisionDateBefore(text: string, index: number, floor: number): string | undefined {
  const start = Math.max(floor, index - 200);
  const head = text.slice(start, index);
  let last: RegExpExecArray | undefined;
  for (const match of head.matchAll(COMMISSION_DECISION_DATE)) last = match as RegExpExecArray;
  if (!last) return undefined;
  const between = head.slice((last.index ?? 0) + last[0].length);
  // "Case COMP/M.4533, SCA/P&G, Commission decision of September 5, 2007, para. 118. See, more
  // recently, … M.10920": the date is that of the decision its own sentence cites.
  if (new RegExp(NEXT_AUTHORITY.source, 'i').test(between) || sentenceEndIn(between) >= 0) return undefined;
  return isoDate(last[1]);
}

const optionalDate = (date: string | undefined) => (date ? { decisionDate: date } : {});

/**
 * A Commission case's own paragraph pinpoint, read from `commissionCaseTail`.
 *
 * An annex's paragraph is refused, as an annex's section already was: `Case M.9730 – FCA/PSA,
 * Economic Annex, paragraph 45` is paragraph 45 of the economic annex, and the decision's own
 * recital 45 is a different passage that would be shown under it. Six footnotes of the 2026
 * draft merger guidelines cite an annex this way.
 */
function commissionCasePinpoint(own: string): ParsedPinpoint | undefined {
  const window = withoutOwnParagraphs(unbracketRecitals(pinpointWindow(own, 0, own.length)));
  const match = ADJACENT_BARE_PARA.exec(window) ?? beginsInWindow(PINPOINT_PATTERN.exec(window));
  if (!match || endsOnLetteredNumber(window, match)) return undefined;
  if (/\bannex\b/i.test(window.slice(0, match.index))) return undefined;
  return fromPinpointMatch(match);
}

/**
 * Whether an act is named inside the title of another act, as what that act implements,
 * amends or repeals, rather than cited for a provision of its own.
 *
 * `Annex I to the Commission Implementing Regulation (EU) 2023/914 of 20 April 2023
 * implementing Council Regulation (EC) No 139/2004 … and repealing Commission Regulation (EC)
 * No 802/2004, Form Relating to the Notification of a Concentration Pursuant to Council
 * Regulation (EC) No 139/2004, paragraphs 13-14.` The paragraphs are the Form's, but the
 * nearest act before them was the Merger Regulation named in the Form's title, so the pane
 * would have searched Regulation 139/2004 and Regulation 802/2004 for a paragraph 13 neither
 * was cited for.
 *
 * Two things are asked, because each alone is ordinary prose: that an instrument has already
 * been named in the sentence (`citedWithinAnotherInstrument`), and that the act is introduced
 * by the words a title uses to point at another act. Wrong in the safe direction: an act
 * refused here keeps its citation and loses only a pinpoint.
 */
const TITLE_REFERENCE = /\b(?:implementing|amending|repealing|supplementing|replacing|under|pursuant\s+to)\s+(?:(?:the|Council|Commission|European\s+Parliament\s+and\s+(?:of\s+the\s+)?Council)\s+)*$/i;

function namedInAnotherActsTitle(text: string, index: number, segmentStart: number): boolean {
  return TITLE_REFERENCE.test(text.slice(segmentStart, index))
    && citedWithinAnotherInstrument(text, { index, source: 'eur-lex' }, segmentStart);
}

/**
 * Whether the provision read after an act is a provision of some other instrument.
 *
 * An act's title names the provisions it was adopted under, and the pinpoint scan reads
 * straight into it: `Council Regulation (EC) No 1/2003 of 16 December 2002 on the
 * implementation of the rules on competition laid down in Articles 81 and 82 of the Treaty`
 * opened Regulation 1/2003 at an Article 81 it does not have, and the Commission's Microsoft
 * decision, `Decision 2007/53/EC … relating to a proceeding pursuant to Article 82 of the EC
 * Treaty`, at its own Article 82. A provision followed by `of` and another instrument, or by a
 * Treaty's abbreviation, says whose it is. `of that Regulation` and its like point back at the
 * act, so they do not count. Wrong in the safe direction: the act keeps its citation and loses
 * only a pinpoint.
 */
// A national code numbers with letters after the figure — "Article 39 CA of the General Tax
// Code" — and the letters are stepped over to reach the "of" that says whose it is.
const PROVISION_OF_ANOTHER_INSTRUMENT = /^(?:\s*\([^()\s]{1,4}\))*(?:\s+[A-Z]{1,4}\b)?\s*(?:(?:of|de|du|des)\b(?!\s+(?:that|this|which|the\s+same|ce|cette|ledit|ladite)\b)|\[?(?:TFEU|TFUE|TEU|TUE|EC|EEC|CE|CEE|EEA|EEE)\]?(?![\p{L}]))/iu;

// The same said with an act's abbreviation, where the title says the act was made under it:
// `Commission Implementing Decision (EU) 2021/915 of 4 June 2021 on standard contractual
// clauses … under Article 28(7) GDPR` (COM(2024) 357, footnote 118) opened the Decision at an
// Article 28(7) it does not have. Only after `under` and its like, because `Regulation (EU)
// 2016/679, Article 17 GDPR` is the act's own article under its own abbreviation.
const UNDER_ANOTHER_ACT = /\b(?:under|pursuant\s+to|laid\s+down\s+in|referred\s+to\s+in|on\s+the\s+basis\s+of|in\s+accordance\s+with)\s*$/i;
const ACT_ABBREVIATION = /^(?:\s*\([^()\s]{1,4}\))*\s+[A-Z][A-Z0-9]{1,5}(?![\p{L}\d])/u;

function provisionOfAnotherInstrument(text: string, end: number, limit: number): boolean {
  const tail = pinpointWindow(text, end, limit);
  const match = beginsInWindow(PINPOINT_PATTERN.exec(tail));
  if (!match) return false;
  const rest = tail.slice(match.index + match[0].length);
  return PROVISION_OF_ANOTHER_INSTRUMENT.test(rest)
    || (UNDER_ANOTHER_ACT.test(tail.slice(0, match.index)) && ACT_ABBREVIATION.test(rest));
}

type NumberAt = { index: number; length: number; caseNumber: string };

/**
 * The Court of Justice's case numbers from before the General Court existed, where they sit
 * in front of the ECLI they belong to.
 *
 * The Court writes them with no prefix, and so does everyone citing it in its style:
 * "Hoffmann-La Roche v Commission, 85/76, EU:C:1979:36". Read only for a prefixed number, that
 * citation kept its ECLI and lost its case number, and with it its CELEX and its case name —
 * so every later "Hoffmann-La Roche v Commission, paragraph 38" in the document resolved to
 * nothing. A bare pair of numbers is too common to take on sight (dates, ratios, "Regulation
 * No 17/62"), so one is taken only where the citation's own shape vouches for it: straight
 * before the ECLI, after the word "Case" or "Joined Cases", or joined to such a number by
 * nothing but a connector — the rest of a group. Its year must fall before 1989, when a case
 * could only be the Court of Justice's, and not after the ECLI's own year.
 */
const COURT_OF_JUSTICE_ALONE_UNTIL = 1989;
const BARE_CASE_NUMBER = /(?<![\p{L}\p{N}/.:‑–—-])(\d{1,3})\/(\d{2})(?![\p{N}/]|[.,]\d)/gu;

function preGeneralCourtNumbers(scanned: string, ecliYear: number): NumberAt[] {
  const found = [...scanned.matchAll(BARE_CASE_NUMBER)]
    .map((number) => ({ index: number.index ?? 0, length: number[0].length, year: resolveTwoDigitYear(number[2]), caseNumber: `C-${number[1]}/${number[2]}` }))
    .filter((number) => number.year < COURT_OF_JUSTICE_ALONE_UNTIL && number.year <= ecliYear);
  const accepted = found.map((number) =>
    /(?:\bcases?|\baffaires?(?:\s+jointes?)?)\s+$/i.test(scanned.slice(0, number.index))
    || new RegExp(`^[\\s,]*(?:${DEFINITION_CLAUSE_SOURCE}[\\s,]*)?$`, 'i').test(scanned.slice(number.index + number.length)));
  const joins = (gap: string) => /^[\s,;]*(?:and|et|&|to|à)?[\s,;]*$/i.test(gap);
  for (let changed = true; changed;) {
    changed = false;
    for (let at = 0; at < found.length; at += 1) {
      if (accepted[at]) continue;
      const before = at > 0 && accepted[at - 1] && joins(scanned.slice(found[at - 1].index + found[at - 1].length, found[at].index));
      const after = at < found.length - 1 && accepted[at + 1] && joins(scanned.slice(found[at].index + found[at].length, found[at + 1].index));
      if (before || after) { accepted[at] = true; changed = true; }
    }
  }
  return found.filter((_, at) => accepted[at]).map(({ index, length, caseNumber }) => ({ index, length, caseNumber }));
}

/** A decision's date, a year mistyped by a digit with it: "12 June 20224". */
const DECISION_DATE = new RegExp(String.raw`\b(?:\d{1,2}(?:er)?\s+${MONTH}\s+\d{3,5}|${WRITTEN_DATE})(?!\d)`, 'gi');
const OTHER_AUTHORITY_BETWEEN = /\b(?:ECLI:)?EU:[CT]:\d|\b(?:COMP\/)?(?:AT|SA|M)\.(?:\d|\s\d{5})|\b(?:Directive|Regulation|Règlement|Decision|Décision)\b/i;

const COURT_NAMED = String.raw`(?:(?:the\s+)?(?:(?:vice[-\s]?)?president\s+of\s+)?(?:the\s+)?(?:\p{L}+\s+chamber\s+of\s+(?:the\s+)?)?(?:general\s+court|court(?:\s+of\s+(?:justice|first\s+instance))?|CJEU|ECJ|CFI)(?:\s+of\s+the\s+european\s+(?:union|communities))?`
  + String.raw`|(?:(?:vice-)?pr[ée]sidente?\s+(?:de\s+la|du)\s+)?(?:la\s+)?(?:cour(?:\s+de\s+justice)?|tribunal(?:\s+de\s+premi[èe]re\s+instance)?|CJUE|CJCE|TUE|TPI(?:CE)?)(?:\s+(?:de\s+l['’]\s*u(?:nion\s+europ[ée]enne|e)|des\s+communaut[ée]s\s+europ[ée]ennes))?`
  + String.raw`|(?:(?:the|mrs?)\.?\s+)*(?:advocate\s+general|AG|l['’]\s*avocate?\s+g[ée]n[ée]rale?)\s+[\p{L}’'-]+(?:\s+[\p{L}’'-]+){0,2}?)`;
const DATE_LINKS = String.raw`(?:[\s,:]*\b(?:(?:was|were)\s+)?(?:delivered|given|handed\s+down|dated|rendue?s?|pr[ée]sent[ée]e?s?|of|on|by|du|de|le|par)(?!\p{L}))*`;
const DATED_CASES = String.raw`(?:\s+(?:in|dans)\s+(?:l['’]\s*|les\s+)?(?:joined\s+)?(?:cases?|affaires?(?:\s+jointes)?)\s+(?:(?:${CASE_NUMBER_INLINE}|\d{1,3}\/\d{2})(?:\s*(?:,|and|et|to|à)\s*)?)+)`;
/**
 * The words that make a date a court decision's own: "Judgment of", "Order of the President of
 * the General Court of", "Opinion of Advocate General Kokott delivered on", "Opinion 2/13
 * (Accession …), of", "Judgment in Case T-219/99 of".
 *
 * Only the court, its formation, the Advocate General or the case may stand between the word and
 * the date. Any "order", "opinion" or "judgment" up to ninety characters before one used to do,
 * and that took the date of an agreement ("in order to implement the agreement of 1 January
 * 1994"), of a reasoned opinion, and of a judgment of the Bundesgerichtshof for the date of the
 * EU judgment cited after it — which was then shown under a warning that its date was wrong.
 */
const DATE_IS_A_DECISIONS = new RegExp(
  String.raw`\b(?:judgments?|orders?(?!\s+(?:for|to|that)\b)|(?<!\breasoned\s+)opinions?(?:\s+\d\/\d{2}(?:\s*\([^)]*\))?)?|arr[êe]ts?|ordonnances?|conclusions(?=\s+de\s+l))${DATED_CASES}?${DATE_LINKS}[\s,:]*(?:${COURT_NAMED}(?:\s*\((?:[^)]*\)|\s*(?:CJEU|CJUE|CJCE|ECJ|TUE|TPICE)\b))?)?${DATE_LINKS}[\s,:]*$`,
  'iu',
);
/** Or an earlier decision of the same list: "Judgments of 3 May 2001, Alpha, C-1/99, and of 4 June 2002, Beta". */
const DATE_IS_A_LISTED_DECISIONS = /\b(?:judgments|orders|opinions|arr[êe]ts|ordonnances)\b[^;]*(?:EU:[CT]:\d{4}:\d+|\d\/\d{2})[^;]*(?:,|\b(?:and|et)\b)(?:\s+(?:of|du))?\s*$/i;
/** What begins another decision between a date and an identifier: its word, "on appeal", or "and Case". */
const ANOTHER_DECISION_BETWEEN = new RegExp(
  String.raw`\b(?:judgments?|orders?|opinions?|arr[êe]ts?|ordonnances?|conclusions)\b|\bon\s+appeal\b|\bsur\s+pourvoi\b|${NEXT_CASE_SOURCE}`,
  'i',
);
/** A name in typographic quotes, whose words are no citation: "(C‑457/00, ‘the judgment in Verlipack’, EU:C:2003:387)". */
const QUOTED_NAMES = /[‘“«]\s*[^‘’“”«»]{1,80}[’”»]/g;
const PINPOINT_BETWEEN = new RegExp(String.raw`(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d`, 'i');

/** How far before an identifier its decision's date may stand, and how far before that the word opening a list of decisions. */
const DECISION_DATE_REACH = 300;
const DECISION_LIST_REACH = 1500;

/**
 * The date of the decision an identifier names: the last one written before it, where it is a
 * court decision's and nothing between the two begins another. `between` is what does stand there.
 *
 * "Judgment of 14 February 1978, United Brands v Commission, and Case C-62/86, AKZO v Commission"
 * dates United Brands, and AKZO was shown under a warning that it is not of 14 February 1978. A
 * false warning sends a lawyer to correct a citation that is right, so where anything suggests
 * the date is another decision's, the footnote is read as giving none.
 */
function courtDateBefore(text: string, index: number, floor: number, own: readonly string[]): { date: string; between: string } | undefined {
  const from = Math.max(floor, index - DECISION_DATE_REACH);
  const date = [...text.slice(from, index).matchAll(DECISION_DATE)].at(-1);
  if (!date) return undefined;
  const at = from + (date.index ?? 0);
  const before = text.slice(Math.max(floor, at - DECISION_LIST_REACH), at);
  if (!DATE_IS_A_DECISIONS.test(before) && !DATE_IS_A_LISTED_DECISIONS.test(before)) return undefined;
  const opinion = /\bopinions?\s+(?:of|dated)\s+$/i.exec(before);
  if (opinion && !isDatedOpinionAt(text, at - opinion[0].length)) return undefined;
  if (isANationalCourts(text, at + date[0].length)) return undefined;
  // "(hereinafter ‘the Akzo judgment’)" is the decision's own name, not a second decision.
  const between = text.slice(at + date[0].length, index).replace(DEFINITION_CLAUSES, ' ').replace(DEFINED_TERMS, ' ').replace(QUOTED_NAMES, ' ');
  if (OTHER_AUTHORITY_BETWEEN.test(between) || ANOTHER_DECISION_BETWEEN.test(between)) return undefined;
  if (sentenceEndIn(between) >= 0 || namesAnotherCase(between, own)) return undefined;
  // A pinpoint ends the citation it stands in: "14 February 1978, United Brands, paragraph 65, and
  // AKZO". Not where this case's own number comes first ("19 January 2023, Unilever Italia,
  // C-680/20, para 37, EU:C:2023:33"), nor straight after the date, where no name is being cited.
  const pinpoint = between.slice(0, ownNumberIn(between, own)).search(PINPOINT_BETWEEN);
  if (pinpoint >= 0 && /\p{L}/u.test(between.slice(0, pinpoint))) return undefined;
  return { date: date[0], between };
}

/**
 * What a citation's own words say that its ECLI contradicts. See `CitationMatch.drafting`.
 *
 * The date is the decision's as `courtDateBefore` reads it, so a regulation's, or another
 * decision's, is never taken for this one's. The year is compared as written, so "20224" is
 * reported too.
 */
function draftingProblems(date: string | undefined, ecli: string, caseNumber: string | undefined): DraftingProblem[] {
  const problems: DraftingProblem[] = [];
  const [, court, year] = /^ECLI:EU:([A-Z]):(\d{4}):/.exec(ecli) ?? [];
  if (date && year && /\d+$/.exec(date)?.[0] !== year) problems.push({ kind: 'date', written: date, ecli });
  if (caseNumber && court && (court === 'C' || court === 'T') && caseNumber[0] !== court) {
    problems.push({ kind: 'court', written: caseNumber, ecli });
  }
  return problems;
}

/** The date written for a court document before its identifier, as `YYYY-MM-DD`. See `CitationMatch.statedDate`. */
const statedDateBefore = (text: string, index: number, floor: number, own: readonly string[]) => isoDate(courtDateBefore(text, index, floor, own)?.date);

/**
 * The date written directly before a short form or a back-reference: "Judgment of 2 April 2009,
 * France Télécom v Commission", "Judgment of 2 April 2009, supra note 1". Nothing but a comma or
 * an "in" may stand between, because no case number is there to say whose date it is.
 */
function statedDateDirectlyBefore(text: string, index: number, floor: number): string | undefined {
  const found = courtDateBefore(text, index, floor, []);
  const adjacent = found && /^[\s,(]*(?:(?:in|dans)\s+)?(?:(?:the|la|le)\s+|l['’]\s*)?(?:(?:cases?|affaires?)\s+)?[\s"“‘'«]*$/i.test(found.between);
  return adjacent ? isoDate(found.date) : undefined;
}

const optionalStatedDate = (date: string | undefined) => (date ? { statedDate: date } : {});

/**
 * The case number, or the group of them, written straight after an ECLI that has none before it,
 * where nothing but a pinpoint, a bracket or the end follows: a name there would be another
 * citation's ("EU:C:2000:132, Case C-62/86, AKZO v Commission"). Its court is the ECLI's, and its
 * year no later than the ECLI's.
 */
const NUMBERS_AFTER_ECLI = new RegExp(
  String.raw`^[\s,(]*(?:in\s+)?(?:(?:joined\s+)?cases?\s+|affaires?(?:\s+jointes?)?\s+)?(${CASE_NUMBER_INLINE})(?:\s*(?:,|and|et|&|to|à|-|–)\s*(?:${CASE_NUMBER_INLINE}|\d{1,4}\/\d{2}(?!\d)(?:\s*(?:${CASE_SUFFIX})${CASE_SUFFIX_ENDS})?))*`
  + String.raw`(?=\s*(?:$|[).;\]]|,?\s*(?:at\s+)?(?:${PINPOINT_KEYWORD}|\bparas?\b)))`,
  'i',
);

function numbersAfterEcli(after: string, court: string, year: number): { caseNumber: string; length: number } | undefined {
  const match = NUMBERS_AFTER_ECLI.exec(after);
  const caseNumber = match ? normaliseCaseNumber(match[1]) : '';
  if (!match || caseNumber[0] !== court.toUpperCase() || resolveTwoDigitYear(/\/(\d{2})/.exec(caseNumber)![1]) > year) return undefined;
  return { caseNumber, length: match[0].length };
}

/** "and the Opinion of", "et l'arrêt": another document of the Court's begins. */
const ANOTHER_DOCUMENT = /\b(?:and|et)\s+(?:(?:in|dans|of|the|les|la|des|aux|du|de|my|his|her|their|mes|ses)\s+|l['’]\s*)*(?:opinions?|conclusions|orders?|ordonnances?|judgments?|arr[êe]ts?)\b/i;
/** A sentence that opens with the pinpoint of the citation before it: ". See, in particular, paragraphs 138 and 139", ". At paragraph 23 of this order". */
const OPENS_WITH_PINPOINT = new RegExp(
  String.raw`^["”’')\]\s]*(?:(?:see|voir|cf\.?)(?:\s+also)?[\s,]*)?(?:(?:in\s+particular|especially|notably|en\s+particulier|notamment)[\s,]*)?(?:(?:at|in|[àa]|aux?)\s+)?(?:(?:the|les?)\s+)?(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d`,
  'i',
);

const STOP_BEFORE_THE_PARTIES = /^\.\s+(?=\p{Lu}[^,;()[\]]{0,90}?\s+v\.?\s+\p{Lu})/u;

/**
 * Where the text that can hold a court citation's own pinpoint ends: at the end of its sentence, and
 * where another document of a court is named.
 *
 * "Case T-457/08. Summary of the Application, p. 2, paragraph 98" gave the case the pleading's
 * paragraph 98 (the Commission's Intel decision, three times), and "Intel v Commission, C-413/14 P,
 * EU:C:2017:632, and the Opinion of Advocate General Kokott in Google Shopping, point 73" the
 * judgment that Opinion's point 73.
 */
function ownTextEnd(text: string, from: number, limit: number, documentType: CuriaDocumentType): number {
  const after = text.slice(from, Math.min(limit, from + PINPOINT_SCAN_WINDOW));
  const stops = [after.search(ANOTHER_DOCUMENT)];
  // "Case C-219/95 P. Ferriere Nord v Commission [1997] ECR I-4411, paragraph 20": a full stop typed
  // for the comma before the case's own name (the Commission's Austrian banks decision).
  const named = STOP_BEFORE_THE_PARTIES.exec(after)?.[0].length ?? 0;
  const sentence = sentenceEndIn(after.slice(named));
  if (sentence >= 0 && !OPENS_WITH_PINPOINT.test(after.slice(named + sentence + 1))) stops.push(named + sentence + 1);
  const other = documentSignals(text, from, from + after.length).find((signal) => signal.type !== documentType);
  // "contrary to point 73 of the Opinion of Advocate General Wahl": the point is the Opinion's too.
  if (other) stops.push(PASSAGE_OF.exec(text.slice(from, other.at))?.index ?? other.at - from);
  const reached = stops.filter((stop) => stop >= 0);
  return reached.length ? from + Math.min(...reached) : limit;
}

export function detectCitations(text: string): CitationMatch[] {
  const matches: CitationMatch[] = [];
  const segments = citationSegments(text);
  const add = (match: Omit<CitationMatch, 'index' | 'status'> & { index?: number; status?: CitationStatus }) => {
    if (!matches.some((item) => item.value === match.value && item.index === (match.index ?? 0))) {
      matches.push({ ...match, index: match.index ?? 0, status: match.status ?? 'resolved' });
    }
  };
  // The provision-then-act form binds more tightly than a trailing pinpoint, so it is
  // tried first: in "Article 6(5) of Regulation (EU) 2022/1925, as amended", the article
  // is unambiguously this act's, while anything trailing may belong to the sentence.
  // A pinpoint written after an authority is that authority's up to where the next begins, and
  // no further: "See Alpha (C-1/10, EU:C:2011:1) and Beta (C-2/10, EU:C:2012:2, paragraph 7)"
  // opened Alpha at Beta's paragraph 7, and "Regulation (EU) 2016/679 and Directive
  // 2002/58/EC, Article 15" the GDPR at the directive's Article 15. A Commission case already
  // stopped there (`commissionCaseTail`); this is the same rule for the rest.
  const pinpointFor = (start: number, end: number, caseNumber?: string, ownEnd = Number.POSITIVE_INFINITY) => {
    const segment = segmentAt(segments, start);
    // The rest of a joined group is the same judgment, not the next authority: "Joined Cases
    // C-87/90 to C-89/90 Verholen, paragraph 13" is C-87/90's paragraph 13, and so is "Joined
    // Cases C-293/12 Digital Rights Ireland and C-594/12 Seitlinger and Others, para. 65".
    const group = new Set(caseNumber ? [caseNumber, ...(joinedSiblings.get(caseNumber) ?? [])] : []);
    const from = end + (GROUP_CONTINUATION.exec(text.slice(end, segment.end))?.[0].length ?? 0);
    let next = -1;
    for (const found of text.slice(from, segment.end).matchAll(new RegExp(NEXT_AUTHORITY.source, 'gi'))) {
      const number = new RegExp(`^${CASE_NUMBER_SOURCE}$`, 'i').test(found[0].trim()) ? normaliseCaseNumber(found[0]) : undefined;
      if (number && group.has(number)) continue;
      next = found.index ?? 0;
      break;
    }
    // A citation written inside a bracket carries its pinpoint inside it, or straight after it:
    // "(48/69, EU:C:1972:32) ainsi que points 19 et suiv. des conclusions de l’avocat général
    // Darmon" is Darmon's point 19, and Mayras' opinion was given it. Past the closing bracket
    // only a pinpoint that follows it directly is read — "Intel (C‑413/14 P,
    // EU:C:2017:632), paragraph 138".
    let limit = Math.min(next >= 0 ? from + next : segment.end, ownEnd);
    const closing = closingBracketAfter(text, segment.start, start, limit);
    if (closing >= 0 && !ADJACENT_PINPOINT.test(text.slice(closing + 1, limit))) limit = closing;
    const parsed = parsePinpointBefore(text, start, segment.start) ?? parsePinpoint(text, end, limit);
    return { locator: parsed?.locator, pinpoint: parsed?.pinpoint };
  };
  // A court document is cited by paragraph or point, never by article: an article the scan
  // reaches is the Treaty's or an act's, named further along the sentence. "ROGON (C-428/23,
  // 9 July 2026) confirms that the … exception to Article 101(1) TFEU can apply" gave the
  // judgment the pinpoint "Article 101(1)", and the pane sent the reader looking for it there.
  const courtPinpointFor = (start: number, end: number, caseNumber: string | undefined, documentType: CuriaDocumentType) => {
    const found = pinpointFor(start, end, caseNumber, ownTextEnd(text, end, segmentAt(segments, start).end, documentType));
    return found.locator?.kind === 'article' ? {} : found;
  };
  const actPinpointFor = (start: number, end: number) => {
    const segment = segmentAt(segments, start);
    const defined = parsePinpointBefore(text, start, segment.start) ? undefined : pinpointAfterDefinedTerm(text, end, segment.end);
    if (defined) return { locator: defined.locator, pinpoint: defined.pinpoint };
    if (!parsePinpointBefore(text, start, segment.start) && provisionOfAnotherInstrument(text, end, segment.end)) return {};
    return pinpointFor(start, end);
  };

  // Case numbers already accounted for by a citation — every number in a joined-cases group, not
  // just the one stored as that citation's `caseNumber` — so the standalone case-number loops
  // further down don't re-report them as a second, independent citation. `partOfACitation` is
  // where in the text such a number stands for the citation itself; the same number written again
  // anywhere else may be one of its own: see `addAgain`.
  // Safe to share across `matchAll` calls: `matchAll` iterates a clone, so it never
  // advances this object's lastIndex.
  const representedCaseNumbers = new Set<string>();
  const partOfACitation = new Set<number>();
  const caseNumberPattern = new RegExp(CASE_NUMBER_SOURCE, 'gi');

  // "Joined Cases C-293/12 and C-594/12" is one judgment cited under several numbers, not
  // several authorities. The ECLI scan below already collapses the group whenever an ECLI
  // follows it, which hid this: with no ECLI, every number in the group became its own
  // citation, so the reviewer saw several chips for one judgment and each derived a CELEX
  // that need not name any document.
  //
  // Read before anything else because two later scans need what it finds. The numbers after
  // the first are suppressed as citations of their own, and — since CELLAR files the
  // document under exactly one of them and no rule says which — each is kept against the
  // group's lead as another name the same document may answer to.
  const joinedSiblings = new Map<string, string[]>();
  for (const group of text.matchAll(JOINED_GROUP)) {
    const listed = [...group[1].matchAll(caseNumberPattern)];
    const numbers = listed.map((number) => normaliseCaseNumber(number[0]));
    if (numbers.length < 2) continue;
    const listStart = (group.index ?? 0) + group[0].length - group[1].length;
    for (const number of listed.slice(1)) partOfACitation.add(listStart + (number.index ?? 0));
    for (const caseNumber of numbers.slice(1)) representedCaseNumbers.add(caseNumber);
    // Every member is recorded against every member, so the fallback works whichever one the
    // drafter stated first: a footnote writing the group in reverse still reaches the
    // document, and a member cited alone later in the same document is not left stranded.
    for (const caseNumber of numbers) joinedSiblings.set(caseNumber, numbers.filter((other) => other !== caseNumber));
  }

  /**
   * The other CELEX identifiers this citation's document may be filed under, derived the
   * same way and from the same document type as its own — so an opinion's alternatives are
   * opinions, never the judgment in the same case.
   */
  const siblingsOf = (caseNumber: string | undefined): string[] | undefined => {
    const siblings = caseNumber ? joinedSiblings.get(caseNumber) : undefined;
    return siblings?.length ? siblings : undefined;
  };

  const alternativesFor = (caseNumber: string | undefined, options: { documentType?: CuriaDocumentType; court?: string }): string[] | undefined => {
    const siblings = siblingsOf(caseNumber);
    if (!siblings) return undefined;
    const celexes = siblings.map((sibling) => celexForCase(sibling, options)).filter((celex): celex is string => celex !== undefined);
    return celexes.length ? celexes : undefined;
  };

  // The `ECLI:` prefix is optional because the Court itself usually omits it. Since 2014 the
  // standard CJEU and Advocate General style writes the identifier bare and parenthesised —
  // "Judgment in Achmea (C-284/16, EU:C:2018:158, paragraph 35)" — so requiring the prefix
  // missed the ECLI in the dominant form of modern EU legal writing. Found across a corpus
  // of 14 real Advocate General opinions, where it also silently split every joined-cases
  // group: with no ECLI recognised, "(C-293/12 and C-594/12, EU:C:2014:238)" read as two
  // separate authorities rather than one case cited under both its numbers, and any `Ibid.`
  // after such a footnote was reported ambiguous between a case and its own sibling.
  // Where the previous ECLI ended, so no ECLI can claim a case number that belongs to one
  // cited before it. A footnote listing several authorities — "Ascendi (C-377/13,
  // EU:C:2014:1754). See also … Nordsee (102/81, EU:C:1982:107)" — otherwise let the second
  // ECLI reach back past the first one's ECLI to the first one's case, and a 1982 judgment
  // was derived under a 2013 case number. Found by running detection over a corpus of the
  // Court's own drafting and asking CELLAR what each derived identifier really was.
  let previousEcliEnd = 0;
  for (const match of text.matchAll(/\b(?:ECLI:)?EU:([CT]):(\d{4}):(\d+)\b/gi)) {
    const index = match.index ?? 0;
    const segment = segmentAt(segments, index);
    const beforeStart = Math.max(segment.start, index - 500, previousEcliEnd);
    const before = text.slice(beforeStart, index);
    previousEcliEnd = index + match[0].length;
    const groupStart = Math.max(before.toLowerCase().lastIndexOf('affaires'), before.toLowerCase().lastIndexOf('joined cases'));
    const scanned = before.slice(groupStart >= 0 ? groupStart : 0);
    const scannedStart = beforeStart + Math.max(0, groupStart);
    const caseMatches: NumberAt[] = [...scanned.matchAll(caseNumberPattern)]
      .map((caseMatch) => ({ index: caseMatch.index ?? 0, length: caseMatch[0].length, caseNumber: normaliseCaseNumber(caseMatch[0]) }));
    if (match[1].toUpperCase() === 'C') {
      caseMatches.push(...preGeneralCourtNumbers(scanned, Number(match[2])));
      caseMatches.sort((a, b) => a.index - b.index);
    }
    /*
     * Which of the case numbers before an ECLI is the one it belongs to.
     *
     * The nearest, unless it is the tail of a joined-cases group, in which case the group's
     * first number names the judgment. Taking the first match outright paired an ECLI with a
     * case it had nothing to do with: a footnote citing two authorities in sequence — "in
     * Case C-639/23 P(R) … EU:C:2024:277 … See also Order … in Case T-138/24 R …
     * EU:T:2024:431" — puts the first citation's case number inside the second's look-behind,
     * and the second citation then derived its CELEX from the first citation's case. That is
     * not a malformed identifier, only a wrong one, so nothing about it fails loudly.
     *
     * The group is read off the text between the numbers rather than off the words "joined
     * cases", because the modern style writes none: "(C-293/12 and C-594/12, EU:C:2014:238)".
     * Numbers separated by nothing but a connector are one authority; anything else in
     * between makes them separate citations.
     */
    const separator = /^[\s,;]*(?:and|et|&|to|und|e)?[\s,;]*$/i;
    let lead = caseMatches.length - 1;
    while (lead > 0) {
      const previous = caseMatches[lead - 1];
      const gap = scanned.slice(previous.index + previous.length, caseMatches[lead].index);
      if (!separator.test(gap)) break;
      lead -= 1;
    }
    // Or its number is written after it: "Compagnie maritime belge transports and Others v Commission,
    // EU:C:2000:132, Joined Cases C-395/96 P and 396/96 P, paragraph 45" (Baker McKenzie, on the
    // 2024 draft guidelines, eight times). Read as two citations, the one with the ECLI had no
    // paragraph and the one with the paragraph no ECLI.
    const following = caseMatches.length ? undefined : numbersAfterEcli(text.slice(index + match[0].length, segment.end), match[1], Number(match[2]));
    const caseNumber = caseMatches[lead]?.caseNumber ?? following?.caseNumber;
    const citationEnd = index + match[0].length + (following?.length ?? 0);
    if (following) for (const number of text.slice(index, citationEnd).matchAll(caseNumberPattern)) partOfACitation.add(index + (number.index ?? 0));
    if (following) representedCaseNumbers.add(following.caseNumber);
    // Only the numbers this ECLI is the citation of are spoken for: its own group, and the
    // same number written again earlier in the look-behind. A number before the group, with
    // an authority's name or a pinpoint between, is a citation of its own — "Panellionios,
    // C-373/11, paragraph 39, most recently recalled in … APVE and Others, C-671/15,
    // EU:C:2017:860, paragraph 37" (COM(2026) 353, footnote 8) lost Panellionios outright,
    // because every number the ECLI could see was marked as its own.
    // Where the words "Joined Cases" open the look-behind, everything after them is the group,
    // names between its numbers or not: "Joined Cases C-555/22 P, United Kingdom and Others v
    // Commission, C-556/22 P, ITV v Commission and Others and C-564/22 P, LSEGH … v Commission
    // and Others, ECLI:EU:C:2024:763" is one judgment (SWD(2026) 125, footnote 354).
    const siblings = new Set(caseNumber ? [caseNumber, ...(joinedSiblings.get(caseNumber) ?? [])] : []);
    caseMatches.forEach((caseMatch, position) => {
      if (groupStart >= 0 || position >= lead) partOfACitation.add(scannedStart + caseMatch.index);
      if (groupStart >= 0 || position >= lead || siblings.has(caseMatch.caseNumber)) representedCaseNumbers.add(caseMatch.caseNumber);
    });
    const named = [...siblings, ...caseMatches.slice(lead).map((member) => member.caseNumber)];
    const { documentType, stated } = documentTypeNear(text, index, match[0].length, named);
    const ecli = `ECLI:${match[0].toUpperCase().replace(/^ECLI:/, '')}`;
    const dated = courtDateBefore(text, index, segment.start, named)?.date;
    const drafting = draftingProblems(dated, ecli, caseNumber);
    add({
      ...(drafting.length ? { drafting } : {}),
      label: labelForDocumentType(documentType, 'CJEU judgment'), value: match[0].toUpperCase(), index, source: 'curia', ecli,
      caseNumber, caseName: caseNameBefore(text, index, segment.start), documentType, documentTypeStated: stated || undefined,
      ...optionalStatedDate(isoDate(dated)),
      celex: caseNumber ? celexForStated(caseNumber, { documentType, stated, court: courtFromEcli(ecli) }) : undefined,
      alternativeCelexes: alternativesFor(caseNumber, { documentType, court: courtFromEcli(ecli) }), joinedCaseNumbers: siblingsOf(caseNumber),
      ...courtPinpointFor(index, citationEnd, caseNumber, documentType),
    });
  }

  /*
   * A number already cited, written again: a citation of its own where it says so, and otherwise
   * the case being talked about.
   *
   * "Judgment of 12 June 2014, Intel v Commission, T-286/09, EU:T:2014:547, paragraph 100; judgment
   * of 26 January 2022, Intel v Commission, T-286/09, paragraph 5" lost its second citation, and
   * "… C-413/14 P, EU:C:2017:632, and Opinion of Advocate General Wahl in Case C-413/14 P, point 75"
   * the Opinion, whose point 75 the judgment was opened at. It says so by naming another kind of
   * document, a date of another year, or a passage of its own. Never inside a name: "(“Case T-814/17
   * - Lithuanian Railways”)" is what the footnote goes on to call the case.
   */
  const insideAName = (index: number) => [DEFINED_TERMS, DEFINITION_CLAUSES, QUOTED_NAMES]
    .some((names) => [...text.matchAll(names)].some((name) => index >= (name.index ?? 0) && index < (name.index ?? 0) + name[0].length));
  const addAgain = (again: Omit<CitationMatch, 'index' | 'status'> & { index: number }, stated: boolean) => {
    if (partOfACitation.has(again.index) || insideAName(again.index)) return;
    const cited = matches.filter((citation) => citation.source === 'curia'
      && citation.caseNumber !== undefined && [citation.caseNumber, ...(citation.joinedCaseNumbers ?? [])].some((number) => caseIdentity(number) === caseIdentity(again.caseNumber!)));
    const same = cited.filter((citation) => citation.documentType === again.documentType
      && inTheYearOf(citation.ecli, again.statedDate) && (!citation.statedDate || !again.statedDate || citation.statedDate.slice(0, 4) === again.statedDate.slice(0, 4)));
    const passage = JSON.stringify(again.locator);
    if (same.length ? !again.locator || same.some((citation) => JSON.stringify(citation.locator) === passage) : !stated && !again.locator && !again.statedDate) return;
    const [first] = same;
    add({ ...again, ...(first?.ecli ? { ecli: first.ecli } : {}), ...(first && !again.caseName && first.caseName ? { caseName: first.caseName } : {}) });
  };

  // Pre-1989 case numbers carry no court prefix at all: Van Gend en Loos is "Case 26/62",
  // Costa "Case 6/64". They are cited constantly, and were previously invisible — which
  // also left the frequent-case table inconsistent with detection, since it holds those
  // cases under their modern C- form while a document writing them the real way matched
  // nothing.
  //
  // A bare number pair is far too ambiguous to detect on its own (dates, ratios, "12/15
  // million"), so two things are required, and both are properties of the citation rather
  // than guesses: an explicit "Case"/"affaire" keyword, and a resolved year before the
  // General Court existed. The court letter is not inferred — it is a fact that the
  // General Court was created in 1989, so a case predating it can only be a Court of
  // Justice case.
  const GENERAL_COURT_CREATED = 1989;
  for (const match of text.matchAll(/\b(?:Cases?|Affaires?)\s+(\d{1,3})\/(\d{2})(?!\d)/gi)) {
    const index = match.index ?? 0;
    const segment = segmentAt(segments, index);
    if (resolveTwoDigitYear(match[2]) >= GENERAL_COURT_CREATED) continue;
    const caseNumber = `C-${match[1]}/${match[2]}`;
    const named = [caseNumber, ...(siblingsOf(caseNumber) ?? [])];
    const { documentType, stated } = documentTypeNear(text, index, match[0].length, named);
    const citation = {
      label: labelForDocumentType(documentType, 'CJEU case number'), value: caseNumber, index, source: 'curia', caseNumber,
      caseName: caseNameBeside(text, index, index + match[0].length, segment),
      documentType, documentTypeStated: stated || undefined,
      ...optionalStatedDate(statedDateBefore(text, index, segment.start, named)), celex: celexForStated(caseNumber, { documentType, stated }),
      alternativeCelexes: alternativesFor(caseNumber, { documentType }), joinedCaseNumbers: siblingsOf(caseNumber), ...courtPinpointFor(index, index + match[0].length, caseNumber, documentType),
    } as const;
    if (representedCaseNumbers.has(caseNumber)) { addAgain(citation, stated); continue; }
    representedCaseNumbers.add(caseNumber);
    add(citation);
  }

  // A case number is only skipped here when it was actually captured above as part of
  // some ECLI's own citation (the common "Case C-131/12, ECLI:EU:C:2014:317" case, where
  // both name the same document). A case number that merely sits near an unrelated ECLI —
  // e.g. two independent authorities cited in the same footnote — must still be reported
  // as its own citation; a plain textual-proximity check previously conflated the two.
  for (const match of text.matchAll(caseNumberPattern)) {
    const index = match.index ?? 0;
    const segment = segmentAt(segments, index);
    const caseNumber = normaliseCaseNumber(match[0]);
    const named = [caseNumber, ...(siblingsOf(caseNumber) ?? [])];
    const { documentType, stated } = documentTypeNear(text, index, match[0].length, named);
    const citation = {
      label: labelForDocumentType(documentType, 'CJEU case number'), value: caseNumber, index, source: 'curia', caseNumber,
      caseName: caseNameBeside(text, index, index + match[0].length, segment),
      documentType, documentTypeStated: stated || undefined,
      ...optionalStatedDate(statedDateBefore(text, index, segment.start, named)), celex: celexForStated(caseNumber, { documentType, stated }),
      alternativeCelexes: alternativesFor(caseNumber, { documentType }), joinedCaseNumbers: siblingsOf(caseNumber), ...courtPinpointFor(index, index + match[0].length, caseNumber, documentType),
    } as const;
    if (representedCaseNumbers.has(caseNumber)) addAgain(citation, stated);
    else add(citation);
  }

  for (const match of text.matchAll(new RegExp(String.raw`\b(${ACT_KEYWORDS})\s*(?:\((EU|EC|CE|EEC|EWG|UE|CEE)\)\s*)?(No\.?\s*)?(\d{1,4})\/(\d{1,4})(?:\/(EU|EC|CE|EEC|UE|CEE))?\b`, 'gi'))) {
    const index = match.index ?? 0;
    const [, kind, bracket, no, first, second, suffix] = match;
    // `Decision No 2064/86/ECSC` runs on into a suffix this pattern does not know, and the ECSC
    // numbered its acts under a sector of their own: read as a Community decision it would name
    // another document. Whatever continues past the numbers with a slash is left alone.
    if (text[index + match[0].length] === '/') continue;
    const parsed = parseActNumbers(kind, Boolean(suffix), Boolean(no), first, second, bracket);
    if (!parsed) continue;
    add({
      label: DIRECTIVE_WORDS.test(kind) ? 'EU directive' : REGULATION_WORDS.test(kind) ? 'EU regulation'
        : RECOMMENDATION_WORDS.test(kind) ? 'EU recommendation' : 'EU decision',
      value: match[0], index, source: 'eur-lex', celex: celexForAct(kind, parsed.year, parsed.number),
      ...(namedInAnotherActsTitle(text, index, segmentAt(segments, index).start) ? {} : actPinpointFor(index, index + match[0].length)),
    });
  }

  for (const match of text.matchAll(/\b(?:Commission\s+)?(?:Decision|Décision)\s+C\((\d{4})\)\s*(\d+)\b/gi)) {
    add({ label: 'Commission decision', value: match[0], index: match.index ?? 0, source: 'commission' });
  }

  // Treaty articles — Article 101 TFEU, Article 6(3) TEU, Article 47 of the
  // Charter — are likely the single most common EU-law citation format of
  // all, and previously went entirely undetected. See celexForTreatyArticle
  // for how the CELEX is derived; a parenthesised number directly after the
  // article number is a paragraph within it, same convention as ordinary
  // legislation locators.
  for (const match of text.matchAll(new RegExp(String.raw`\b(?:Articles?|Art\.)\s+(\d+)(?:\((\d+)\))?(?:\(([a-z]{1,3})\))?\s+(?:of\s+the\s+|de\s+la\s+)?(${TREATY_NAMES})\b`, 'gi'))) {
    const index = match.index ?? 0;
    const [, articleNumber, paragraph, point, treaty] = match;
    const label = treatyArticleLabel(treaty);
    add({
      label, value: match[0], index, source: 'eur-lex', celex: celexForTreatyArticle(treaty, articleNumber),
      locator: { kind: 'article', start: Number(articleNumber), paragraph: paragraph ? Number(paragraph) : undefined, ...(point ? { point } : {}) },
    });
  }

  // Regulation No 17 of 1962, the Council's first regulation implementing the competition rules
  // and the one every decision before May 2004 was adopted under. Numbered before the year was
  // part of a regulation's number, so it is cited by its number alone and the pattern above,
  // which wants two numbers, never saw it. It is the only such regulation cited this way in
  // competition law, and its CELEX is fixed: 31962R0017.
  for (const match of text.matchAll(/\b(?:Regulation|Règlement)\s+(?:\((?:EEC|CEE)\)\s+)?(?:No\.?|n[°º]|nr\.?)\s*17(?![\d/]|[.,]\d)/gi)) {
    const index = match.index ?? 0;
    add({
      label: 'EU regulation', value: match[0], index, source: 'eur-lex', celex: '31962R0017',
      ...(namedInAnotherActsTitle(text, index, segmentAt(segments, index).start) ? {} : actPinpointFor(index, index + match[0].length)),
    });
  }

  // "Articles 101(1) and 102 TFEU", "Articles 7 and 8 of the Charter": several articles of one
  // treaty, named once at the end. The pattern above wants the treaty straight after a number,
  // so it read neither of them — in the form competition law cites its two articles in more
  // often than any other. Each article is its own citation, placed at its own number.
  for (const match of text.matchAll(new RegExp(String.raw`\bArticles\s+((?:\d+(?:\(\d+\))?(?:\([a-z]{1,3}\))?\s*(?:,|and|et|&)\s*)+\d+(?:\(\d+\))?(?:\([a-z]{1,3}\))?)\s+(?:of\s+the\s+|de\s+la\s+)?(${TREATY_NAMES})\b`, 'gi'))) {
    const [, list, treaty] = match;
    const listStart = (match.index ?? 0) + match[0].indexOf(list);
    const label = treatyArticleLabel(treaty);
    for (const item of list.matchAll(/(\d+)(?:\((\d+)\))?(?:\(([a-z]{1,3})\))?/g)) {
      const [written, articleNumber, paragraph, point] = item;
      add({
        label, value: treatyArticleValue(written, treaty), index: listStart + (item.index ?? 0), source: 'eur-lex',
        celex: celexForTreatyArticle(treaty, articleNumber),
        locator: { kind: 'article', start: Number(articleNumber), paragraph: paragraph ? Number(paragraph) : undefined, ...(point ? { point } : {}) },
      });
    }
  }

  // A range names every article between its ends: "Articles 28-37 TFEU" is ten documents, since
  // each Treaty article carries its own CELEX, and the list pattern above wants a joiner, so a
  // range was read as no citation at all. Each article it names is its own citation.
  //
  // Past a dozen only the two ends are reported. A range that wide is a title or a chapter being
  // pointed at rather than provisions being cited, and forty cards conjured out of one phrase
  // would bury whatever else the footnote said.
  for (const match of text.matchAll(new RegExp(String.raw`\bArticles\s+(\d+)(?:\((\d+)\))?\s*(?:[-–—‑]|\bto\b|à)\s*(\d+)\s+(?:of\s+the\s+|de\s+la\s+)?(${TREATY_NAMES})\b`, 'gi'))) {
    const index = match.index ?? 0;
    const [, first, paragraph, last, treaty] = match;
    const from = Number(first);
    const to = Number(last);
    if (to <= from) continue;
    const label = treatyArticleLabel(treaty);
    const named = to - from > TREATY_RANGE_MAX ? [from, to] : Array.from({ length: to - from + 1 }, (_, step) => from + step);
    for (const articleNumber of named) {
      add({
        label, value: treatyArticleValue(String(articleNumber), treaty), index, source: 'eur-lex',
        celex: celexForTreatyArticle(treaty, String(articleNumber)),
        locator: { kind: 'article', start: articleNumber, paragraph: articleNumber === from && paragraph ? Number(paragraph) : undefined },
      });
    }
  }

  // The Treaty named in full, its article after it: "See also the Treaty on the Functioning of
  // the European Union (‘TFEU’), Article 173". Only with the full title, because "Article 102
  // TFEU, Article 5" is Article 102 of the Treaty followed by some other act's Article 5.
  for (const match of text.matchAll(/\b(Treaty\s+on\s+the\s+Functioning\s+of\s+the\s+European\s+Union|Treaty\s+on\s+European\s+Union)(?:\s*\((?:the\s+)?['‘"“](?:TFEU|TEU)['’"”]\))?\s*,\s*(?:Articles?|Art\.)\s*(\d+)(?:\((\d+)\))?(?:\(([a-z]{1,3})\))?/gi)) {
    const [whole, name, articleNumber, paragraph, point] = match;
    const treaty = treatyCode(name);
    add({
      label: treatyArticleLabel(treaty), value: treatyArticleValue(match[0].slice(whole.lastIndexOf(articleNumber)), treaty),
      index: (match.index ?? 0) + whole.lastIndexOf(articleNumber), source: 'eur-lex',
      celex: celexForTreatyArticle(treaty, articleNumber),
      locator: { kind: 'article', start: Number(articleNumber), paragraph: paragraph ? Number(paragraph) : undefined, ...(point ? { point } : {}) },
    });
  }

  // DG Competition's own case-number convention, distinct from the C(yyyy) decision
  // number above and not preceded by "Decision" at all — confirmed against a real
  // citation ("AT.37990, EC Decision of..."). AT. is antitrust, SA. is State aid,
  const decisionDateFor = (index: number) => decisionDateBefore(text, index, segmentAt(segments, index).start);

  // M. (optionally "COMP/M.") is merger control.
  //
  // A space after the dot is the Commission's own habit too — `Case SA. 103901 – The
  // Netherlands`, `Case M. 11807 – United Group/ Motor Oil`, five of them in the staff working
  // document on its 2025 competition report — and each was read as no citation at all. Taken
  // only where the number cannot be anything else: five or six digits, which no `SA` ending a
  // company's name is followed by, or fewer after the word `Case` itself. The number is then
  // carried in the register's own form, `SA.103901`, which is what the case is looked up by.
  //
  // A colon in place of the dot is the same number again — `Case M:11246 – Rolex/Bucherer`, in
  // the 2026 draft merger guidelines — and is reported as it should have been written. It needs
  // none of the guards a space needs: nothing but a case number is written `M:` and five digits,
  // where `Engie SA. 12345` really is a company's name ending a sentence.
  for (const match of text.matchAll(/\b(?:COMP\/)?(AT|SA|M)([.:])(\s?)(\d{3,6})\b/g)) {
    const index = match.index ?? 0;
    const spaced = Boolean(match[3]);
    const colon = match[2] === ':';
    if (spaced) {
      const before = text.slice(Math.max(0, index - 12), index);
      const afterCase = /\b(?:Cases?|affaires?)\s+$/i.test(before);
      // Where a list or a note starts, never straight after a word: `Engie SA. 12345 …` is a
      // company's name ending a sentence.
      const opensCitation = afterCase || index === 0 || /(?:^|\b(?:and|et|see|See|cf\.)|[(;,:–—-])\s*$/.test(before);
      if (!opensCitation || (match[4].length < 5 && !afterCase)) continue;
    }
    const family = match[1] === 'AT' ? 'antitrust' : match[1] === 'SA' ? 'State aid' : 'merger';
    const caseName = commissionCaseName(text.slice(index + match[0].length, index + match[0].length + COMMISSION_NAME_WINDOW));
    const segment = segmentAt(segments, index);
    const own = commissionCaseTail(text, index + match[0].length, segment.end);
    const parsed = parsePinpointBefore(text, index, segment.start) ?? commissionCasePinpoint(own);
    const section = parsed ? undefined : parseSectionPinpoint(own);
    add({
      label: `Commission ${family} case`, value: match[0], index, source: 'commission',
      ...(spaced || colon ? { caseNumber: `${match[1]}.${match[4]}` } : {}),
      ...(caseName ? { caseName } : {}),
      ...optionalDate(decisionDateFor(index)),
      ...(section ? { locator: section } : { locator: parsed?.locator, pinpoint: parsed?.pinpoint }),
    });
  }

  // The same antitrust files under the numbers they carried before the register adopted `AT.`:
  // `COMP/C-3/37.990` (Intel, with the directorate that ran it), `COMP/38.784`, and before 1999
  // `IV/35.337`. The register files a `COMP/` case under `AT.` and the same five digits —
  // `COMP/C-3/37.990` is `AT.37990` — so that is carried as the case number, and `value` stays
  // what the footnote wrote. A `IV/` number is recognised, so its directorate is not read as a
  // court's case, but not translated: whether the register holds a case that old under `AT.`
  // has not been checked, and a case page that is not there is worse than a search.
  for (const match of text.matchAll(/\b(COMP|IV)\/(?:[A-H]-?\d\/)?(\d{2})\.(\d{3})(?![\d.])/g)) {
    const index = match.index ?? 0;
    const caseName = commissionCaseName(text.slice(index + match[0].length, index + match[0].length + COMMISSION_NAME_WINDOW));
    const segment = segmentAt(segments, index);
    const own = commissionCaseTail(text, index + match[0].length, segment.end);
    const parsed = parsePinpointBefore(text, index, segment.start) ?? commissionCasePinpoint(own);
    const section = parsed ? undefined : parseSectionPinpoint(own);
    add({
      label: 'Commission antitrust case', value: match[0], index, source: 'commission',
      ...(match[1] === 'COMP' ? { caseNumber: `AT.${match[2]}${match[3]}` } : {}),
      ...(caseName ? { caseName } : {}),
      ...optionalDate(decisionDateFor(index)),
      ...(section ? { locator: section } : { locator: parsed?.locator, pinpoint: parsed?.pinpoint }),
    });
  }

  matches.sort((a, b) => a.index - b.index);
  assignRespectively(text, segments, matches);
  return matches;
}

/**
 * "Alpha …, and Beta …, paragraphs 5 and 6 respectively": one pinpoint list for several
 * authorities, taken in order. Read as the last authority's alone it gave Beta both 5 and 6
 * and Alpha nothing, or, before the pinpoint stopped at the next authority, both of them both.
 * Where the list has exactly as many items as there are court citations before it in the
 * segment with no pinpoint of their own, each takes its item; where the count does not match,
 * none takes any, since which item is whose is then not written down.
 */
const RESPECTIVELY = new RegExp(String.raw`${PINPOINT_KEYWORD}\s*((?:\d+(?:\s*(?:[–—‑-]|\bto\b|à)\s*\d+)?)(?:\s*(?:,|\band\b|\bet\b|&)\s*\d+(?:\s*(?:[–—‑-]|\bto\b|à)\s*\d+)?)+)\s*,?\s*(?:respectively|respectivement)\b`, 'gi');

function assignRespectively(text: string, segments: Array<{ start: number; end: number }>, matches: CitationMatch[]): void {
  for (const list of text.matchAll(RESPECTIVELY)) {
    const at = list.index ?? 0;
    const segment = segmentAt(segments, at);
    const cited = matches.filter((citation) => citation.source === 'curia' && citation.index >= segment.start && citation.index < at);
    const items = [...list[1].matchAll(PINPOINT_LIST_ITEM)];
    // The last of them took the whole list as its own pinpoint; the others took nothing.
    const owners = cited.filter((citation, position) => position === cited.length - 1 || !citation.pinpoint);
    for (const citation of owners) { citation.pinpoint = undefined; citation.locator = undefined; }
    if (items.length !== owners.length || owners.length < 2) continue;
    owners.forEach((citation, position) => {
      const parsed = parsePinpoint(`paragraph ${items[position][0]}`, 0);
      citation.pinpoint = parsed?.pinpoint;
      citation.locator = parsed?.locator;
    });
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * `\b` is ASCII-only: it never fires next to an accented letter, so `\bÅkerberg\b`
 * cannot match "Åkerberg" at all and a short form like "Åkerberg Fransson" would
 * silently never resolve. These Unicode-aware lookarounds are the boundary
 * equivalent, and are used everywhere a case name — which is routinely not
 * ASCII — is matched against document text.
 */
const NAME_BOUNDARY_BEFORE = String.raw`(?<![\p{L}\p{N}])`;
const NAME_BOUNDARY_AFTER = String.raw`(?![\p{L}\p{N}])`;

function shortFormPattern(key: string): RegExp {
  // Any hyphen for any hyphen: the Court's French prints "Hoffmann‑La Roche" with a
  // non-breaking one, and the name defined as "Hoffmann-La Roche" was not found in it.
  return new RegExp(`${NAME_BOUNDARY_BEFORE}${escapeRegExp(key).replace(/[-‑–]/g, '[-‑–]')}${NAME_BOUNDARY_AFTER}`, 'giu');
}

// A drafter explicitly declaring a short form right after a full citation — e.g.
// `ECLI:EU:C:2010:512, para. 40 ("Akzo Nobel")` or `Regulation (EU) 2022/1925 (the "DMA")`
// — straight or curly quotes. This is ground truth: a quoted definition states, in the
// document itself, exactly what the drafter means by that short form.
/**
 * A short form the drafter declares in parentheses: `(the "DMA")`, `(‘Hoffmann-La Roche’)`.
 *
 * Single quotation marks matter as much as double ones — they are the Court's own house
 * style, and the style of most EU and British drafting. Recognising only double quotes made
 * every declared short form in every Court document invisible, which is a large part of why
 * a corpus of real Advocate General opinions left cases like "Michelin I" and "Post Danmark
 * II" unresolved while the same opinion had defined them a few footnotes earlier.
 *
 * The captured content stops at the parenthesis rather than at the quote, and takes as much
 * as it can: a name may itself contain an apostrophe indistinguishable from a closing
 * quotation mark, and `(‘L’Oréal’)` has to yield "L’Oréal" rather than "L".
 */
const DEFINED_TERM = /\(\s*(?:the\s+)?["“'‘]([^)]{1,80})["”'’]\s*\)/i;
const DEFINED_TERM_SCAN_WINDOW = 160;

/**
 * A short form named in brackets straight after the citation, unquoted: `EU:C:2020:559
 * (Schrems II).` A name only — a capital, no digits, nothing after the bracket but the end
 * of the sentence or the clause — so "(Grand Chamber)", "(not yet published)" and
 * "(OJ 2016 L 119, p. 1)" are left alone; `looksLikeCaseName` and the formation check refuse
 * the rest. Or a paragraph: "ECLI:EU:C:2017:632 (Intel I) para. 138" (Akman and others, on the
 * 2024 draft guidelines, who go on to cite "Intel I (n 23) para. 133").
 */
const UNQUOTED_NICKNAME = new RegExp(String.raw`^\s*,?\s*\(\s*([A-ZÀ-Þ][^()\d,;:«»"“”‘’]{1,40}?)\s*\)(?=\s*(?:[.,;:]|$)|${PINPOINT_NEXT})`, 'u');
/** Where the case's own name, written after its number, ends: "Case C-240/22 P Commission v Intel (Intel II)". */
function pastItsName(after: string, caseName: string | undefined): number {
  const lead = /^[\s,:–—-]*/.exec(after)![0].length;
  return caseName && after.startsWith(caseName, lead) ? lead + caseName.length : 0;
}
const DEFINED_TERMS = new RegExp(DEFINED_TERM.source, 'gi');

/**
 * A term defined in words rather than by a bracket of its own: "ci-après l’« arrêt Continental
 * Can »", "hereinafter ‘the Continental Can judgment’", "hereinafter referred to as ‘ISU’". The
 * Court and its Advocates General write it inside the citation's bracket, between the case
 * number and the ECLI — Kokott in Towercast, in French — and read for `(the "…")` alone, every
 * later "Arrêt Continental Can, points 25 et 26" resolved to nothing.
 */
//
// Two more shapes, both measured on the Court's own texts. EUR-Lex's French prints the term
// without its guillemets — "(C‑209/10, ci-après l’ arrêt Post Danmark I , EU:C:2012:172)" — so
// an "arrêt", "ordonnance" or "conclusions" followed by a name, up to the comma, is the term.
// And English often closes the bracket with the term alone: "(T‑286/09, EU:T:2014:547, ‘the
// judgment under appeal’)". `definedTermOf` reads whichever group matched.
const DEFINITION_CLAUSE_SOURCE = String.raw`(?:\b(?:ci[-‑]apr[èe]s|hereinafter)\s+(?:(?:d[ée]nomm[ée]e?s?|d[ée]sign[ée]e?s?|referred\s+to\s+as|called)\s+)?(?:l['’]\s*|le\s+|la\s+|les\s+|the\s+)?(?:[«"“'‘]\s*([^»"”’]{1,80}?)\s*[»"”’]|[«"“]?\s*((?:arr[êe]t|ordonnance|conclusions)\s+[^,;()«»"“”]{1,60}?)(?=\s*[,;)]))|[,;]\s*[‘"“]\s*([^’"”]{1,80}?)\s*[’"”]\s*(?=\)))`;
const definedTermOf = (match: RegExpExecArray | RegExpMatchArray) => match[1] ?? match[2] ?? match[3] ?? '';
const DEFINITION_CLAUSE = new RegExp(DEFINITION_CLAUSE_SOURCE, 'i');
const DEFINITION_CLAUSES = new RegExp(DEFINITION_CLAUSE_SOURCE, 'gi');

/** A defined term's words as a short form is written: "the Continental Can judgment" is found as "Continental Can judgment". */
const definedKey = (term: string) => term.trim().replace(/^(?:the|l['’]|le|la|les)\s*/i, '').toLowerCase();

/**
 * How far past an act its defined term may sit. An act is cited with its full title and its
 * Official Journal reference before the term — "Regulation (EU) 2022/1925 … on contestable and
 * fair markets in the digital sector and amending Directives (EU) 2019/1937 and (EU) 2020/1828
 * (Digital Markets Act), OJ L 265, 12.10.2022, p. 1 (the "DMA")" puts it 255 characters on —
 * and a term out of reach was never registered, so every later "Article 5(2) DMA" was lost.
 * A term still belongs only to the citation nearest before it, which is what keeps the longer
 * reach from handing one act's term to another.
 */
const ACT_DEFINED_TERM_WINDOW = 400;

/**
 * An act's provision written straight after the act's defined term: "(the "DMA"), Article
 * 6(7)". The term can sit beyond the reach of the ordinary pinpoint scan, past the act's title
 * and its Official Journal reference, and there the provision was lost. Taken only where the
 * provision follows the term directly and no other authority stands between the act and its
 * term — "Regulation (EC) No 1/2003 and Regulation (EC) No 773/2004 (the "Implementing
 * Regulation"), Article 10" is Article 10 of the second.
 */
function pinpointAfterDefinedTerm(text: string, end: number, limit: number): ParsedPinpoint | undefined {
  const window = text.slice(end, Math.min(limit, end + ACT_DEFINED_TERM_WINDOW));
  const term = DEFINED_TERM.exec(window);
  if (!term) return undefined;
  if (new RegExp(NEXT_AUTHORITY.source, 'i').test(window.slice(0, term.index))) return undefined;
  const after = end + (term.index ?? 0) + term[0].length;
  const tail = pinpointWindow(text, after, limit).replace(/^[\s,;:]*/, '');
  const match = PINPOINT_PATTERN.exec(tail);
  // "(the “GDPR”), Article 6(1)e": see `endsOnLetteredNumber`.
  return match && match.index === 0 && !endsOnLetteredNumber(tail, match) ? fromPinpointMatch(match) : undefined;
}

/**
 * A provision written straight before a defined act's term: "Article 5(2) DMA", "Article 5(2)
 * of the DMA", "recital 36 DMA" — the way a memo cites an act it has defined, as it writes
 * "Article 102 TFEU". Read only for a term that names an act; a court document's name is never
 * cited so.
 */
const LISTED_PROVISIONS = String.raw`(?:\s*(?:,\s*(?:and|et)\b|,|\band\b|\bet\b|&)\s*\d+(?:\(\d+\))?(?:\([a-z]{1,3}\))?${PINPOINT_RANGE})*`;
const PROVISION_BEFORE_TERM = new RegExp(`${PINPOINT_KEYWORD}\\s*(\\d+(?:\\(\\d+\\))?(?:\\([a-z]{1,3}\\))?${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${LISTED_PROVISIONS})\\s*(?:(?:of|in)\\s+(?:the\\s+)?|de\\s+la\\s+|du\\s+|de\\s+l['’]\\s*)?$`, 'i');

/**
 * A court document's paragraphs written before its defined term, with the word that says
 * whose they are: "points 40 à 42 de l’arrêt attaqué", "paragraphs 59 to 62 of the judgment
 * under appeal". Unlike an act's, never without that word — "…, paragraph 5 Intel" is not a
 * way anyone cites a judgment.
 */
const PARAGRAPHS_BEFORE_TERM = new RegExp(String.raw`(?:\b(?:points?|paragraphs?|paras\.?|para\.|pt\.?)|§{1,2}|¶{1,2})\s*(\d+${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER})\s*(?:of\s+(?:the\s+)?|de\s+la\s+|du\s+|de\s+l['’]\s*)$`, 'i');

function paragraphsBeforeTerm(text: string, index: number, floor: number): ParsedPinpoint | undefined {
  return fromPinpointMatch(PARAGRAPHS_BEFORE_TERM.exec(text.slice(Math.max(floor, index - PINPOINT_BEFORE_WINDOW), index)));
}

/**
 * The bracket that closes around a citation: the position of the `)` matching the innermost
 * `(` open at `index`, or -1 where the citation is not inside a bracket (or it does not close
 * before `limit`).
 */
function closingBracketAfter(text: string, from: number, index: number, limit: number): number {
  let depth = 0;
  for (let at = from; at < index; at += 1) {
    if (text[at] === '(') depth += 1;
    else if (text[at] === ')' && depth > 0) depth -= 1;
  }
  if (depth === 0) return -1;
  for (let at = index, open = 0; at < limit; at += 1) {
    if (text[at] === '(') open += 1;
    else if (text[at] === ')') {
      if (open === 0) return at;
      open -= 1;
    }
  }
  return -1;
}

/**
 * Where the sentence a short form stands in ends. Its pinpoint is read no further: Wahl's
 * opinion in Intel, in French, writes "Points 76 et 77 de l’arrêt attaqué. Voir également arrêt
 * Hoffmann‑La Roche, point 89", and the judgment under appeal was given the next sentence's
 * point 89.
 */
function sentenceEnd(text: string, from: number, limit: number): number {
  const stop = /[.!?]\s+(?=\p{Lu})/u.exec(text.slice(from, limit));
  return stop ? from + (stop.index ?? 0) + 1 : limit;
}

/**
 * A pinpoint written beside a short form, and only there: "EUMR, Article 2", "Akzo Nobel,
 * cited above, paragraph 40", "Intel, at para 138". Nothing may stand between the two but
 * punctuation, a word saying where the full citation was, and "at".
 *
 * Read anywhere in the sentence instead — which is what a pinpoint after a full citation is,
 * since a footnote that cites is almost all citation — a short form standing in ordinary prose
 * collected a pinpoint belonging to something else. Both of these are the 2026 draft merger
 * guidelines': "The rules set out in the EUMR are among the competition rules referred to in
 * Article 3(1)(b) of the TFEU" gave the Regulation the Treaty's article, and "The EUMR contains
 * neither positive nor negative presumptions … (ibid., paragraph 71)" gave it the paragraph of
 * the judgment cited beside it. A footnote's prose is the one place a short form appears with
 * no pinpoint of its own and plenty of other authorities' nearby.
 *
 * An opening bracket counts as punctuation, because a pinpoint is routinely written in one
 * straight after the name: Rantos in Super League writes "Judgment in MOTOE (paragraphs 51 and
 * 52)". It opens nothing up — in both footnotes above, words stand between the term and the
 * pinpoint, not a bracket.
 *
 * Bare "para" is admitted here although `PINPOINT_KEYWORD` refuses it, for the reason
 * `ADJACENT_BARE_PARA` admits it: directly after the term it cannot be the ordinary word.
 */
const PINPOINT_BESIDE_TERM = new RegExp(
  String.raw`^[\s,;:(\[]*(?:(?:cited\s+(?:above|supra|in\s+(?:foot)?notes?\s+\d+(?:\s+above)?)|op\.\s*cit\.|loc\.\s*cit\.|supra(?:,?\s+(?:foot)?note\s+\d+)?)[\s,;:(\[]*)?(?:at\s+)?(?=(?:${PINPOINT_KEYWORD}|paras?\b)\s*\d)`,
  'i',
);

/**
 * "Unilever (n 34) [52]" is paragraph 52: UK practice writes a judgment's paragraphs so, after the
 * footnote's number. Four digits that make a year open the reference to a report, "[2017] ECR".
 */
const PASSAGE_NEXT = String.raw`(?:${PINPOINT_NEXT}|\s*,?\s*(?:at\s+)?\[\d)`;
const PARAGRAPHS_IN_BRACKETS = /^[\s,;:]*(?:at\s+)?((?:\[(?!(?:19|20)\d{2}\])\d{1,4}(?:\s*(?:,|and|&|to|[–—‑-])\s*\d{1,4})*\](?:\s*(?:,|and|&|to|[–—‑-])\s*(?=\[\d))?)+)/i;

/** The pinpoint a short form carries, where it carries one: beside it, or written before it. */
function pinpointForShortForm(
  text: string, spanStart: number, from: number, segment: { start: number; end: number }, actsOnly: boolean, numbered = false,
): ParsedPinpoint | undefined {
  const before = actsOnly
    ? provisionBeforeTerm(text, spanStart, segment.start)
    : paragraphsBeforeTerm(text, spanStart, segment.start);
  if (before) return before;
  const limit = sentenceEnd(text, from, segment.end);
  // Past "paragraph 71 above", which is the citing document's own, to what stands beside it.
  const own = LEADING_OWN_PARAGRAPH.exec(text.slice(from, limit));
  const start = from + (own?.[0].length ?? 0);
  const beside = PINPOINT_BESIDE_TERM.exec(text.slice(start, limit));
  if (beside) return parsePinpoint(text, start + beside[0].length, limit);
  const inBrackets = numbered && !actsOnly ? PARAGRAPHS_IN_BRACKETS.exec(text.slice(start, limit)) : null;
  return inBrackets ? parsePinpoint(`paragraphs ${inBrackets[1].replace(/[[\]]/g, '')}`, 0) : undefined;
}

function provisionBeforeTerm(text: string, index: number, floor: number): ParsedPinpoint | undefined {
  const head = text.slice(Math.max(floor, index - PINPOINT_BEFORE_WINDOW), index);
  return fromProvisionBefore(head, PROVISION_BEFORE_TERM.exec(head)) ?? frenchArticleBefore(head);
}

/**
 * A defined term naming a kind of instrument that detection never reports — a notice, a set
 * of guidelines, a communication. Whatever such a term names, it is not any citation found
 * in the footnote, so it is bound to none of them.
 */
const UNDETECTED_INSTRUMENT_TERM = /\b(?:Notice|Guidelines?|Guidance|Communication|Best Practices|Working (?:Document|Paper))\b/i;

/** The kind of act a defined term says it names: its last word in English, its first in French. */
const TERM_KIND_LAST = /(?:^|\s)(decision|regulation|directive|recommendation)s?$/i;
const TERM_KIND_FIRST = /^(?:l['’]\s*|(?:the|la|le|les)\s+)?(d[ée]cision|r[èe]glement|directive|recomm[ae]ndation|regulation)s?(?!\p{L})/iu;

/**
 * Whether a defined term names an act of another kind than the one cited before it.
 *
 * "… initiate the procedure laid down in Article 108(2) TFEU in respect of the Award (the ‘Opening
 * Decision’)": the Treaty article is the nearest citation to the term, and no decision. Bound to it,
 * "Opening Decision, recital (88)" opened Article 108 in eleven footnotes of the Commission's Antin
 * decision. What the term does name is a document of the file, which Ibid cannot open. A court's
 * decision and a Commission case are left alone: both are called "decision", and rightly.
 */
function namesAnotherKindOfAct(term: string, citation: Pick<CitationMatch, 'source' | 'celex'>): boolean {
  if (citation.source !== 'eur-lex' || !citation.celex) return false;
  const kind = (TERM_KIND_LAST.exec(term.trim()) ?? TERM_KIND_FIRST.exec(term.trim()))?.[1];
  // `32015R1589`: an act of the Union, its year, and the letter of its kind.
  return kind !== undefined && !citation.celex.startsWith(`3${citation.celex.slice(1, 5)}${actSector(kind)}`);
}

/** The name of an instrument, where one opens the reference a citation sits inside. */
const INSTRUMENT_NOUN = /\b(?:Notice|Guidelines?|Guidance|Communication|Best Practices|Working (?:Document|Paper)|Regulations?|Règlements?|Directives?|Decisions?|Décisions?|Recommendations?|Recommandations?|Judge?ments?)\b/i;

const SENTENCE_BREAK = /[.!?]["”’']?\s+(?=[A-Z“‘"'])/g;

/**
 * Whether an act or a Treaty article is cited as part of how some other instrument is
 * described, rather than in its own right.
 *
 * The Commission's 2026 draft merger guidelines define a term straight after the Merger
 * Regulation: `Commission Notice on a simplified treatment for certain concentrations under
 * Council Regulation (EC) No 139/2004 on the control of concentrations between undertakings,
 * OJ C 160, 5.5.2023, p.1 (‘Notice on Simplified Procedure’)`. The Regulation is there only to
 * say what the Notice is about, and the term names the Notice — but the Regulation was the
 * nearest citation to it, so the term was bound to 32004R0139 and every later `Notice on
 * Simplified Procedure, paragraph 5(d)(bb)` put the Merger Regulation on screen as the
 * document cited. A real text, correctly retrieved, under a citation it is not.
 *
 * Read from the reference itself: something before this citation in the same sentence, and
 * since the last term declared there, names an instrument. The same shape covers an act in
 * another act's title (`… implementing Council Regulation (EC) No 139/2004 …`) and a Treaty
 * article in a judgment's (`Judgment of …, interpreting Article 102 TFEU`). Only acts and
 * Treaty articles are asked, because they are what turns up inside titles; a case-law
 * citation opens with `Judgment of …`, and that is its own reference, not someone else's.
 *
 * Wrong in the safe direction when it is wrong. A term refused here is left undefined, and a
 * later use of it resolves to nothing rather than to a document.
 */
/**
 * A name, as against a concept: what a document's running text may be read to define.
 *
 * In prose a quoted parenthesis is as often a concept as a short form — the guidelines on
 * exclusionary abuses define "(‘objective necessity defence’)" one sentence after citing
 * Article 102 TFEU, and taken as a short form that became a name for the Treaty article. An
 * instrument's short form is capitalised throughout or is an acronym: EUMR, Merger Regulation,
 * Digital Markets Act.
 */
const INSTRUMENT_SHORT_FORM = /^(?:[A-Z]{2,10}|(?:[A-Z][\w’'-]*)(?:\s+(?:of|on|and|the|de|du|des|la)\s+[\w’'-]+|\s+[A-Z][\w’'-]*)*)$/u;

/**
 * The short forms a document's own text defines, for the footnotes to resolve against.
 *
 * A document routinely defines its most-cited act in its first paragraph rather than in a
 * note: the Commission's 2026 draft merger guidelines open "Council Regulation (EC) No
 * 139/2004 of 20 January 2004 on the control of concentrations between undertakings (‘EUMR’)
 * requires …" and then cite "EUMR, Article 2" in 26 footnotes. Reading the notes alone, those
 * came out as nothing at all where an article followed the term, and as a short form the
 * document never defined where a recital did.
 *
 * Deliberately narrower than what a note's citation may declare. Only a quoted parenthesis
 * directly after the citation is read, it may not cross a sentence, and it has to read as a
 * name — a note is a citation and nearly everything in it is about that citation, while prose
 * is prose, and a sentence allowed to name a later footnote's authority is a sentence allowed
 * to decide what that footnote means. Nothing the text cites is reported from here, and no
 * generated case-name variant is registered: a citation in the running text is the
 * parenthesis reader's to report.
 */
function termsDefinedInProse(paragraphs: readonly string[]): Array<{ key: string; citation: RegisteredCitation }> {
  const found: Array<{ key: string; citation: RegisteredCitation }> = [];
  for (const text of paragraphs) {
    if (!DEFINED_TERM.test(text)) continue;
    const hardMatches = detectCitations(text);
    const segments = citationSegments(text);
    for (const citation of hardMatches) {
      const registered = toRegistered(citation);
      if (!identityOf(registered)) continue;
      const windowStart = citation.index + citation.value.length;
      const segment = segmentAt(segments, citation.index);
      const reach = citation.source === 'eur-lex' ? ACT_DEFINED_TERM_WINDOW : DEFINED_TERM_SCAN_WINDOW;
      const after = text.slice(windowStart, Math.min(segment.end, windowStart + reach));
      const parenthetical = DEFINED_TERM.exec(after);
      if (!parenthetical) continue;
      const start = windowStart + (parenthetical.index ?? 0);
      const term = parenthetical[1].trim();
      // The nearest citation before the term owns it, as in a note; and the refusals a note's
      // definition gets apply here too.
      if (hardMatches.some((other) => other.index >= windowStart && other.index < start)) continue;
      if (new RegExp(SENTENCE_BREAK.source).test(after.slice(0, parenthetical.index ?? 0))) continue;
      if (!INSTRUMENT_SHORT_FORM.test(term)) continue;
      if (UNDETECTED_INSTRUMENT_TERM.test(term) || namesAnotherKindOfAct(term, citation)) continue;
      if (citedWithinAnotherInstrument(text, citation, segment.start)) continue;
      found.push({ key: term.toLowerCase(), citation: registered });
    }
  }
  return found;
}

function citedWithinAnotherInstrument(text: string, citation: Pick<CitationMatch, 'index' | 'source'>, segmentStart: number): boolean {
  if (citation.source !== 'eur-lex') return false;
  const before = text.slice(segmentStart, citation.index);
  let from = 0;
  for (const boundary of before.matchAll(SENTENCE_BREAK)) from = (boundary.index ?? 0) + boundary[0].length;
  for (const term of before.matchAll(DEFINED_TERMS)) from = Math.max(from, (term.index ?? 0) + term[0].length);
  return INSTRUMENT_NOUN.test(before.slice(from));
}

type RegisteredCitation = Pick<CitationMatch, 'label' | 'source' | 'celex' | 'alternativeCelexes' | 'ecli' | 'caseNumber' | 'caseName' | 'documentType' | 'documentTypeStated' | 'statedDate'>;

type RegistryEntry = {
  key: string;
  method: 'explicit_alias' | 'generated_variant' | 'numbered_footnote';
  /** A declared name that counts only where a pinpoint follows it — the name a defined term was built on. */
  needsPinpoint?: boolean;
  /** Reading-order rank, so the *nearest preceding* entry wins when a key was registered more than once. */
  order: number;
  citation: RegisteredCitation;
};

function identityOf(citation: RegisteredCitation): string | undefined {
  return citation.ecli ?? citation.celex ?? citation.caseNumber ?? citation.caseName;
}

/**
 * Whether two registrations name the same authority. This cannot be a single
 * identity string, because a document routinely states the *same* case by
 * different identifiers in different footnotes — "…v Commission,
 * ECLI:EU:C:2010:512" in one and "Case C-550/07 P, …v Commission" in another.
 * Keying on "first identifier present" made those two look like two different
 * authorities, so every later short form referring to them was reported as
 * ambiguous between a case and itself. Found against a real test document; it
 * broke exactly the citations the short-form work exists to handle.
 *
 * The rule: the first identifier kind both sides actually have decides, so
 * conflicting ECLIs are always different documents. Only when they share no
 * identifier at all does the case name decide — and a differing document type
 * blocks that outright, since a judgment and the Advocate General's opinion in
 * the same case share a name but are not the same document.
 */
function courtOf(citation: RegisteredCitation): string | undefined {
  return (/^ECLI:EU:([CT]):/i.exec(citation.ecli ?? '') ?? /^([CT])-/i.exec(citation.caseNumber ?? ''))?.[1]?.toUpperCase();
}

function sameAuthority(a: RegisteredCitation, b: RegisteredCitation): boolean {
  if (a.documentType !== b.documentType) return false;
  // An appeal and the judgment under appeal share their case name exactly ("Akzo Nobel v
  // Commission" is both T-125/03 and C-550/07 P), so the name-based fallback below could
  // merge them when one is cited by ECLI only and the other by case number only. Both
  // spellings carry the court, and the court differs — checking it rules that out without
  // needing an identifier in common.
  const courts = [courtOf(a), courtOf(b)];
  if (courts[0] && courts[1] && courts[0] !== courts[1]) return false;

  // Most specific first, because these do not all identify the same thing. An ECLI and a
  // CELEX name a *document*; a case number names the case, and one case holds a judgment, an
  // order and an opinion. Comparing the case number before the CELEX meant a document cited
  // once as `C-95/04 P` and once as `C-95/04` was two separate authorities however plainly
  // its CELEX said otherwise — so the reviewer was offered the same judgment twice, one of
  // the two under a name that had lost its suffix.
  if (a.ecli && b.ecli) return a.ecli === b.ecli;
  if (a.celex && b.celex) return a.celex === b.celex;
  if (a.caseNumber && b.caseNumber) return caseIdentity(a.caseNumber) === caseIdentity(b.caseNumber);
  // The name is the case's, and says nothing of which of its documents: not enough for an order on
  // costs or on interim measures, which has the name of the judgment.
  if ([a, b].some(({ caseNumber }) => caseNumber && proceedingOf(caseNumber))) return false;
  return Boolean(a.caseName && b.caseName && a.caseName.toLowerCase() === b.caseName.toLowerCase());
}

/**
 * A case number without the letters that only say how the case came to the Court.
 *
 * `C-97/08 P` is the appeal, and a drafter routinely writes the `P` in one footnote and leaves it
 * off in the next. `T-286/09 DEP` is another document than `T-286/09`: with its letters left off as
 * well, the order on costs was given the judgment's ECLI by an earlier footnote, and opened it.
 * Only reached where neither citation carries an ECLI or a CELEX, so a genuine order and judgment in
 * one case are told apart above — by their document type, and by the CELEX they derive.
 */
function caseIdentity(value: string): string {
  const upper = value.toUpperCase().replace(/[\u2010-\u2015]/g, '-');
  const match = /^([CTF])-?(\d{1,4})\/(\d{2,4})/.exec(upper);
  if (!match) return upper;
  const proceeding = proceedingOf(value);
  return `${match[1]}-${Number(match[2])}/${match[3]}${proceeding ? ` ${proceeding}` : ''}`;
}

/** What stands between a name and an identifier that are one citation: "Intel (n 1), Case C-413/14 P, EU:C:2017:632". */
const BESIDE_AN_IDENTIFIER = /^(?:[^\p{Ll};§¶[]|(?:[Cc]ases?|[Jj]oined|[Aa]ffaires?)(?!\p{L}))*$/u;

/** Whether two citations are of one case, by its number: the judgment in it, and the Opinion. */
const ofOneCase = (a: RegisteredCitation, b: RegisteredCitation) =>
  a.caseNumber !== undefined && b.caseNumber !== undefined && caseIdentity(a.caseNumber) === caseIdentity(b.caseNumber);

/**
 * Folds in everything the document has already said about this same authority. A footnote
 * citing only an ECLI cannot produce a CELEX — an ECLI is not derivable to one — so it
 * could only ever offer a search link, even when an earlier footnote gave the case number
 * that does derive. Repeated to a fixed point, because merging can reveal a match that was
 * not visible before: gaining a case name from one entry can then match another.
 */
function enrichFromRegistry(citation: RegisteredCitation, registry: RegistryEntry[]): RegisteredCitation {
  let enriched = citation;
  for (let pass = 0; pass < 3; pass += 1) {
    const before = enriched;
    for (const entry of registry) {
      if (sameAuthority(enriched, entry.citation)) enriched = mergeCitations(enriched, entry.citation);
    }
    if (identityOf(before) === identityOf(enriched) && before.celex === enriched.celex
      && before.caseNumber === enriched.caseNumber && before.caseName === enriched.caseName) break;
  }
  return enriched;
}

/**
 * Once two registrations are known to be the same authority, each may hold an
 * identifier the other lacks. Merging them is what lets a short form resolved
 * from a name-and-ECLI footnote still carry the case number — and therefore the
 * CELEX — that a different footnote supplied, so the judgment text can actually
 * be fetched instead of falling back to a search link.
 */
function mergeCitations(a: RegisteredCitation, b: RegisteredCitation): RegisteredCitation {
  // The other numbers a joined judgment may be filed under go with the CELEX they are
  // alternatives to. `Ibid.` carried the CELEX alone, and where EUR-Lex files the judgment under
  // another of its numbers it gave a link where the footnote above had opened the paragraph.
  const [kept, other] = a.celex || !b.celex ? [a, b] : [b, a];
  // One case can hold two judgments under one number, given years apart: "Judgment of 12 June 2014,
  // Intel v Commission, T-286/09", after a footnote with the ECLI of the one given on 26 January
  // 2022, was handed that ECLI, and opened the other judgment by it.
  const ecli = a.ecli ?? (inTheYearOf(b.ecli, a.statedDate) ? b.ecli : undefined);
  return {
    label: a.label, source: a.source,
    ecli, celex: kept.celex,
    ...optionalAlternatives(kept.alternativeCelexes ?? (kept.celex === other.celex ? other.alternativeCelexes : undefined)),
    caseNumber: a.caseNumber ?? b.caseNumber, caseName: a.caseName ?? b.caseName,
    documentType: a.documentType ?? b.documentType,
    documentTypeStated: a.documentTypeStated || b.documentTypeStated,
    ...optionalStatedDate(a.statedDate ?? b.statedDate),
  };
}

/** Whether an ECLI is of the year a date gives, where there is both. */
const inTheYearOf = (ecli: string | undefined, date: string | undefined) => !ecli || !date || /^ECLI:EU:[A-Z]:(\d{4}):/.exec(ecli)?.[1] === date.slice(0, 4);

const optionalAlternatives = (celexes: string[] | undefined) => (celexes?.length ? { alternativeCelexes: celexes } : {});

function toRegistered(citation: CitationMatch): RegisteredCitation {
  return {
    label: citation.label, source: citation.source, celex: citation.celex, ...optionalAlternatives(citation.alternativeCelexes), ecli: citation.ecli,
    caseNumber: citation.caseNumber, caseName: citation.caseName,
    documentType: citation.documentType, documentTypeStated: citation.documentTypeStated,
    ...optionalStatedDate(citation.statedDate),
  };
}

function toCandidate(citation: RegisteredCitation): CitationCandidate {
  return {
    label: citation.label, source: citation.source, caseName: citation.caseName,
    caseNumber: citation.caseNumber, celex: citation.celex, ...optionalAlternatives(citation.alternativeCelexes),
    ecli: citation.ecli, documentType: citation.documentType, ...optionalStatedDate(citation.statedDate),
  };
}

/** The date the document last gave this decision, for a short form that writes none of its own. */
function lastDateGiven(citation: RegisteredCitation, registry: readonly RegistryEntry[]): string | undefined {
  let last: RegistryEntry | undefined;
  for (const entry of registry) {
    if (entry.citation.statedDate && (!last || entry.order > last.order) && sameAuthority(entry.citation, citation)
      && inTheYearOf(citation.ecli, entry.citation.statedDate)) last = entry;
  }
  return last?.citation.statedDate;
}

/**
 * Party names that identify hundreds of unrelated cases and therefore cannot
 * shorten any of them. "v Commission" is the single most common ending in EU
 * case law; a variant that resolved on it would match the wrong authority
 * constantly.
 */
const GENERIC_PARTY_NAMES = new Set([
  'commission', 'european commission', 'commission of the european communities', 'ec',
  'council', 'council of the european union', 'european council', 'parliament', 'european parliament',
  'court', 'court of justice', 'court of auditors', 'ecb', 'european central bank', 'eu', 'european union',
  'others', 'and others', 'e.a.', 'ea', 'member states', 'member state',
  'austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czech republic', 'denmark', 'estonia',
  'finland', 'france', 'germany', 'greece', 'hungary', 'ireland', 'italy', 'latvia', 'lithuania',
  'luxembourg', 'malta', 'netherlands', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia',
  'spain', 'sweden', 'united kingdom',
]);

/**
 * Words that begin a great many company names but carry no identity on their
 * own. A one-word variant built from these would match ordinary prose — a
 * document citing "Digital Rights Ireland" must not have every later mention of
 * "Digital" treated as a reference back to it.
 */
const WEAK_LEAD_WORDS = new Set([
  'digital', 'european', 'national', 'international', 'general', 'federal', 'royal', 'united',
  'new', 'data', 'open', 'smart', 'global', 'first', 'air', 'post', 'bank', 'group', 'union',
  'central', 'north', 'south', 'east', 'west', 'deutsche', 'nederlandse', 'société', 'sociedad',
]);

const CORPORATE_SUFFIX = /\s+(?:and\s+others|e\.?\s?a\.?|ltd\.?|limited|gmbh|a\.?g\.?|s\.?a\.?|n\.?v\.?|b\.?v\.?|s\.?p\.?a\.?|plc|inc\.?|corp(?:oration)?\.?|sarl|sas|oy|ab|aps|kft|se|llc|kg|co\.?)$/i;

function stripCorporateSuffixes(value: string): string {
  let result = value.trim();
  for (let pass = 0; pass < 3 && CORPORATE_SUFFIX.test(result); pass += 1) {
    result = result.replace(CORPORATE_SUFFIX, '').trim();
  }
  return result;
}

function isUsableVariant(value: string): boolean {
  if (value.length < 3 || value.length > 120) return false;
  // Lower case only for a party that writes itself so — thyssenkrupp, bpost — which is the
  // only way a name reaching here can start with one (see `looksLikeCaseName`).
  if (!/^[\p{L}0-9]/u.test(value) || (/^[a-zà-ÿ]/.test(value) && value.length < 4)) return false;
  if (GENERIC_PARTY_NAMES.has(value.toLowerCase())) return false;
  if (NOT_A_CASE_NAME.test(value)) return false;
  return /[A-Za-zÀ-ÿ]{2}/.test(value);
}

/**
 * Generates the shortened forms a drafter plausibly uses for a case they have
 * already cited in full, for the very common situation where no short form was
 * ever declared in quotes. From "Akzo Nobel Chemicals and Akcros Chemicals v
 * Commission": drop the defendant, drop the secondary applicant, then keep
 * successively shorter prefixes of the lead party — "Akzo Nobel Chemicals",
 * "Akzo Nobel", "Akzo".
 *
 * Generic institutional defendants and bare Member State names are never
 * emitted (they identify hundreds of cases, so they can shorten none of them),
 * and a one-word variant is skipped when that word is one of the many generic
 * company-name openers.
 */
export function shortNameVariants(caseName: string): string[] {
  // "Google and Alphabet v Commission (Google Android)": the nickname is how the document
  // goes on to cite the case, so it is a short form in its own right, and the parties are
  // varied without it — "Commission (Google" is not a name anyone writes.
  const nicknamed = /^(.+?)\s*\(([^()]+)\)$/.exec(caseName);
  if (nicknamed && !COURT_FORMATION.test(nicknamed[2])) {
    const nickname = tidyCaseName(nicknamed[2]);
    return [...new Set([caseName, ...shortNameVariants(nicknamed[1]), ...(isUsableVariant(nickname) ? [nickname] : [])])];
  }
  // French writes the parties either side of a slash, "Intel/Commission", where English
  // writes "Intel v Commission"; "arrêt Intel, point 139" is the same short form as
  // "Intel, paragraph 139", so the slash is read as the separator it is.
  const french = FRENCH_PARTY_SEPARATOR.exec(caseName);
  if (french && !PARTY_SEPARATOR.test(caseName)) {
    const english = `${caseName.slice(0, french.index)} v ${caseName.slice(french.index + french[0].length)}`;
    return [...new Set([caseName, ...shortNameVariants(english).filter((variant) => !PARTY_SEPARATOR.test(variant))])];
  }
  const variants = new Set<string>();
  const applicantVariants = new Set<string>();

  const addTo = (targets: Array<Set<string>>, value: string) => {
    const cleaned = tidyCaseName(value);
    if (isUsableVariant(cleaned)) for (const target of targets) target.add(cleaned);
  };
  const addParty = (targets: Array<Set<string>>, party: string) => {
    const cleaned = stripCorporateSuffixes(party);
    addTo(targets, cleaned);
    const words = cleaned.split(/\s+/).filter(Boolean);
    for (let count = words.length - 1; count >= 1; count -= 1) {
      const prefix = words.slice(0, count).join(' ');
      if (count === 1 && WEAK_LEAD_WORDS.has(prefix.toLowerCase())) continue;
      addTo(targets, prefix);
    }
  };

  addTo([variants], caseName);
  const sides = caseName.split(PARTY_SEPARATOR);
  const applicantSide = sides[0] ?? caseName;
  addTo([variants, applicantVariants], applicantSide);
  addTo([variants, applicantVariants], stripCorporateSuffixes(applicantSide));

  // Every named party, on both sides — not just the applicant. A case is not always known
  // by whoever happens to be first on the record: Schrems II is "Data Protection
  // Commissioner v Facebook Ireland and Schrems", and every lawyer calls it Schrems.
  // Generating applicant-side names only made that case unreachable by its own common
  // name, and — worse — left a document citing both Schrems judgments resolving a bare
  // "Schrems" silently to the first one, since the second could never match. Generic
  // institutions and Member States are still filtered out by `isUsableVariant`, which is
  // what keeps "v Commission" from becoming a short form for hundreds of cases.
  for (const party of applicantSide.split(/\s+(?:and|et|&)\s+/i)) addParty([variants, applicantVariants], party);
  for (const side of sides.slice(1)) for (const party of side.split(/\s+(?:and|et|&)\s+/i)) addParty([variants], party);

  // "Akzo Nobel v Commission" — the applicant shortened but the defendant kept. This is a
  // form drafters use constantly and it is not reachable from the party names alone, since
  // those all drop "v Commission" entirely. Only applicant-side variants take a defendant,
  // so this never produces a defendant paired with itself.
  const separator = PARTY_SEPARATOR.exec(caseName);
  const defendant = separator ? caseName.slice((separator.index ?? 0) + separator[0].length).trim() : '';
  if (defendant) {
    for (const applicantVariant of applicantVariants) {
      if (PARTY_SEPARATOR.test(applicantVariant)) continue;
      addTo([variants], `${applicantVariant}${separator![0]}${defendant}`);
      addTo([variants], `${applicantVariant} v ${defendant}`);
    }
  }

  return [...variants];
}

/**
 * A generated variant is inferred, not declared, so it is only accepted where the
 * text is unmistakably citing rather than narrating: the name has to carry a
 * pinpoint. "Akzo Nobel, para. 45" is a citation; "the Akzo Nobel line of cases"
 * is prose, and treating it as a citation would put a source panel behind a
 * phrase the drafter never meant as a reference.
 */
// A bracket may open between: "Judgment in MOTOE (paragraphs 51 and 52)".
const ADJACENT_PINPOINT = new RegExp(String.raw`^[\s,;:(]*(?:at\s+)?${PINPOINT_KEYWORD}\s*\d`, 'i');
const ADJACENT_PINPOINT_WINDOW = 40;

function hasAdjacentPinpoint(text: string, endIndex: number, limit: number): boolean {
  const tail = text.slice(endIndex, Math.min(limit, endIndex + ADJACENT_PINPOINT_WINDOW));
  return ADJACENT_PINPOINT.test(tail) || ADJACENT_BARE_PARA.test(tail);
}

/**
 * `Ibid.` and its spellings. Anchored to the start of its segment, because that is
 * where the word actually occurs in drafting — it leads a citation, it never sits in
 * the middle of one. The anchor is what makes the match safe: the bare token is
 * otherwise short and common enough ("id.") that scanning for it anywhere in a
 * footnote would eventually read prose as a citation.
 *
 * A lead-in is allowed before it ("See ibid."), and `id` is the one spelling that
 * requires its period — unlike the others it is a word fragment in both English and
 * French, and the period is what marks it as the abbreviation.
 *
 * Control characters are skipped along with the whitespace and quotes. Word opens a
 * footnote's text with the reference mark that draws its number (`U+0002`), which is not
 * whitespace and so sat between the anchor and the word — silently turning every `Ibid.`
 * in a real document into no citation at all. The pane strips those marks before it gets
 * here, and this makes the anchor unable to be defeated that way a second time by a caller
 * that does not: for a word whose entire meaning is "the authority above", failing to
 * recognise it is indistinguishable from a footnote that cites nothing.
 */
const IBID_REFERENCE = new RegExp(
  String.raw`^[\s(«"'“‘\p{Cc}]*(?:(?:see(?:\s+also)?|cf\.?|voir|but\s+see|compare|accord|and)\s+)?((?:ibidem|ibid|idem)\.?|id\.)(?![\p{L}\p{N}])`,
  'iu',
);

/**
 * How the Court and the Commission write `supra note 4`: "Intel v Commission, cited in
 * footnote 2, paragraph 136", "cited above in footnote 17", and in French "précité à la note
 * 15" or "cité à la note de bas de page 15". Every one ends on the footnote's number, which is
 * what makes it a numbered reference rather than a name. `footnote 13 above` alone is not
 * here: "As defined in footnote 13 above" points at a definition, not at an authority.
 */
const CITED_IN_NOTE = String.raw`(?:(?:cited|quoted|referred\s+to|mentioned)(?:\s+(?:above|supra|earlier|previously))?\s*,?\s*(?:in|at)\s+(?:foot)?notes?|pr[ée]cit[ée]e?s?\s*,?\s*(?:(?:[àa]|dans)\s+la\s+)?note(?:\s+de\s+bas\s+de\s+page)?|cit[ée]e?s?\s*,?\s*(?:[àa]|dans)\s+la\s+note(?:\s+de\s+bas\s+de\s+page)?)`;

/**
 * What can stand between a short form and its pinpoint to say the name was cited in full
 * before: "Hoffmann-La Roche, cited above, paragraph 38", "Intel v Commission, cited in
 * footnote 2, paragraph 136", "AKZO, footnote 17 above, paragraph 71", "arrêt Intel/Commission,
 * précité, point 139", "Akzo Nobel, supra, para. 40". A name followed by one of these is being
 * cited, whether or not a pinpoint follows. The footnote's number, where there is one, is
 * captured, because it can settle which of two same-named cases is meant.
 */
const CITED_ELSEWHERE = new RegExp(
  String.raw`^[\s,;:]*(?:(?:${CITED_IN_NOTE})\s*(\d{1,3})(?:\s+(?:above|ci-dessus))?|(?:foot)?notes?\s*(\d{1,3})\s+(?:above|ci-dessus)|(?:supra|above)\s*,?\s*(?:notes?|nn?\.?)\s*(\d{1,3})|(?:cited|quoted|referred\s+to|mentioned)\s+(?:above|supra|earlier|previously)|pr[ée]cit[ée]e?s?|supra|op\.\s*cit\.?|loc\.\s*cit\.?)(?![\p{L}\p{N}])`,
  'iu',
);

/**
 * A footnote's number alone, as UK practice cites a case back: "Intel (n 5), para 54", and
 * "(fn 5)", "(note 5)", "(see footnote 5)", "(supra n 5)", "[n 5]", "(n 5, para 54)". The bracket
 * is part of it, so that the paragraph is looked for after it.
 */
const NOTE_IN_BRACKETS = String.raw`[(\[]\s*(?:(?:see|cf\.?|voir|v\.)\s+)?(?:(?:supra|above|(?:op|loc)\.?\s*cit\.?|pr[ée]c(?:it[ée]e?s?|\.)|(?:cited|quoted|referred\s+to|mentioned)(?:\s+(?:above|supra|earlier|previously))?)\s*,?\s*(?:(?:in|at|[àa]\s+la)\s+)?)?(?:(?:foot)?notes?(?:\s+de\s+bas\s+de\s+page)?|f\.?n\.?|nn?\.?)\s*(\d{1,3})(?:\s+(?:above|supra|ci-dessus))?(?:\s*[)\]]|(?=${PINPOINT_NEXT}))`;
/**
 * The same with no bracket, "Intel, n 5, para 54". A "footnote 5" written out so is taken only
 * with a paragraph after it: "Opinion of Advocate General Wahl in Intel, footnote 5" is a place in
 * the Opinion. "N 5/2008" is a State aid case.
 */
const NOTE_IN_LINE = String.raw`(?:\s*,\s*|\s+)(?:nn?\.?\s*(\d{1,3})(?![\p{L}\p{N}/]|\.\d)|(?:fn\.?|(?:foot)?note)\s*(\d{1,3})(?=${PINPOINT_NEXT}))`;
const CITED_BY_NUMBER = new RegExp(String.raw`^(?:[\s,;:]*${NOTE_IN_BRACKETS}|${NOTE_IN_LINE})`, 'iu');

/** Where the text says that the name standing from `start` to `end` was cited, and how far that runs. */
function citedElsewhere(text: string, start: number, end: number, limit: number): { length: number; footnote?: number } | undefined {
  const tail = text.slice(end, Math.min(limit, end + 80));
  const words = CITED_ELSEWHERE.exec(tail);
  const written = words?.[1] ?? words?.[2] ?? words?.[3];
  // "“Intel” (n 5)" has the name alone in quotation marks. In "‘On the Road from Huawei’ (n 5)" they
  // close a title, and the number is that paper's.
  const quoted = /["“‘'«]\s?$/.test(text.slice(Math.max(0, start - 2), start)) ? /^\s?["”’'»]/.exec(tail)?.[0].length ?? 0 : 0;
  // "Intel, cited above (n 5), para 54" says it both ways.
  const reached = words?.[0].length ?? quoted;
  const byNumber = written ? null : CITED_BY_NUMBER.exec(tail.slice(reached));
  if (!words && !byNumber) return undefined;
  const footnote = written ?? byNumber?.[1] ?? byNumber?.[2] ?? byNumber?.[3];
  return { length: reached + (byNumber?.[0].length ?? 0), ...(footnote ? { footnote: Number(footnote) } : {}) };
}

/**
 * `supra note 4` — a back-reference that names the footnote it points at instead of
 * relying on position. It is the safest back-reference there is: no adjacency to
 * judge, no convention to read, just a number the drafter wrote down. Unlike `Ibid.`
 * it is not anchored, because it conventionally trails the name it repeats ("Akzo
 * Nobel, supra note 4"); the caller's rule that a segment already naming an authority
 * is left alone keeps that case from being reported twice.
 */
/** The name of a document that is not a court's or an act: a paper, guidance, a report. */
const NAMED_DOCUMENT = /\b(?:documents?|papers?|guidance|guidelines|lignes\s+directrices|orientations|communications?|notices?|reports?|rapports?|r[ée]flexion|livre\s+(?:vert|blanc)|staff\s+working|study|[ée]tude|consultation|questionnaire|submissions?|observations|reply|r[ée]ponse)\b/i;

const SUPRA_NOTE_REFERENCE = new RegExp(
  String.raw`\b(?:(?:supra|above)\s*,?\s*(?:notes?|nn?\.?)|${CITED_IN_NOTE})\s*(\d{1,3})(?![\p{L}\p{N}])`,
  'iu',
);

/**
 * A capitalised name carrying a pinpoint and nothing else — the shape of every
 * short-form citation, whether or not Ibid can resolve it. Used only to find
 * spans that resolution has already failed on, so they can be reported as gaps
 * instead of disappearing.
 */
// The connector list includes the party separator, so a party-versus-party name is
// captured whole: without it the span started at the *defendant* ("Akzo Nobel v
// Commission, para. 40" reported just "Commission"). Longer alternatives come first so
// "van"/"von" are not consumed by "v".
const CAPITALISED_NAME = String.raw`${NAME_BOUNDARY_BEFORE}([A-ZÀ-Þ][\p{L}\d'’&.-]*(?:(?:\s+(?:and|of|the|de|du|des|la|le|von|van|vs\.?|v\.?|der|den|el|en|et|di|da|do|dos)?\s*|\s?\/\s?)[A-ZÀ-Þ][\p{L}\d'’&.-]*){0,5})`;
/** A name straight behind a case's number, "COMP/M.2125, HypoVereinsbank/Bank Austria". What follows an "and" or a full stop can be another case. */
const NAME_BEHIND = /^(?:[^\S\n]|[,:–—-])*["“‘«]?\s*(\p{Lu}(?:[\p{L}\d'’&-]|\.(?!\s))*(?:(?:\s+|\s*\/\s*)\p{Lu}(?:[\p{L}\d'’&-]|\.(?!\s))*){0,7})/u;
const NAME_IN_FRONT = new RegExp(String.raw`${CAPITALISED_NAME}\s*(?:[,(:–—-]\s*(?:(?:[Jj]oined\s+)?(?:[Cc]ases?|[Aa]ffaires?)\s+)?)?$`, 'u');
/** "Hoffmann (n 12)", "Google Shopping, n 12". */
const NAME_AND_NUMBER = String.raw`(?:[\s,;:]*${NOTE_IN_BRACKETS}|${NOTE_IN_LINE})`;
const SHORT_FORM_SPAN = new RegExp(
  String.raw`${CAPITALISED_NAME}(?=[\s,;:]*(?:(?:cited|quoted|referred\s+to|mentioned)\s+(?:above|supra|earlier|previously)[\s,;:]*|pr[ée]cit[ée]e?s?[\s,;:]*|supra[\s,;:]*|op\.\s*cit\.?[\s,;:]*)?(?:at\s+)?${PINPOINT_KEYWORD}\s*\d|${NAME_AND_NUMBER})`,
  'gu',
);
const NUMBERED_NAME = new RegExp(String.raw`${CAPITALISED_NAME}(?=\s?["”»]?${NAME_AND_NUMBER})`, 'gu');

export type FrequentCase = {
  /** The case name as the Court's own record states it. */
  name: string;
  /** The short forms this case is actually cited by. Matched case-insensitively. */
  aliases: string[];
  caseNumber: string;
  court: 'Court of Justice' | 'General Court';
  year: number;
};

/**
 * Citation frequency in EU legal writing is heavily skewed: a small set of
 * landmark cases accounts for a disproportionate share of what is actually
 * cited, and those are exactly the cases a drafter is most likely to name
 * without ever citing in full ("Van Gend en Loos", "Schrems", "Intel"). This
 * table is the last resort, consulted only when a short form has no anchor
 * anywhere in the document — an in-document citation always wins, and the
 * ambiguity policy still applies here in full: a nickname listed against more
 * than one case is reported as ambiguous, never silently resolved to the more
 * famous one.
 *
 * Deliberately no ECLI column. An ECLI cannot be derived from anything else, so
 * it would be hand-entered data with no check on it, and a wrong ECLI here would
 * be a wrong citation presented with full confidence — the exact failure this
 * table's ambiguity rule exists to avoid. The case number is enough: the CELEX
 * derives from it deterministically, and the source lookup confirms the document
 * against the live record before anything is shown.
 *
 * Coverage is deliberately minimal. See docs/HANDOFF.md — how far to extend this
 * list, and how it gets reviewed as case law moves, is an open product decision,
 * not something to grow ad hoc.
 */
export const FREQUENT_CASES: FrequentCase[] = [
  { name: 'Van Gend en Loos v Nederlandse Administratie der Belastingen', aliases: ['Van Gend en Loos', 'Van Gend'], caseNumber: 'C-26/62', court: 'Court of Justice', year: 1963 },
  { name: 'Costa v ENEL', aliases: ['Costa v ENEL', 'Costa'], caseNumber: 'C-6/64', court: 'Court of Justice', year: 1964 },
  { name: 'Rewe-Zentral v Bundesmonopolverwaltung für Branntwein', aliases: ['Cassis de Dijon', 'Rewe-Zentral'], caseNumber: 'C-120/78', court: 'Court of Justice', year: 1979 },
  { name: 'Amministrazione delle Finanze dello Stato v Simmenthal', aliases: ['Simmenthal'], caseNumber: 'C-106/77', court: 'Court of Justice', year: 1978 },
  { name: 'Marleasing v La Comercial Internacional de Alimentación', aliases: ['Marleasing'], caseNumber: 'C-106/89', court: 'Court of Justice', year: 1990 },
  { name: 'Francovich and Bonifaci v Italy', aliases: ['Francovich'], caseNumber: 'C-6/90', court: 'Court of Justice', year: 1991 },
  { name: 'Criminal proceedings against Keck and Mithouard', aliases: ['Keck', 'Keck and Mithouard'], caseNumber: 'C-267/91', court: 'Court of Justice', year: 1993 },
  { name: 'Union royale belge des sociétés de football association v Bosman', aliases: ['Bosman'], caseNumber: 'C-415/93', court: 'Court of Justice', year: 1995 },
  { name: 'Kadi and Al Barakaat International Foundation v Council and Commission', aliases: ['Kadi', 'Kadi I'], caseNumber: 'C-402/05 P', court: 'Court of Justice', year: 2008 },
  { name: 'Akzo Nobel Chemicals and Akcros Chemicals v Commission', aliases: ['Akzo Nobel', 'Akzo'], caseNumber: 'C-550/07 P', court: 'Court of Justice', year: 2010 },
  { name: 'Akzo Nobel and Others v Commission', aliases: ['Akzo Nobel', 'Akzo'], caseNumber: 'C-97/08 P', court: 'Court of Justice', year: 2009 },
  { name: 'Åkerberg Fransson', aliases: ['Åkerberg Fransson', 'Akerberg Fransson', 'Fransson'], caseNumber: 'C-617/10', court: 'Court of Justice', year: 2013 },
  { name: 'Google Spain and Google v Agencia Española de Protección de Datos and Costeja González', aliases: ['Google Spain', 'Costeja'], caseNumber: 'C-131/12', court: 'Court of Justice', year: 2014 },
  { name: 'Digital Rights Ireland and Seitlinger and Others', aliases: ['Digital Rights Ireland', 'Digital Rights'], caseNumber: 'C-293/12', court: 'Court of Justice', year: 2014 },
  { name: 'Intel v Commission', aliases: ['Intel'], caseNumber: 'T-286/09', court: 'General Court', year: 2014 },
  { name: 'Intel v Commission', aliases: ['Intel'], caseNumber: 'C-413/14 P', court: 'Court of Justice', year: 2017 },
  { name: 'Taricco and Others', aliases: ['Taricco'], caseNumber: 'C-105/14', court: 'Court of Justice', year: 2015 },
  { name: 'Schrems v Data Protection Commissioner', aliases: ['Schrems', 'Schrems I'], caseNumber: 'C-362/14', court: 'Court of Justice', year: 2015 },
  { name: 'Slowakische Republik v Achmea', aliases: ['Achmea'], caseNumber: 'C-284/16', court: 'Court of Justice', year: 2018 },
  { name: 'Data Protection Commissioner v Facebook Ireland and Schrems', aliases: ['Schrems', 'Schrems II'], caseNumber: 'C-311/18', court: 'Court of Justice', year: 2020 },
];

function frequentCasesFor(shortForm: string): FrequentCase[] {
  const needle = shortForm.trim().toLowerCase();
  return FREQUENT_CASES.filter((entry) =>
    entry.name.toLowerCase() === needle || entry.aliases.some((alias) => alias.toLowerCase() === needle));
}

function frequentCaseAsCitation(entry: FrequentCase): RegisteredCitation {
  return {
    label: entry.court === 'General Court' ? 'General Court judgment' : 'CJEU judgment',
    source: 'curia', caseNumber: entry.caseNumber, caseName: entry.name,
    celex: celexForCase(entry.caseNumber, { documentType: 'judgment' }), documentType: 'judgment',
  };
}

type ShortFormSpan = { index: number; value: string; key: string };

/** Keeps the longest span at each position and drops anything overlapping it, so "Akzo Nobel" wins over "Akzo". */
function withoutOverlaps(spans: ShortFormSpan[]): ShortFormSpan[] {
  const ordered = [...spans].sort((a, b) => a.index - b.index || b.value.length - a.value.length);
  const kept: ShortFormSpan[] = [];
  for (const span of ordered) {
    const overlaps = kept.some((other) => span.index < other.index + other.value.length && other.index < span.index + span.value.length);
    if (!overlaps) kept.push(span);
  }
  return kept;
}

/**
 * Detects citations across every footnote of a document, in reading order, so a citation
 * stated in full once is recognised again wherever the document later refers to it by a
 * short form. This is the single most common real citation pattern — cite in full once,
 * abbreviate afterwards — and it cannot be handled one footnote at a time: `detectCitations`
 * only ever sees a single footnote's text, with no memory of what was cited earlier, so
 * every footnote after a source's first mention came back "no citation detected" even
 * though a reader would recognise it immediately.
 *
 * Two passes, both in reading order:
 *
 *  - Pass A registers every full citation under the short forms it could later be referred
 *    to by: any short form the drafter declared in quotes (ground truth), plus the shortened
 *    case names a drafter plausibly uses (see `shortNameVariants`).
 *  - Pass B resolves the remaining short-form spans against that registry. A declared short
 *    form always wins. A generated variant only resolves when it carries a pinpoint, and
 *    only when every registry entry matching it names the same authority — a short form
 *    matching two different cases with nothing in the document to choose between them is
 *    reported `unresolved_ambiguous` with both candidates, never silently resolved to the
 *    likelier one.
 *
 * A registry entry is only available to footnotes *after* the one that defines it, so a
 * definition is never matched back against its own parenthetical.
 */
export type AcrossFootnotesOptions = {
  /**
   * The document's body paragraphs, read only for the short forms they define. See
   * `termsDefinedInProse`, which says what is taken from them and what is not.
   */
  definitions?: readonly string[];
};

export function detectCitationsAcrossFootnotes(footnoteTexts: readonly string[], options: AcrossFootnotesOptions = {}): CitationMatch[][] {
  const { found, above } = readAcrossFootnotes(footnoteTexts, options, numbersLeadToTheirNames(footnoteTexts));
  // Read again where a footnote's number chose between two cases and another number, further down,
  // turned out not to hold: a footnote added at the top of a draft has moved them both.
  return above.numberChose && !above.numbersHold ? readAcrossFootnotes(footnoteTexts, options, false).found : found;
}

function readAcrossFootnotes(footnoteTexts: readonly string[], options: AcrossFootnotesOptions, numbersHold: boolean): { found: CitationMatch[][]; above: Above } {
  const registry: RegistryEntry[] = [];
  let order = 0;
  // Registered before the first note, so a term a note defines again is the nearer definition
  // and wins, and so a term is available to every note rather than only to later ones.
  for (const { key, citation } of termsDefinedInProse(options.definitions ?? [])) {
    if (registry.some((entry) => entry.key === key && sameAuthority(entry.citation, citation))) continue;
    registry.push({ key, method: 'explicit_alias', order: order++, citation });
  }
  /**
   * What each footnote established, indexed by its position. Back-references are numbered
   * against this: `footnoteTexts` is the document's own footnote order, so position `i`
   * is footnote `i + 1` and `supra note 4` reads `history[3]`.
   *
   * Filled as we go rather than in a second pass, which is also what makes a chain of
   * `Ibid.` work: footnote 13's back-reference resolves to an authority, becomes an
   * established citation like any other, and is therefore already there to be found when
   * footnote 14 looks back at it.
   */
  const history: EstablishedAuthority[][] = [];
  const above: Above = {
    history, footnotes: footnoteTexts, footnotesNaming: finder(footnoteTexts), proseNaming: finder(options.definitions ?? []), numbersHold, numberChose: false, suggested: [],
  };

  const found = footnoteTexts.map((text, position) => {
    const hardMatches = detectCitations(text).map((citation) => {
      if (citation.source !== 'curia') return citation;
      const typed = borrowCaseNumberForRelatedDocument(inheritStatedDocumentType(citation, registry), registry);
      // Every identifier the document has given this decision, but not the date another footnote
      // gave it: a date is compared with the document shown, and only this footnote's own counts.
      const { statedDate: _anotherFootnotes, ...known } = enrichFromRegistry(toRegistered(typed), registry);
      return { ...typed, ...known };
    });
    const segments = citationSegments(text);
    const newEntries: RegistryEntry[] = [];
    // Where this footnote *declares* a short form. A footnote that redefines a term
    // already in the registry ('ECLI:EU:C:2017:632 ("Leading Case")') would otherwise
    // have its own parenthetical matched against the earlier definition and reported as
    // a citation of the previous authority — inside the very text replacing it.
    const declared: Array<{ start: number; end: number }> = [];

    // Pass A — register this footnote's full citations under every short form they
    // could later be referred to by.
    for (const citation of hardMatches) {
      const registered = toRegistered(citation);
      if (!identityOf(registered)) continue;

      const windowStart = citation.index + citation.value.length;
      const segment = segmentAt(segments, citation.index);
      const reach = citation.source === 'eur-lex' ? ACT_DEFINED_TERM_WINDOW : DEFINED_TERM_SCAN_WINDOW;
      const after = text.slice(windowStart, Math.min(segment.end, windowStart + reach));
      const bracketed = DEFINED_TERM.exec(after);
      // A worded definition can close the citation's bracket past a semicolon — "(C‑49/07,
      // EU:C:2008:376, paragraphs 51 and 52; ‘the judgment in MOTOE’)" — where the segment
      // ends; the nearest-citation rule below still keeps it from reaching another's term.
      // Or named in a bracket of its own straight after the identifier, with no quotation
      // marks: "Case C-311/18, ECLI:EU:C:2020:559 (Schrems II)." and then "Schrems II, point
      // 93" four times over (COM(2024) 357, footnotes 153 to 157), each one asked of the
      // reviewer to confirm. Only where nothing else stands between, and only a name.
      // After the case's name too, "Case C-240/22 P Commission v Intel (Intel II) para. 179", but
      // that bracket can hold what the case is about, and the name is a citation only where a
      // paragraph or a footnote's number says so.
      const beside = bracketed ? null : UNQUOTED_NICKNAME.exec(after);
      const nameEnd = bracketed || beside || citation.source !== 'curia' ? 0 : pastItsName(after, citation.caseName);
      const nickname = beside ?? (nameEnd ? UNQUOTED_NICKNAME.exec(after.slice(nameEnd)) : null);
      const named = nickname && looksLikeCaseName(nickname[1].trim()) && !COURT_FORMATION.test(nickname[1]) ? nickname : null;
      let parenthetical: RegExpExecArray | null = bracketed ?? named
        ?? DEFINITION_CLAUSE.exec(text.slice(windowStart, Math.min(text.length, windowStart + reach)));
      let worded = !bracketed && !named && parenthetical !== null;
      let start = windowStart + (named ? nameEnd : 0) + (parenthetical?.index ?? 0);
      // Or written just before it, inside the same bracket: "(6/72, ci-après l’« arrêt
      // Continental Can », EU:C:1973:22)" — the ECLI is the citation, and the term precedes it.
      if (!parenthetical) {
        const from = Math.max(segment.start, citation.index - DEFINED_TERM_SCAN_WINDOW);
        const clause = [...text.slice(from, citation.index).matchAll(DEFINITION_CLAUSES)].at(-1);
        const clauseAt = clause ? from + (clause.index ?? 0) : -1;
        if (clause && /^[\s,;]*$/.test(text.slice(clauseAt + clause[0].length, citation.index))) {
          parenthetical = clause as RegExpExecArray;
          start = clauseAt;
          worded = true;
        }
      }
      if (parenthetical) {
        declared.push({ start, end: start + parenthetical[0].length });
        // A term belongs to the citation nearest before it, or to nothing. Letting every
        // citation in reach register it and the latest win came to the same thing until the
        // nearest one is refused below — and then the next one back would inherit a term that
        // was never about it either.
        const nearer = hardMatches.some((other) => other.index >= windowStart && other.index < start);
        const term = worded ? definedTermOf(parenthetical) : parenthetical[1];
        if (!nearer && !UNDETECTED_INSTRUMENT_TERM.test(term) && !namesAnotherKindOfAct(term, citation)
            && !citedWithinAnotherInstrument(text, citation, segment.start)) {
          const key = worded ? definedKey(term) : term.trim().toLowerCase();
          newEntries.push({ key, method: 'explicit_alias', ...(named && nameEnd ? { needsPinpoint: true } : {}), order: order++, citation: registered });
          // "arrêt TeliaSonera" is then cited as "TeliaSonera, point 76", and "the judgment in
          // MOTOE" as "MOTOE": the name the term was built on answers to it too, as the drafter's
          // own, but a citation only where a pinpoint says so. Without that, "PNR" out of "arrêt
          // PNR" was a citation of the PNR judgment in "l’avis 1/15 (Accord PNR UE‑Canada)", and
          // "Schrems" out of "the Schrems judgment" one in "Mr Schrems claims".
          const bare = key.replace(/^(?:arr[êe]ts?\s+|judgments?\s+in\s+|ordonnance\s+)|\s+(?:judgment|arr[êe]t)$/i, '');
          if (bare !== key && bare.length >= 3) newEntries.push({ key: bare, method: 'explicit_alias', needsPinpoint: true, order: order++, citation: registered });
        }
      }

      // Not a Commission case's name. Those are read to check the case number against, and
      // turning "Google Search (Shopping)" or "Tata Steel/thyssenkrupp/JV" loose as short forms
      // would change what other footnotes in the document resolve to.
      if (citation.caseName && citation.source !== 'commission') {
        for (const variant of shortNameVariants(citation.caseName)) {
          newEntries.push({ key: variant.toLowerCase(), method: 'generated_variant', order: order++, citation: registered });
        }
      }
    }

    const ofOtherCases: Array<{ start: number; end: number }> = [];
    const shorthand = resolveShortForms(text, segments, hardMatches, registry, declared, ofOtherCases, above, position + 1);
    // Registering the same key for the same authority again adds nothing — resolution
    // groups by `sameAuthority` and takes the latest entry within a group — but a document
    // citing one case in full fifty times used to push its whole variant set fifty times,
    // and every later footnote then scans the text once per distinct key. Skipping the
    // duplicates keeps the registry proportional to the authorities in the document rather
    // than to how often they are cited.
    for (const entry of newEntries) {
      const existing = registry.find((candidate) =>
        candidate.key === entry.key && candidate.method === entry.method && sameAuthority(candidate.citation, entry.citation));
      if (!existing) { registry.push(entry); continue; }
      // Merged rather than skipped: the two registrations are the same authority but need
      // not hold the same identifiers — one footnote gives the ECLI, another the case
      // number — and dropping the later one would throw away the identifier that makes the
      // judgment fetchable. Folding it in also keeps the registry proportional to the
      // authorities in the document rather than to how often they are cited, which is what
      // made resolution superlinear: every later footnote scans the text once per key.
      // The date and the ECLI are the latest written, and an earlier one is kept beside a later
      // other only where they are of one year: elsewhere it is another decision's of the case.
      const { ecli, statedDate } = entry.citation;
      const earlier = existing.citation;
      existing.citation = {
        ...mergeCitations(earlier, entry.citation),
        ecli: ecli ?? (inTheYearOf(earlier.ecli, statedDate) ? earlier.ecli : undefined),
        statedDate: statedDate ?? (inTheYearOf(ecli, earlier.statedDate) ? earlier.statedDate : undefined),
      };
      existing.order = Math.max(existing.order, entry.order);
      if (!entry.needsPinpoint) delete existing.needsPinpoint;
    }

    // Back-references run after name resolution and before the unresolved scan, so that a
    // `supra note 4` trailing a name the document never defined suppresses the report of
    // that name — the reference did resolve, just not by the name.
    const brackets = citingBrackets(text);
    const marked = (citations: CitationMatch[]) => citations.map((citation) =>
      (brackets.some((bracket) => citation.index > bracket.start && citation.index < bracket.end) ? { ...citation, parenthetical: true as const } : citation));
    const named = marked([...hardMatches, ...shorthand]);
    const backReferences = resolveBackReferences(text, segments, named, history, position + 1, brackets);
    const identified = [...named, ...backReferences];
    history.push(establishedAuthorities(identified));

    const unresolved = marked(unresolvedShortForms(text, segments, hardMatches, [...shorthand, ...backReferences], ofOtherCases, above, position + 1));
    // And the names nothing defines, which the scan before could not have seen here: an `Ibid.` in
    // the next footnote can mean one of those as well.
    history[position] = establishedAuthorities([...identified, ...unresolved]);
    above.suggested.push(new Set(unresolved.filter((citation) => citation.candidates).map((citation) => citation.value.toLowerCase())));
    return [...identified, ...unresolved].sort((a, b) => a.index - b.index);
  });
  return { found, above };
}

/**
 * A document that says "Opinion of Advocate General Kokott …, ECLI:EU:C:2010:229" in one
 * footnote and then cites the same ECLI bare in another has told us what that document is;
 * only the second footnote does not repeat it. Without this the second citation falls back
 * to 'judgment', and a derived CELEX would then name the wrong document entirely.
 *
 * This is the one thing document context can settle that extraction cannot, so it is the
 * only place a document type is adopted from anywhere other than the text at hand — and it
 * still comes from the document's own words, never from the ECLI's shape.
 *
 * By the ECLI alone. A case number is the case's, and the judgment is what a footnote giving
 * nothing else means: with the number taken as well, one footnote naming Mazák's Opinion in Tomra
 * had the pane say "The footnote calls this an Advocate General's Opinion" over the judgment, for
 * footnotes that call it nothing of the kind — all seven citations it reached in the 95 documents.
 */
function inheritStatedDocumentType(citation: CitationMatch, registry: RegistryEntry[]): CitationMatch {
  if (citation.source !== 'curia' || citation.documentTypeStated || !citation.ecli) return citation;
  const stated = registry.find((entry) => entry.citation.documentTypeStated && entry.citation.ecli === citation.ecli);
  const documentType = stated?.citation.documentType;
  if (!documentType || documentType === citation.documentType) return citation;
  return { ...citation, documentType, documentTypeStated: true, label: labelForDocumentType(documentType, citation.label) };
}

/**
 * An Advocate General's opinion or an order is a document *within* a case, and the case
 * number belongs to the case rather than to any one document in it. So a citation reading
 * "Opinion of Advocate General Jääskinen … in Google Spain, ECLI:EU:C:2013:424" can take
 * its case number from the judgment the document cites in full elsewhere, and with it the
 * opinion's own CELEX — the `CC` sector, not the judgment's `CJ`.
 *
 * Only the number is borrowed, never the identity: `sameAuthority` still keeps the opinion
 * and the judgment apart, because their document types differ. The borrow is refused unless
 * exactly one case number is on offer and its court matches the one the citation's own ECLI
 * states, so an ambiguous or cross-court name resolves to nothing rather than to a guess.
 */
function borrowCaseNumberForRelatedDocument(citation: CitationMatch, registry: RegistryEntry[]): CitationMatch {
  if (citation.caseNumber || !citation.caseName) return citation;
  if (citation.documentType !== 'opinion' && citation.documentType !== 'order') return citation;

  const court = courtOf(toRegistered(citation));
  const offered = new Set(registry
    .filter((entry) => entry.key === citation.caseName?.toLowerCase())
    .map((entry) => entry.citation.caseNumber)
    .filter((caseNumber): caseNumber is string => caseNumber !== undefined && (!court || caseNumber.startsWith(`${court}-`))));
  if (offered.size !== 1) return citation;

  const [caseNumber] = offered;
  return { ...citation, caseNumber, celex: celexForCase(caseNumber, { documentType: citation.documentType }) };
}

const ADVOCATE_GENERAL = String.raw`(?:the\s+)?(?:Mr|Mrs|Ms)?\.?\s*(?:[Aa]dvocate[\s-][Gg]eneral|AG)(?:\s+(?!(?:in|on|of|and|delivered|dated|[Oo]pinions?)\b)[\p{L}’'-]+){0,4}?`;
const AVOCAT_GENERAL = String.raw`l['’]\s*avocate?\s+g[ée]n[ée]rale?(?:\s+MM?\.)?(?:\s+(?!(?:dans|sous|sur|du|et|pr[ée]sent[ée]es)(?!\p{L}))[\p{L}’'-]+){0,4}?`;
const EU_COURT = String.raw`(?:the\s+)?(?:(?:[Vv]ice-?\s?)?[Pp]resident\s+of\s+(?:the\s+)?)?(?:[\p{L}]+\s+[Cc]hamber\s+of\s+the\s+)?(?:General\s+Court|Court(?:\s+of\s+(?:Justice|First\s+Instance))?|ECJ|CJEU|GC|CFI)`;
const COUR_DE_L_UNION = String.raw`(?:(?:(?:vice-)?[Pp]r[ée]sidente?\s+)?(?:de\s+la|du)\s+)?(?:Cour(?:\s+de\s+justice)?|Tribunal(?:\s+de\s+premi[èe]re\s+instance)?)`;
const ITS_DATE = String.raw`(?:[\s,]*(?:(?:delivered|given|dated|pr[ée]sent[ée]es)\s+)?(?:(?:of|on|du|le)\s+)?(?:\d{1,2}(?:er)?\s+\p{L}+\s+\d{4}|${WRITTEN_DATE}))?`;
const GIVEN = String.raw`(?:\s+(?:given|made|delivered|issued|rendered|handed\s+down))?`;
/** What joins the document to the case's name: "in", "in Case C-377/20,", a comma; "dans l'affaire". */
const IN_THE_CASE = String.raw`(?:(?:[Jj]oined\s+)?[Cc]ases?\s+(?:${CASE_NUMBER_INLINE}(?:\s*(?:,|and|to|–|-)\s*)?)+[\s,–—-]*)?`;
const IN = String.raw`\s+in(?:\s*,?\s*(?:inter\s+alia|in\s+particular|for\s+(?:example|instance))\s*,?)?\s+(?:the\s+)?${IN_THE_CASE}`;
const JOINED_BY = String.raw`(?:${IN}|\s*,\s*${IN_THE_CASE})`;
const DANS_L_AFFAIRE = String.raw`\s+(?:dans|sous|sur)\s+(?:l['’]\s*(?:affaire|arr[êe]t)\s+|les\s+affaires(?:\s+jointes)?\s+)`;
const JOINT_PAR = String.raw`(?:${DANS_L_AFFAIRE}|\s+(?:dans|sous|sur)\s+|\s*,\s*)`;
/** "Order of the President of the General Court of 5 May 2010 in", "judgment given in": what follows either word. */
const OF_THE_COURT_IN = String.raw`(?:\s+of\s+${EU_COURT})?${GIVEN}${ITS_DATE}(?:\s+of\s+${EU_COURT})?(?:(?<=\d{4}|[Cc]ourt|Justice|Instance|ECJ|CJEU|GC|CFI)${JOINED_BY}|${IN})`;
/**
 * The words directly before a case's short name that say which of its documents is meant.
 *
 * "my opinion in L’Oréal and Others, points 54 et seq." is Jääskinen's Opinion, and where the
 * document cites only the judgment it was the judgment that opened, at a paragraph 54 of its own —
 * three times in his Opinion in Google Spain. Anchored on the name, and on nothing looser than
 * these forms: "In my opinion L’Oréal and Others, paragraph 54, settles it" is the judgment.
 */
const INTRODUCED_AS: ReadonlyArray<readonly [CuriaDocumentType, RegExp]> = ([
  ['opinion', String.raw`\b[Oo]pinions?\s+of\s+${ADVOCATE_GENERAL}${ITS_DATE}${JOINED_BY}`],
  // "AG Rantos Opinion in SEN", without its apostrophe, is in a reply to the 2024 draft guidelines.
  ['opinion', String.raw`(?:\b(?:[Mm]y|[Hh]is|[Hh]er|[Tt]heir)(?:\s+(?:own|earlier|previous|recent))?|\b${ADVOCATE_GENERAL}(?:['’]s?)?)\s+[Oo]pinions?${GIVEN}${ITS_DATE}${IN}`],
  ['opinion', String.raw`(?:(?<!['’]s\s|\b(?:of|[Pp]ublic|[Ll]egal|[Ee]xpert|[Pp]ersonal|[Rr]easoned|[Dd]issenting|[Cc]oncurring|[Ss]eparate)\s)\bOpinions?|${BEFORE_A_DOCUMENT}(?<!\b(?:of|reasoned)\s|['’]s\s)opinions?)${GIVEN}${ITS_DATE}${IN}`],
  ['opinion', String.raw`\bOpinions?\s+(?:of|dated)\s+(?:\d{1,2}\s+\p{L}+\s+\d{4}|${WRITTEN_DATE})${JOINED_BY}`],
  ['opinion', String.raw`(?<!\p{L})[Cc]onclusions?\s+de\s+${AVOCAT_GENERAL}${ITS_DATE}${JOINT_PAR}`],
  ['opinion', String.raw`(?<!\p{L})(?:(?:[Mm]es|[Ss]es|[Nn]os)\s+conclusions${ITS_DATE}${JOINT_PAR}|[Cc]onclusions${ITS_DATE}${DANS_L_AFFAIRE})`],
  ['order', String.raw`${BEFORE_A_DOCUMENT}[Oo]rders?(?:\s+for\s+reference)?${OF_THE_COURT_IN}`],
  ['order', String.raw`(?<!\p{L})[Oo]rdonnances?(?:\s+${COUR_DE_L_UNION})?${ITS_DATE}(?:${JOINT_PAR}|\s+)`],
  ['judgment', String.raw`\b[Jj]udge?ments?${OF_THE_COURT_IN}`],
  ['judgment', String.raw`(?<!\p{L})[Aa]rr[êe]ts?(?:\s+${COUR_DE_L_UNION})?${ITS_DATE}(?:${JOINT_PAR}|\s+)`],
] as const).map(([type, source]) => [type, new RegExp(`${source}["“‘«]?\\s*$`, 'u')] as const);

/** A word of a person's name: "Wahl", "Ruiz-Jarabo", and "de la Tour" as one. */
const PERSON = String.raw`\s+(?:(?:van|von|de|der|da|di|la)\s+)*\p{Lu}[\p{L}’'-]*`;
/**
 * An Advocate General named before a case, and none of its documents: "as AG Wahl explained in Intel,
 * point 54" is his Opinion, "the Court followed AG Wahl in Intel, paragraph 138" the judgment. The
 * words do not say which, and the judgment opened for both. Now the two are offered. "Jacobs AG in
 * Bronner" only as it stands: with more words between, AG is as likely a company's. So it is before a
 * comma or a bracket, "Siemens AG, Intel", but not in "AG Wahl, Intel, point 54".
 */
const ADVOCATE_GENERAL_IN = new RegExp(
  String.raw`(?:(?:\b[Aa]dvocates?[\s-][Gg]eneral|\b[Tt]he\s+AG|\bAG(?=\s+\p{Lu}))(?:['’]s)?(?:\s+(?!in\b)[\p{L}’'-]+){0,5}|(?<=\p{Lu}[\p{L}’'-]+\s)AG)\s*,?${IN}["“‘«]?\s*$`
  + String.raw`|(?<!\p{L})avocate?\s+g[ée]n[ée]rale?(?:\s+(?!(?:dans|sous|sur)(?!\p{L}))[\p{L}’'.-]+){0,6}\s*,?(?:${DANS_L_AFFAIRE}|\s+(?:dans|sous|sur)\s+)["“‘«]?\s*$`
  + String.raw`|(?:\b[Aa]dvocate[\s-][Gg]eneral|\bAG|(?<!\p{L})avocate?\s+g[ée]n[ée]rale?(?:\s+MM?\.)?)(?:${PERSON}){1,4}\s*[,(]\s*["“‘«]?\s*$`,
  'u',
);

/** What the words directly before a name say it stands for: a kind of document, or an Advocate General's Opinion or the judgment. */
function introducedAs(text: string, index: number, floor: number): { kind?: CuriaDocumentType; opinionOrJudgment?: boolean } {
  const head = text.slice(Math.max(floor, index - 200), index);
  const kind = INTRODUCED_AS.find(([, words]) => words.test(head))?.[0];
  return kind ? { kind } : { opinionOrJudgment: ADVOCATE_GENERAL_IN.test(head) };
}

/** A person's name and no word after it: "the Opinion of AG Wahl has been followed" cites nothing. */
const SURNAME = String.raw`(?:${PERSON}){0,4}`;
const ITS_AUTHOR = String.raw`(?:(?:Mr|Mrs|Ms)\.?\s+)?(?:[Aa]dvocate[\s-][Gg]eneral|AG)${SURNAME}`;
const THE_OPINION = String.raw`(?:per\s+)?(?:(?:(?:the|his|her)\s+)?[Oo]pinions?(?:\s+of\s+(?:the\s+)?${ITS_AUTHOR})?|(?:the\s+)?${ITS_AUTHOR}(?:['’]s?)?\s+[Oo]pinions?|[Cc]onclusions\s+de\s+l['’]\s*avocate?\s+g[ée]n[ée]rale?(?:\s+MM?\.)?${SURNAME})${ITS_DATE}`;
const OPINION_IN_BRACKETS = String.raw`[(\[]\s*(?:${THE_OPINION}|(?:per\s+)?${ITS_AUTHOR})\s*[)\]]`;
/**
 * An Opinion named straight after its case, which is where UK practice puts it: "Intel (n 5),
 * Opinion of AG Wahl, para 54", "Intel (n 5) (AG Wahl)". The judgment was opened. An Advocate
 * General alone counts only where the reference ends or gives its paragraph: "Unlike in Intel
 * (n 5), AG Kokott, in her Opinion in Post Danmark II, …" speaks of another case.
 */
const OPINION_AFTER = new RegExp(
  String.raw`^[\s,]*(?:${OPINION_IN_BRACKETS}|${THE_OPINION}(?=\s*(?:[.,;:)\]]|$)|${PASSAGE_NEXT})|(?:per\s+)?${ITS_AUTHOR}(?=\s*(?:[.;)\]]|$)|${PASSAGE_NEXT}))`,
  'u',
);
/** Or behind the passage: "Intel (n 5), para 54 (AG Wahl)", "Intel (n 5), para 54, per AG Wahl", "Intel (n 5), para 54 of the Opinion". */
const OPINION_AFTER_PASSAGE = new RegExp(
  String.raw`^[\s,]*(?:at\s+)?(?:(?:${PINPOINT_KEYWORD}|\bparas?\b)\s*\d+${PINPOINT_RANGE}${PINPOINT_FOLLOWING}${PINPOINT_JOINER}|\[\d[\d\s,–—‑-]*\])\s*(?:,?\s*${OPINION_IN_BRACKETS}|(?:of\s+${THE_OPINION}|,?\s*per\s+(?:the\s+)?${ITS_AUTHOR})(?=\s*(?:[.,;:)\]]|$)))`,
  'u',
);

/** The Opinion in each case that has one, and beside it what the document cites the case by. */
function opinionOrJudgment(cited: readonly RegisteredCitation[], registry: readonly RegistryEntry[]): RegisteredCitation[] {
  const both: RegisteredCitation[] = [];
  for (const citation of cited) {
    const opinion = documentInTheSameCase(citation, 'opinion', registry);
    for (const each of opinion ? [opinion, citation] : []) if (!both.some((other) => sameAuthority(other, each))) both.push(each);
  }
  return both;
}

/**
 * The document of `kind` in the case `citation` is a document of, or nothing where that cannot be
 * told: one the document cites, and otherwise the Opinion or the judgment, of which a case has one,
 * by its number. Never an order, which it can have several of.
 */
function documentInTheSameCase(citation: RegisteredCitation, kind: CuriaDocumentType, registry: readonly RegistryEntry[]): RegisteredCitation | undefined {
  if (citation.documentType === kind) return citation;
  const { caseNumber } = citation;
  if (!caseNumber) return undefined;
  const cited = registry.filter((entry) => entry.citation.documentType === kind && ofOneCase(entry.citation, citation)).at(-1);
  if (cited) return cited.citation;
  const celex = kind === 'order' ? undefined : celexForCase(caseNumber, { documentType: kind });
  if (!celex) return undefined;
  // `62012CJ0594` and `62012CC0594`: a joined case's Opinion is filed as its judgment is, under one
  // of the same numbers.
  const sector = celex.slice(5, 7);
  return {
    label: labelForDocumentType(kind, 'CJEU judgment'), source: 'curia', celex, caseNumber, caseName: citation.caseName,
    ...optionalAlternatives(citation.alternativeCelexes?.map((other) => `${other.slice(0, 5)}${sector}${other.slice(7)}`)),
    documentType: kind, documentTypeStated: true,
  };
}

/** What kind of passage a pinpoint names, read from its keyword. */
function pinpointKind(text: string, from: number, limit: number): 'recital' | 'article' | undefined {
  const word = /^[\s,;:]*(?:at\s+)?(recitals?|consid[ée]rants?|articles?|art\.)(?![\p{L}])/iu.exec(text.slice(from, limit))?.[1];
  if (!word) return undefined;
  return /^(?:recital|consid)/i.test(word) ? 'recital' : 'article';
}

/** An article followed by what it is an article of: `Article 5(4) of the DMA`, `Article 6(5) DMA`, `Article 102 TFEU`. */
const ARTICLE_OF_AN_INSTRUMENT = /^[\s,;:]*(?:at\s+)?(?:[Aa]rticles?|ARTICLES?|[Aa]rt\.)\s*\d+[a-z]?(?:\s*\(\s*\w{1,4}\s*\))*\s*(?:(?:of|de|du|des)\b|[A-Z]{2,6}\b)/u;

/** Judgments, opinions and orders are numbered in paragraphs: a recital or an article is never theirs. */
const onlyCourtDocuments = (citations: readonly { source: EuSource }[]) => citations.length > 0 && citations.every((citation) => citation.source === 'curia');

/** A text as `shortFormPattern` compares it: in lower case, any hyphen for any hyphen. */
const plain = (text: string) => text.toLowerCase().replace(/[‑–]/g, '-');

/**
 * Finds the texts with a name in them. What a name is used for is read closely, and of the thousands
 * of paragraphs in a decision a handful have it.
 */
function finder(texts: readonly string[]): (name: string, before?: number) => string[] {
  let searched: string[] | undefined;
  return (name, before = texts.length) => {
    searched ??= texts.map(plain);
    const wanted = plain(name);
    return texts.filter((_, at) => at < before && searched![at].includes(wanted));
  };
}

/** What a footnote says of another by its number. See `CitationMatch.citedIn`. */
const citedInFootnote = (footnote: number, footnoteNumber: number, agrees: boolean): { footnote: number; agrees: boolean; notAbove?: true } =>
  ({ footnote, agrees, ...(footnote < footnoteNumber ? {} : { notAbove: true }) });

/** What a document has said by the footnote being read. */
type Above = {
  history: readonly EstablishedAuthority[][];
  footnotes: readonly string[];
  /** The footnotes that have a name in them, up to a footnote's number. */
  footnotesNaming: ReturnType<typeof finder>;
  /** And the document's own paragraphs, where it can define one. See `AcrossFootnotesOptions`. */
  proseNaming: ReturnType<typeof finder>;
  /**
   * False once a name has given the number of a footnote that does not cite its case, or does not
   * have the name at all: see `numbersLeadToTheirNames`. The numbers are then another numbering's.
   * A document converted from PDF counts its notes afresh, and one still being drafted has moved
   * them. No number in the document then chooses between two cases of the same name, because the
   * footnote it leads to can cite the other.
   */
  numbersHold: boolean;
  /** Whether one has. See `detectCitationsAcrossFootnotes`. */
  numberChose: boolean;
  /** The names each footnote has that Ibid suggested a case for, or several. */
  suggested: ReadonlySet<string>[];
};

/** A document, its author's reply or paper, and what a party writes: "Google, Response to the Statement of Objections". */
const WRITTEN_DOCUMENT = String.raw`(?:${NAMED_DOCUMENT.source}|\b(?:responses?|comments|letters?|statements?|press\s+releases?|annual\s+reports?)\b)`;

/** What stands before and after a name a document defines in brackets: "(hereafter DGs)", "(the ‘Guidance Paper’)". */
const TERM_OPENS = /[([]\s*(?:(?:the|as|hereafter|hereinafter|henceforth|referred\s+to|ci-apr[èe]s)[\s,:]+)*["“”‘’'«]?\s*$/iu;
const TERM_CLOSES = /^\s*["”’'»]?\s*[)\]]/u;
/** And before and after an author's: "Bundeskartellamt, ‘Case summary: Facebook’". */
const REFERENCE_OPENS = /(?:^[\s\p{Cc}]*|[.;]\s+|\b(?:see|also|voir)\s+|\bcf\.?\s+)$/iu;
const WORK_NEXT = new RegExp(String.raw`^(?:\s*["“‘«]|(?:['’]s?\s+|\s*,\s*)(?:["“‘«]|(?:\p{L}+\s+){0,5}?${WRITTEN_DOCUMENT}))`, 'iu');

/**
 * Whether a text uses the name for a document or for its author: "Communication from the
 * Commission, “Guidelines on the application of Article 102 …” (hereafter DGs)", "Bundeskartellamt,
 * ‘Case summary: Facebook’". The author only where the name opens the reference, because "as the
 * Court held in Intel, “not every exclusionary effect …”" is the judgment.
 */
function namingADocument(name: string): (text: string) => boolean {
  const written = shortFormPattern(name);
  return (text) => [...text.matchAll(written)].some(({ index, 0: term }) => {
    const before = text.slice(0, index);
    const after = text.slice(index + term.length);
    return (TERM_CLOSES.test(after) && TERM_OPENS.test(before) && NAMED_DOCUMENT.test(before.slice(before.lastIndexOf(';') + 1)))
      || (WORK_NEXT.test(after) && REFERENCE_OPENS.test(before));
  });
}

/** What is in many a party's name and tells none apart: "and Others", a company's legal form, "European". */
const COMMON_IN_NAMES = /^(?:v|vs|a|and|d|da|de|del|della|der|des|di|do|du|e|en|et|for|l|la|le|les|of|the|und|y|others|autres|european|communities|inc|corp|corporation|co|company|ltd|limited|plc|llc|lp|ag|sa|sas|se|spa|srl|sl|gmbh|kg|nv|bv|oy)$/;
const nameWords = (name: string) => (name.toLowerCase().replace(/\b(?:comm['’]n|ec)\b/g, 'commission').match(/[\p{L}\d]+/gu) ?? []).filter((word) => !COMMON_IN_NAMES.test(word));
/** The applicant and the defendant, where a case's name has them both, and of each case where joined cases keep theirs. */
function partiesOf(caseName: string | undefined): Array<readonly [string, string]> {
  const sides = (caseName ?? '').split(PARTY_SEPARATOR).flatMap((side) => side.split(FRENCH_PARTY_SEPARATOR));
  return sides.slice(1).map((defendant, at) => [sides[at], defendant] as const);
}

/** Whether a party is written with a word of its name or its initials: "AGCM", the Autorità Garante della Concorrenza e del Mercato. */
function isParty(written: string, party: string): boolean {
  const words = nameWords(party);
  const initials = words.map((word) => word[0]).join('');
  return nameWords(written).some((word) => words.includes(word) || (word.length > 2 && word === initials));
}

/**
 * Whether a case's name has every word of a shorter one: "Bronner" of Oscar Bronner v Mediaprint.
 * Party by party where the shorter one has both: "Commission v Germany" is not Germany v Commission.
 */
function hasTheWordsOf(caseName: string | undefined, name: string): boolean {
  const has = (whole: string, part: string) => nameWords(part).every((word) => isParty(word, whole));
  const [both] = partiesOf(name);
  if (!both) return nameWords(name).length > 0 && has(caseName ?? '', name);
  return both.every((party) => nameWords(party).length > 0) && partiesOf(caseName).some((parties) => parties.every((party, at) => has(party, both[at])));
}

/** The rest of a party's name, between a word of it and the "v": "Commission v European Superleague", "Intel Corp. v AMD". */
const PARTY_OPENS = /^(?:\p{Lu}[\p{L}\d.'’&-]*\s+)*$/u;
const PARTY_CLOSES = /^(?:\s+(?:(?:and|et)\s+(?:[Oo]thers|[Aa]utres)|\p{Lu}[\p{L}\d.'’&-]*))*$/u;

/** The other party where a name stands beside a "v", and which of the two the name is: the applicant is 0. */
function partyBeside(text: string, start: number, end: number): { other: string; side: 0 | 1 } | undefined {
  const from = Math.max(0, start - 80);
  const nearby = text.slice(from, end + 80);
  let nearest: { other: string; side: 0 | 1; away: number } | undefined;
  for (const { index, 0: separator } of [...nearby.matchAll(PARTY_SEPARATORS), ...nearby.matchAll(FRENCH_PARTY_SEPARATORS)]) {
    const opens = from + index;
    const closes = opens + separator.length;
    const away = closes <= start ? start - closes : opens - end;
    if (away < 0 || (nearest && nearest.away <= away)) continue;
    if (closes <= start && PARTY_OPENS.test(text.slice(closes, start))) {
      const pieces = text.slice(from, opens).split(/[;:,(]/);
      // "Football Association Premier League, Ltd v QC Leisure".
      nearest = { other: pieces.slice(nameWords(pieces.at(-1)!).length ? -1 : -2).join(), side: 1, away };
    } else if (opens >= end && PARTY_CLOSES.test(text.slice(end, opens))) {
      nearest = { other: text.slice(closes, closes + 80).split(/[;,([]/)[0], side: 0, away };
    }
  }
  return nearest;
}

/**
 * Whether the name from `start` to `end` is a party's in a case other than this one: "Commission v
 * Intel" and "Intel v AMD" are not Intel v Commission. Which side a party is on tells two cases
 * apart as well as who the other one is. A case known by a single name is not told apart so.
 */
function inAnotherCase(text: string, start: number, end: number): (caseName: string | undefined) => boolean {
  const beside = partyBeside(text, start, end);
  const name = text.slice(start, end);
  return (caseName) => {
    const cases = partiesOf(caseName);
    return beside !== undefined && cases.length > 0 && cases.every((parties) => {
      const opposite = parties[1 - beside.side];
      return !isParty(beside.other, opposite) || (isParty(name, opposite) && !isParty(name, parties[beside.side]));
    });
  };
}

/**
 * Whether a text has the name as a party's in a case other than these: "United States v. Microsoft
 * Corp., 253 F.3d 34", in a document that cites Microsoft v Commission. The other party tells them
 * apart, so "Microsoft v Commission" in passing is no other case.
 */
function namingAnotherCase(name: string, authorities: readonly RegisteredCitation[]): (text: string) => boolean {
  const written = shortFormPattern(name);
  const own = authorities.map((authority) => (authority.caseName ?? '').replace(written, ' '));
  return (text) => [...text.matchAll(written)].some(({ index, 0: term }) => {
    const beside = partyBeside(text, index, index + term.length);
    return beside !== undefined && !own.some((parties) => isParty(beside.other, parties));
  });
}

/**
 * What else a name is in this document, where it gives the number of a footnote that cites none of
 * the cases it would be read as.
 *
 * The number is the drafter's word on what is meant, so the name alone no longer settles it.
 * "Bundeskartellamt (n 5)" is the paper footnote 5 cites and not Meta Platforms v Bundeskartellamt,
 * and "Intel (n 5), para 1000" the Commission's decision. A name that only the case has is still
 * the case, with a number to correct. So is one with both parties in it, unless the footnote has
 * it too: "Spain v Commission" is a hundred cases.
 */
function otherUseOf(name: string, authorities: readonly RegisteredCitation[], footnote: number, footnoteNumber: number, above: Above): 'document' | 'unclear' | undefined {
  const named = footnote < footnoteNumber ? above.footnotes[footnote - 1] ?? '' : '';
  const written = shortFormPattern(name);
  if (PARTY_SEPARATOR.test(name) || FRENCH_PARTY_SEPARATOR.test(name)) return named.search(written) >= 0 ? 'unclear' : undefined;
  const aDocument = namingADocument(name);
  if (aDocument(named)) return 'document';
  const anotherCase = namingAnotherCase(name, authorities);
  return named.search(written) >= 0 || above.footnotesNaming(name, footnoteNumber - 1).some((text) => aDocument(text) || anotherCase(text))
    || above.history.some((cited) => cited.some(({ citation }) => citation.source === 'commission' && (citation.caseName ?? '').search(written) >= 0))
    ? 'unclear' : undefined;
}

/**
 * Whether each footnote a document cites by its number stands above, and has the name that is
 * written before the number.
 *
 * "Kim (n 22)", where footnote 22 speaks of no Kim, shows that the numbers have moved as well as a
 * case does, and a reply cites thirty papers so for every case. A title shows nothing: "Guidance
 * Paper (n 3)" is seldom the footnote's own words. In the documents this was measured on, every
 * name is in its footnote where Word's own numbers stand, and one or more is not in each of the four
 * whose notes a conversion had counted afresh.
 */
function numbersLeadToTheirNames(footnotes: readonly string[]): boolean {
  return footnotes.every((text, position) => [...text.matchAll(NUMBERED_NAME)].every((match) => {
    const name = tidyCaseName(match[1]);
    const footnote = Number(match[2] ?? match[3] ?? match[4]);
    if (footnote < 1 || !looksLikeCaseName(name) || NAMED_DOCUMENT.test(name)) return true;
    if (footnote > position) return false;
    const telling = nameWords(name).filter((word) => word.length > 2 && !GENERIC_PARTY_NAMES.has(word));
    const there = nameWords(footnotes[footnote - 1]);
    return !telling.length || telling.some((word) => there.includes(word));
  }));
}

/**
 * The cases this footnote cites back by a name and a number that bear each other out: "Bronner
 * (n 5)" where footnote 5 cites Oscar Bronner v Mediaprint. A surname is no beginning of the case's
 * name, so it is not among the short forms Ibid derives, and it holds for this footnote alone. The
 * other cases above of that name come with it, for the number to choose between.
 */
function namesTheNumberBearsOut(text: string, registry: readonly RegistryEntry[], above: Above, footnoteNumber: number): RegistryEntry[] {
  return [...text.matchAll(NUMBERED_NAME)].flatMap((match) => {
    const name = tidyCaseName(match[1]).replace(/[’']$/, '');
    const key = name.toLowerCase();
    const footnote = Number(match[2] ?? match[3] ?? match[4]);
    if (footnote >= footnoteNumber || !looksLikeCaseName(name) || NAMED_DOCUMENT.test(name)) return [];
    const ofThatName = (cited: readonly EstablishedAuthority[]) => citedThere(cited)
      .filter(({ citation, open }) => !open && citation.source === 'curia' && hasTheWordsOf(citation.caseName, name));
    const unknown = ofThatName(above.history[footnote - 1] ?? [])
      .some(({ citation }) => !registry.some((entry) => entry.key === key && sameAuthority(entry.citation, citation)));
    if (!unknown || namingADocument(name)(above.footnotes[footnote - 1])) return [];
    return above.history.flatMap(ofThatName).map(({ citation }) => ({ key, method: 'numbered_footnote' as const, order: -1, citation }));
  });
}

function resolveShortForms(
  text: string,
  segments: Array<{ start: number; end: number }>,
  hardMatches: CitationMatch[],
  registry: RegistryEntry[],
  declared: Array<{ start: number; end: number }>,
  /** Filled with the names that are a party's in a case nothing here identifies. */
  ofOtherCases: Array<{ start: number; end: number }>,
  above: Above,
  footnoteNumber: number,
): CitationMatch[] {
  // A Commission case's name belongs to it, not to whatever else carries the name: in
  // "Case AT.37990 – Intel, recital 916" the name is the decision's, and read as a short form
  // it was the Court's Intel judgment, resolved and opened at a paragraph 916 it does not have.
  // Without the dash it is the decision's as well, "Case COMP/C-3/39.391 EFIM, paragraph 16",
  // unless it is "EFIM v Commission", which is the Court's.
  const commissionNames = hardMatches.flatMap((citation) => {
    if (citation.source !== 'commission') return [];
    const after = citation.index + citation.value.length;
    const start = citation.caseName ? text.indexOf(citation.caseName, after) : -1;
    if (start !== -1 && start - after <= COMMISSION_NAME_WINDOW) return [{ start: citation.index, end: start + citation.caseName!.length }];
    const [behind, name] = NAME_BEHIND.exec(text.slice(after, after + COMMISSION_NAME_WINDOW)) ?? [];
    return behind && !partyBeside(text, after + behind.length - name.length, after + behind.length) ? [{ start: citation.index, end: after + behind.length }] : [];
  });
  // And a court citation's own name belongs to it: in "Opinion of Advocate General Rantos, Case
  // C‑377/20 Servizio Elettrico Nationale, paragraphs 70 and 71" the name was read a second time as
  // the judgment cited two footnotes earlier, and opened that at the Opinion's points. Only for
  // another document of the same case or of the other court, which an appeal shares its name with:
  // "Case 86/76 Hoffmann-La Roche, paragraph 71" has the wrong number, and its name is what is right.
  const isItsOwnName = (index: number, length: number, authority: RegisteredCitation, isOneCitationWith: (citation: CitationMatch) => boolean) => hardMatches.some((citation) => {
    if (citation.source !== 'curia' || !citation.caseName || authority.source !== 'curia' || !isOneCitationWith(citation)) return false;
    const end = citation.index + citation.value.length;
    const named = [text.lastIndexOf(citation.caseName, citation.index), text.indexOf(citation.caseName, end)]
      .some((at) => at >= 0 && at > citation.index - 240 && at < end + 160 && index >= at && index + length <= at + citation.caseName!.length);
    if (!named) return false;
    const other = toRegistered(citation);
    return courtOf(other) !== courtOf(authority) || !other.caseNumber || !authority.caseNumber || caseDigits([other.caseNumber]).has([...caseDigits([authority.caseNumber])][0]);
  });
  // Nor is a name between a case's number and its own ECLI another case's: "C-240/22 P, Kommission
  // gegen Intel, ECLI:EU:C:2024:915" opened the judgment in C-413/14 P as well, which that document
  // calls Intel. With a passage or a footnote's number of its own it is a reference to that one,
  // except straight behind the number.
  const isBesideItsNumber = (index: number, end: number, authority: RegisteredCitation, citedForItself: boolean) => hardMatches.some((citation) => {
    if (citation.source !== 'curia' || !citation.ecli || !citation.caseNumber || end > citation.index || !/^(?:ECLI:)?EU:/i.test(citation.value)) return false;
    const [digits] = caseDigits([citation.caseNumber]);
    const number = digits ? text.lastIndexOf(digits, citation.index) : -1;
    return number >= Math.max(segmentAt(segments, citation.index).start, citation.index - 240) && number < index && !ofOneCase(toRegistered(citation), authority)
      && !hardMatches.some((other) => other.index > number && other.index < citation.index)
      && (!citedForItself || /^(?:[^\p{Ll}]|and|et)*$/u.test(text.slice(number, index)));
  });
  const isSpokenFor = (index: number, length: number) =>
    hardMatches.some((citation) => index < citation.index + citation.value.length && citation.index < index + length)
    || declared.some((range) => index < range.end && range.start < index + length)
    || commissionNames.some((range) => index < range.end && range.start < index + length);

  const names = [...registry, ...namesTheNumberBearsOut(text, registry, above, footnoteNumber)];
  const searched = plain(text);
  const candidateSpans: ShortFormSpan[] = [];
  for (const key of new Set(names.map((entry) => entry.key))) {
    if (!searched.includes(plain(key))) continue;
    for (const match of text.matchAll(shortFormPattern(key))) {
      const index = match.index ?? 0;
      if (isSpokenFor(index, match[0].length)) continue;
      candidateSpans.push({ index, value: match[0], key });
    }
  }

  const resolved: CitationMatch[] = [];
  for (const span of withoutOverlaps(candidateSpans)) {
    const segment = segmentAt(segments, span.index);
    const spanEnd = span.index + span.value.length;
    const another = inAnotherCase(text, span.index, spanEnd);
    const entries = names.filter((entry) => entry.key === span.key && !another(entry.citation.caseName));
    if (!entries.length) { ofOtherCases.push({ start: span.index, end: spanEnd }); continue; }
    const adjacent = hasAdjacentPinpoint(text, spanEnd, segment.end);
    const cited = citedElsewhere(text, span.index, spanEnd, segment.end);
    const explicit = entries.filter((entry) => entry.method === 'explicit_alias' && (!entry.needsPinpoint || adjacent || cited));

    // An inferred short form has to be carrying a pinpoint to count as a citation;
    // a declared one is the drafter's own statement and needs no corroboration, and nor does
    // a name the text itself says was cited before ("Intel v Commission, cited in footnote 2").
    if (!explicit.length && !cited && !adjacent) continue;

    // The footnote the text says it was cited in: "Intel v Commission, cited in footnote 2",
    // "Intel (n 2)". Above this one, or it is no footnote the drafter can have meant.
    const note = cited?.footnote;
    const thatFootnote = (note === undefined || note < 1 || note >= footnoteNumber ? [] : above.history[note - 1] ?? [])
      .map((there) => ({ ...there, citation: enrichFromRegistry(there.citation, registry) }));
    const thatFootnoteCites = thatFootnote.filter((there) => !there.open).map((there) => there.citation);
    const inThatFootnote = (citation: RegisteredCitation) => thatFootnoteCites.some((there) => sameAuthority(there, citation));
    // A name with a footnote's number is a reference of its own, "Case C-240/22 P, Commission v Intel,
    // EU:C:2024:915, para 181; Intel (n 1), para 54", unless it stands beside the other's identifier.
    const isOneCitationWith = (citation: CitationMatch) => note === undefined || BESIDE_AN_IDENTIFIER.test(citation.index < span.index
      ? text.slice(citation.index + citation.value.length, span.index) : text.slice(spanEnd + (cited?.length ?? 0), citation.index));

    // A declared short form is the drafter stating, in the document, what the term means
    // from that point on, so the nearest preceding declaration simply wins — a document
    // that redefines a term has not created an ambiguity, it has replaced one meaning
    // with another. Only *inferred* variants can be genuinely ambiguous. Unless the footnote
    // it names cites another case of that name: the declaration and the number then disagree.
    const latest = explicit.length ? explicit.reduce((best, entry) => (entry.order > best.order ? entry : best)) : undefined;
    const contested = latest && !inThatFootnote(latest.citation) ? entries.filter((entry) => inThatFootnote(entry.citation)) : [];
    const applicable = latest ? [latest, ...contested] : entries;

    const authorities: Array<{ citation: RegisteredCitation; method: RegistryEntry['method'] }> = [];
    for (const entry of applicable) {
      const existing = authorities.find((authority) => sameAuthority(authority.citation, entry.citation));
      if (existing) existing.citation = mergeCitations(existing.citation, entry.citation);
      else authorities.push({ citation: { ...entry.citation }, method: entry.method });
    }
    // Pull in identifiers the document supplied for these same authorities elsewhere,
    // including under keys this span did not match — a term declared in quotes is often
    // declared against the footnote that has the ECLI, while the case number came from a
    // different footnote entirely.
    for (const authority of authorities) authority.citation = enrichFromRegistry(authority.citation, registry);

    // Where that footnote is a question itself, "AG Wahl in Intel (n 1)", its number is right and
    // settles nothing, whatever else it cites.
    const isAskedThere = thatFootnote.some((there) => there.open && authorities.some(({ citation }) => !inThatFootnote(citation)
      && (sameAuthority(there.citation, citation) || ofOneCase(there.citation, citation))));

    // "Intel, recital 920": the name is a judgment's in this document, and a judgment has no
    // recitals, so the name cannot mean it here. Reported as unresolved, never as the judgment.
    const kind = pinpointKind(text, spanEnd + (cited?.length ?? 0), segment.end);
    // "Apple Article 5(4) of the DMA", "Alphabet Article 6(5) DMA": the article is the act's,
    // and the name is the party bound by it, not a short form of the Apple judgments the
    // document cites elsewhere. SWD(2026) 123, footnote 93, offered three "Apple" chips for the
    // reviewer to resolve. An article said to be another instrument's is no citation of a case.
    if (kind === 'article' && onlyCourtDocuments(authorities.map((authority) => authority.citation))
        && ARTICLE_OF_AN_INSTRUMENT.test(text.slice(spanEnd + (cited?.length ?? 0), segment.end))) continue;
    if (kind && onlyCourtDocuments(authorities.map((authority) => authority.citation))) {
      const parsed = parsePinpoint(text, spanEnd + (cited?.length ?? 0), segment.end);
      resolved.push({
        label: 'Unconfirmed short-form citation', value: span.value, index: span.index, source: 'curia',
        status: 'unresolved_not_found', pinpointMismatch: kind, locator: parsed?.locator, pinpoint: parsed?.pinpoint,
      });
      continue;
    }

    // "my opinion in L’Oréal and Others, point 54": the name is the judgment's in this document,
    // and the words before it say another document of the case is meant. See `INTRODUCED_AS`. Or
    // the words after it do. See `OPINION_AFTER`.
    const isACourts = onlyCourtDocuments(authorities.map((authority) => authority.citation));
    const tail = text.slice(spanEnd + (cited?.length ?? 0), segment.end);
    const opinionAfter = isACourts ? OPINION_AFTER.exec(tail)?.[0].length ?? (OPINION_AFTER_PASSAGE.test(tail) ? 0 : undefined) : undefined;
    const introduced = !isACourts ? {} : opinionAfter !== undefined ? { kind: 'opinion' as const, opinionOrJudgment: false } : introducedAs(text, span.index, segment.start);
    const kindNamed = introduced.kind;

    // "Bundeskartellamt (n 5)": a name read off a case's parties, and a footnote that has it for
    // something else. A name the drafter declared stands, and so does one the words before call a
    // judgment's or an Opinion's.
    if (note !== undefined && !kindNamed && !introduced.opinionOrJudgment && !explicit.some((entry) => !entry.needsPinpoint)
        && !isAskedThere && !authorities.some((authority) => inThatFootnote(authority.citation))) {
      const use = otherUseOf(span.value, authorities.map((authority) => authority.citation), note, footnoteNumber, above);
      if (use === 'document') continue;
      if (use) {
        const parsed = pinpointForShortForm(text, span.index, spanEnd + (cited?.length ?? 0), segment, false, true);
        resolved.push({
          label: 'Unconfirmed short-form citation', value: span.value, index: span.index, source: 'curia',
          status: 'unresolved_not_found', citedIn: citedInFootnote(note, footnoteNumber, false), locator: parsed?.locator, pinpoint: parsed?.pinpoint,
        });
        continue;
      }
    }
    const notSaidWhich = (otherDocument: CuriaDocumentType) => {
      const parsed = pinpointForShortForm(text, span.index, spanEnd + (cited?.length ?? 0), segment, false);
      resolved.push({
        label: 'Unconfirmed short-form citation', value: span.value, index: span.index, source: 'curia',
        status: 'unresolved_not_found', otherDocument, locator: parsed?.locator, pinpoint: parsed?.pinpoint,
      });
    };
    if (introduced.opinionOrJudgment && authorities.length) {
      const [{ method }] = authorities;
      const both = opinionOrJudgment(authorities.map((authority) => authority.citation), registry).map((citation) => ({ citation, method }));
      if (!both.length) { notSaidWhich('opinion'); continue; }
      authorities.splice(0, authorities.length, ...both);
    }
    if (kindNamed) {
      const ofThatKind = authorities.filter((authority) => authority.citation.documentType === kindNamed);
      // "Opinion of Advocate General Medina in Intel (n 3)" is in the case footnote 3 cites, where the
      // only Opinion the document cites under that name is in another.
      const inItsCase = ({ citation }: { citation: RegisteredCitation }) => thatFootnote.some((there) => ofOneCase(there.citation, citation));
      const without = !ofThatKind.length ? authorities : ofThatKind.some(inItsCase) ? [] : authorities.filter(inItsCase);
      for (const authority of without) {
        const other = documentInTheSameCase(authority.citation, kindNamed, registry);
        if (other && !ofThatKind.some((known) => sameAuthority(known.citation, other))) { authority.citation = other; ofThatKind.push(authority); }
      }
      if (!ofThatKind.length) {
        if (hardMatches.some((citation) => citation.documentType === kindNamed && authorities.some((authority) => isItsOwnName(span.index, span.value.length, authority.citation, isOneCitationWith)))) continue;
        notSaidWhich(kindNamed);
        continue;
      }
      authorities.splice(0, authorities.length, ...ofThatKind);
    }

    // A footnote can name a source both by its short form and by its full identifier in
    // the same sentence ("See Akzo Nobel, ECLI:EU:C:2010:512, para. 40", or "Case
    // C-550/07 P, Akzo Nobel … v Commission") — that is one citation, not two, so the
    // short form is dropped when a hard match in the same footnote already names the
    // same authority.
    if (authorities.some((authority) => hardMatches.some((citation) => sameAuthority(toRegistered(citation), authority.citation) && isOneCitationWith(citation)))) continue;
    if (authorities.length && authorities.every((authority) => isItsOwnName(span.index, span.value.length, authority.citation, isOneCitationWith)
      || isBesideItsNumber(span.index, spanEnd, authority.citation, adjacent || Boolean(cited)))) continue;

    const actsOnly = authorities.every((authority) => authority.citation.source === 'eur-lex');
    const parsed = pinpointForShortForm(text, span.index, spanEnd + (cited?.length ?? 0) + (opinionAfter ?? 0), segment, actsOnly, note !== undefined);
    // "Intel v Commission, cited in footnote 2" where the document cites two Intels: the
    // footnote named is what the drafter used to say which, so it settles it — provided
    // that footnote is above this one and cites exactly one of them, that the document's
    // numbers lead where they say, and that the name was not declared for the other. Where it
    // cites some of them, those are what is asked about.
    // Which document of a case it is, the words before the name can say, and the footnote is then
    // the case's: "Opinion of Advocate General Wahl in Intel (n 2)" points as well at the footnote
    // that cites the judgment. So it is in "AG Wahl in Intel (n 2)", which was read as the judgment
    // for it. The number says which case, and that the Opinion is meant only where the footnote
    // cites the Opinion and not the judgment.
    const cites = (fits: (there: RegisteredCitation, citation: RegisteredCitation) => boolean) => authorities.filter(({ citation }) => thatFootnoteCites.some((there) => fits(there, citation)));
    const exactly = cites(sameAuthority);
    const inNote = introduced.opinionOrJudgment ? cites((there, citation) => sameAuthority(there, citation) || (there.documentType !== 'opinion' && ofOneCase(there, citation)))
      : kindNamed && !exactly.length ? cites(ofOneCase) : exactly;
    const narrows = !isAskedThere && inNote.length > 0 && inNote.length < authorities.length;
    const definedForAnother = contested.some((entry) => !introduced.opinionOrJudgment || !ofOneCase(entry.citation, latest!.citation));
    const settled = narrows && above.numbersHold && !definedForAnother;
    const meant = settled ? inNote : authorities;
    const unread = !parsed && UNREAD_PINPOINT.test(text.slice(spanEnd + (cited?.length ?? 0) + (opinionAfter ?? 0), segment.end));
    const doubt = !narrows || settled ? undefined : definedForAnother ? 'definition' as const : 'numbers' as const;
    const citedIn = note === undefined ? undefined
      : { ...citedInFootnote(note, footnoteNumber, inNote.length > 0 || isAskedThere), ...(doubt ? { doubt } : {}), ...(unread ? { unreadPinpoint: true as const } : {}) };
    if (citedIn && !citedIn.agrees) above.numbersHold = false;
    if (settled) above.numberChose = true;
    if (meant.length === 1) {
      const [authority] = meant;
      const { statedDate: _asRegistered, ...known } = authority.citation;
      resolved.push({
        ...known, ...(kindNamed ? { documentTypeStated: true } : {}),
        ...optionalStatedDate(statedDateDirectlyBefore(text, span.index, segment.start) ?? lastDateGiven(authority.citation, registry)),
        value: span.value, index: span.index, status: 'resolved',
        resolutionMethod: settled ? 'numbered_footnote' : authority.method,
        locator: parsed?.locator, pinpoint: parsed?.pinpoint, ...(citedIn ? { citedIn } : {}),
      });
    } else {
      resolved.push({
        ...ambiguous(span, meant.map((authority) => authority.citation), parsed, statedDateDirectlyBefore(text, span.index, segment.start)),
        ...(introduced.opinionOrJudgment ? { otherDocument: 'opinion' } : {}), ...(citedIn ? { citedIn } : {}),
      });
    }
  }

  return resolved;
}

function ambiguous(span: ShortFormSpan, candidates: RegisteredCitation[], parsed: ReturnType<typeof parsePinpoint>, date?: string): CitationMatch {
  return {
    label: 'Unconfirmed short-form citation', value: span.value, index: span.index, source: 'curia',
    status: 'unresolved_ambiguous', candidates: candidates.map(toCandidate), ...optionalStatedDate(date),
    locator: parsed?.locator, pinpoint: parsed?.pinpoint,
  };
}

/**
 * What a footnote actually established, in the order it established it, so a later
 * back-reference has something definite to point at.
 *
 * Only `resolved` citations holding a real identifier count. An ambiguous span, a
 * frequent-case suggestion, or a name the document never defined must never become
 * the target of an `Ibid.`, because the back-reference would then inherit a guess and
 * present it one step further from the doubt that produced it. They are listed as `open`
 * all the same, because they can be what is meant: passed over, they had an `Ibid.` straight
 * behind one read as whatever was cited before it.
 *
 * An authority cited twice keeps its *latest* position and pinpoint: `Ibid.` means the
 * most recent mention, so that is the one it should find.
 */
type EstablishedAuthority = {
  citation: RegisteredCitation; locator?: CitationLocator; pinpoint?: Pinpoint; parenthetical?: true;
  /** What a citation the reviewer has yet to settle can mean, or no identifier where nothing says. It settles nothing. */
  open?: true;
};

const CITING_BRACKET = new RegExp(CITING_BRACKET_SOURCE, 'giu');

/** Where each bracket of `CITING_BRACKET_SOURCE` opens and closes. */
function citingBrackets(text: string): Array<{ start: number; end: number }> {
  return [...text.matchAll(CITING_BRACKET)].map(({ index: start }) => {
    let depth = 0;
    for (let at = start; at < text.length; at += 1) {
      if ('(['.includes(text[at])) depth += 1;
      else if (')]'.includes(text[at])) depth -= 1;
      if (depth === 0) return { start, end: at };
    }
    return { start, end: text.length };
  });
}

/** The authorities a back-reference can mean: those the footnote cites, not those it says they cite. */
const citedThere = (authorities: readonly EstablishedAuthority[]) => authorities.filter((authority) => !authority.parenthetical);

function establishedAuthorities(matches: readonly CitationMatch[], before = Number.POSITIVE_INFINITY): EstablishedAuthority[] {
  const established: EstablishedAuthority[] = [];
  for (const citation of [...matches].sort((a, b) => a.index - b.index)) {
    if (citation.index >= before) continue;
    if (citation.status !== 'resolved') {
      const candidates = citation.status === 'unresolved_ambiguous' ? citation.candidates ?? [] : [];
      for (const possible of candidates.length ? candidates : [toRegistered(citation)]) {
        if (!established.some((authority) => sameAuthority(authority.citation, possible))) established.push({ citation: possible, open: true, ...(citation.parenthetical ? { parenthetical: true } : {}) });
      }
      continue;
    }
    const registered = toRegistered(citation);
    if (!registered.ecli && !registered.celex && !registered.caseNumber) continue;

    const existing = established.findIndex((authority) => sameAuthority(authority.citation, registered));
    const merged = existing === -1 ? registered : mergeCitations(registered, established[existing].citation);
    // Cited and then mentioned in a bracket, it is still cited, where it was.
    if (existing !== -1 && citation.parenthetical && !established[existing].parenthetical) {
      established[existing] = { ...established[existing], citation: merged };
      continue;
    }
    if (existing !== -1) established.splice(existing, 1);
    established.push({ citation: merged, locator: citation.locator, pinpoint: citation.pinpoint, ...(citation.parenthetical ? { parenthetical: true } : {}) });
  }
  return established;
}

/**
 * A number standing where a back-reference's pinpoint does, that `parsePinpoint` did not read:
 * "Ibid. at 12", "Ibid., Rz. 12", "Ibid., 12-14", "Ibid. [12]", "Ibid., paragraph 12a", "p. 18".
 *
 * The reference cites a passage of its own, whichever it is, and the footnote above's was shown
 * in its place as the one cited. One word at most before the number, so that "Ibid. See also the
 * reply of 2010" is still the bare `Ibid.` that repeats the paragraph.
 */
const UNREAD_PINPOINT = /^[\s,;:.]*(?:(?:at|à|aux?|pp?\.)\s*)?(?:(?!(?:in|on|by|as|since|from|until|en|depuis)\s+(?:19|20)\d{2}\b)\p{L}{1,14}\.?\s*)?[[(]?\d/iu;

/**
 * Resolves the back-references — `Ibid.`, `Id.`, `supra note 4` — that name no authority
 * of their own and mean only what the document around them already said.
 *
 * These are not guesses to be confirmed. When the text they point at established exactly
 * one authority, `Ibid.` *is* that authority by the definition of the word, which is a
 * firmer warrant than the case-name inference already resolved silently elsewhere. Asking
 * a reviewer to confirm it would be asking them to sign off on what the document states
 * outright — the reflex-prompt failure the resolution-method note exists to avoid.
 *
 * The genuine ambiguity is narrow and specific: the text pointed at established *several*
 * authorities, and `Ibid.` does not say which. Convention reads it as the nearest one, and
 * the candidates are ordered accordingly — but ordering is offered, never applied, so the
 * reviewer picks rather than inheriting a convention this tool decided to trust.
 *
 * `Ibid.` looks to the nearest authority before it, which may be earlier in its own
 * footnote before it is the previous footnote's. `supra note 4` ignores position entirely
 * and reads the footnote it names, refusing a forward or self reference: *supra* means
 * above, and a number pointing anywhere else is a drafting error, not an instruction.
 */
function resolveBackReferences(
  text: string,
  segments: Array<{ start: number; end: number }>,
  identified: readonly CitationMatch[],
  history: readonly EstablishedAuthority[][],
  footnoteNumber: number,
  brackets: ReadonlyArray<{ start: number; end: number }>,
): CitationMatch[] {
  const found: CitationMatch[] = [];

  for (const segment of segments) {
    // A segment that already names an authority is not making a back-reference; the words
    // are part of that citation ("Akzo Nobel, supra note 4" is one reference, not two). One it
    // only says is cited there leaves the reference standing: "Id. ¶ 26 (citing Case C-62/86 …)".
    if (identified.some((citation) => !citation.parenthetical && citation.index >= segment.start && citation.index < segment.end)) continue;
    const body = text.slice(segment.start, segment.end);

    const ibid = IBID_REFERENCE.exec(body);
    const supra = SUPRA_NOTE_REFERENCE.exec(body);
    if (!ibid && !supra) continue;

    // Both spellings in one segment ("Ibid., supra note 4") is not drafting we should
    // guess at, and the numbered form is the one that says what it means, so it wins.
    const useSupra = supra !== null;
    const match = useSupra ? supra : ibid!;
    const value = useSupra ? match[0] : match[1];
    // The token is the last thing either pattern consumes, so it is always the tail of the
    // whole match — which locates it without searching for it inside a lead-in that could
    // contain the same letters.
    const index = segment.start + match.index + match[0].length - value.length;

    let referencedFootnote: number | undefined;
    let source: EstablishedAuthority[];
    if (useSupra) {
      referencedFootnote = Number(match[1]);
      source = referencedFootnote >= 1 && referencedFootnote < footnoteNumber
        ? citedThere(history[referencedFootnote - 1] ?? [])
        : [];
    } else {
      const withinFootnote = establishedAuthorities(identified, index);
      // An `Ibid.` in the first footnote has nothing above it to point at. Left undefined
      // rather than reported as footnote 0, which is not a place the reviewer could look.
      referencedFootnote = withinFootnote.length ? footnoteNumber : footnoteNumber - 1 || undefined;
      source = citedThere(withinFootnote.length ? withinFootnote : history[footnoteNumber - 2] ?? []);
    }

    // Up to a bracket saying what the authority cites: the paragraph in there is not its own.
    const limit = Math.min(segment.end, ...brackets.filter((bracket) => bracket.start > index).map((bracket) => bracket.start));
    const parsed = parsePinpoint(text, index + value.length, limit);
    const unread = !parsed && UNREAD_PINPOINT.test(text.slice(index + value.length, limit));
    const backReference = { footnote: referencedFootnote, ...(unread ? { unreadPinpoint: true as const } : {}) };
    // "Document de réflexion de la Commission …, cité à la note 78" names what it cites, and it
    // is a document, not the case note 78 happens to hold alone: Wahl's opinion in Intel, in
    // French, had the Commission's discussion paper answered with Post Danmark II, point 55.
    // Left unresolved, as a reference Ibid cannot open.
    const named = useSupra ? text.slice(segment.start, index) : '';
    const namesADocument = NAMED_DOCUMENT.test(named);
    // "Ibid., recital 5" after a judgment: a judgment has no recitals, so the reference cannot
    // be to it, and it is left unresolved rather than opened at the judgment's paragraph 5.
    const kind = pinpointKind(text, index + value.length, limit);
    const known = source.filter(({ citation }) => citation.ecli ?? citation.celex ?? citation.caseNumber);
    const settled = source.some((authority) => !authority.open) && !namesADocument;
    if (kind && onlyCourtDocuments(known.map((authority) => authority.citation))) {
      found.push({
        label: 'Unresolved back-reference', value, index, source: 'curia',
        status: 'unresolved_not_found', backReference, pinpointMismatch: kind,
        locator: parsed?.locator, pinpoint: parsed?.pinpoint,
      });
      continue;
    }
    if (source.length === 1 && settled) {
      const [authority] = source;
      const ownDate = authority.citation.source === 'curia' ? statedDateDirectlyBefore(text, index, segment.start) : undefined;
      found.push({
        ...authority.citation, ...optionalStatedDate(ownDate ?? authority.citation.statedDate), value, index, status: 'resolved',
        resolutionMethod: useSupra ? 'numbered_footnote' : 'preceding_citation',
        backReference,
        // A bare `Ibid.` repeats the pinpoint as well as the authority; `Ibid., para. 44`
        // keeps the authority and states a new one. Inherited as a pair, never mixed: a
        // new locator with a stale pinpoint would report paragraphs the footnote does not
        // cite, which is the one failure this tool exists to prevent.
        // As a pair: `Ibid., Article 18` after `GDPR, recital 65` kept the new article and the
        // old recital, field by field, and sent paragraph 65 alongside Article 18.
        locator: parsed ? parsed.locator : unread ? undefined : authority.locator,
        pinpoint: parsed ? parsed.pinpoint : unread ? undefined : authority.pinpoint,
      });
    } else if (source.length > 1 && settled) {
      found.push({
        ...ambiguous({ index, value, key: value.toLowerCase() }, known.reverse().map((authority) => authority.citation), parsed),
        label: 'Unconfirmed back-reference', backReference,
      });
    } else {
      found.push({
        label: 'Unresolved back-reference', value, index, source: 'curia',
        status: 'unresolved_not_found', backReference,
        locator: parsed?.locator, pinpoint: parsed?.pinpoint,
      });
    }
  }

  return found;
}

/**
 * Reports short-form spans that resolution could not tie to anything, so a gap is visible
 * rather than silent. Only segments that contain no citation at all are scanned: within a
 * segment that already identifies an authority, a capitalised name is part of that citation
 * (its case name, its court, its parties), not a separate unresolved reference.
 */
/**
 * A reference to a document, wearing the shape of a citation.
 *
 * "Reply to the Preliminary Findings, paragraph 47." is a capitalised name in front of a
 * pinpoint, which is exactly what a short-form citation looks like, and it is not one. It
 * points at a document in the case file. A Commission decision refers to its own file
 * constantly, so on a real one this shape does not merely appear, it dominates: on the large
 * decision against X it accounted for 173 of 266 detections, 171 of them this same phrase,
 * each offered to the reviewer as an authority to go and identify.
 *
 * Two signals, both structural rather than a list of titles. A definite article in front of
 * the name — an authority is cited as "Google Spain, paragraph 80", never as "the Google
 * Spain", because the name is the parties, not a thing. And a document noun at the end of
 * it: findings, decisions, rules and reports are what a case file holds, not what a court
 * hands down. Either one is enough on its own.
 *
 * Confined to the unresolved scan on purpose. A name this document defines resolves long
 * before reaching here, so the most this can do is suppress a report Ibid was about to make
 * with nothing behind it — never turn a resolved citation into a missed one.
 */
const DEFINITE_ARTICLE_BEFORE = /(?:\b(?:the|les|la|le|des|du)\s+|\bl['’])$/i;
const DOCUMENT_NOUN = /\b(?:findings?|decisions?|d[ée]cisions?|rules?|guidelines?|reports?|notices?|communications?|analys[ei]s|memorand(?:um|a)|submissions?|repl(?:y|ies)|responses?|objections?|annexes?|minutes|questionnaires?|agreements?|undertakings?|papers?)$/i;

/**
 * Three more shapes that are not a court's case, found in the Commission's tax-ruling decisions
 * (Apple, Amazon, Starbucks), each of which was reported as an unconfirmed short form of one:
 * a word that opens a sentence ("However, paragraph 4.9 of the 1995 OECD TP Guidelines"), a
 * paragraph numbered with a decimal, which no judgment has ("CSA, paragraph 1.13", "Service
 * Agreement between Amazon.fr Sarl and LuxOpCo, paragraphs 2.2"), and recitals, which no
 * judgment has either, where they are the document's own ("the answer of Melitta at recitals
 * 207 to 209") — a name that runs across the end of a sentence ("… the case for AOE. See recital
 * 101") is not a name at all.
 */
// "at recitals 207 to 209" is the document's own recitals, the way the Commission refers a
// reader back to them; "EUMR, recital 28" is an act's, and is still reported.
const OWN_RECITALS = /^[\s,;:]*at\s+(?:recitals?|consid[ée]rants?)\b/i;
const SENTENCE_OPENER = /^(?:However|Moreover|Furthermore|Further|See|Cf|Also|Thus|Therefore|Accordingly|Similarly|Indeed|Nevertheless|Nonetheless|Consequently|Finally|First|Second|Third|In|On|At|For|By|As|The|This|That|These|Those|It|Its|Such|Here|There|Where|When|While|Although|Since|Because|If|Under)$/;
const DECIMAL_PINPOINT = new RegExp(String.raw`^[\s,;:]*(?:\([^)]*\)[\s,;:]*)?(?:at\s+)?${PINPOINT_KEYWORD}\s*\d+\.\d`, 'iu');

/** The rest of a document's title, in front of its last words: "Call for Evidence", "Guidelines on Vertical Restraints". */
const TITLE_BEFORE = new RegExp(String.raw`(?:${NAMED_DOCUMENT.source}|\bcalls?\b)\s+(?:on|for|about|to|of|concerning|regarding)\s+(?:the\s+)?$`, 'i');

function readsAsDocumentReference(text: string, index: number, value: string): boolean {
  return DEFINITE_ARTICLE_BEFORE.test(text.slice(0, index)) || DOCUMENT_NOUN.test(value);
}

function unresolvedShortForms(
  text: string,
  segments: Array<{ start: number; end: number }>,
  hardMatches: CitationMatch[],
  resolved: CitationMatch[],
  ofOtherCases: ReadonlyArray<{ start: number; end: number }>,
  above: Above,
  footnoteNumber: number,
): CitationMatch[] {
  const found: CitationMatch[] = [];
  const identified = [...hardMatches, ...resolved];

  for (const segment of segments) {
    const inSegment = identified.filter((citation) => citation.index >= segment.start && citation.index < segment.end);

    for (const match of text.slice(segment.start, segment.end).matchAll(SHORT_FORM_SPAN)) {
      const index = segment.start + (match.index ?? 0);
      const value = tidyCaseName(match[1]);
      const after = index + match[1].length;
      // A footnote's number makes the name a reference of its own, whatever else the segment cites,
      // and so does the other party in "Intel, para 138 and Commission v Intel, para 181".
      const cited = citedElsewhere(text, index, after, segment.end);
      const footnote = cited?.footnote;
      const end = after + (cited?.length ?? 0);
      // "Protocol n 2, para 4", "Question n 2": with nothing between them the number is the document's
      // own. And "‘Competition Policy in a Globalized Economy’ (n 5)" ends a title.
      if (footnote !== undefined && (/^\s+n/i.test(text.slice(after, end)) || /[’']$/.test(value))) continue;
      const ofAnotherCase = ofOtherCases.some((name) => index < name.end && name.start < after);
      if (footnote === undefined && !ofAnotherCase ? inSegment.length : inSegment.some((citation) => (citation.index < end && index < citation.index + citation.value.length)
        || (citation.caseName && (citation.caseName.includes(value) || value.includes(citation.caseName))))) continue;
      if (!looksLikeCaseName(value)) continue;
      if (readsAsDocumentReference(text, index, value)) continue;
      if (footnote !== undefined && (NAMED_DOCUMENT.test(value) || TITLE_BEFORE.test(text.slice(Math.max(segment.start, index - 60), index))
        || [...above.proseNaming(value), ...above.footnotesNaming(value, footnoteNumber)].some(namingADocument(value)))) continue;
      if (SENTENCE_OPENER.test(value)) continue;
      if (OWN_RECITALS.test(text.slice(after, segment.end)) || /(?<!\bvs?)\.\s+\p{Lu}/u.test(value) || DECIMAL_PINPOINT.test(text.slice(after, segment.end))) continue;

      const span: ShortFormSpan = { index, value, key: value.toLowerCase() };
      const parsed = footnote === undefined ? parsePinpoint(text, after, segment.end) : pinpointForShortForm(text, index, end, segment, false, true);
      // Papers are cited back by name and number too, and by page. "Bronner (n 44)" with no
      // paragraph is a gap where a case cited above has the name, and otherwise says nothing.
      if (footnote !== undefined && !parsed && !above.history.some((cited) => cited.some(({ citation, open }) => !open && citation.source === 'curia' && hasTheWordsOf(citation.caseName, value)))) continue;
      // "Van Gend en Loos (n 5)", where footnote 5 has no more than the name and got a suggestion too.
      const suggestedThere = footnote !== undefined && above.suggested[footnote - 1]?.has(value.toLowerCase()) === true;
      const citedIn = footnote === undefined ? {} : { citedIn: citedInFootnote(footnote, footnoteNumber, suggestedThere) };
      // "Opinion of Advocate General Wahl in Intel, point 5" proposes the Opinion, never the judgment.
      const introduced = introducedAs(text, index, segment.start);
      const kindNamed = introduced.kind;
      // Where the footnote it names has the name, that footnote says what it is, and not Ibid's list.
      const saidThere = footnote !== undefined && footnote < footnoteNumber && !suggestedThere && (above.footnotes[footnote - 1] ?? '').search(shortFormPattern(value)) >= 0;
      const known = saidThere ? [] : frequentCasesFor(value).map(frequentCaseAsCitation);
      const frequent = kindNamed ? known.flatMap((entry) => documentInTheSameCase(entry, kindNamed, []) ?? [])
        : introduced.opinionOrJudgment ? opinionOrJudgment(known, []) : known;
      const otherDocument = known.length ? kindNamed ?? (introduced.opinionOrJudgment ? 'opinion' : undefined) : undefined;

      if (frequent.length === 1) {
        // Offered, not asserted. Everything above this point is Ibid reading the
        // reviewer's own document back to them; this is Ibid volunteering something the
        // document never said, from a hand-maintained list. Presenting the two identically
        // would hide exactly the distinction a lawyer needs to judge how far to trust it,
        // so the identifiers stay in `candidates` until someone confirms.
        found.push({
          label: 'Suggested from known cases', value, index, source: 'curia',
          status: 'unconfirmed_suggestion', resolutionMethod: 'fallback_table',
          candidates: [toCandidate(frequent[0])], ...citedIn,
          locator: parsed?.locator, pinpoint: parsed?.pinpoint,
        });
      } else if (frequent.length > 1) {
        found.push({ ...ambiguous(span, frequent, parsed), ...(introduced.opinionOrJudgment ? { otherDocument } : {}), ...citedIn });
      } else {
        found.push({
          label: 'Unconfirmed short-form citation', value, index, source: 'curia',
          status: 'unresolved_not_found', ...(otherDocument ? { otherDocument } : {}), ...citedIn,
          locator: parsed?.locator, pinpoint: parsed?.pinpoint,
        });
      }
    }
  }

  return found;
}

/**
 * Every distinct authority the document actually establishes, deduplicated the same way
 * resolution deduplicates them — so a case stated by ECLI in one footnote and by case
 * number in another appears once, holding both.
 *
 * This exists so an unresolved short form is not a dead end. Ibid declining to guess is
 * right, but the reviewer still has to resolve it, and everything they need is already in
 * their own document: offering that list turns "nothing here defines this" into one click.
 * Manual confirmation is worth asking for precisely here, where Ibid genuinely does not
 * know — as opposed to on every citation, where it would be a reflex rather than a
 * decision.
 */
export function citedAuthorities(footnoteMatches: CitationMatch[][]): CitationCandidate[] {
  const authorities: RegisteredCitation[] = [];
  for (const citation of footnoteMatches.flat()) {
    if (citation.status !== 'resolved') continue;
    const registered = toRegistered(citation);
    if (!registered.ecli && !registered.celex && !registered.caseNumber) continue;
    const existing = authorities.findIndex((authority) => sameAuthority(authority, registered));
    if (existing >= 0) authorities[existing] = mergeCitations(authorities[existing], registered);
    else authorities.push(registered);
  }
  return authorities.map(toCandidate);
}

/**
 * Settles the back-references whose target only became an authority when the reviewer
 * confirmed it.
 *
 * Detection is deliberately pure: a confirmation is layered over the citations rather than
 * fed back into how the document is read. That works for a name, because confirming
 * "Schrems" is keyed on the text and every later "Schrems" picks it up through the same
 * layer. A back-reference cannot benefit from it — it is keyed per occurrence, and the
 * thing it depends on is not its own text but whether the *footnote it points at* resolved.
 *
 * So without this pass the reviewer confirms footnote 3, watches it turn into a resolved
 * authority, and footnote 4's `Ibid.` goes on reporting that footnote 3 establishes nothing
 * to point at — the two statements contradicting each other on screen. It fails safe, but
 * it reads as broken, and the reviewer has no way to act on it except to answer the same
 * question again.
 *
 * Run over the confirmed overlay, not over detection, so the purity of detection holds:
 * re-derive the citations and only what a person explicitly settled sits on top. Footnotes
 * are walked in order and the working copy updated as we go, so a chain resolves from one
 * confirmation — settling footnote 3 carries through 4, then 5.
 */
export function reresolveBackReferences<T extends CitationMatch>(footnoteMatches: readonly (readonly T[])[]): T[][] {
  const result = footnoteMatches.map((citations) => [...citations]);

  for (const [position, citations] of result.entries()) {
    for (const [slot, citation] of citations.entries()) {
      const target = citation.backReference?.footnote;
      if (!target || citation.status === 'resolved') continue;
      // *Supra* means above, and an `Ibid.` reads what precedes it. A confirmation
      // elsewhere does not license reading forwards, so the direction rule the resolver
      // applies has to hold here too.
      if (target > position + 1) continue;

      const source = citedThere(target === position + 1
        ? establishedAuthorities(citations, citation.index)
        : establishedAuthorities(result[target - 1] ?? []));
      // Still more than one authority to choose between, or still none: unchanged. This
      // pass settles references whose referent became unambiguous, and nothing else.
      if (source.length !== 1 || source[0].open) continue;

      const [authority] = source;
      // Whether this reference stated a pinpoint of its own is one question, not two: a
      // locator without a paragraph list is a legitimate result of parsing, so testing the
      // two fields separately could pair this reference's Article with the previous
      // citation's paragraphs.
      const statedOwnPinpoint = citation.locator !== undefined || citation.pinpoint !== undefined || citation.backReference?.unreadPinpoint;
      // Generic in the citation type so a caller holding `CitationContext` gets its
      // `context` back rather than a bare `CitationMatch`. The spread carries every extra
      // property across; the assertion is only because TypeScript cannot see that.
      citations[slot] = {
        ...citation, ...authority.citation,
        status: 'resolved', resolutionMethod: 'confirmed_back_reference', candidates: undefined,
        locator: statedOwnPinpoint ? citation.locator : authority.locator,
        pinpoint: statedOwnPinpoint ? citation.pinpoint : authority.pinpoint,
      } as T;
    }
  }

  return result;
}

/**
 * A realistic memo, used as the task pane's browser-preview document *and* as the fixture
 * the `real citations` suite asserts against — one array rather than two copies, so what a
 * reviewer clicks through and what CI checks cannot drift apart.
 *
 * Every case number and ECLI here was verified against the live EUR-Lex/CELLAR record; see
 * docs/HANDOFF.md for how, and do the same before changing any of them.
 *
 * Ordered to walk through every resolution outcome, since almost none of them can be seen
 * in a single footnote: a declared acronym reused later (1→2), a case name shortened
 * without ever being declared (3→4), two short forms sharing a footnote and keeping their
 * own pinpoints (8), Advocate General opinions that must not take the judgment's CELEX
 * (5, 16), legislation cited with the provision on either side of it (1, 9), a genuinely
 * ambiguous short form (12 — both Schrems judgments are cited in full above it), a case the
 * memo never cites at all (18), and a back-reference chain (19 names footnote 14; 20 is a
 * bare `Ibid.` that takes both the authority and the pinpoint from 19).
 *
 * 19 and 20 add no identifier of their own — they resolve to the Intel judgment already
 * verified at footnote 14 — so the verification rule above is not weakened by them.
 */
export const PREVIEW_FOOTNOTES: readonly string[] = [
  'Regulation (EU) 2016/679 of the European Parliament and of the Council of 27 April 2016 (the “GDPR”), Article 17.',
  'GDPR, Article 17(1).',
  'Judgment of 13 May 2014, Google Spain SL and Google Inc. v AEPD and Costeja González, Case C-131/12, ECLI:EU:C:2014:317, paras 80–82 and 88.',
  'Google Spain, para. 97.',
  'Opinion of Advocate General Jääskinen of 25 June 2013 in Google Spain, ECLI:EU:C:2013:424, point 138.',
  'Judgment of 8 April 2014, Digital Rights Ireland and Seitlinger and Others, Joined Cases C-293/12 and C-594/12, ECLI:EU:C:2014:238, paras 57–65.',
  'CJUE, 21 décembre 2016, Tele2 Sverige AB et Watson e.a., affaires jointes C-203/15 et C-698/15, ECLI:EU:C:2016:970, point 112.',
  'Digital Rights Ireland, paras 62 and 65; and Tele2 Sverige, para. 119.',
  'Article 15(1) of Directive 2002/58/EC.',
  'Judgment of 6 October 2015, Schrems v Data Protection Commissioner, Case C-362/14, ECLI:EU:C:2015:650, para. 94.',
  'Judgment of 16 July 2020, Data Protection Commissioner v Facebook Ireland and Schrems, Case C-311/18, ECLI:EU:C:2020:559, para. 168.',
  'Schrems, para. 94.',
  'Article 7 of the Charter of Fundamental Rights; and Article 47 of the Charter.',
  'Judgment of 6 September 2017, Intel Corp. v Commission, Case C-413/14 P, ECLI:EU:C:2017:632, paras 138–139.',
  'Intel, para. 133.',
  'Opinion of Advocate General Wahl of 20 October 2016 in Intel, ECLI:EU:C:2016:788, §§ 73-75.',
  'Article 102 TFEU.',
  'Post Danmark, para. 44.',
  'Supra note 14, para. 140.',
  'Ibid.',
];

function toContexts(matches: CitationMatch[], text: string, radius: number): CitationContext[] {
  return matches.map((citation) => {
    const start = Math.max(0, citation.index - radius);
    const end = Math.min(text.length, citation.index + citation.value.length + radius);
    return { ...citation, context: `${start ? '…' : ''}${text.slice(start, end).replace(/\s+/g, ' ').trim()}${end < text.length ? '…' : ''}` };
  });
}

export function getCitationContexts(text: string, radius = 180): CitationContext[] {
  return toContexts(detectCitations(text), text, radius);
}

/** Document-level counterpart of `getCitationContexts` — see `detectCitationsAcrossFootnotes`. */
export function getCitationContextsForFootnotes(
  footnoteTexts: readonly string[], radius = 180, options: AcrossFootnotesOptions = {},
): CitationContext[][] {
  return detectCitationsAcrossFootnotes(footnoteTexts, options).map((matches, i) => toContexts(matches, footnoteTexts[i], radius));
}
