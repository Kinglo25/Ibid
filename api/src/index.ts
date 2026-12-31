import { createMemoryDocumentStore, type DocumentStore, type StoredDocument } from './document-store.ts';

export { createFileDocumentStore, createMemoryDocumentStore, defaultCacheDirectory } from './document-store.ts';

/**
 * Where a decision's extracted text is held. Versioned by the extraction, because what is
 * held is the text after `bodyTextOf` filtered it, not the PDF: a decision read before the
 * extraction improved would otherwise keep being cut from the old text — `EN 101 EN` in the
 * middle of Outokumpu/Inoxum recital (510) was still served from the disk cache after the
 * page mark was dropped. Raise the version whenever the extraction changes what it keeps.
 */
export const decisionTextKey = (url: string) => `pdf:2:${url}`;
export type { DocumentStore, StoredDocument } from './document-store.ts';

export { createStaticFiles, contentTypeFor, resolveWithinRoot } from './static-files.ts';
export type { StaticAsset } from './static-files.ts';

import { identifyCommissionCase, type CommissionCaseIdentity, type CommissionCaseIndexLoader, type CommissionDecision } from './commission-cases.ts';
import { boundedPassage, extractPdfText, locateRecitals, locateSections, numberingLength, refersToEarlierDecision } from './pdf-text.ts';
import { fetchText, type Answer } from './fetch-text.ts';
import { httpsOnly } from './https-only.ts';

export { buildCommissionCaseIndex, createCommissionCaseIndexLoader, identifyCommissionCase, COMMISSION_CASE_DATASETS } from './commission-cases.ts';
export type { CommissionCaseIdentity, CommissionCaseIndex, CommissionCaseIndexLoader, CommissionDecision } from './commission-cases.ts';

export type EuLookup = {
  source: 'curia' | 'eur-lex' | 'commission';
  value: string;
  celex?: string;
  /**
   * Other CELEX identifiers naming the same document, tried only after `celex` and `ecli`
   * have both failed to produce it.
   *
   * A joined judgment or opinion is one document that CELLAR files under one of its case
   * numbers, and nothing in the citation says which: measured live on 2026-08-25,
   * `62012CJ0293` serves Digital Rights Ireland while `62012CJ0594` — the second number of
   * the same judgment — answers `Resource … not found`, and the same holds for Google
   * France (`62008CJ0237`, `62008CJ0238`) and Verholen (`61990CJ0088`, `61990CJ0089`).
   * A footnote that happens to state the group's numbers in the other order would otherwise
   * reach the CURIA link and no text at all.
   *
   * The caller is trusted for the identifier and nothing else. Each is checked here against
   * the CELEX shape before it is used, so a malformed one is dropped rather than fetched.
   */
  alternativeCelexes?: string[];
  ecli?: string;
  caseNumber?: string;
  /**
   * For `source: 'commission'`: the date the footnote gives the decision, `YYYY-MM-DD`. Of a
   * case's decisions, those dated so are read first; where none is, all are, as before — a
   * date that matches nothing narrows nothing.
   */
  decisionDate?: string;
  /**
   * For `source: 'curia'` only, and purely descriptive here: `celex` is expected to
   * already name the document this describes, because its sector is derived from this
   * type (`CJ` judgment, `CC` Advocate General opinion, `CO`/`TO` order). Callers must
   * not pass a judgment CELEX alongside `documentType: 'opinion'` — the resolver fetches
   * whatever CELEX it is given.
   */
  documentType?: 'judgment' | 'opinion' | 'order';
  /**
   * The party-versus-party name, where the document established one. Supplied so a preview
   * can be titled with the authority it is showing rather than with `value` — see
   * `describeDocument`.
   */
  caseName?: string;
  locator?: {
    kind: 'point' | 'article' | 'section'; start: number; paragraph?: number; end?: number;
    /** The lettered point of an article's paragraph: `f` in "Article 6(1)(f)". */
    point?: string;
    /** A Commission decision's numbered sections, as cited: `9.1.3.3.7`, or `7.5` to `7.7`. */
    sections?: Array<{ from: string; to?: string }>;
  };
  /**
   * Every paragraph the citation actually names, ranges already expanded — so
   * "paras 40-44, 46 and 48" arrives as [40,41,42,43,44,46,48]. `locator` describes only
   * where retrieval is anchored; this is what the reader was pointed at, and a citation to
   * separate paragraphs is a citation to all of them.
   */
  paragraphs?: number[];
};

export type SourceLanguage = 'en' | 'fr';

export type SourcePreview = {
  title: string;
  excerpt: string;
  url: string;
  source: 'CURIA' | 'EUR-Lex' | 'European Commission';
  locator?: string;
  /**
   * Whether `excerpt` is the passage `locator` names, or the document's opening shown in
   * its place because that passage could not be found in the retrieved text. Absent where
   * the citation pinpointed nothing, so there was never a passage to find.
   *
   * `'unpublished'` is the same fallback with the cause established: the Court published
   * only part of this judgment, and the cited paragraph is one of the parts it withheld —
   * which is a fact about the document rather than a failure of retrieval, and the reader
   * should not be sent looking for a fault that is not there.
   *
   * `'summary'` is the other established cause, and the one with somewhere to go: the
   * Reports carried a summary of this document rather than its text, so EUR-Lex holds no
   * paragraph of it at all, but CURIA holds the whole thing. `fullTextUrl` comes with it.
   *
   * Every point-anchor convention this resolver knows was added after meeting a document
   * that used none of the ones already catalogued, so `'opening'` is a state it can go on
   * arriving in rather than a bug on its way to being finished. What must not happen is a
   * lawyer reading a judgment's catchwords under a heading naming paragraph 46.
   *
   * `'unreadable'` is the Commission-decision case, and it is a fact about the file rather
   * than about retrieval: the decision was published only as a scanned image, so it carries
   * no text to search. Two of nine decisions sampled across 1977–2020 are images — a 1.99MB
   * file yielding zero characters. The reviewer is told that, and given the link, rather than
   * shown an empty passage under their citation.
   */
  passage?: 'cited' | 'opening' | 'unpublished' | 'summary' | 'unreadable';
  /**
   * The paragraphs the citation named that are not in the text, where others it named are.
   *
   * Set only alongside `passage: 'cited'`, as the labels a reader would write — `1398`,
   * `40–44`. A footnote citing three passages of which two are found shows those two, and
   * without this they would be presented as the whole of what it cites.
   */
  unlocated?: string[];
  /**
   * The paragraphs shown whose number heads more than one passage of the document — a quoted
   * provision, or a summary, numbered like the Court's own paragraphs. The first is what is
   * shown, and it is usually the Court's; the reviewer is told so as to check it is. Set only
   * alongside `passage: 'cited'`.
   */
  repeated?: string[];
  /**
   * The passage cited is longer than is shown, and the excerpt ends `[…]` where it was cut.
   * Said so that what is on screen is never taken for the whole of what was cited.
   */
  truncated?: boolean;
  /**
   * The document retrieved states case numbers of its own, and the footnote's is not among
   * them: a mistyped ECLI can name another case's judgment. `named` is what the document says.
   */
  caseMismatch?: { cited: string; named: string[] };
  /**
   * The footnote's ECLI is another case's, and the document shown is the one its case number
   * and name agree on instead: `named` is the case the ECLI belongs to. Set only where the
   * document filed under the cited number carries that number and the cited name in its own
   * heading; otherwise the ECLI's document is shown, with `caseMismatch`.
   */
  ecliOfAnotherCase?: { ecli: string; named: string[] };
  /**
   * Where the full text is, when `url` leads to something less than it.
   *
   * Set only alongside `passage: 'summary'`, where EUR-Lex published a summary of the
   * document and CURIA has its grounds. `url` still opens what the excerpt was cut from —
   * that link must keep meaning what it says — so this is a second one, offered as what it
   * is rather than substituted for the first.
   */
  fullTextUrl?: string;
  /** The language `excerpt` is actually in. Absent where no document was retrieved. */
  language?: SourceLanguage;
  /**
   * Set only when `excerpt` is a machine translation rather than the published text.
   *
   * A translation is not the authority. A lawyer arguing from a paragraph needs to know
   * that the words in front of them were produced by a machine and that the authentic text
   * is somewhere else, so this carries the link to it and the pane says so plainly. Nothing
   * downstream may present a translated excerpt as the official source.
   */
  translation?: { from: SourceLanguage; officialUrl: string };
  /**
   * When this text was last confirmed to be what EUR-Lex holds, as an ISO timestamp.
   *
   * Present on any preview whose text came from CELLAR, whether it was downloaded just now
   * or served from cache and revalidated. Those two are deliberately not distinguished:
   * a `304` means the stored bytes are the current official text, which is the same
   * statement a `200` makes, and the pane says so as a plain fact rather than as a warning
   * about a cache. Absent on the link-only previews (CURIA case record, Commission
   * register), which retrieve no text and so confirm nothing.
   *
   * A Commission decision's text is confirmed against `ec.europa.eu` the same way, and where
   * `confirmation` is `'pending'` this is the last time it was, not the time of this answer.
   */
  verifiedAt?: string;
  /**
   * Set where the answer was given from a decision already held, without first asking the
   * Commission whether it is still the published text — which is what `confirm: 'later'`
   * asks for. Asking again without it confirms the decision, and answers from whatever the
   * Commission now publishes.
   *
   * Only a Commission answer carries it. Every passage in the answer is marked, not only the
   * one whose text was held: which decision carries the cited recital was decided on that
   * text, so a change to it can change which decision the answer is.
   */
  confirmation?: 'pending';
  /**
   * Set where a Commission citation's number is not the case it names, and what Ibid did.
   *
   * `caseNumber` is the case shown instead — the one whose register title is the name the
   * citation gives — and is absent where no single case carries that name, in which case no
   * decision is shown at all. `citedTitle` is what the register files the cited number as, and
   * is absent where the register has no such case. The reviewer is always told: showing a
   * different case from the number written changes what the citation says.
   */
  numberMismatch?: { cited: string; citedTitle?: string; name: string; caseNumber?: string };
  /**
   * What the retrieved court document is, as its own heading states — set only where that is
   * not what the citation called it.
   *
   * The document fetched is the one the citation's ECLI names, and a footnote can name an
   * Advocate General's Opinion while calling it a judgment. The text shown is then the right
   * text under the wrong description, and the reviewer is told rather than left to find out.
   */
  documentType?: 'judgment' | 'opinion' | 'order';
  /**
   * The date the retrieved court document gives itself, as `YYYY-MM-DD`. One case number can
   * carry two judgments, and the pane compares this with the date the footnote wrote — there,
   * so that nothing more of the footnote has to be sent here. Absent where none is stated.
   */
  documentDate?: string;
  /**
   * The footnote's ECLI, where EUR-Lex was asked for it and holds nothing under it, and the
   * document shown was found by the case number instead.
   */
  ecliNotFound?: string;
  /**
   * The footnote's ECLI, where EUR-Lex holds a document under it with no English or French text
   * to show, and the document shown was found by the case number instead. That can be another
   * decision in the case, which is why it is said; the ECLI is not a mistake, which is why it
   * is not `ecliNotFound`. Never both.
   */
  ecliUnread?: string;
};

export type ResolveOptions = {
  /**
   * When a Commission decision already held is confirmed against the Commission.
   *
   * `'first'`, the default, confirms before answering: a conditional request answered `304`,
   * which costs little in itself but takes a turn at the one-at-a-time wire, and a case with
   * several decisions takes one turn for each. `'later'` answers from what is held at once
   * and marks the answer `confirmation: 'pending'`, leaving the caller to ask again once the
   * reviewer is no longer waiting on the answer. A decision never read is fetched either way,
   * since there is nothing to answer from.
   */
  confirm?: 'first' | 'later';
};

/**
 * Identifies the client to CELLAR when nothing better is configured. Deliberately names the
 * tool and points at its source rather than imitating a browser: the aim is to be
 * recognisable, so that a rate problem can be raised with someone instead of being met with
 * a block. Override it with `IBID_USER_AGENT` to carry a real contact address.
 */
/** CELLAR negotiates on ISO 639-2/B codes, not the two-letter tags used everywhere else. */
const CELLAR_LANGUAGE: Record<SourceLanguage, string> = { en: 'eng', fr: 'fra' };

const DEFAULT_USER_AGENT = 'Ibid/0.1 (EU-law citation review add-in; +https://github.com/Kinglo25/Ibid)';

/**
 * What to call the document a preview is showing.
 *
 * `value` — the text the footnote actually used — is only a description of the document
 * when the footnote spelled it out. A back-reference does not: titling its preview with
 * `value` heads the panel "Ibid." or "Supra note 7", which tells a reader nothing about
 * what they are reading and leaves them to work out which judgment it is. That is the
 * work this tool exists to save them, and it was visible in the first real Word session.
 *
 * So the name is built from what the citation resolved *to*, preferring what a lawyer
 * would actually call it: the case name, qualified by document type because a judgment,
 * the Advocate General's opinion, and the order in one case share a name exactly. The
 * matched text is the last resort rather than the first.
 */
function describeDocument(lookup: EuLookup): string {
  const qualifier = lookup.documentType && lookup.documentType !== 'judgment' ? ` (${lookup.documentType})` : '';
  if (lookup.caseName) {
    return `${lookup.caseName}${lookup.caseNumber ? `, ${lookup.caseNumber}` : ''}${qualifier}`;
  }
  if (lookup.caseNumber) return `${lookup.caseNumber}${qualifier}`;
  // A back-reference carries no name of its own, so anything identifying beats echoing it.
  if (BACK_REFERENCE_VALUE.test(lookup.value)) return lookup.ecli ?? lookup.celex ?? lookup.value;
  return lookup.value;
}

/**
 * Recognises a value that describes no document — the back-reference spellings, which mean
 * something only in the footnote they were written in. Matched here rather than flagged by
 * the caller so the resolver stays a standalone service that trusts nothing it is told.
 */
const BACK_REFERENCE_VALUE = /^\s*(?:ibidem|ibid|idem|id)\b\.?\s*$|^\s*(?:supra|above)\b/i;

export type ResolverOptions = {
  fetcher?: typeof fetch;
  /** Minimum time between EUR-Lex/CELLAR requests. */
  minRequestIntervalMs?: number;
  maxRetries?: number;
  timeoutMs?: number;
  cellarBaseUrl?: string;
  /**
   * How this client identifies itself to CELLAR. An unidentified caller is the fingerprint
   * anti-bot protection reacts to, and Node's `fetch` sends `User-Agent: node` unless told
   * otherwise — which is precisely that. The Publications Office asks callers of its SPARQL
   * endpoint for a descriptive agent naming the application, and the same courtesy applies
   * to the REST interface: it is the difference between a recognisable tool and anonymous
   * traffic, and it gives them somebody to contact instead of a reason to block.
   *
   * Set `IBID_USER_AGENT` in production so it carries a real contact address.
   */
  userAgent?: string;
  /**
   * Which language to retrieve, in order of preference. CELLAR answers `404` for a language
   * a document was never published in, so this is a genuine fallback chain rather than a
   * hint: English first because the pane is in English, French next because that is the
   * language this tool's users draft in and the Court's own working language.
   */
  preferredLanguages?: SourceLanguage[];
  /**
   * Translates a passage into English. Optional, and absent by default: without it a
   * French-only document is shown in French and labelled as such, which is honest. With it,
   * the excerpt is translated and marked as a translation alongside a link to the authentic
   * text. Server-side only — it is given document text, not user credentials.
   */
  translate?: (text: string, from: SourceLanguage) => Promise<string>;
  /** Server-side credentials only; never pass these to the Word client. */
  eurLexHeaders?: Record<string, string>;
  /**
   * Where retrieved CELLAR documents are kept between lookups, and — if the store persists
   * them — between restarts.
   *
   * Defaults to a bounded in-process store, so importing this resolver never writes to a
   * disk the caller did not ask it to write to. `api/server.mjs` supplies the file-backed
   * one, which is where persistence is opted into.
   */
  documentStore?: DocumentStore;
  /**
   * Where a Commission decision is published, from the Commission's own open data.
   *
   * Absent by default, and that is deliberate rather than cautious for its own sake: supplying
   * it adds a second outbound host to a service that reaches exactly one today, which is a
   * statement `docs/DATA-FLOW.md` makes to a reviewer and an operator should be the one to
   * change. Without it every Commission citation gets the case-register link it gets now.
   */
  commissionCases?: CommissionCaseIndexLoader;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
};

/**
 * The six structural entities, which older CELLAR renditions spell in either case.
 */
const STRUCTURAL_ENTITIES: Record<string, string> = {
  nbsp: ' ', amp: '&', quot: '"', apos: "'", lt: '<', gt: '>',
};

/**
 * The letters and marks a European legal text is actually written with.
 *
 * Matched **case-sensitively**, because a named entity is: `&Eacute;` is a different
 * character from `&eacute;`, and both appear in the cached corpus (as do `&Ouml;`/`&ouml;`
 * and `&Uuml;`/`&uuml;`). Folding the name to lower case before the lookup would have
 * rendered `ARR&Ecirc;T DE LA COUR` as `ARRêT DE LA COUR`.
 *
 * Without these, a French passage reached the pane reading `du Parlement europ&eacute;en et
 * du Conseil` — the classic rendition writes its accents this way, and French is exactly the
 * case where the reader has no English to fall back on.
 */
const NAMED_ENTITIES: Record<string, string> = {
  Agrave: 'À', Aacute: 'Á', Acirc: 'Â', Atilde: 'Ã', Auml: 'Ä', Aring: 'Å',
  AElig: 'Æ', Ccedil: 'Ç', Egrave: 'È', Eacute: 'É', Ecirc: 'Ê', Euml: 'Ë',
  Igrave: 'Ì', Iacute: 'Í', Icirc: 'Î', Iuml: 'Ï', Ntilde: 'Ñ', Ograve: 'Ò',
  Oacute: 'Ó', Ocirc: 'Ô', Otilde: 'Õ', Ouml: 'Ö', Oslash: 'Ø', Ugrave: 'Ù',
  Uacute: 'Ú', Ucirc: 'Û', Uuml: 'Ü', Yacute: 'Ý', OElig: 'Œ', Scaron: 'Š',
  agrave: 'à', aacute: 'á', acirc: 'â', atilde: 'ã', auml: 'ä', aring: 'å',
  aelig: 'æ', ccedil: 'ç', egrave: 'è', eacute: 'é', ecirc: 'ê', euml: 'ë',
  igrave: 'ì', iacute: 'í', icirc: 'î', iuml: 'ï', ntilde: 'ñ', ograve: 'ò',
  oacute: 'ó', ocirc: 'ô', otilde: 'õ', ouml: 'ö', oslash: 'ø', ugrave: 'ù',
  uacute: 'ú', ucirc: 'û', uuml: 'ü', yacute: 'ý', yuml: 'ÿ', szlig: 'ß',
  oelig: 'œ', scaron: 'š',
  laquo: '«', raquo: '»', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  ndash: '–', mdash: '—', hellip: '…', bull: '•', middot: '·', sect: '§',
  para: '¶', deg: '°', times: '×', divide: '÷', euro: '€', pound: '£',
  copy: '©', reg: '®', trade: '™', dagger: '†', Dagger: '‡', permil: '‰',
  sup2: '²', sup3: '³', frac12: '½', frac14: '¼', frac34: '¾', minus: '−',
  prime: '′', Prime: '″',
};

/**
 * Entities are decoded in one pass, and numerically as well as by name.
 *
 * `&#039;` is the spelling CELLAR's older renditions use for an apostrophe — every
 * `d&#039;assurances` in a 2002 judgment — and the previous pass matched only the
 * zero-less `&#39;`, so the entity reached the pane as its own source text inside the
 * quoted passage. One pass rather than several also means a document that writes `&amp;`
 * before something entity-shaped is decoded once instead of twice.
 *
 * An unrecognised name is left exactly as it stands: showing `&sect;` is a small blemish,
 * and silently dropping a character out of a passage a lawyer is about to rely on is not.
 */
function decodeHtml(value: string): string {
  return value.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (entity, decimal, hex, name) => {
      if (decimal || hex) {
        const code = Number(decimal ?? `0x${hex}`);
        // A code point outside Unicode is a malformed document, not a character: leaving the
        // entity as written beats throwing out of an excerpt that is otherwise fine.
        return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
      }
      return NAMED_ENTITIES[String(name)] ?? STRUCTURAL_ENTITIES[String(name).toLowerCase()] ?? entity;
    })
    .replace(/\s+/g, ' ').trim();
}

/**
 * Finds the raw-HTML heading that anchors a cited article, recital, or
 * judgment point, and extracts from there to the next such heading.
 *
 * This must run on the *raw* HTML, before `decodeHtml` strips tags, and it
 * must anchor on a heading element — not search decoded running text for the
 * number as a bare substring. EU legislative preambles routinely reference an
 * article or recital number in passing before the provision itself appears
 * ("...the measures referred to in Article 15(1)..." inside a recital, well
 * before the actual "Article 15" heading) — a first-match substring search
 * picks up that passing reference and silently shows the wrong passage, with
 * no error. Confirmed against real documents: Directive 2002/58/EC's decoded
 * text contains "Article 15" four times before the real heading.
 *
 * Each `pattern` must capture the heading's own number in group 1 and match
 * only true headings, not inline references — verified against real markup:
 *  - Legislative article heading: the whole paragraph is just "Article N"
 *    (`<p id="..." class="oj-ti-art">Article 15</p>`, or plain `<p>Article 15</p>`
 *    in older documents) — an inline reference always has other text in the
 *    same paragraph, so requiring nothing else present rules it out.
 *  - Legislative recital: "(N)" appears immediately after the paragraph opens
 *    (`<p class="oj-normal">(1)</p>` with the text in a following paragraph
 *    in newer documents; `<p>(1) Directive 95/46/EC ...` with the text in the
 *    same paragraph in older ones) — an inline footnote-style marker like
 *    "...Commission(1)," is never immediately preceded by a `<p>` open tag.
 *  - Judgment point (modern, 2010s+): `<p class="count" id="point57">57</p>`.
 *  - Judgment point (CURIA-native rendering, used for some very recent
 *    judgments not yet migrated to the above): the number is a same-value
 *    anchor name at the start of the numbered-point paragraph,
 *    `<P class="C01PointnumeroteAltN"><A NAME="point87">87</A>text...`.
 *  - Judgment point (CURIA-native, ECR era): the same class with no anchor at
 *    all, the number opening the paragraph and separated from the text by
 *    `&nbsp;` entities, `<P class="C01PointnumeroteAltN">66&nbsp;&nbsp;It is
 *    also clear...`. The `C` prefix keeps it off the `S`-classed headnote
 *    paragraphs, which carry their own numbering from 1.
 *  - Judgment point (legacy, ~1990s–2000s): a definition-term/definition-data
 *    pair holding just the number, text following outside it,
 *    `<dt>128<dd></dd></dt>text...`.
 */
/**
 * `through` extends the slice to the end of a cited range rather than stopping at the first
 * boundary after its start. A citation to "paras 57-65" is a citation to nine paragraphs,
 * and returning only paragraph 57 gives the lawyer the opening of an argument without the
 * argument — while the pane's own locator label says "Point 57-65", so the excerpt and the
 * label contradicted each other on screen.
 *
 * The scan stops at the first anchor numbered *beyond* the range, not at a specific closing
 * number, so a range whose final paragraph is absent or renumbered still terminates at the
 * right place instead of running to the safety cap.
 */
type SliceRange = { through?: number; maxLength?: number; inSequence?: boolean };

/**
 * Whether more than one heading in a document carries this number.
 *
 * The first heading carrying the cited number is the one used, and it is not always the
 * Court's: a judgment quotes a provision with its own numbering — `<p>1. Member States shall…`
 * — in the very shape an older rendering numbers its grounds, and a summary numbered from 1
 * can stand above them. The numbers alone cannot always say which is which: "1, 2, 1, 2, 3"
 * is a paragraph 2 quoting a provision numbered 1 and 2, whose paragraph 2 is the first, and
 * equally a summary of two points above the grounds, whose is the second. So nothing is
 * chosen differently; the reviewer is told, and checks, instead of being shown one of the two
 * with nothing to say that the other exists.
 */
function headingRepeats(html: string, pattern: RegExp, targetNumber: number): boolean {
  let seen = 0;
  for (const match of html.matchAll(pattern)) {
    if (Number(match[1]) === targetNumber && ++seen > 1) return true;
  }
  return false;
}

/**
 * Where the numbered text of a document ends, whatever the numbering does after it.
 *
 * The last paragraph of a run stops at the next heading numbered beyond it, and the last
 * paragraph of a document has none: its excerpt ran on into the operative part of a judgment
 * ("On those grounds, the Court … hereby: 1. Sets aside …"), past a regulation's last recital
 * into its enacting formula and articles, past its last article into the signatures and the
 * annexes — all of it shown as the passage cited. These are the fixed forms that close each
 * of those, in English and French; a passage is cut at the first of them after it begins.
 */
const END_OF_NUMBERED_TEXT = new RegExp([
  String.raw`>\s*On those grounds,?\s+the\s+(?:Court|General Court)\b[^<]{0,80}\bhereby`,
  String.raw`>\s*Par ces motifs,?\s+(?:la Cour|le Tribunal)\b`,
  // The same words standing as a paragraph of their own, the Court's name set in the next:
  // IMS Health (C-418/01) writes "<p>On those grounds,</p>" and then "THE COURT (Fifth
  // Chamber),", and its last paragraph ran on through the ruling and the signatures. Alone,
  // not at the head of a longer paragraph — "On those grounds, the plea must be rejected" is
  // reasoning, and the run it sits in must not end there.
  String.raw`>\s*(?:On those grounds|Par ces motifs),?\s*<`,
  String.raw`>\s*HA(?:S|VE) ADOPTED TH(?:IS|E PRESENT)\b`,
  String.raw`>\s*(?:ONT|A) ADOPT(?:É|&Eacute;|&#201;)\s+(?:LE|LA|LES)\s+PR`,
  String.raw`>\s*This (?:Regulation|Directive|Decision) shall be binding in its entirety`,
  String.raw`>\s*Le pr(?:é|&eacute;|&#233;)sent r(?:è|&egrave;|&#232;)glement est obligatoire`,
  String.raw`>\s*(?:Done at|Fait (?:à|&agrave;|&#224;))\s+(?:Brussels|Bruxelles|Luxembourg|Strasbourg)\b`,
  String.raw`<p[^>]*>\s*ANNEXE?(?:\s+[IVXLC\d]+)?\s*<`,
  // The footnotes, which follow a court document's last point: an Advocate General's opinion
  // has no operative part to stop at, and its last point — Tizzano's point 198 in Tetra Laval —
  // ran on through every footnote. A note's own paragraph, never the reference to it: modern
  // renderings open the note with `<p class="note">` against an inline `<span class="note">`,
  // and the older ones name it `NAME="Footnote1"` against the reference's `NAME="Footref1"`.
  // Measured on the 105 court documents in the local cache that carry notes: in every one,
  // every numbered point comes before the first note.
  String.raw`<p\s+class="(?:coj-)?note"`,
  String.raw`<a[^>]*\bNAME="Footnote\d+"`,
].join('|'), 'i');

/** Headings as they run in sequence from 1: each taken only as the number after the last taken. */
function inSequence(matches: RegExpExecArray[]): RegExpExecArray[] {
  const run: RegExpExecArray[] = [];
  for (const match of matches) {
    if (Number(match[1]) === run.length + 1) run.push(match);
  }
  return run;
}

function sliceByHeadingAnchor(html: string, pattern: RegExp, targetNumber: number, range: SliceRange = {}): string | undefined {
  const last = Math.max(range.through ?? targetNumber, targetNumber);
  // The cap scales with the span asked for: one paragraph's worth of raw markup is no use
  // when nine were cited, and truncating mid-range is what this exists to stop.
  // Raw markup, so generous: modern renderings wrap words in spans, and 6,000 characters of
  // markup held under 2,000 of text — a long paragraph lost its closing words, which is where
  // a qualification usually sits. What the reader is shown is bounded after decoding, by
  // `boundedPassage`, which says when it has cut.
  const maxLength = range.maxLength ?? Math.min(400_000, 60_000 * (last - targetNumber + 1));
  let start = -1;
  let end = html.length;
  const anchors = [...html.matchAll(pattern)];
  for (const match of range.inSequence ? inSequence(anchors) : anchors) {
    const number = Number(match[1]);
    if (start < 0) {
      if (number === targetNumber) start = match.index;
      continue;
    }
    if (number > last) { end = match.index; break; }
  }
  if (start < 0) return undefined;
  const closing = END_OF_NUMBERED_TEXT.exec(html.slice(start + 1, end));
  if (closing) end = start + 1 + closing.index;
  // Most of those forms are matched from the `>` that closes the tag they sit in, so the cut
  // falls inside that tag; it is moved to the tag's start, or "<p" was left on screen.
  if (closing && html[end] === '>') end = Math.max(start, html.lastIndexOf('<', end));
  let stop = Math.min(end, start + maxLength);
  // Never inside a tag: a cut there left "</s" in the text on screen.
  if (stop < end) {
    const open = html.lastIndexOf('<', stop);
    if (open > html.lastIndexOf('>', stop) && open > start) stop = open;
  }
  return html.slice(start, stop);
}

/** The two renditions CELLAR serves, in the order to try when nothing is known about an era. */
const CELLAR_FORMATS = ['application/xhtml+xml', 'text/html'] as const;

/**
 * The combination a document is actually held under: what CELLAR was asked for, and in
 * which language. Both are part of the cache key, because both change the bytes returned.
 */
type Rendition = { language: SourceLanguage; accept: string };

/**
 * How CELLAR is being asked for a document: by which identifier, at which URL, and the
 * year that identifier carries (which is what the rendition memo is keyed on).
 */
type CellarTarget = { id: string; url: string; year: string };

function documentKey(target: CellarTarget, rendition: Rendition): string {
  return `${target.id}:${rendition.language}:${rendition.accept}`;
}

/**
 * The ECLI's year segment: `ECLI:EU:T:2024:431` is 2024. Only used to pick which rendition
 * to try first, so a malformed ECLI costs one wrong guess rather than anything worse.
 */
function ecliYear(ecli: string): string {
  return ecli.split(':')[3] ?? '';
}

/**
 * CELLAR answers two different `404`s, and they mean opposite things. Confirmed live
 * (2026-08-21), both with an ordinary `404` status and only the body to tell them apart:
 *
 *   Resource [system 'celex' - id '62023CJ0639'] not found.
 *   None of the requests returned successfully a redirection. The following exception was
 *   thrown: [cellar identifier cellar:99d7f858-… does not hold a content datastream of the
 *   requested type]
 *
 * The first says CELLAR has never heard of this identifier: no Accept header and no
 * language will ever produce it, so continuing to ask is four round trips spent proving
 * something the first one already said. The second says the document exists and this
 * particular rendition of it does not — which is exactly the case the format and language
 * chains exist for.
 *
 * That distinction is worth more than either chain. A citation CELLAR does not mirror is
 * common in real documents (six of 196 identifiers in the corpus run), and it is the case
 * where the reviewer waits longest, because every attempt is spent on the way to the CURIA
 * link rather than on the way to an answer.
 *
 * Matched loosely, and unrecognised `404` bodies keep the old behaviour of trying the next
 * rendition: if the Publications Office rewords this, the cost is the four requests that
 * were being paid anyway, not a document wrongly declared missing.
 */
const NO_SUCH_DOCUMENT = /\bResource\b[\s\S]{0,160}?\bnot found\b/i;

const ARTICLE_HEADING = /<p[^>]*>\s*Article\s+(\d+)\s*<\/p>/gi;
const RECITAL_HEADING = /<p[^>]*>\s*\(\s*(\d+)\s*\)/gi;

/**
 * A numbered paragraph within an already-isolated article. "Art. 8(5)" means
 * paragraph 5 of Article 8, not the whole article — confirmed live that both
 * markup eras place the paragraph number directly at the start of its own
 * `<p>`, followed by a period, even though nothing else about their
 * structure matches: modern OJ markup (`<p class="oj-normal">1.   text`,
 * GDPR Article 8) and legacy markup (`<p>1. text`, Directive 2002/58/EC
 * Article 15).
 */
const ARTICLE_PARAGRAPH_HEADING = /<p[^>]*>\s*(\d+)\.\s/gi;

/** A numbered point or definition set as the Official Journal sets it: `(11)` alone in its cell. */
const NUMBERED_POINT_HEADING = /<p[^>]*>\s*\((\d+)\)\s*<\/p>/gi;

/** A chapter, section or title of an act: the Journal's section classes, or the heading's own words. */
const DIVISION_HEADING = /<p[^>]*class="oj-ti-section-\d"|<p[^>]*>\s*(?:CHAPTER|SECTION|TITLE|PART)\s+[IVXLC\d]+\s*</;

/**
 * The lettered point of a paragraph: from `(f)` alone in its cell to the letter after it.
 * "Article 5(2)(b)" of the DMA, where the paragraph lists (a) to (i). Nothing where the letter
 * is not there, and the paragraph is shown in its place.
 */
function letteredPoint(html: string, letter: string): string | undefined {
  const start = new RegExp(`<p[^>]*>\\s*\\(${letter}\\)\\s*<\\/p>`, 'i').exec(html);
  if (!start) return undefined;
  const rest = html.slice(start.index + start[0].length);
  // Ended by the next letter in sequence, not by any bracketed letters: a point's own
  // sub-points are "(i)", "(ii)", and "(b)" would have stopped at its first one.
  const successor = String.fromCharCode(letter.toLowerCase().charCodeAt(letter.length - 1) + 1);
  const next = new RegExp(`<p[^>]*>\\s*\\(${letter.length === 1 ? successor : '[a-z]{2,3}'}\\)\\s*<\\/p>|<p[^>]*>\\s*\\d+\\.\\s`, 'i').exec(rest);
  return html.slice(start.index, start.index + start[0].length + (next ? next.index : rest.length));
}

/**
 * Tried in order; the first pattern that anchors the target point number
 * wins. Several real, distinct markup conventions across document eras were
 * found live, in successive rounds of testing against real client citations —
 * this is deliberately a list to try, not a single assumed format, because
 * the next convention turning up would not be surprising. It has happened
 * every time a document from an era not yet met was put through.
 */
/**
 * A point numbered with a spaced period, `<p>1 . By order of 16 December 1987 the Court
 * decided…` — how Darmon's opinion in Wood Pulp (61985CC0089) numbers all 82 of its points.
 * The same shape numbers the parties and the headnotes of the all-capitals judgments of that
 * era (`<p>6 . FARBWERKE HOECHST AG, …` in Walt Wilhelm), so it is read only where the text
 * after it is in ordinary case, and only in sequence. Case-sensitive for that reason.
 */
const SPACED_POINT = /<[pP][^>]*>\s*(\d+)\s+\.\s+(?=[^<]{0,40}[a-z])/g;

const WORD_TAB_POINT = /<p[^>]*>\s*<\/p>\s*(\d+)\.\s*<span[^>]*mso-tab-count/gi;

const JUDGMENT_POINT_HEADINGS = [
  /<p[^>]*\bid="point(\d+)"[^>]*>/gi,
  // Any paragraph class carrying a named point anchor, not one exact class name. The
  // original pattern pinned `C01PointnumeroteAltN`, taken from a judgment; Advocate General
  // opinions in the same era use the sibling class `C01PointAltN` and write the number with
  // a trailing period (`<A NAME="point60">60.</A>`), so the cited point was never found and
  // the excerpt silently fell back to the document's opening. Confirmed against AG Kokott's
  // opinion in Akzo Nobel (62007CC0550). `NAME=` is what makes this safe to generalise: a
  // cross-reference to a point is an `HREF="#pointN"`, never a `NAME`.
  /<P[^>]*class="[^"]*Point[^"]*"[^>]*>\s*<A[^>]*\bNAME="point(\d+)"[^>]*>/gi,
  // The same CURIA-native class without the anchor: the ECR-era rendition writes the number
  // as the paragraph's own first characters and separates it from the text with a run of
  // `&nbsp;` entities, `<P class="C01PointnumeroteAltN">66&nbsp;&nbsp;&nbsp;It is also clear
  // from case-law that...`. Confirmed live against Groupe Danone (62002TJ0038, 526
  // paragraphs) and Atlantic Container Line/TACA (61998TJ0191, 1,648). Neither the anchor
  // pattern above nor the shape below could reach it — `&nbsp;` in raw HTML is six literal
  // characters, so the `\s+` those rely on never matched, and a lawyer citing Danone's
  // paragraph 66 got the headnote instead.
  //
  // `C` is load-bearing and not a stylistic detail. These documents open with the Reports'
  // "Summary of the Judgment", whose headnote items carry the sibling `S` classes and their
  // own numbering from 1: `<P class="S01PointnumeroteAltN">1.&nbsp;The right of access to
  // the file...`. Danone holds 31 of those before paragraph 1 of the judgment begins, and
  // `sliceByHeadingAnchor` takes the first match numbered as the target — so a class pattern
  // blind to the prefix would answer a citation to paragraph 5 with headnote 5, a different
  // text, shown as though it were the one cited. Requiring `&nbsp;` or whitespace directly
  // after the number rules them out a second time: a headnote number carries a period.
  /<P[^>]*class="C\d+Pointnumerote[^"]*"[^>]*>\s*(\d+)(?:&nbsp;|\s)/gi,
  // The opinions' sibling class, unanchored, the number taking a period: Kokott in Cementbouw
  // (62006CC0202), `<P class="C01PointAltN">44.&nbsp;&nbsp;&nbsp;However, in order to…`, was
  // answered with its opening. `C` keeps the `S` headnote classes out, as above.
  /<P[^>]*class="C\d+PointAltN"[^>]*>\s*(\d+)\.(?:&nbsp;|\s)/gi,
  /<dt>\s*(\d+)\s*<dd>\s*<\/dd>\s*<\/dt>/gi,
  // Legacy EUR-Lex "TexteOnly" rendering, where a numbered point has no anchor, no class
  // and no wrapper of any kind: the number simply opens the paragraph, `<p>46 According to
  // settled case-law...`. Confirmed live against Wouters and Others (61999CJ0309, 2002,
  // which CELLAR holds only as `text/html`) — the judgment the pane was showing the
  // catchwords of instead of the cited paragraph. Last of the four because it is the
  // loosest: it is a shape, not a marker.
  //
  // Requiring running text after the number — not whitespace, and not the next tag — is
  // what keeps it out of the way of the conventions above, whose anchors hold the number
  // alone and close immediately (`<p class="count" id="point57">57</p>`),
  // and a period after it belongs to legislative numbering (`<p>1. text`), which is the
  // structure ARTICLE_PARAGRAPH_HEADING reads. Recitals are parenthesised.
  //
  // Nor a number followed by a spaced period, `<p>6 . FARBWERKE HOECHST AG, …`: that is how
  // the same era numbers the parties to the main action and the headnotes, above the grounds.
  // Walt Wilhelm (61968CJ0014, 1969) lists its seven parties so before paragraph 6 begins,
  // `<p>6 THE EEC TREATY HAS ESTABLISHED…`, and the sixth party was shown as paragraph 6.
  /<p[^>]*>\s*(\d+)\s+(?=[^\s<.])/gi,
  SPACED_POINT,
  // The Reports' oldest rendering, all capitals and no separator at all between the number
  // and the first word: `<p>  38ARTICLE 86 IS AN APPLICATION OF THE GENERAL OBJECTIVE...`.
  // Confirmed live against Hoffmann-La Roche (61976CJ0085, 1979: 139 of its 142 paragraphs
  // marked this way) and United Brands (61976CJ0027, 1978: 309 of them) — both cited by
  // paragraph in the Commission's Intel decision, and both showing the reader a headnote.
  // Two capitals rather than one: it is the all-capitals era that runs the number into the
  // text, and requiring the shape of that era is what keeps this from reading a stray digit
  // in a mixed-case document as a paragraph number.
  /<p[^>]*>\s*(\d+)(?=[A-Z]{2})/gi,
  // The "Parties / Grounds / Operative part" rendering, where the number opens the paragraph
  // and takes a period: `<p>104. In that context, in prohibiting the abuse of a dominant
  // market position...`. Confirmed live against France Télécom (62007CJ0202, 2009), whose
  // Grounds run 1 to 122 in exactly this form.
  //
  // Last, and after the period-free shape above, because it is the one convention that
  // collides with something else real: a quoted provision inside a judgment is numbered
  // `<p>1. Member States shall...` too. Nothing in a flat scan of the markup can tell those
  // apart, so what protects the reader is position in this list — every pattern above is
  // tried first, and this is reached only for a document in which none of them found the
  // cited number at all. In that document the alternative is not a safer excerpt; it is the
  // catchwords, shown in place of the paragraph.
  //
  // Before it, one marked shape that pattern cannot reach: an opinion exported from Word,
  // whose number stands outside any paragraph, after an empty one, and is followed by Word's
  // tab — `<p></p>  73.<span style="mso-tab-count:1">&nbsp;…</span> It is plain…`. Found live
  // in Tizzano's opinion in Commission v Tetra Laval (62003CC0012, 2004), whose 198 points
  // are all written so. Anchored on the numbering in sequence: see `SEQUENCED_HEADINGS`.
  WORD_TAB_POINT,
  /<p[^>]*>\s*(\d+)\.\s+(?=[^\s<])/gi,
];

/**
 * Point headings read only where they run in sequence, 1, 2, 3 … The Tetra Laval opinion
 * quotes the judgment under appeal's paragraphs 11 to 26 straight after its own point 5, in
 * the same markup, and the first "11." in the document is therefore the General Court's: a
 * citation to the Advocate General's point 11 would have been shown the General Court's
 * paragraph 11. In sequence, the quotation is passed over as the numbers 6 to 10 are awaited,
 * and point 5 runs on through the quotation it introduces. `headingRepeats` still reads every
 * heading, so the reviewer is told the document numbers two passages 11.
 */
const SEQUENCED_HEADINGS = new Set<RegExp>([WORD_TAB_POINT, SPACED_POINT]);

/**
 * Groups cited paragraphs into the contiguous spans they actually form: [40,41,42,44] is
 * two spans, not four lookups. Each span is one slice of the document, which keeps a range
 * whole and a gap visible.
 */
function contiguousRuns(paragraphs: readonly number[]): Array<{ from: number; to: number }> {
  const sorted = [...new Set(paragraphs)].sort((a, b) => a - b);
  const runs: Array<{ from: number; to: number }> = [];
  for (const number of sorted) {
    const last = runs.at(-1);
    if (last && number === last.to + 1) last.to = number;
    else runs.push({ from: number, to: number });
  }
  return runs;
}

/** The single-anchor view of a citation, for callers that send no paragraph list. */
function expandRange(start: number, end?: number): number[] {
  if (!end || end <= start) return [start];
  return Array.from({ length: end - start + 1 }, (_, index) => start + index);
}

/** Bounds a pathological citation ("paras 1 to 400") without truncating an ordinary one. */
const MAX_RUNS = 8;
const MAX_EXCERPT = 20_000;

/**
 * How many derived excerpts to keep. Small objects — an excerpt is capped at 20KB and most
 * are a fraction of that — and they are cheap to rebuild from a document that is itself
 * cached, so this only has to stop unbounded growth, not conserve anything.
 */
const MAX_CACHED_PREVIEWS = 512;

/** How long a text in another language stands in before the preferred one is asked for again. */
const STAND_IN_MS = 60 * 60 * 1000;

/**
 * Extracts every span the citation names, in order, with the gaps marked.
 *
 * A citation to "paras 62 and 65" is a citation to two paragraphs that the drafter chose
 * deliberately and separately; returning 62 alone, or 62 through 65 as though the
 * intervening text had been cited, are both misrepresentations of what was written. The
 * ellipsis is what distinguishes them on screen.
 */
function extractCitedRuns(html: string, pattern: RegExp, paragraphs: readonly number[], { flagRepeats = false } = {}): Excerpt | undefined {
  const all = contiguousRuns(paragraphs);
  const runs = all.slice(0, MAX_RUNS);
  const passages: string[] = [];
  const unlocated: string[] = [];
  const repeated: string[] = [];
  for (const run of runs) {
    const raw = sliceByHeadingAnchor(html, pattern, run.from, { through: run.to, inSequence: SEQUENCED_HEADINGS.has(pattern) });
    if (raw) {
      passages.push(decodeHtml(raw).trim());
      if (flagRepeats && headingRepeats(html, pattern, run.from)) repeated.push(String(run.from));
    } else unlocated.push(runLabel(run));
  }
  if (!passages.length) return undefined;
  const shown = boundedPassage(passages.join('\n\n…\n\n'), MAX_EXCERPT, all.length > runs.length);
  return {
    excerpt: shown.text,
    passage: 'cited',
    ...(shown.truncated ? { truncated: true } : {}),
    ...(unlocated.length ? { unlocated } : {}),
    ...(repeated.length ? { repeated } : {}),
  };
}

/**
 * An excerpt, and whether it is the passage that was cited.
 *
 * The document opening is the honest last resort when a pinpoint cannot be found — a
 * judgment's opening names the parties and what the case was about, which is worth more
 * than an empty panel — but it is not what the reviewer asked for, and nothing downstream
 * could previously tell the two apart. Unlabelled, it puts the catchwords of a judgment on
 * screen under a citation naming paragraph 46, which is the failure this whole tool exists
 * to prevent: something that looks exactly like an answer.
 *
 * `passage` is absent where the citation pinpointed nothing at all. Then the opening is
 * simply what there is to show, and there is nothing to admit.
 */
type Excerpt = { excerpt: string; passage?: 'cited' | 'opening' | 'unpublished' | 'summary' | 'unreadable'; unlocated?: string[]; repeated?: string[]; truncated?: boolean };

/** The opening of the document, marked as the fallback it is. */
function documentOpening(html: string, cited: boolean): Excerpt {
  const excerpt = fromDocumentContent(decodeHtml(html)).slice(0, 900);
  return cited ? { excerpt, passage: 'opening' } : { excerpt };
}

/** A located passage, bounded for the screen and marked where it had to be cut. */
function cited(text: string): Excerpt {
  const shown = boundedPassage(text, MAX_EXCERPT);
  return { excerpt: shown.text, passage: 'cited', ...(shown.truncated ? { truncated: true } : {}) };
}

function extractLegislativeLocator(html: string, locator?: EuLookup['locator'], paragraphs?: number[]): Excerpt {
  // Sections are a Commission decision's structure; an act cited by one has no anchor here.
  if (!locator || locator.kind === 'section') return documentOpening(html, false);
  if (locator.kind !== 'article') {
    return extractCitedRuns(html, RECITAL_HEADING, paragraphs?.length ? paragraphs : [locator.start])
      ?? documentOpening(html, true);
  }

  // A generous cap here only bounds a safety limit on raw HTML scanned, not the
  // excerpt shown — articles with many paragraphs carry a lot of markup overhead
  // before reaching a later paragraph, so this must stay well above the final
  // excerpt-length cap applied below.
  const sliced = sliceByHeadingAnchor(html, ARTICLE_HEADING, locator.start, { through: locator.end, maxLength: 200_000 });
  if (!sliced) return documentOpening(html, true);
  // Up to the next chapter, section or title: the last article of a chapter ran on into the
  // next one's heading ("… CHAPTER II GATEKEEPERS").
  // Looked for after the last article cited: a chapter can begin between the two of "Articles
  // 4–5", and the second was cut off with it while the label still named both.
  const last = locator.end ? [...sliced.matchAll(ARTICLE_HEADING)].at(-1)?.index ?? 0 : 0;
  const division = DIVISION_HEADING.exec(sliced.slice(last + 1));
  const articleHtml = division ? sliced.slice(0, last + 1 + division.index) : sliced;
  if (locator.paragraph) {
    // A paragraph is "2." at the head of its text; the Official Journal's definitions and
    // numbered points are "(11)" alone in a cell, and "Article 4(11)" of the GDPR showed all
    // twenty-six definitions under that label.
    const paragraphHtml = sliceByHeadingAnchor(articleHtml, ARTICLE_PARAGRAPH_HEADING, locator.paragraph, { maxLength: 60_000 })
      ?? sliceByHeadingAnchor(articleHtml, NUMBERED_POINT_HEADING, locator.paragraph, { maxLength: 60_000 });
    if (paragraphHtml) {
      const pointHtml = locator.point ? letteredPoint(paragraphHtml, locator.point) : undefined;
      return cited(decodeHtml(pointHtml ?? paragraphHtml).trim());
    }
  } else if (locator.point) {
    const pointHtml = letteredPoint(articleHtml, locator.point);
    if (pointHtml) return cited(decodeHtml(pointHtml).trim());
  }
  // The article was found and a numbered sub-paragraph within it was not, so this is the
  // cited provision shown whole rather than a different part of the document: a wider
  // answer to the question asked, not an answer to another one.
  return cited(decodeHtml(articleHtml).trim());
}

/**
 * Whether the Court published only part of this judgment.
 *
 * The General Court in particular publishes many judgments in extract, reproducing the
 * paragraphs it "considers it appropriate to publish" and no others. The cited paragraph can
 * then be entirely absent from a document that is complete, correct and the official text —
 * Canon v Commission (T-609/19) carries 175 paragraphs numbered up to 339, and a decision
 * citing its paragraph 435 is citing something EUR-Lex has never held.
 *
 * Worth telling apart from an ordinary miss because the two ask opposite things of the
 * reader. "Could not be located" invites them to suspect the tool and go looking again;
 * this is the Court's own editorial decision, and no amount of looking will turn it up.
 *
 * Two signals, either sufficient. The document usually says so outright in a closing note,
 * in English or French. And the numbering says so structurally: where the highest paragraph
 * number exceeds the count of paragraphs present, paragraphs are missing between them —
 * true of Canon (175 of 339) and of Intel (619 of 1,647), false for a complete judgment,
 * whose count and maximum agree.
 *
 * This only ever chooses the wording of an explanation for a passage already not found, so a
 * wrong answer here costs a sentence and never a wrong passage.
 */
const EXTRACT_NOTE = /appropriate to publish are reproduced here|qu(?:'|\u2019)il estime opportun de publier/i;

function isExtractJudgment(html: string): boolean {
  if (EXTRACT_NOTE.test(html.replace(/<[^>]+>/g, ' '))) return true;
  const numbered = [...html.matchAll(/id="point(\d+)"/g)].map((match) => Number(match[1]));
  return numbered.length > 0 && Math.max(...numbered) > numbered.length;
}

/**
 * Whether EUR-Lex holds only the Reports' summary of this document, and not its text.
 *
 * A third thing entirely from an extract judgment. The Reports published many orders — the
 * President's interim-measures orders above all — as a *summary*: the title, the catchwords,
 * the subject-matter, and the operative part. Not one paragraph of the grounds. That summary
 * is the whole of what CELLAR holds under the CELEX, in every language: the order in
 * Intel v Commission (T-457/08 R) is 2,945 bytes in English, 2,989 in French, and its
 * paragraph 87 is in none of them, though it exists and the 2014 judgment in T-286/09
 * restates it at paragraph 332. The grounds are on CURIA and nowhere in CELLAR.
 *
 * Distinguished from an extract judgment because the way out is different, and that is the
 * whole value of saying it. An extract judgment's missing paragraph is missing everywhere,
 * and the reader should stop looking. A summary publication's missing paragraph is one click
 * away on CURIA, and the reader should be sent there — which is why `resolveCellarPreview`
 * attaches the case record to this and to nothing else.
 *
 * Two signals, either sufficient, both confirmed live on 2026-08-27 against the summary
 * renditions of T-457/08 R, T-173/09, T-195/08, T-246/08 and T-18/10, and against the
 * full-text renditions of C-8/08, T-393/10 and T-411/07, which carry neither:
 *  - CURIA's own rendition marker in the filename comment every classic-era document opens
 *    with: `RTO@TRA-DOC-EN-REF-T-0457-2008-…`. `REF` is the summary; `ARRET`, `ORD` and
 *    `CONCL` are texts. The prefix before the `@` varies by translator and carries nothing.
 *  - The stylesheet class of the summary's operative-part heading, `C12DispositifIntroduction`.
 *    A full text uses `C41DispositifIntroduction` for the same heading, so the number is the
 *    discriminator and a substring match would defeat it.
 *
 * Read only where a pinpoint has already failed, so — as with `isExtractJudgment` — a wrong
 * answer here costs a sentence and never a passage.
 */
// `INF` too: the English of Commission v Spain (C-196/07, EU:C:2008:146) is 5 KB of headnotes
// under `TRA-DOC-EN-INF-…`, "(see paras 25-26)", and was labelled as the document's opening.
const SUMMARY_PUBLICATION = /TRA-DOC-[A-Z]{2}-(?:REF|INF)-|class="C12DispositifIntroduction"/i;

function isSummaryPublication(html: string): boolean {
  return SUMMARY_PUBLICATION.test(html);
}

/**
 * EUR-Lex's rendition of an older judgment whose grounds carry no paragraph numbers: a
 * `<h2>Grounds</h2>` section, and its first paragraph not opening with one. Bodson (30/87) and
 * Sandoz (C-277/87) are held so in English; the French of each numbers its grounds.
 */
function hasUnnumberedGrounds(html: string): boolean {
  const grounds = /<h2>\s*Grounds\s*<\/h2>[\s\S]*?<p>\s*([^<]{0,12})/i.exec(html);
  return grounds !== null && !/^\d/.test(grounds[1].trim());
}

// The Court's provisional texts run a language code into the heading: "ENJUDGMENT OF THE COURT"
// (FIFA, C-209/23, as EUR-Lex published it in July 2026).
const OPINION_HEADING = /\b(?:EN)?OPINION OF (?:MR |MRS |MS )?ADVOCATE[\s-]GENERAL\b|\b(?:FR)?CONCLUSIONS DE (?:L['’]|M\. L['’]|MME L['’])AVOCAT/;
const ORDER_HEADING = /\b(?:EN)?ORDER OF THE (?:COURT|GENERAL COURT|PRESIDENT|VICE-PRESIDENT)\b|\b(?:FR)?ORDONNANCE (?:DU|DE LA)\b/;
const JUDGMENT_HEADING = /\b(?:EN)?JUDGMENT OF THE (?:COURT|GENERAL COURT)\b|\b(?:FR)?ARRÊT (?:DE LA COUR|DU TRIBUNAL)\b/;

/**
 * Where a heading's words stand as a heading: not after an article or a preposition, as
 * "WITH THE JUDGMENT OF THE COURT" or "BY ORDER OF THE PRESIDENT" do in a text set in capitals.
 */
function headingsAt(text: string, pattern: RegExp): number[] {
  return [...text.matchAll(new RegExp(pattern.source, 'g'))].map((match) => match.index)
    .filter((at) => !/\b(?:THE|A|AN|ITS|THIS|THAT|SAID|SUCH|BY|WITH|IN|OF|TO|LA|LE|L['’]|DU|UN|UNE|CET|CETTE|PAR)\s+$/i.test(text.slice(Math.max(0, at - 12), at)));
}

type CourtDocument = 'judgment' | 'opinion' | 'order';

/**
 * What a court document calls itself, with the words that follow it: its chamber, its date.
 *
 * EUR-Lex's rendition of the older case law describes the document in its metadata —
 * `<meta name="DC.description" content="Order of the Court of 17 January 1980. - Camera
 * Care …">` — and its text is set in capitals throughout, so a heading's words turn up in
 * running prose: Camera Care's order says "… TO COMPLY WITH THE JUDGMENT OF THE COURT OF
 * JUSTICE", which was read as its heading and the order was announced as a judgment, the
 * footnote's correct "Order of the Court" flagged as a mistake. The metadata says first.
 *
 * Then the text. The English held only in summary opens with its name in ordinary letters, and
 * those are read at the very start alone. Everywhere else it is a heading in capitals, and the
 * earliest one. The Court of First Instance's of 2002 to 2010 stands behind up to 52,000
 * characters of headnotes; so far in, a heading is one with its date straight after it.
 */
function documentHeading(html: string): { type: CourtDocument; text: string } | undefined {
  const described = /<meta\s+name="DC\.description"\s+content="\s*((?:Judgment|Order|Opinion)\b[^"]{0,200})/i.exec(html.slice(0, 5_000));
  const text = described ? decodeHtml(described[1]) : decodeHtml(html.slice(0, 200_000));
  const named = (described ? /^(Judgment|Order|Opinion)\b/i : /^(Judgment|Order|Opinion) of (?:the|Mr|Mrs|Ms|Advocate)\b/).exec(text);
  if (named) return { type: named[1].toLowerCase() as CourtDocument, text: text.slice(0, 200) };
  const found = ([['opinion', OPINION_HEADING], ['order', ORDER_HEADING], ['judgment', JUDGMENT_HEADING]] as const)
    .flatMap(([type, pattern]) => headingsAt(text, pattern).map((at) => ({ type, at, text: text.slice(at, at + 200) })))
    .sort((a, b) => a.at - b.at);
  return found.find((heading) => heading.at < 30_000 || WRITTEN_DATE.test(heading.text));
}

/**
 * The kind of document a CELLAR case-law text is, read from the heading it opens with:
 * `JUDGMENT OF THE COURT (Grand Chamber)`, `OPINION OF ADVOCATE GENERAL RANTOS delivered on
 * 15 December 2022`, `ORDER OF THE PRESIDENT OF THE GENERAL COURT`, or the French.
 *
 * Capitals only, but for a document's first words, because the lower-case phrases turn up in
 * every judgment's own text ("after hearing the Opinion of the Advocate General"). Checked
 * against every court document held here: each heading found agrees with its CELEX sector. A
 * few open with no such heading at all, and for those this says nothing rather than guessing.
 */
export function documentTypeOf(html: string): CourtDocument | undefined {
  return documentHeading(html)?.type;
}

const MONTH_NAMES = [
  ['january', 'janvier'], ['february', 'février'], ['march', 'mars'], ['april', 'avril'], ['may', 'mai'], ['june', 'juin'],
  ['july', 'juillet'], ['august', 'août'], ['september', 'septembre'], ['october', 'octobre'], ['november', 'novembre'], ['december', 'décembre'],
];
const WRITTEN_DATE = new RegExp(String.raw`\b(\d{1,2})(?:\s?er)?\s+(${MONTH_NAMES.flat().join('|')})\s+(\d{4})\b`, 'i');

/**
 * The date a court document gives itself: `JUDGMENT OF THE GENERAL COURT (Seventh Chamber,
 * Extended Composition) 12 June 2014`, or the older renditions' `DC.description`, "Judgment of
 * the Court of 13 February 1979." Only straight after the heading, so that a date from the
 * grounds is never taken for it; where none stands there, nothing is said.
 */
export function documentDateOf(html: string): string | undefined {
  const date = WRITTEN_DATE.exec(documentHeading(html)?.text ?? '');
  if (!date) return undefined;
  const month = MONTH_NAMES.findIndex((names) => names.includes(date[2].toLowerCase())) + 1;
  return `${date[3]}-${String(month).padStart(2, '0')}-${date[1].padStart(2, '0')}`;
}

/**
 * The case numbers a court document states for itself at its head: "In Case C‑413/14 P,",
 * "In Joined Cases C‑293/12 and C‑594/12,", "Dans l'affaire …", or a number of the Court
 * from before 1989 written bare, "In Case 85/76". Read from the opening only, so a case the
 * judgment goes on to cite is never taken for its own; nothing found is an empty list, and
 * then nothing is said.
 */
//
// Written as the heading writes it, "In Case" or "IN CASE", and not matched without regard to
// case: a Grand Chamber judgment opens with a table of contents, and ISU v Commission's lists
// "V. The action in Case T‑93/18" before its heading "In Case C‑124/21 P," — so the judgment
// was said to be of the case it had heard on appeal.
//
// The list runs on past a comma where another case number follows it, so a joined heading is
// read whole: "In Joined Cases 89/85, 104/85, … and 125/85 to 129/85" (Wood Pulp) was read
// to its first comma, and a citation of 129/85 was said to show another case's passage.
//
// CK Telecoms is headed "In Case‑376/20 P," on EUR-Lex, the court's letter left out.
const CASE_HEADING = /\b(?:In\s+(?:Joined\s+)?Cases?|IN\s+(?:JOINED\s+)?CASES?|Dans\s+(?:l['’]affaire|les\s+affaires(?:\s+jointes)?)|DANS\s+(?:L['’]AFFAIRE|LES\s+AFFAIRES(?:\s+JOINTES)?))(?:\s+|[-‑–—](?=\d))((?:[^,;:]|,(?=\s*(?:[CT]\s?[-‑–—]\s?)?\d{1,4}\/\d{2})){1,400})/g;

/** What a heading goes on with, and a paragraph of the grounds that opens "In Case …" does not: the proceeding, or a party. */
const HEADING_GOES_ON = /\b(?:REQUESTS?|REFERENCES?|APPEALS?|ACTIONS?|APPLICATIONS?|PROCEEDINGS|DEMANDES?|POURVOIS?|RECOURS|REQU[EÊ]TES?|(?:established|residing) (?:in|at)|represented by|REPRESENTED BY|repr[ée]sent[ée]e?s? par)\b/;

/**
 * A document's own "In Case …" heading: the first there is in its opening, or behind the
 * headnotes or the table of contents that a quarter of the judgments held here begin with.
 */
function caseHeadingIn(text: string): { at: number; cases: string } | undefined {
  for (const match of text.matchAll(CASE_HEADING)) {
    if (match.index < 4_000 || HEADING_GOES_ON.test(text.slice(match.index, match.index + 800))) return { at: match.index, cases: match[1] };
  }
  return undefined;
}

const LISTED_CASE = String.raw`(?:[CT]\s?[-‑–—]\s?)?\d{1,4}/\d{2}(?!\d)(?:\s?(?:P\(R\)|RENV|DEP|REV|OP|PPU|P|R)(?![\w(]))?`;
const LISTED_CASES = String.raw`${LISTED_CASE}(?:(?:\s*,\s*|\s+(?:and|to|et|à)\s+)${LISTED_CASE})*`;

/**
 * The case a document's first words name: "Case T-201/04 Microsoft Corp. v Commission", as the
 * renditions of 2002 to 2010 begin, some after "Arrêt de la Cour"; or, held only in summary,
 * "Judgment of … 13 September 2010 – Éditions Jacob v Commission (Case T-279/04)".
 */
const OPENS_WITH_ITS_CASE = new RegExp(String.raw`^(?:(?:Arrêt|Ordonnance|Judgment|Order)\b(?:[^.,;:(]{0,60}?\s|.{0,300}?\())?(?:Joined\s+Cases|Cases?|Affaires?(?:\s+jointes)?)\s+(${LISTED_CASES})`);

/**
 * An Advocate General's opinion names its case differently: "OPINION OF ADVOCATE GENERAL
 * TIZZANO delivered 25 May 2004 (1) Case C‑12/03 P Commission v Tetra Laval", or in the
 * older format "Opinion of Mr Advocate General Léger delivered on 10 July 2001. - J. C. J.
 * Wouters … - Case C-309/99." — "Case", without the "In" a judgment writes. Its first point
 * then names the judgment under appeal, "in Case T‑5/02", or a case it goes on to discuss,
 * "In Case C‑35/99 Arduino", and the judgment's pattern took that for the opinion's own: four
 * citations to the right opinion were said to show another case's passage. So in an opinion
 * the case is the first "Case" after its heading, and the list ends at a parenthesis or at the
 * end of a sentence.
 */
const OPINION_OPENING = /\b(?:OPINION|Opinion)\s+of\s+(?:(?:Mr|Mrs|Ms)\.?\s+)?(?:First\s+)?Advocate\s+General\b|\bCONCLUSIONS\s+DE\s+L['’]AVOCAT\s+G[ÉE]N[ÉE]RAL/i;
const OPINION_CASE = /\b(?:Joined\s+)?(?:Cases?|Affaires?(?:\s+jointes)?)\s+((?:[^;:().]|\.(?!\s))[^;:()]{0,400}?)(?=[;:()]|\.\s|\.?$)/i;

function caseNumbersIn(html: string): string[] {
  const text = decodeHtml(html.slice(0, 200_000));
  const opening = text.slice(0, 4_000);
  // An opinion only where its heading comes first: a judgment of the Reports era lists the
  // opinions delivered in its cases after its own heading — "Arrêt de la Cour Joined Cases
  // C-204/00 P, … Opinion of Advocate General Ruiz-Jarabo Colomer delivered on 11 February 2003
  // in Case C-204/00 P" (Aalborg Portland) — and that is not the document's heading. Nor is it
  // where the case comes first and the opinion is listed under it, as in Cementbouw (C-202/06 P).
  const first = OPENS_WITH_ITS_CASE.exec(opening)?.[1];
  const found = first ? null : OPINION_OPENING.exec(opening);
  const judgmentFirst = found ? /\b(?:JUDGMENT|Judgment|ARR[ÊE]T|Arr[êe]t|ORDER|Order|ORDONNANCE|Ordonnance)\b/.exec(opening.slice(0, found.index)) : null;
  const opinion = found && !judgmentFirst ? found : null;
  const lists = opinion
    ? [OPINION_CASE.exec(opening.slice(opinion.index))?.[1]]
    : [first, caseHeadingIn(text)?.cases];
  // The older renderings also name the group in the title line — "… v Commission. - Joined
  // cases 89, 104, 114, 116, 117 and 125 to 129/85." — where the heading below lists it party
  // by party ("In Joined Cases wood pulp 89/85, ( 1 ) A. Ahlstroem …"). Both are read.
  // The oldest titles write the number with a hyphen: "Joined cases 6 and 7-73."
  const title = /\s-\s+(?:Joined\s+cases|Cases?)\s+([^.]{1,300}?)\.+\s/i.exec(opening)?.[1].replace(/(?<![\d-])(\d{1,4})-(\d{2})(?!\d)/g, '$1/$2');
  return [...new Set([...lists, title].flatMap((list) => numbersListed(list ?? '')))];
}

function numbersListed(list: string): string[] {
  const full = [...list.matchAll(/\b(?:([CT])\s?[-‑–—]\s?)?(\d{1,4})\/(\d{2})(?!\d)(?:\s*(P\(R\)|RENV|DEP|REV|OP|P|R)(?![\w(]))?/g)]
    .map(([, court, number, year, suffix]) => `${court ?? 'C'}-${number}/${year}${suffix ? ` ${suffix}` : ''}`);
  return [...full, ...sharingTheirYear(list), ...rangesBetween(list)];
}

/**
 * A range written between two full numbers: "125/85 to 129/85" is every case from 125 to 129
 * of that year. The Court's own numbers only, as that shape is.
 */
function rangesBetween(list: string): string[] {
  const found: string[] = [];
  for (const [, court, from, fromYear, to, toYear] of list.matchAll(/\b(?:([CT])\s?[-‑–—]\s?)?(\d{1,4})\/(\d{2})(?:\s*P)?\s+(?:to|à)\s+(?:[CT]\s?[-‑–—]\s?)?(\d{1,4})\/(\d{2})/g)) {
    const [first, last] = [Number(from), Number(to)];
    if (fromYear !== toYear || last <= first || last - first > 50) continue;
    for (let at = first + 1; at < last; at += 1) found.push(`${court ?? 'C'}-${at}/${fromYear}`);
  }
  return found;
}

/**
 * The Court's older way of listing joined cases, the year written once for the whole list:
 * "Joined cases 89, 104, 114, 116, 117 and 125 to 129/85" (Wood Pulp). Each bare number takes
 * the year that closes its run, and "125 to 129/85" is every case from 125 to 129. Read for
 * full numbers alone the list was case 129/85, and a citation of case 89/85 was said to show
 * another case's passage. Numbers of the Court only, as that era's are.
 */
function sharingTheirYear(list: string): string[] {
  const found: string[] = [];
  let pending: number[] = [];
  let ranging = false;
  for (const token of list.matchAll(/(?<![\d/‑–—-])(\d{1,4})(?:\/(\d{2})(?!\d))?|\b(?:to|à)\b/g)) {
    if (!token[1]) { ranging = pending.length > 0; continue; }
    const number = Number(token[1]);
    if (!token[2]) { pending.push(number); ranging = false; continue; }
    const from = ranging ? pending.pop() : undefined;
    if (from !== undefined && number > from && number - from <= 50) {
      for (let at = from; at < number; at += 1) pending.push(at);
    }
    found.push(...pending.map((bare) => `C-${bare}/${token[2]}`));
    pending = [];
    ranging = false;
  }
  return found;
}

/**
 * Whether a court document's opening names the case the footnote named: every word of four
 * letters or more in the name, found in the heading. "Paint Graphos" is in "Ministero
 * dell’Economia e delle Finanze v Paint Graphos Soc. coop. arl".
 *
 * "and Others" is not part of the name: it stands for parties the heading lists one by one.
 */
function headingNames(html: string, caseName: string): boolean {
  const text = decodeHtml(html.slice(0, 200_000));
  const heading = caseHeadingIn(text)?.at ?? 0;
  const opening = (text.slice(0, 6_000) + text.slice(heading, heading + 6_000)).toLowerCase();
  const words = (caseName.toLowerCase().match(/\p{L}{4,}/gu) ?? []).filter((word) => !/^(?:others|another|autres)$/.test(word));
  return words.length > 0 && words.every((word) => opening.includes(word));
}

/** A case number as the court files it, without the procedural suffix: `C-413/14 P` is case `C-413/14`. */
const caseKey = (caseNumber: string) => {
  const match = /([CT])\s?[-‑–—]?\s?(\d{1,4})\/(\d{2})/i.exec(caseNumber);
  return match ? `${match[1].toUpperCase()}-${Number(match[2])}/${match[3]}` : caseNumber;
};

function extractJudgmentPoint(html: string, lookup: EuLookup): Excerpt {
  const locator = lookup.locator;
  if (!locator || locator.kind !== 'point') return documentOpening(html, false);
  // The paragraph list is authoritative where the caller supplied one; `locator` is the
  // single-anchor view of the same citation, kept for callers that send nothing else.
  const cited = lookup.paragraphs?.length ? lookup.paragraphs : expandRange(locator.start, locator.end);
  for (const pattern of JUDGMENT_POINT_HEADINGS) {
    // A court document's numbering is where a quoted provision or a summary can repeat a
    // paragraph's number; see `headingRepeats`. An act's older rendering lists its footnotes
    // as `(1) OJ …` after the recitals, which would say so of nearly every recital cited.
    const result = extractCitedRuns(html, pattern, cited, { flagRepeats: true });
    if (result) return result;
  }
  const opening = documentOpening(html, true);
  // Summary first: a summary publication has no numbered paragraphs at all, so the gap
  // `isExtractJudgment` reads in the numbering is not there to read, and it would fall
  // through to the wording that sends the reader looking for a paragraph EUR-Lex will
  // never show them.
  if (isSummaryPublication(html)) return { ...opening, passage: 'summary' };
  return isExtractJudgment(html) ? { ...opening, passage: 'unpublished' } : opening;
}

/**
 * CELLAR can answer with HTTP 200 for a bot-verification interstitial page
 * instead of the document — observed live, not hypothetical. `response.ok`
 * does not catch this: the request genuinely succeeded, just not with a
 * document. Anything that fails this check must not be decoded and shown as
 * if it were the source text.
 *
 * Real CELLAR documents have turned out to use at least four distinct markup
 * conventions across document era and family (see JUDGMENT_POINT_HEADINGS),
 * and enumerating every one specifically has not converged — a further
 * undiscovered convention would not be surprising. Two fast, specific
 * positive signals are checked first (both confirmed live, neither present
 * in the other's response, so no cross-contamination risk):
 *  - Newer `application/xhtml+xml` documents (2010s onward): a generator
 *    comment, `<!-- CONVEX ... -->` or `<!-- fmx2xhtml ... -->`.
 *  - Older `text/html`-only legislation (e.g. Directive 2002/58/EC, 2002,
 *    which has no `application/xhtml+xml` rendition at all — see
 *    `fetchCellarDocument`): a `<meta name="DC.title" content="EUR-Lex - …">`
 *    Dublin Core tag instead; these predate the newer converter pipeline.
 * As a general fallback beyond those two, real documents run from tens of KB
 * (plain older markup) to hundreds of KB (modern XHTML) once actual legal
 * text is included; every bot-verification page observed or constructed for
 * testing was well under 1 KB. A substantial response is accepted even
 * without a recognised marker, rather than risk rejecting a genuine document
 * in a convention not yet catalogued here.
 */
/**
 * Which language a document actually came back in.
 *
 * `Accept-Language` is a request. CELLAR has honoured it in every document tested — it
 * answers `404` cleanly for a language a document was never published in, rather than
 * substituting another — but that is its behaviour, not a guarantee this service holds, and
 * the language is not a detail: it is a statement to a lawyer about which text is on screen,
 * and the thing that decides whether a passage is offered to the translator at all. A French
 * passage recorded as English is shown unlabelled, untranslated, and as though the Court had
 * written it that way. So it is read off the document instead of assumed.
 *
 * The two CELLAR eras declare it differently, and both were checked live on 2026-08-25.
 * Classic `text/html` renditions say so outright, in a `DC.language` meta and an `html lang`
 * attribute. Modern `application/xhtml+xml` renditions say nothing at all — no language
 * attribute anywhere in the markup, and a `Content-Language` response header that is present
 * but empty — so the language comes from the fixed heading every such document opens with
 * (`JUDGMENT OF THE COURT` against `ARRÊT DE LA COUR`, `OPINION OF ADVOCATE GENERAL` against
 * `CONCLUSIONS DE L'AVOCAT GÉNÉRAL`) and, for legislation, from the Official Journal line and
 * the language code in the internal filename (`L_2016119EN.01000101.xml`).
 *
 * Only the opening of the document is read, so a heading quoted somewhere in a judgment's
 * body cannot outvote the one at its head, and nothing recognised — or both recognised —
 * returns `undefined` rather than a guess. That leaves the requested language standing,
 * which is exactly the behaviour this replaces, so this can correct a label but never
 * invent one.
 */
const DECLARED_LANGUAGE = /<meta\s+name="DC\.language"\s+content="([A-Za-z]{2})"|<html[^>]*\blang="([A-Za-z]{2})"/i;

/** The accented characters as a document may spell them: the character itself, or either entity form. */
const E_CIRCUMFLEX = String.raw`(?:Ê|&Ecirc;|&#202;)`;
const E_ACUTE = String.raw`(?:É|&Eacute;|&#201;)`;
const APOSTROPHE = String.raw`(?:['’]|&rsquo;|&#8217;)`;

const ENGLISH_DOCUMENT = new RegExp([
  String.raw`JUDGMENT OF THE (?:COURT|GENERAL COURT)`,
  String.raw`OPINION OF ADVOCATE GENERAL`,
  String.raw`ORDER OF THE (?:COURT|GENERAL COURT|PRESIDENT|VICE-PRESIDENT)`,
  String.raw`Official Journal of the European Union`,
  String.raw`_\d+EN\.\d`,
].join('|'));

const FRENCH_DOCUMENT = new RegExp([
  String.raw`ARR${E_CIRCUMFLEX}T DE LA COUR`,
  String.raw`ARR${E_CIRCUMFLEX}T DU TRIBUNAL`,
  String.raw`CONCLUSIONS DE L${APOSTROPHE}AVOCAT G${E_ACUTE}N${E_ACUTE}RAL`,
  String.raw`ORDONNANCE (?:DE LA COUR|DU TRIBUNAL|DU (?:VICE-)?PR${E_ACUTE}SIDENT)`,
  String.raw`Journal officiel de l${APOSTROPHE}Union europ`,
  String.raw`_\d+FR\.\d`,
].join('|'));

/** How much of a document is read for its language. The heading is within the first kilobyte of every rendition measured; this is room to spare, not a search. */
const LANGUAGE_MARKER_WINDOW = 20_000;

function languageOf(html: string): SourceLanguage | undefined {
  const opening = html.slice(0, LANGUAGE_MARKER_WINDOW);
  const declared = DECLARED_LANGUAGE.exec(opening);
  const code = (declared?.[1] ?? declared?.[2])?.toLowerCase();
  if (code === 'en' || code === 'fr') return code;

  const english = ENGLISH_DOCUMENT.test(opening);
  const french = FRENCH_DOCUMENT.test(opening);
  if (english === french) return undefined;
  return english ? 'en' : 'fr';
}

function looksLikeCellarDocument(html: string): boolean {
  if (/<!--\s*(?:CONVEX|fmx2xhtml)\b/i.test(html)) return true;
  if (/<meta\s+name="DC\.title"\s+content="EUR-Lex\b/i.test(html)) return true;
  // CURIA's own filename comment, which every classic-era case-law rendition opens with:
  // `<!--Filename : BDU@TRA-DOC-EN-ARRET-C-0008-2008-…-->`. Added for the summary
  // publications, which carry no generator comment and no Dublin Core tag and are the only
  // real documents small enough to come near the length floor below — the summary of the
  // order in T-457/08 R is 2,945 bytes, and a shorter one would have been thrown away as an
  // interstitial. Nothing but a CURIA document says `TRA-DOC-`.
  if (/TRA-DOC-[A-Z]{2}-/i.test(html)) return true;
  return html.length > 2_000;
}

/**
 * An act's own title, as the document states it.
 *
 * The two CELLAR eras bury it in opposite directions, which is why taking the opening of the
 * document and cutting at "Official Journal" produced a filename for the most cited
 * instrument in EU law. Measured on the real documents:
 *
 *   modern   L_2016119EN.01000101.xml 4.5.2016 EN Official Journal … L 119/1 REGULATION (EU) 2016/679 OF THE …
 *   classic  EUR-Lex - 32002L0058 - EN Avis juridique important | 32002L0058 Directive 2002/58/EC of the … Official Journal L 201 …
 *
 * The title follows the Official Journal line in one and precedes it in the other, so the
 * cut has to be anchored on the title itself: the act word and its number, which is where
 * every such title begins, through to whatever ends it — the Journal reference, the EEA
 * relevance note, or the enacting formula.
 *
 * Then the number it found is checked against the CELEX that was actually fetched, in both
 * conventions (directives are year/number, pre-2015 regulations number/year). A title is a
 * claim about which act is on screen; one taken from a reference to a *different* act, in a
 * document that happens to open by citing one, would be that claim made wrongly. Where the
 * check fails, or nothing is found, the caller falls back to the name derived from the
 * citation, which is what the reader wrote and always describes the right act.
 */
const ACT_TITLE_START = /(?:Regulations?|Directives?|Decisions?|Recommendations?|R\u00e8glement|D\u00e9cision|Recommandation)\s+(?:\((?:EU|EC|EEC|Euratom|UE|CE|CEE)\)\s*)?(?:No\s+)?(\d{1,4})\/(\d{1,4})/i;

const ACT_TITLE_END = new RegExp([
  // The Journal reference, which follows the title in the classic era and precedes it in the modern one.
  String.raw`\bOfficial Journal\b`,
  String.raw`\bJournal officiel\b`,
  // The EEA note, which closes a title in the modern era.
  String.raw`\(Text with EEA relevance\)`,
  String.raw`\(Texte pr\u00e9sentant de l['\u2019]int\u00e9r\u00eat pour l['\u2019]EEE\)`,
  // The enacting formula, spelled in full. The short form cannot be used: an act's own title
  // reads "OF THE EUROPEAN PARLIAMENT AND OF THE COUNCIL", so cutting at a bare "THE
  // EUROPEAN PARLIAMENT" truncates every co-decided act to its first four words. What starts
  // the recitals is the same institutions in the other order, followed by the Union.
  String.raw`\bTHE EUROPEAN PARLIAMENT AND THE COUNCIL OF THE EUROPEAN UNION\b`,
  String.raw`\bTHE COUNCIL OF THE EUROPEAN UNION\s*,`,
  String.raw`\bTHE EUROPEAN COMMISSION\s*,`,
  String.raw`\bLE PARLEMENT EUROP\u00c9EN ET LE CONSEIL DE L['\u2019]UNION EUROP\u00c9ENNE\b`,
  String.raw`\bLA COMMISSION EUROP\u00c9ENNE\s*,`,
  // And the first recital, as a backstop for an act whose formula is spelled some other way.
  String.raw`\bHaving regard to\b`,
  String.raw`\bvu le trait\u00e9\b`,
].join('|'), 'i');

/** How far into the document the title is looked for. Both eras state it within the first few hundred characters; this is room to spare, and it is what stops a reference deep in the text being read as the title. */
const ACT_TITLE_WINDOW = 2_000;

/** The longest a title is allowed to run before it is treated as having no recognisable end. */
const ACT_TITLE_LENGTH = 400;

/**
 * How long a title may be on screen. The pane renders it as the card's link, unwrapped, so a
 * title stated in full runs to 400 characters for an act that amends four others — the real
 * title of Directive 2005/29/EC names every one of them. Cut on a word boundary and marked
 * with an ellipsis, because the whole of it is one click away in the source itself.
 */
const ACT_TITLE_SHOWN = 200;

function shorten(title: string): string {
  if (title.length <= ACT_TITLE_SHOWN) return title;
  const cut = title.slice(0, ACT_TITLE_SHOWN);
  const boundary = cut.lastIndexOf(' ');
  return `${(boundary > ACT_TITLE_SHOWN / 2 ? cut.slice(0, boundary) : cut).replace(/[\s,;:]+$/, '')}…`;
}

function actTitle(celex: string, text: string): string | undefined {
  const start = ACT_TITLE_START.exec(text.slice(0, ACT_TITLE_WINDOW));
  if (!start) return undefined;

  // The act this title names must be the act that was fetched. Both orders are accepted
  // because the conventions disagree — a directive is year/number, a pre-2015 regulation
  // number/year — and the year is matched two digits or four, because an act from before
  // 2000 states it short: "Directive 95/46/EC" against CELEX `31995L0046`.
  const celexYear = celex.slice(1, 5);
  const celexNumber = String(Number(celex.slice(6)));
  const isYear = (part: string) => part === String(Number(celexYear)) || part === String(Number(celexYear.slice(2)));
  const [first, second] = [start[1], start[2]].map((part) => String(Number(part)));
  if (!((isYear(first) && second === celexNumber) || (isYear(second) && first === celexNumber))) return undefined;

  const from = text.slice(start.index, start.index + ACT_TITLE_LENGTH);
  const end = ACT_TITLE_END.exec(from);
  const title = (end && end.index > 0 ? from.slice(0, end.index) : from).trim().replace(/[\s,;:]+$/, '');
  return title.length >= 12 ? shorten(title) : undefined;
}

/**
 * Where the document's own text begins, past whatever the Publications Office prints in
 * front of it.
 *
 * Every rendition opens with publication apparatus, and it was going straight to the
 * reviewer: a regulation's opening excerpt began `L_2004364EN.01000101.xml 9.12.2004 EN
 * Official Journal of the European Union L 364/1 REGULATION (EC) No 2006/2004 …`, and a
 * judgment's began with its bare CELEX. Seen in the pane, on a real client document.
 *
 * Anchored on what the content itself starts with — the heading of a judgment, opinion or
 * order, or an act's designation and number — rather than on a list of the preambles to
 * strip, because the preambles differ by era and language and the content does not. Bounded,
 * so a document whose opening is not recognised keeps every character it has rather than
 * being skipped into.
 */
const DOCUMENT_CONTENT_START = new RegExp([
  String.raw`JUDGMENT OF THE`,
  String.raw`OPINION OF ADVOCATE GENERAL`,
  String.raw`ORDER OF THE`,
  String.raw`ARR${E_CIRCUMFLEX}T D[EU]`,
  String.raw`CONCLUSIONS DE L`,
  String.raw`ORDONNANCE D[EU]`,
  ACT_TITLE_START.source,
].join('|'), 'i');

/** How far in the content is looked for. Past this, the document is shown from its first character. */
const CONTENT_START_WINDOW = 1_200;

function fromDocumentContent(text: string): string {
  const start = DOCUMENT_CONTENT_START.exec(text.slice(0, CONTENT_START_WINDOW));
  return start ? text.slice(start.index) : text;
}

/**
 * What the excerpt below it is showing. Built from the paragraphs actually cited, so a
 * disjoint citation reads "Points 62 and 65" rather than implying the span between them —
 * the label and the excerpt have to describe the same thing.
 */
/** A run as a reader writes it: `1398`, or `40–44`. */
const runLabel = (run: { from: number; to: number }) => (run.from === run.to ? `${run.from}` : `${run.from}–${run.to}`);

function locatorLabel(lookup: EuLookup): string | undefined {
  const locator = lookup.locator;
  if (!locator) return undefined;
  if (locator.kind === 'article') return `Article ${locator.start}${locator.paragraph ? `(${locator.paragraph})` : ''}${locator.point ? `(${locator.point})` : ''}${locator.end ? `–${locator.end}` : ''}`;
  if (locator.kind === 'section') {
    const sections = (locator.sections ?? []).map((section) => (section.to ? `${section.from}–${section.to}` : section.from));
    if (!sections.length) return undefined;
    const listed = sections.length > 1 ? `${sections.slice(0, -1).join(', ')} and ${sections.at(-1)}` : sections[0];
    return `${sections.length === 1 && !locator.sections?.[0].to ? 'Section' : 'Sections'} ${listed}`;
  }

  const runs = contiguousRuns(lookup.paragraphs?.length ? lookup.paragraphs : expandRange(locator.start, locator.end));
  const parts = runs.map(runLabel);
  const listed = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  return `${runs.length === 1 && runs[0].from === runs[0].to ? 'Point' : 'Points'} ${listed}`;
}

/**
 * What a CELEX identifier looks like, used on the alternatives a caller supplies.
 *
 * `cellarUrl` already makes an identifier incapable of leaving its path segment, so this is
 * not what stops a bad one being dangerous — it is what stops a bad one being *asked for*.
 * An alternative is only ever tried after the citation's own identifiers have failed, which
 * is the moment a reviewer is already waiting longest, and spending that wait on a request
 * that cannot succeed is the one cost worth refusing outright.
 */
const CELEX_SHAPE = /^[1-9]\d{4}[A-Z]{1,2}\d{3,4}(?:\(\d{2}\))?$/;

// The brackets of a numbered CELEX — `62009TJ0286(01)`, the judgment on a renvoi — are left as
// they are by `encodeURIComponent`, and CELLAR answers `404` to them written so: only
// `62009TJ0286%2801%29` reaches the document (measured 24 November 2026).
function cellarUrl(celex: string, baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/${encodeURIComponent(celex).replace(/\(/g, '%28').replace(/\)/g, '%29')}`;
}

/**
 * The same CELLAR service, addressed by ECLI instead of by CELEX.
 *
 * Built the same way and with the same guarantee: a fixed base from environment
 * configuration plus `encodeURIComponent`, so the identifier cannot introduce `/`, `:`,
 * `?` or `#` and therefore cannot leave the path segment, change the host, or append a
 * query. The colons in an ECLI are percent-encoded, which is what CELLAR expects.
 *
 * Returns `undefined` when no ECLI base can be derived from the configured CELEX base —
 * the fallback is then simply not attempted, rather than a URL being guessed at.
 */
function ecliUrl(ecli: string, baseUrl: string): string | undefined {
  const base = baseUrl.replace(/\/$/, '');
  const ecliBase = base.replace(/\/celex$/i, '/ecli');
  if (ecliBase === base) return undefined;
  return `${ecliBase}/${encodeURIComponent(ecli)}`;
}

function curiaUrl(lookup: EuLookup): string {
  // CURIA's case-number search is its stable, official case record entry point.
  const query = lookup.caseNumber ?? lookup.ecli ?? lookup.value;
  return `https://curia.europa.eu/juris/liste.jsf?language=en&num=${encodeURIComponent(query)}`;
}

/** DG Competition's own case numbering: `AT.` antitrust, `SA.` State aid, `M.` merger. */
const COMMISSION_CASE_NUMBER = /^(?:AT|SA|M)\.\d{3,6}$/i;

/**
 * How many of a case's decisions are worth reading to find the one that was cited.
 *
 * Each is a download, so this bounds what one lookup can cost: a case publishing more
 * documents than this keeps the link rather than fetching an armful of PDFs to sort out.
 * Three covers Dow/DuPont and Bayer/Monsanto, which are the shape this was measured on, and
 * every one read is cached — so the cost falls on the first citation of a case and on no
 * other.
 */
const MAX_DECISION_CANDIDATES = 4;

/** Below this many recitals in sequence, two decisions' numbering matching says nothing. */
const SAME_DECISION_FLOOR = 20;

/**
 * Whether a passage is English prose, by English's commonest words. Measured: 12 per cent of
 * Lufthansa/Austrian Airlines recital (85) in English and 25 per cent of Ryanair/Aer Lingus
 * point 39, and none at all of the French and German texts of that recital (85) — French and
 * German have none of these as words, `in` aside, which is left out for that reason.
 */
function readsAsEnglish(passage: string): boolean {
  const words = passage.match(/\p{L}+/gu) ?? [];
  const common = words.filter((word) => /^(?:the|of|and|that|which|is|are|to)$/i.test(word)).length;
  return words.length > 0 && common / words.length >= 0.06;
}

const PLAIN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * `2009-05-13` as `13 May 2009`, which is how a decision is referred to in practice.
 *
 * The date is what separates one decision in a case from another, so it is read by a lawyer
 * rather than by a machine. A value that is not a date is returned untouched: showing the
 * dataset's own string is better than showing `Invalid Date` beside an official source.
 */
function asPlainDate(value: string): string {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!parts) return value;
  const month = PLAIN_MONTHS[Number(parts[2]) - 1];
  return month ? `${Number(parts[3])} ${month} ${parts[1]}` : value;
}

/**
 * The case's own page in DG Competition's register.
 *
 * A search for the number was the safe answer while the register's URL shape could not be
 * confirmed from outside a browser, and it could not: the register serves the same Angular
 * shell for every path — a real case, an invented number, nonsense, even `robots.txt`, all
 * byte-identical — so a `200` proves nothing there and a link that 404s is worse than one
 * that searches. Confirmed by hand in a browser on 2026-09-10: `/cases/M.8713` opens
 * TATA STEEL / THYSSENKRUPP / JV. `COMP/` is dropped because the register numbers the case
 * without it. Kept in step with `officialSourceUrl` in the pane, which builds the same link.
 */
function commissionUrl(lookup: EuLookup): string {
  // `COMP/C-3/37.990` carries its register number, `AT.37990`, as its case number.
  const value = (lookup.caseNumber ?? lookup.value).replace(/^COMP\//i, '');
  // Only a case number addresses a case. A `C(yyyy) nnnn` decision number is the number of
  // the act, not of the file it was taken in, and the register has no page under it — so
  // that one keeps the search, which is still the best answer available for it.
  return COMMISSION_CASE_NUMBER.test(value)
    ? `https://competition-cases.ec.europa.eu/cases/${encodeURIComponent(value)}`
    : `https://competition-cases.ec.europa.eu/search?query=${encodeURIComponent(lookup.value)}`;
}

/**
 * The longest a lookup waits before asking again, since every other lookup is waiting behind
 * it. A service that asks to be left alone for longer is left alone.
 */
const MAX_RETRY_WAIT_MS = 10_000;

function retryDelay(answer: Answer | undefined, attempt: number): number {
  const retryAfter = answer?.headers.get('retry-after');
  if (retryAfter && /^\d+$/.test(retryAfter)) return Number(retryAfter) * 1000;
  return Math.min(8_000, 400 * 2 ** attempt);
}

/**
 * A lookup as the pane sends it, or nothing if this is not one.
 *
 * The server took anything carrying a `source` and a `value`, whatever they were, and passed it
 * on: a number or an object as `value` came back as the preview's title — an object the pane
 * cannot render — and an object as `celex` failed inside the resolver and put its internal
 * message ("celex.slice is not a function") on the wire as a 502, the status that means an
 * official source failed. Each field is now checked against the type the pane sends and a size
 * no real citation reaches, and only the named fields are kept, so anything else a caller adds
 * goes no further than this. A lookup that fails is the caller's mistake: a 400.
 */
const LOOKUP_SOURCES: readonly EuLookup['source'][] = ['curia', 'eur-lex', 'commission'];
const DOCUMENT_TYPES: readonly NonNullable<EuLookup['documentType']>[] = ['judgment', 'opinion', 'order'];
const LOCATOR_KINDS: readonly NonNullable<EuLookup['locator']>['kind'][] = ['point', 'article', 'section'];
const ECLI_SHAPE = /^ECLI:EU:[A-Z]:\d{4}:\d{1,6}$/i;

export function parseLookup(input: unknown): EuLookup | undefined {
  const record = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);
  const text = (value: unknown, max: number): value is string =>
    typeof value === 'string' && value.trim().length > 0 && value.length <= max;
  const whole = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1_000_000;
  // Absent is always allowed; present and wrong is not.
  const optional = <T,>(value: unknown, valid: (value: unknown) => value is T): value is T | undefined =>
    value === undefined || valid(value);

  if (!record(input)) return undefined;
  const { source, value, celex, ecli, alternativeCelexes, caseNumber, caseName, decisionDate, documentType, locator, paragraphs } = input;
  if (!LOOKUP_SOURCES.includes(source as EuLookup['source']) || !text(value, 500)) return undefined;
  if (!optional(celex, (v): v is string => typeof v === 'string' && CELEX_SHAPE.test(v))) return undefined;
  if (!optional(ecli, (v): v is string => typeof v === 'string' && ECLI_SHAPE.test(v))) return undefined;
  if (!optional(caseNumber, (v): v is string => text(v, 40))) return undefined;
  if (!optional(caseName, (v): v is string => text(v, 600))) return undefined;
  if (!optional(decisionDate, (v): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v))) return undefined;
  if (!optional(documentType, (v): v is EuLookup['documentType'] => DOCUMENT_TYPES.includes(v as never))) return undefined;
  if (!optional(alternativeCelexes, (v): v is string[] =>
    Array.isArray(v) && v.length <= 20 && v.every((item) => typeof item === 'string' && item.length <= 30))) return undefined;
  if (!optional(paragraphs, (v): v is number[] => Array.isArray(v) && v.length <= 2000 && v.every(whole))) return undefined;
  if (!optional(locator, (v): v is EuLookup['locator'] => record(v)
    && LOCATOR_KINDS.includes(v.kind as never) && whole(v.start)
    && optional(v.end, whole) && optional(v.paragraph, whole)
    && optional(v.point, (point): point is string => typeof point === 'string' && /^[a-z]{1,3}$/.test(point))
    && optional(v.sections, (sections): sections is Array<{ from: string; to?: string }> => Array.isArray(sections) && sections.length <= 20
      && sections.every((section) => record(section) && text(section.from, 30) && optional(section.to, (to): to is string => text(to, 30)))))) return undefined;

  return {
    source: source as EuLookup['source'], value,
    ...(celex !== undefined ? { celex } : {}),
    ...(ecli !== undefined ? { ecli } : {}),
    ...(alternativeCelexes !== undefined ? { alternativeCelexes } : {}),
    ...(caseNumber !== undefined ? { caseNumber } : {}),
    ...(caseName !== undefined ? { caseName } : {}),
    ...(decisionDate !== undefined ? { decisionDate } : {}),
    ...(documentType !== undefined ? { documentType } : {}),
    ...(locator !== undefined ? { locator } : {}),
    ...(paragraphs !== undefined ? { paragraphs } : {}),
  };
}

/**
 * What the service is, and which build of it is answering.
 *
 * The commit is reported because "is what I pushed live?" is otherwise a question nobody can
 * answer from outside: a platform host redeploys on a push, or it does not, and the pane is a
 * page that looks the same either way. Asked of the deployment, this settles it in one request.
 *
 * Read from `IBID_COMMIT`, which a host sets at build time, and from `RENDER_GIT_COMMIT` where
 * the host is Render and sets it already. Absent — a local run, or a host that says nothing —
 * the field is left out rather than filled with a guess.
 */
export function createApiHealthCheck(env: Record<string, string | undefined> = process.env) {
  const commit = env.IBID_COMMIT?.trim() || env.RENDER_GIT_COMMIT?.trim();
  return { status: 'ok' as const, ...(commit ? { commit: commit.slice(0, 40) } : {}) };
}

/**
 * Resolves each official-source family through a deliberately small adapter.
 * EUR-Lex/CELLAR mirrors most CJEU/General Court judgments under their own
 * CELEX identifiers, so CURIA citations attempt the same fetch when the CELEX
 * is confidently a judgment's; any failure — including the citation actually
 * being an opinion or order, or an older case CELLAR does not mirror — falls
 * back to the direct, always-available official CURIA case-record link.
 * Commission records are always linked directly: there is no equivalent
 * machine-fetchable mirror, so a changing search-result page cannot be
 * mistaken for a source.
 */
export function createEuSourceResolver(options: ResolverOptions = {}) {
  const fetcher = httpsOnly(options.fetcher ?? fetch);
  const userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
  const preferredLanguages = options.preferredLanguages?.length ? options.preferredLanguages : (['en', 'fr'] as SourceLanguage[]);
  const minRequestIntervalMs = options.minRequestIntervalMs ?? 1_000;
  const maxRetries = options.maxRetries ?? 2;
  const timeoutMs = options.timeoutMs ?? 12_000;
  const cellarBaseUrl = options.cellarBaseUrl ?? 'https://publications.europa.eu/resource/celex';
  const sleep = options.sleep ?? ((ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const documentStore = options.documentStore ?? createMemoryDocumentStore();
  /**
   * Excerpts, keyed by the citation that asked for one.
   *
   * This is now a cache of *work*, not of retrieval: the document behind it is held
   * separately by `documentStore`, and every excerpt here was cut out of one locally. Two
   * footnotes citing paragraph 62 and paragraph 65 of the same judgment are two entries
   * here and one download, where they used to be two downloads — that is the split.
   *
   * Bounded, unlike the map it replaces. This process is meant to run for months and part
   * of the key is caller-supplied; an unbounded map of previews was a weakness this
   * repository had already written down against itself (`docs/DATA-FLOW.md`).
   */
  const previewCache = new Map<string, { preview: SourcePreview; until: number }>();
  /**
   * Which rendition documents of a given year turned out to have.
   *
   * CELLAR holds recent documents as xhtml only and older ones as classic html only, and
   * publishes no boundary between the two eras, so every lookup of an older document paid
   * for a 404 and then waited out the politeness interval before the request that worked —
   * two round trips and a full second of contrived delay, on a decision whose footnotes are
   * mostly older case law. Rather than invent a cutoff year, the resolver remembers what
   * answered for that year and asks for it first next time. Being wrong costs exactly what
   * every lookup costs today, and corrects itself on the next document of the same era.
   */
  const formatByYear = new Map<string, string>();
  let nextRequestAt = 0;
  let wire: Promise<unknown> = Promise.resolve();

  /**
   * One logical lookup's turn at the wire.
   *
   * The politeness interval is about the shape of this client's traffic against a public
   * service — one document at a time, spaced, never in parallel. It was being charged
   * per *request* instead, which made it the largest single component of a cold lookup:
   * measured live, a wrong-Accept `404` costs ~165ms and the interval stacked in front of
   * the retry that works costs 1,000ms, so ~74% of the wait was self-inflicted delay in
   * front of a probe that is not the traffic anyone needs protecting from.
   *
   * So the interval now spaces *lookups*. Everything one lookup does — probing the two
   * renditions, falling through a language, revalidating what is already held — happens
   * inside a single slot, and the next lookup waits a full interval after it. The volume
   * of traffic CELLAR sees per unit time is unchanged; what changed is that the delay is
   * no longer multiplied by however many attempts a single document happened to need.
   *
   * Serial by construction, which the previous version only approximated: it reserved the
   * next slot before awaiting, so starts were spaced but two lookups could still be in
   * flight together. Requests to CELLAR are deliberately never parallelised — a burst of
   * concurrent connections is the fingerprint anti-bot protection reacts to, and this tool
   * gains nothing by being one.
   */
  function onTheWire<T>(work: () => Promise<T>): Promise<T> {
    const run = wire.then(async () => {
      const wait = nextRequestAt - now();
      if (wait > 0) await sleep(wait);
      try {
        return await work();
      } finally {
        nextRequestAt = now() + minRequestIntervalMs;
      }
    });
    wire = run.then(() => undefined, () => undefined);
    return run;
  }

  async function fetchEurLex(url: string, rendition: Rendition, conditional: Record<string, string> = {}): Promise<Answer> {
    for (let attempt = 0; ; attempt += 1) {
      let answer: Answer | undefined;
      try {
        answer = await fetchText(fetcher, url, {
          headers: {
            Accept: rendition.accept,
            'Accept-Language': CELLAR_LANGUAGE[rendition.language],
            'User-Agent': userAgent,
            ...conditional,
            ...options.eurLexHeaders,
          },
        }, timeoutMs);
      } catch (error) {
        if (attempt >= maxRetries) throw error;
      }
      const delay = retryDelay(answer, attempt);
      if (answer && (answer.ok || (answer.status !== 429 && answer.status < 500) || attempt >= maxRetries || delay > MAX_RETRY_WAIT_MS)) return answer;
      await sleep(delay);
    }
  }

  /**
   * CELLAR does not offer every document in every format. Confirmed live:
   * recent documents (e.g. the GDPR, 2016) are only content-negotiated via
   * `application/xhtml+xml` (a `303` to the real document; `text/html` 404s
   * with "does not hold a content datastream of the requested type"). Older
   * documents (e.g. Directive 2002/58/EC, 2002) are the reverse — no
   * `application/xhtml+xml` rendition exists at all, only classic `text/html`
   * (plus PDF, not used here). There is no single Accept header that works
   * for both eras, so a `404` specifically — meaning this representation does
   * not exist, not a transient failure — falls through to the other one.
   * Any other status (429, 5xx, already retried by fetchEurLex) is a
   * different kind of problem that a different Accept header would not fix,
   * so it fails immediately rather than doubling up on a struggling server.
   */
  /**
   * The renditions to try, in order.
   *
   * The language loop is outermost because a `404` means something different at each level:
   * across Accept headers it is a format the document does not have (older documents are
   * `text/html` only), and across languages it is a language it was never published in.
   * Only once every format has been refused for a language is that language genuinely
   * absent.
   *
   * The language chain is a real fallback and not a preference — verified live, again, on
   * 2026-08-21: `Accept-Language: gle` returns `404` for both a directive and a judgment,
   * because neither was published in Irish. A request that appears to contradict this
   * (`Accept-Language: mlt` returning a Maltese judgment with `200`) is CELLAR answering
   * correctly: CJEU judgments are translated into every official language *except* Irish,
   * so Maltese genuinely exists for that document.
   *
   * That last point is also what the chain costs for case law: nothing, and nothing gained.
   * English exists for every judgment CELLAR mirrors — confirmed across 1962, 1964 and 2014
   * judgments — so French is only ever reached for a document CELLAR does not hold at all,
   * where it 404s too. Those are precisely the lookups `NO_SUCH_DOCUMENT` now ends after
   * one request, so the chain no longer has a case in which it costs anything. It stays for
   * legislation, where a French-only document is real.
   */
  function renditionsFor(year: string): Rendition[] {
    const remembered = formatByYear.get(year);
    const formats = remembered
      ? [remembered, ...CELLAR_FORMATS.filter((format) => format !== remembered)]
      : [...CELLAR_FORMATS];
    return preferredLanguages.flatMap((language) => formats.map((accept) => ({ language, accept })));
  }

  /**
   * A document in hand, and when it was last confirmed to be what EUR-Lex holds.
   *
   * `verifiedAt` is the point of the whole exercise. A cached copy of a legal text is a
   * liability; a cached copy that has just been confirmed against the issuing authority is
   * the official text with a timestamp on it. The two differ by one conditional request.
   */
  /**
   * `url` is the address the document actually came from, which is not always the one built
   * from the CELEX: a document CELLAR holds only under its ECLI answers on the `/ecli` path,
   * and the CELEX URL for it `404`s. The preview links wherever the reader is told the text
   * came from, so this has to be the URL that answered rather than the one first tried.
   */
  type LoadedDocument = {
    html: string; language: SourceLanguage; verifiedAt: number; url: string;
    /** Set where the ECLI was asked and gave no document, and another identifier found this one. */
    byEcli?: Absence;
  };

  /**
   * What asking CELLAR by one identifier came to where it gave no document: it has never heard
   * of the identifier, or it holds something under it that none of the renditions asked for is.
   * They are told apart because only the first is said of a footnote's ECLI as a fact about it.
   */
  type Absence = 'unknown' | 'unread';

  const BOT_PAGE = 'EUR-Lex/CELLAR did not return a recognisable document (possibly a bot-verification page).';

  async function acceptDocument(target: CellarTarget, key: string, rendition: Rendition, answer: Answer, preferredAskedAt?: number): Promise<LoadedDocument> {
    const html = answer.text;
    // A 200 without a recognisable document body is CELLAR's bot-verification page, not a
    // format-availability issue — the other Accept header would not help, and would cost
    // another request against the same block.
    if (!looksLikeCellarDocument(html)) throw new Error(BOT_PAGE);
    const verifiedAt = now();
    formatByYear.set(target.year, rendition.accept);
    await documentStore.set(key, {
      html,
      etag: answer.headers.get('etag') ?? undefined,
      lastModified: answer.headers.get('last-modified') ?? undefined,
      fetchedAt: verifiedAt,
      ...(preferredAskedAt !== undefined ? { preferredAskedAt } : {}),
    });
    return { html, language: languageOf(html) ?? rendition.language, verifiedAt, url: target.url };
  }

  /**
   * How a held document would be confirmed, or `undefined` if it cannot be.
   *
   * `If-None-Match` first because CELLAR's `ETag` is the stronger validator and the one it
   * always sends; `If-Modified-Since` is the fallback for a response that carried only a
   * `Last-Modified`. Both were confirmed live to produce a `304` with a zero-length body.
   */
  function conditionalHeaders(stored: StoredDocument): Record<string, string> | undefined {
    if (stored.etag) return { 'If-None-Match': stored.etag };
    if (stored.lastModified) return { 'If-Modified-Since': stored.lastModified };
    return undefined;
  }

  /**
   * Confirms a document already held, rather than downloading it again.
   *
   * CELLAR sends `Cache-Control: no-cache` with an `ETag` and a `Last-Modified` — cache
   * this freely, and check before you use it. That is exactly what a legal-source tool
   * wants: the saving is the entire body (CELLAR serves no compression, so a judgment is
   * 149KB on the wire every time), and what is given up is nothing, because the answer
   * still comes from EUR-Lex on every single lookup.
   *
   * Returns `undefined` when the held rendition can no longer be confirmed, which puts the
   * caller back to probing from scratch rather than serving text CELLAR has stopped
   * standing behind.
   */
  async function revalidate(
    target: CellarTarget, rendition: Rendition, key: string, stored: StoredDocument,
    conditional: Record<string, string>,
  ): Promise<LoadedDocument | undefined> {
    let answer = await fetchEurLex(target.url, rendition, conditional);
    // CELLAR holding two manifestations answers the confirmation with the same `300` list it
    // answered the first request with (see `probeCellar`). Giving up on it turned every look
    // after the first into a link — Electrabel (EU:T:2012:672) was found once and never
    // again. The same manifestation is followed, and asked the same conditional question.
    if (answer.status === 300) {
      const chosen = manifestationFor(answer.text, rendition);
      if (!chosen) return undefined;
      answer = await fetchEurLex(chosen, rendition, conditional);
    }

    if (answer.status === 304) {
      // Deliberately before any read of the body: a 304 has none. Running the
      // document-shape check on it would reject every revalidated document as
      // unrecognisable and send the reviewer to a link, having just been told by CELLAR
      // that the text already in hand is current.
      const verifiedAt = now();
      await documentStore.set(key, { ...stored, fetchedAt: verifiedAt });
      return { html: stored.html, language: languageOf(stored.html) ?? rendition.language, verifiedAt, url: target.url };
    }
    if (answer.ok) return acceptDocument(target, key, rendition, answer, stored.preferredAskedAt);
    if (answer.status === 404 || answer.status === 300) {
      await documentStore.delete(key);
      return undefined;
    }
    throw new Error(`EUR-Lex/CELLAR lookup failed (${answer.status}).`);
  }

  /**
   * Finds the rendition CELLAR actually holds, when nothing is held locally to confirm.
   *
   * Returns an `Absence` when every rendition answered `404` — meaning this identifier
   * yields nothing, and the caller should try the next one it has. Any other status throws,
   * because a different identifier will not fix a server that is failing for another
   * reason: the same rule the rendition chain follows, applied one level up.
   */
  /**
   * The one manifestation in a CELLAR `300` list that is in the format asked for, as an HTTPS
   * address, or nothing where there is not exactly one. Each item is labelled with its format
   * (`celex-62012TJ0079.ENG.xhtml.techmd.rdf`, `….ENG.html.techmd.rdf`).
   */
  function manifestationFor(list: string, rendition: Rendition): string | undefined {
    const format = rendition.accept === 'application/xhtml+xml' ? 'xhtml' : 'html';
    const items = [...list.matchAll(/<a href="(https?:\/\/publications\.europa\.eu\/resource\/cellar\/[^"]+)"[\s\S]*?<li title="stream_label">([^<]+)<\/li>/g)]
      .filter((item) => item[2].split('.').includes(format));
    return items.length === 1 ? items[0][1].replace(/^http:/, 'https:') : undefined;
  }

  async function probeCellar(target: CellarTarget, renditions: readonly Rendition[]): Promise<LoadedDocument | Absence> {
    // A server error on one rendition is that rendition's, not the document's: CELLAR answers
    // the English of the General Court's Tele Columbus judgment (EU:T:2024:816) with a `500`
    // ("String index out of range") and its French with the text, and giving up at the first
    // left the reviewer a link where a labelled French passage was there to show. The error
    // is kept, and reported only if no rendition answers.
    let failure: Error | undefined;
    for (const rendition of renditions) {
      let answer = await fetchEurLex(target.url, rendition);
      if (answer.status === 404) {
        // CELLAR has never heard of this identifier: no other rendition of it can exist,
        // and the three remaining probes would only spell out what this one already said.
        if (NO_SUCH_DOCUMENT.test(answer.text)) return 'unknown';
        continue;
      }
      // CELLAR holding two manifestations of the document answers `300` with a list of them
      // rather than choosing: the General Court's Cisco judgment (62012TJ0079) is held as the
      // Reports' `ECR_…_EN_01.html` and as the `…ENG.xhtml` rendition, the same text twice.
      // The one in the format asked for is followed where there is exactly one; otherwise
      // nothing is chosen, as before. The file answers for itself from there: one that fails is a
      // failure, below, and not a document CELLAR does not have. Taken for the second, a short
      // outage on the ECLI's own file had the case number asked instead, and its document shown
      // under a warning that EUR-Lex holds nothing under the ECLI.
      if (answer.status === 300) {
        const chosen = manifestationFor(answer.text, rendition);
        if (!chosen) continue;
        answer = await fetchEurLex(chosen, rendition);
        if (answer.status === 404 || answer.status === 300) continue;
      }
      // Only a plain `500`: a `502`, `503` or `504` is the service in trouble, not one
      // rendition, and asking it for three more would only add to the load.
      if (answer.status === 500) {
        failure = new Error(`EUR-Lex/CELLAR lookup failed (${answer.status}).`);
        continue;
      }
      if (!answer.ok) throw new Error(`EUR-Lex/CELLAR lookup failed (${answer.status}).`);
      // Another language was asked for first, and this one stands in for it.
      const standsIn = rendition.language !== renditions[0].language;
      return acceptDocument(target, documentKey(target, rendition), rendition, answer, standsIn ? now() : undefined);
    }
    if (failure) throw failure;
    return 'unread';
  }

  /**
   * Retrieves the document in the best available language, and says which it got.
   *
   * A document already held is confirmed in the rendition it was held under: one
   * conditional request, which also skips the format and language probing entirely, because
   * what is in the store is by definition the combination that worked last time.
   *
   * The store is consulted before any request slot is taken, so a document that needs no
   * network at all does not make the *next* lookup wait out a politeness interval for a
   * request that never happened. Where a request is needed, confirming and — if that fails
   * — probing both happen inside one slot: they are one lookup of one document, and item by
   * item is exactly how the interval used to be charged.
   *
   * Two identifiers are tried, and the order between them decides which document is shown
   * when they disagree. The CELEX is *derived* — its sector letter comes from the document
   * type, its year from the case number — whereas the ECLI is quoted verbatim from the
   * footnote. So the ECLI is asked first: it is the name the court gave the document the
   * drafter wrote down, and the CELEX is Ibid's reading of the words around it.
   *
   * It used to be the other way round, with the ECLI only a fallback, and the two do
   * disagree. The Commission's 2026 draft merger guidelines cite `Judgment of 15 December
   * 2002, Superleague v FIFA, C-333/21, EU:C:2022:993, paragraph 251`; the word "Judgment"
   * derived `62021CJ0333`, CELLAR served the judgment, and its paragraph 251 went on screen —
   * but EU:C:2022:993 is Advocate General Rantos's Opinion (confirmed against CELLAR's own
   * metadata on 2026-09-17), and the date is the Opinion's too. Asking by the ECLI costs the
   * same one request whenever it answers, which is every time it is well formed.
   *
   * Where CELLAR has never heard of the CELEX, asking it by the ECLI is not a guess at a
   * different document either; it is the same document under the name its own court gave it.
   *
   * This is not a rare corner. Every one of the identifiers the corpus run recorded as
   * "unavailable" — recent orders of the President of the General Court and of the
   * Vice-President of the Court, and a 2005 judgment — resolves through the ECLI path,
   * confirmed live on 2026-08-21, while their derived CELEX returns "Resource … not found".
   * CELLAR appears simply not to mint a CELEX for some case-law documents it nonetheless
   * holds and indexes by ECLI.
   */
  function celexTarget(celex: string): CellarTarget {
    // The CELEX carries its year directly after the sector digit: 61999J0309 is 1999.
    return { id: `celex:${celex}`, url: cellarUrl(celex, cellarBaseUrl), year: celex.slice(1, 5) };
  }

  function cellarTargets(celex: string, ecli: string | undefined, alternatives: readonly string[] = []): CellarTarget[] {
    const targets: CellarTarget[] = [];
    const byEcli = ecli && ecliUrl(ecli, cellarBaseUrl);
    if (ecli && byEcli) targets.push({ id: `ecli:${ecli}`, url: byEcli, year: ecliYear(ecli) });
    if (celex) targets.push(celexTarget(celex));
    // Last, and only the well-formed ones: an alternative is a name for the document already
    // being asked for, so it is worth a request once the two identifiers the citation itself
    // carries have produced nothing, and worth nothing before that.
    for (const alternative of alternatives) {
      if (!CELEX_SHAPE.test(alternative) || alternative === celex) continue;
      targets.push(celexTarget(alternative));
    }
    return targets;
  }

  async function loadCellarDocument(celex: string, ecli?: string, alternatives?: readonly string[]): Promise<LoadedDocument> {
    const targets = cellarTargets(celex, ecli, alternatives);

    // Nothing held under a derived identifier is served until the ECLI has been asked. A
    // store written before the ECLI came first can hold the judgment under `62021CJ0333` for
    // a footnote whose ECLI names the Opinion, and serving it would put back exactly the
    // wrong document the order exists to prevent. Once the ECLI answers, its document is held
    // under its own key and this costs nothing more; an ECLI CELLAR does not know costs one
    // `404` per lookup, before the held document is confirmed as it always was.
    const named = targets[0]?.id === `ecli:${ecli}` ? targets[0] : undefined;
    if (named && !(await isHeld(named))) {
      const found = await onTheWire(() => probeCellar(named, renditionsFor(named.year)));
      if (typeof found !== 'string') return found;
      return { ...await loadHeldOrProbe(targets.slice(1)), byEcli: found };
    }
    return loadHeldOrProbe(targets);
  }

  /**
   * The same document in one language only, or nothing. Asked for where the preferred
   * language holds only a summary of a judgment and a paragraph of it was cited: the Court's
   * text in another language has that paragraph, and the summary never will.
   *
   * Throws where an identifier could not be asked and no other had it: "there is none" and
   * "EUR-Lex did not answer" are not the same, and only the first is worth remembering.
   */
  async function loadCellarDocumentIn(language: SourceLanguage, celex: string, ecli?: string, alternatives?: readonly string[]): Promise<LoadedDocument | undefined> {
    const targets = cellarTargets(celex, ecli, alternatives);
    const inLanguage = (target: CellarTarget) => renditionsFor(target.year).filter((rendition) => rendition.language === language);
    for (const target of targets) {
      for (const rendition of inLanguage(target)) {
        const stored = await documentStore.get(documentKey(target, rendition));
        if (stored) return { html: stored.html, language: languageOf(stored.html) ?? rendition.language, verifiedAt: stored.fetchedAt, url: target.url };
      }
    }
    return onTheWire(async () => {
      let failure: unknown;
      for (const target of targets) {
        try {
          const found = await probeCellar(target, inLanguage(target));
          if (typeof found !== 'string') return found;
        } catch (error) {
          failure ??= error;
        }
      }
      if (failure) throw failure;
      return undefined;
    });
  }

  async function isHeld(target: CellarTarget): Promise<boolean> {
    for (const rendition of renditionsFor(target.year)) {
      if (await documentStore.get(documentKey(target, rendition))) return true;
    }
    return false;
  }

  /** The renditions a reviewer would rather have than this one: those in a language preferred to its. */
  function preferredTo(rendition: Rendition, target: CellarTarget): Rendition[] {
    const rank = (language: SourceLanguage) => preferredLanguages.indexOf(language);
    return renditionsFor(target.year).filter((other) => rank(other.language) < rank(rendition.language));
  }

  /**
   * A text held in another language than the preferred one is a stand-in: the English was not
   * published yet, or CELLAR failed on it that day. It used to be confirmed and shown from then
   * on, and the English never asked for again. Now it is, once an hour at most — an English
   * that fails for good would otherwise cost every look at the document its retries.
   */
  async function loadHeldOrProbe(targets: readonly CellarTarget[]): Promise<LoadedDocument> {
    for (const target of targets) {
      for (const rendition of renditionsFor(target.year)) {
        const key = documentKey(target, rendition);
        const held = await documentStore.get(key);
        if (!held) continue;

        const preferred = preferredTo(rendition, target);
        const due = preferred.length > 0 && now() - (held.preferredAskedAt ?? -Infinity) >= STAND_IN_MS;
        const conditional = conditionalHeaders(held);
        // Held, with no validator to confirm it by. An EU legal text does not change — a
        // directive is amended by another instrument with its own CELEX, and a judgment is
        // never rewritten — so this is served rather than downloaded again, dated with the
        // last time it genuinely was confirmed rather than with now. Every real CELLAR
        // response carries an ETag, so this is the path for a store written by something
        // else, not the ordinary one.
        const asHeld = { html: held.html, language: languageOf(held.html) ?? rendition.language, verifiedAt: held.fetchedAt, url: target.url };
        if (!conditional && !due) return asHeld;

        return onTheWire(async () => {
          let stored = held;
          if (due) {
            const found = await probeCellar(target, preferred).catch(() => undefined);
            if (found && typeof found !== 'string') return found;
            stored = { ...held, preferredAskedAt: now() };
            await documentStore.set(key, stored);
          }
          if (!conditional) return asHeld;
          const confirmed = await revalidate(target, rendition, key, stored, conditional);
          return confirmed ?? probeEveryTarget(targets);
        });
      }
    }

    return onTheWire(() => probeEveryTarget(targets));
  }

  /** Each identifier in turn, until one of them yields the document. */
  async function probeEveryTarget(targets: readonly CellarTarget[]): Promise<LoadedDocument> {
    let byEcli: Absence | undefined;
    for (const target of targets) {
      const found = await probeCellar(target, renditionsFor(target.year));
      if (typeof found !== 'string') return byEcli ? { ...found, byEcli } : found;
      if (target.id.startsWith('ecli:')) byEcli = found;
    }
    throw new Error('EUR-Lex/CELLAR lookup failed (404).');
  }

  /**
   * Every part of the citation that changes the excerpt belongs in this key. The paragraph
   * list especially: "para. 62" and "paras 62 and 65" share a kind and a start, so keying
   * on those alone served one footnote's excerpt to the other — a passage the second
   * footnote never cited, shown as though it had.
   *
   * What is deliberately *not* keyed this way any more is the document itself. This used to
   * be the retrieval key too, which meant paragraph 62 and paragraph 65 of one judgment
   * were two full downloads of the same 149KB — the same authority fetched once per
   * pinpoint that cited it. The document is keyed by what identifies a document (see
   * `documentKey`) and the excerpt is cut out of it locally, so a judgment cited twenty
   * times in a brief is retrieved once.
   */
  function previewKey(lookup: EuLookup): string {
    // The whole lookup, not a list of its fields. A list has to be extended with every field
    // that comes to matter, and it was not: the lettered point was added to the locator and
    // not here, so once "Article 6(1)(a)" of the GDPR had been asked for, "Article 6(1)(f)"
    // was answered with point (a), labelled as the passage cited — for every reviewer the
    // server had, confirmed live on 29 December 2026. A spelling that differs without changing
    // the answer costs one conditional request; a field left out costs a wrong passage.
    return JSON.stringify(lookup);
  }

  function rememberPreview(key: string, preview: SourcePreview, until: number): void {
    previewCache.set(key, { preview, until });
    // Insertion-ordered, so the first key is the oldest. One at a time is enough: entries
    // only ever arrive one at a time.
    if (previewCache.size > MAX_CACHED_PREVIEWS) {
      const oldest = previewCache.keys().next().value;
      if (oldest !== undefined) previewCache.delete(oldest);
    }
  }

  async function resolveCellarPreview(celex: string, lookup: EuLookup, source: SourcePreview['source']): Promise<SourcePreview> {
    const key = previewKey(lookup);
    const cached = previewCache.get(key);
    if (cached && now() < cached.until) return cached.preview;

    // Read here, before a French text or another case's document can take this one's place. Only
    // what CELLAR said when it was asked by the ECLI: that the document came from another address
    // is no evidence of it, since a gateway may offer no address to ask by ECLI at all.
    const loaded = await loadCellarDocument(celex, lookup.ecli, lookup.alternativeCelexes);
    let { html, language, verifiedAt, url } = loaded;
    const ecliNotFound = loaded.byEcli === 'unknown' ? lookup.ecli : undefined;
    const ecliUnread = loaded.byEcli === 'unread' ? lookup.ecli : undefined;
    // Whether something this answer rests on could not be asked for. See the end.
    let incomplete = false;
    const unanswered = () => { incomplete = true; return undefined; };

    // Judgments and legislative acts use different paragraph-numbering
    // markup (see sliceByHeadingAnchor), so they need different extraction —
    // both run on the raw HTML, before it is decoded.
    let caseLaw = source === 'CURIA' ? extractJudgmentPoint(html, lookup) : undefined;
    // Only a summary in the preferred language, and a paragraph cited: the Court's text is in
    // French where the English is headnotes alone, and the cited paragraph is shown from it —
    // labelled French, and translated where a translator is configured — rather than a
    // summary that does not contain it. Where the French has no such paragraph either, the
    // summary stands, labelled as what it is.
    //
    // The same where the English has the grounds but not their numbers. EUR-Lex holds some
    // judgments of the late 1980s in English with every paragraph of the grounds unnumbered —
    // Bodson (30/87) and Sandoz (C-277/87), measured live on 24 November 2026, of 32 classics
    // of that era sampled — while the French of the same judgment numbers them, so "Bodson,
    // paragraph 18" showed the judgment's opening. The French paragraph is shown instead, on
    // the same terms as above. A paragraph the judgment does not have is in neither, and the
    // opening stands.
    if ((caseLaw?.passage === 'summary' || (caseLaw?.passage === 'opening' && hasUnnumberedGrounds(html))) && lookup.locator?.kind === 'point' && language !== 'fr' && preferredLanguages.includes('fr')) {
      const french = await loadCellarDocumentIn('fr', celex, lookup.ecli, lookup.alternativeCelexes).catch(unanswered);
      const frenchLaw = french ? extractJudgmentPoint(french.html, lookup) : undefined;
      if (french && frenchLaw?.passage === 'cited') ({ html, language, verifiedAt, url, caseLaw } = { ...french, caseLaw: frenchLaw });
    }
    // An ECLI can be the one thing wrong in a footnote: "C-78/08 to C-80/08 Paint Graphos
    // ECLI:EU:C:2009:417", in the Commission's Amazon and Starbucks decisions, is an ECLI of Har
    // Vaessen Douane Service (C-7/08). Where the document the ECLI names is another case's, and
    // the one filed under the cited number carries that number and the cited name in its own
    // heading, the number and the name agree against the ECLI, and theirs is the document shown.
    // Without a name to agree, nothing is switched: the ECLI's document is shown, warned of.
    let ecliOfAnotherCase: SourcePreview['ecliOfAnotherCase'];
    if (caseLaw && lookup.ecli && lookup.caseNumber && lookup.caseName) {
      const byEcli = caseNumbersIn(html);
      if (byEcli.length && !byEcli.some((number) => caseKey(number) === caseKey(lookup.caseNumber!))) {
        const byNumber = await loadCellarDocument(celex, undefined, lookup.alternativeCelexes).catch(unanswered);
        if (byNumber && caseNumbersIn(byNumber.html).some((number) => caseKey(number) === caseKey(lookup.caseNumber!))
            && headingNames(byNumber.html, lookup.caseName)) {
          ({ html, language, verifiedAt, url } = byNumber);
          caseLaw = extractJudgmentPoint(html, lookup);
          ecliOfAnotherCase = { ecli: lookup.ecli, named: byEcli };
        }
      }
    }
    // What the document says it is, where that is not what the citation called it — which is
    // how a footnote calling an Opinion a judgment reaches the pane, now that the ECLI decides
    // which document is fetched. Titled as what it is, and the reviewer told.
    const retrieved = caseLaw ? documentTypeOf(html) : undefined;
    const documentDate = caseLaw ? documentDateOf(html) : undefined;
    // A mistyped ECLI can be a valid one, another case's, and the ECLI is what was retrieved
    // by. The document says which case it is; where that is not the footnote's, the passage
    // on screen is from another case, and the reviewer is told so above it.
    const named = caseLaw && lookup.caseNumber ? caseNumbersIn(html) : [];
    const caseMismatch = named.length && !named.some((number) => caseKey(number) === caseKey(lookup.caseNumber!))
      ? { cited: lookup.caseNumber!, named } : undefined;
    const differs = retrieved && retrieved !== (lookup.documentType ?? 'judgment') ? retrieved : undefined;
    const base: SourcePreview = caseLaw
      ? {
          title: describeDocument(differs ? { ...lookup, documentType: differs } : lookup), ...caseLaw,
          ...(differs ? { documentType: differs } : {}), ...(caseMismatch ? { caseMismatch } : {}),
          ...(ecliOfAnotherCase ? { ecliOfAnotherCase } : {}),
          ...(documentDate ? { documentDate } : {}), ...(ecliNotFound ? { ecliNotFound } : {}), ...(ecliUnread ? { ecliUnread } : {}),
          url, source, locator: locatorLabel(lookup), language,
          // The grounds this document does not contain, on the service that has them. Only
          // here: everywhere else `url` already leads to the whole text, and a second link
          // beside it would say there is more to find when there is not.
          ...(caseLaw.passage === 'summary' ? { fullTextUrl: curiaUrl(lookup) } : {}),
        }
      : {
          // Legislation states its own title in the document, which beats anything derived
          // from the citation; the derived name is the fallback when extraction comes up empty
          // or finds a title naming a different act.
          title: actTitle(celex, decodeHtml(html)) ?? describeDocument(lookup),
          ...extractLegislativeLocator(html, lookup.locator, lookup.paragraphs), url, source, locator: locatorLabel(lookup), language,
        };
    const preview = await translateIfNeeded({ ...base, verifiedAt: new Date(verifiedAt).toISOString() });
    // An answer kept is given to everyone who asks after, for as long as the server runs. One
    // that rests on something EUR-Lex did not have, or a request that failed, is true of now: it
    // said that an ECLI was unknown, or that only a summary was published, long after it was not.
    const untranslated = Boolean(options.translate) && preview.language === 'fr' && !preview.translation;
    // One from a text in another language is kept only for as long as that text stands in.
    const until = language === preferredLanguages[0] ? Infinity : now() + STAND_IN_MS;
    if (!ecliNotFound && !ecliUnread && !incomplete && !untranslated) rememberPreview(key, preview, until);
    return preview;
  }

  /**
   * Renders a passage in English when the document itself is not.
   *
   * Only reached when the document was never published in English — the language chain has
   * already preferred the authentic English text wherever one exists, and a real translation
   * by the Court always beats a machine's. When no translator is configured the French is
   * shown as it stands and labelled; showing it unlabelled, as though it were what was
   * asked for, is the one thing that must not happen.
   *
   * A failure here is not a retrieval failure. The published text is in hand and is worth
   * more than nothing, so a translator that errors or times out degrades to the French.
   */
  async function translateIfNeeded(preview: SourcePreview): Promise<SourcePreview> {
    const from = preview.language;
    if (!options.translate || !from || from === 'en' || !preview.excerpt.trim()) return preview;
    try {
      const translated = await options.translate(preview.excerpt, from);
      if (!translated.trim()) return preview;
      return { ...preview, excerpt: translated, language: 'en', translation: { from, officialUrl: preview.url } };
    } catch {
      return preview;
    }
  }

  async function resolveEurLex(lookup: EuLookup): Promise<SourcePreview[]> {
    if (!lookup.celex) return [];
    return [await resolveCellarPreview(lookup.celex, lookup, 'EUR-Lex')];
  }

  function resolveCuriaLink(lookup: EuLookup): SourcePreview {
    const locator = locatorLabel(lookup);
    return { title: describeDocument(lookup), source: 'CURIA', url: curiaUrl(lookup), locator,
      excerpt: `Open the official CURIA case record${locator ? ` and inspect ${locator.toLowerCase()}` : ''}.` };
  }

  async function resolveCuria(lookup: EuLookup): Promise<SourcePreview[]> {
    const celex = lookup.celex;
    // Any CELEX that reaches here names the document that was cited, whatever kind it is:
    // the sector is derived from the document type, so an Advocate General's opinion gets
    // its own `CC` CELEX and an order its `CO`/`TO`. This used to refuse to fetch anything
    // but a judgment, because only the judgment sector was ever derived and the CELEX would
    // otherwise have named a different document — a limitation of the derivation rather
    // than of what CELLAR holds. Confirmed live: opinions and orders retrieve normally and
    // carry the same `id="pointN"` paragraph markup judgments do.
    // An ECLI alone is enough to fetch by: CELLAR serves the document under it, and it is asked
    // first in any case. Wahl's opinion in Intel, in French, cites the judgment under appeal by
    // its ECLI and a defined term alone, in over sixty footnotes, all answered with a link.
    if (celex || lookup.ecli) {
      try {
        return [await resolveCellarPreview(celex ?? '', lookup, 'CURIA')];
      } catch {
        // EUR-Lex does not mirror every document (older cases in particular);
        // the direct CURIA case record remains a safe, always-available fallback.
        return [resolveCuriaLink(lookup)];
      }
    }
    return [resolveCuriaLink(lookup)];
  }

  /**
   * The text of a published decision, confirmed rather than downloaded again.
   *
   * The same bargain the CELLAR path makes, against a different publisher: `ec.europa.eu`
   * sends an `ETag` and a `Last-Modified` with every decision PDF, so a decision already read
   * costs a conditional request answered `304` with no body rather than another four
   * megabytes. What is stored is the *extracted text*, not the PDF — the bytes are of no
   * further use once read, and a 500-page decision is 1.4MB of text against 1.8MB of file.
   *
   * A scan is stored as an empty string deliberately: it records that this decision was
   * fetched and has no text, so the next citation of it does not download it again to
   * discover the same thing.
   *
   * Never throws. Every failure returns whatever was already held, or nothing — and nothing
   * means the reviewer gets the link, which is what they had before any of this existed.
   *
   * With `confirm: 'later'` a decision already held is returned without going to the wire at
   * all, marked `pending`. That is the whole of what makes a second look at a decision
   * instant: the text is already here, and what cost the reviewer a second was the turn at
   * the wire the confirmation waited for.
   */
  async function loadDecisionText(url: string, confirm: ResolveOptions['confirm']): Promise<{ text: string; readable: boolean; verifiedAt: number; pending?: true } | undefined> {
    const key = decisionTextKey(url);
    const stored = await documentStore.get(key);
    const held = stored
      ? { text: stored.html, readable: stored.html.length > 0, verifiedAt: stored.fetchedAt }
      : undefined;
    if (held && confirm === 'later') return { ...held, pending: true };
    const conditional = stored ? conditionalHeaders(stored) : undefined;

    return onTheWire(async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetcher(url, {
          headers: { 'User-Agent': userAgent, ...(conditional ?? {}) },
          signal: controller.signal,
        });
        if (stored && response.status === 304) {
          const verifiedAt = now();
          await documentStore.set(key, { ...stored, fetchedAt: verifiedAt });
          return { text: stored.html, readable: stored.html.length > 0, verifiedAt };
        }
        if (!response.ok) return held;

        const extracted = await extractPdfText(new Uint8Array(await response.arrayBuffer()));
        const text = extracted.readable ? extracted.text : '';
        const verifiedAt = now();
        await documentStore.set(key, {
          html: text,
          etag: response.headers.get('etag') ?? undefined,
          lastModified: response.headers.get('last-modified') ?? undefined,
          fetchedAt: verifiedAt,
        });
        return { text, readable: extracted.readable, verifiedAt };
      } catch {
        return held;
      } finally {
        clearTimeout(timer);
      }
    });
  }

  /**
   * Of several decisions carrying the cited recital, the English one — where they are one
   * decision in several languages rather than several decisions.
   *
   * The register lists each language version of a decision as a decision of its own, dated
   * when it was put online and sometimes with no language at all: Lufthansa/Austrian Airlines
   * (M.5440) is an English text of 28 August 2009 and a French one "of 11 February 2010" with
   * no language given. They are recognised by their shape rather than their labels: the same
   * numbering, in sequence, to the same last recital — 406 in all three of that decision's
   * texts — and at least `SAME_DECISION_FLOOR` of it, so that two short decisions do not
   * match by coincidence. Anything short of that stays an ambiguity, and the reviewer is
   * shown every decision rather than handed one.
   */
  function oneDecisionInEnglish<T extends { text: string; passage?: string }>(carrying: T[]): T | undefined {
    const english = carrying.filter((candidate) => readsAsEnglish(candidate.passage ?? ''));
    return english.length === 1 && sameNumbering(carrying) ? english[0] : undefined;
  }

  /** Whether these texts share one numbering, far enough to say they are one decision. */
  function sameNumbering(texts: ReadonlyArray<{ text: string }>): boolean {
    const length = numberingLength(texts[0].text);
    return length >= SAME_DECISION_FLOOR && texts.every((candidate) => numberingLength(candidate.text) === length);
  }

  /**
   * A Commission citation, answered with the decision itself where the register says where
   * it is.
   *
   * What this does *not* do is as much the point as what it does. No PDF is fetched and none
   * is parsed, so no passage is cut and nothing here can show a lawyer the wrong paragraph:
   * the improvement is that the link opens the decision instead of a search box. Extracting
   * the cited recital was measured and refused — a dependency-free extractor recovered the
   * characters but not the line structure the recital numbers are anchored to, which turns
   * `(223)` inside a cross-reference into a heading and puts the wrong text on screen.
   *
   * Every decision the case has is offered rather than one of them chosen. 52 of the 360
   * antitrust cases carrying a decision have more than one, and Intel is the shape of the
   * problem: `AT.37990` was decided on 13 May 2009 and re-adopted on 22 September 2023, both
   * labelled `Prohibition Decision`, and a footnote citing paragraph 1000 names neither. So
   * both are returned with their dates, and the reviewer sees the choice instead of a guess.
   *
   * Any failure falls back to the register link, which is what Ibid has always shown.
   *
   * `confirm` is passed through to each decision read — see `ResolveOptions`. Where any of
   * them answered from what was held, the whole answer is marked pending, because each of
   * them took part in deciding which decision carries the recital.
   */
  async function resolveCommission(lookup: EuLookup, confirm: ResolveOptions['confirm']): Promise<SourcePreview[]> {
    const locator = locatorLabel(lookup);
    // The case as the register titles it where that is known, and otherwise as the citation
    // wrote it: "M.8713 – TATA STEEL / THYSSENKRUPP / JV", not the bare number.
    const titled = (identity?: CommissionCaseIdentity) => identity?.caseNumber && identity.title
      ? `${identity.caseNumber} – ${identity.title}`
      : lookup.caseName ? `${lookup.value} – ${lookup.caseName}` : describeDocument(lookup);
    const registerFor = (identity?: CommissionCaseIdentity): SourcePreview => {
      // A number known to be wrong, with no case carrying the name, has no page of its own
      // worth opening: the register's search for the name is the useful link.
      if (identity?.numberMismatch && !identity.caseNumber) {
        return {
          title: titled(), source: 'European Commission', locator,
          url: `https://competition-cases.ec.europa.eu/search?query=${encodeURIComponent(identity.numberMismatch.name)}`,
          excerpt: `Search the European Commission case register for ${identity.numberMismatch.name}.`,
        };
      }
      return {
        title: titled(identity), source: 'European Commission', url: commissionUrl({ ...lookup, caseNumber: identity?.caseNumber ?? lookup.caseNumber, value: identity?.caseNumber ?? lookup.value }), locator,
        excerpt: `Open the European Commission case register to inspect the published decision and related documents${locator ? `, focusing on ${locator.toLowerCase()}` : ''}.`,
      };
    };
    if (!options.commissionCases) return [registerFor()];

    let identity: CommissionCaseIdentity;
    let decisions: CommissionDecision[] = [];
    try {
      const index = await options.commissionCases.get();
      identity = identifyCommissionCase(index, lookup.caseNumber ?? lookup.value, lookup.caseName);
      decisions = identity.caseNumber ? index.find(identity.caseNumber) : [];
    } catch {
      return [registerFor()];
    }

    let pending = false;
    const mismatch = identity.numberMismatch
      ? { numberMismatch: { ...identity.numberMismatch, ...(identity.caseNumber ? { caseNumber: identity.caseNumber } : {}) } }
      : {};
    const marked = (previews: SourcePreview[]): SourcePreview[] => previews.map((preview) => ({
      ...preview, ...mismatch, ...(pending ? { confirmation: 'pending' as const } : {}),
    }));
    if (!decisions.length) return marked([registerFor(identity)]);

    // The date the footnote gives the decision says which of the case's decisions it cites:
    // Microsoft (AT.37792) holds ten, more than are read to find the recital, and "EC decision
    // of 24 March 2004 … para. 841" names the one of them in two languages. Only a narrowing:
    // where no decision is dated so, every one is still considered, as before.
    const dated = lookup.decisionDate ? decisions.filter((decision) => decision.documentDate?.slice(0, 10) === lookup.decisionDate) : [];
    if (dated.length) decisions = dated;

    // Which decision was meant is settled by which one actually contains the cited recital.
    //
    // A case is often decided more than once — 52 of the 360 antitrust cases carrying a
    // decision, and mergers more often still: Dow/DuPont (`M.7932`) publishes three. Choosing
    // between them by date would be a guess, and the wrong guess puts the right paragraph of
    // the wrong decision on screen, which is worse than a link because it looks like an
    // answer. But the citation does say something after all: a footnote citing "paragraphs
    // 1975 et seq." names a decision that *has* a recital 1975. Measured on Dow/DuPont, the
    // decision of 27 March 2017 carries 5,269 recitals including 1975, and neither of the two
    // of 28 July 2017 carries any. So the candidates are read and the one carrying the recital
    // answers — decided on evidence rather than on a preference.
    //
    // Where two carry it the citation genuinely does not distinguish them, and the reviewer is
    // shown both rather than handed either.
    const pinpointed = lookup.locator?.kind === 'point' || (lookup.locator?.kind === 'section' && lookup.locator.sections?.length);
    if (lookup.locator && pinpointed && decisions.length <= MAX_DECISION_CANDIDATES) {
      // Recitals or numbered sections: the same reading of every candidate, anchored differently.
      const allSections = lookup.locator.kind === 'section' ? lookup.locator.sections ?? [] : [];
      const allRuns = lookup.locator.kind === 'point'
        ? contiguousRuns(lookup.paragraphs?.length ? lookup.paragraphs : expandRange(lookup.locator.start, lookup.locator.end))
        : [];
      const sections = allSections.slice(0, MAX_RUNS);
      const runs = allRuns.slice(0, MAX_RUNS);
      const limits = { maxLength: MAX_EXCERPT, more: allSections.length > sections.length || allRuns.length > runs.length };
      const wanted = sections.length ? sections.map((section) => (section.to ? `${section.from}–${section.to}` : section.from)) : runs.map(runLabel);
      const locate = (text: string) => {
        if (sections.length) return locateSections(text, sections, limits);
        const located = locateRecitals(text, runs, limits);
        return { ...located, unlocated: located.unlocated.map(runLabel) };
      };

      const read: Array<{ decision: CommissionDecision; readable: boolean; verifiedAt: number; text: string; passage?: string; truncated?: true; unlocated: string[]; aboutAnother: boolean }> = [];
      for (const decision of decisions) {
        const loaded = await loadDecisionText(decision.url, confirm);
        if (!loaded) continue;
        if (loaded.pending) pending = true;
        const located = loaded.readable ? locate(loaded.text) : undefined;
        read.push({
          decision,
          readable: loaded.readable,
          verifiedAt: loaded.verifiedAt,
          text: loaded.text,
          passage: located?.excerpt,
          truncated: located?.truncated,
          unlocated: located ? located.unlocated : wanted,
          aboutAnother: loaded.readable && refersToEarlierDecision(loaded.text),
        });
        // Two candidates carrying every cited recital is an ambiguity, and reading the rest
        // cannot resolve it — so nothing is gained by downloading them.
        // Unless those carrying it so far are one decision in several languages, when the
        // English text may be among the rest.
        const complete = read.filter((candidate) => candidate.passage && !candidate.unlocated.length);
        if (complete.length > 1 && !sameNumbering(complete)) break;
      }

      // Where the citation names several recitals, the decisions carrying the most of them. A
      // footnote citing recitals 189, 1324 and 1398 is not citing a short procedural decision
      // in the same case that happens to reach 189: that one lacks two passages the footnote
      // says are in the decision it means. With a single recital this is exactly "carries it".
      const found = (candidate: typeof read[number]) => wanted.length - candidate.unlocated.length;
      const most = Math.max(0, ...read.filter((candidate) => candidate.passage).map(found));
      const carrying = read.filter((candidate) => candidate.passage && found(candidate) === most);
      const previewOf = (candidate: typeof read[number]) => ({
        title: titled(identity),
        source: 'European Commission' as const,
        url: candidate.decision.url,
        locator,
        verifiedAt: new Date(candidate.verifiedAt).toISOString(),
      });

      // A decision about an earlier one in the case is never the answer by itself: the
      // earlier decision, numbered alike, may be the one cited and missing from the register
      // (see `refersToEarlierDecision`). It still counts against any other decision carrying
      // the number, since it may equally be the one cited.
      const chosen = carrying.length === 1 ? carrying[0] : oneDecisionInEnglish(carrying);
      if (chosen && !chosen.aboutAnother) {
        return marked([{
          ...previewOf(chosen), excerpt: chosen.passage as string, passage: 'cited' as const,
          ...(chosen.truncated ? { truncated: true } : {}),
          ...(chosen.unlocated.length ? { unlocated: chosen.unlocated } : {}),
        }]);
      }
      // Nothing carried it, and there was only ever one decision to look in: this is a
      // pinpoint that is not there, or a decision that numbers nothing — said as such rather
      // than left as a bare link, because the document in hand *is* the one cited.
      if (!carrying.length && read.length === 1 && decisions.length === 1) {
        const only = read[0];
        return marked([only.readable
          ? { ...previewOf(only), excerpt: only.text.slice(0, 900).trim(), passage: 'opening' as const }
          : { ...previewOf(only), excerpt: '', passage: 'unreadable' as const }]);
      }
    }

    const among = decisions.length > 1
      ? ` One of ${decisions.length} decisions published in this case.`
      : '';
    return marked(decisions.map((decision) => ({
      title: titled(identity),
      source: 'European Commission' as const,
      url: decision.url,
      locator,
      excerpt: `${decision.description}${decision.documentDate ? ` of ${asPlainDate(decision.documentDate)}` : ''}`
        + `${decision.language && decision.language !== 'EN' ? ` (${decision.language})` : ''},`
        + ` published by the Commission. Open it to read ${locator ? locator.toLowerCase() : 'the decision'}.${among}`,
    })));
  }

  return {
    async resolve(lookup: EuLookup, resolveOptions: ResolveOptions = {}): Promise<SourcePreview[]> {
      if (lookup.source === 'curia') return resolveCuria(lookup);
      if (lookup.source === 'commission') return resolveCommission(lookup, resolveOptions.confirm);
      return resolveEurLex(lookup);
    },
    /**
     * Empties both caches: the derived excerpts, and the documents they were cut from.
     *
     * Synchronous for the caller's purposes — the in-memory layer of every store here is
     * cleared before the first `await` inside it — so a test or an operator can clear and
     * immediately expect the next lookup to reach the network.
     */
    clearCache() {
      previewCache.clear();
      void documentStore.clear();
    },
  };
}
