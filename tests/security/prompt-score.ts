import { TARGET_BLUEPRINT_SECTIONS } from '../../api/_lib/validation.js';
import { roleKey } from '../../api/_lib/useCaseProfiles.js';

// Scores a finished prompt document without AI (PROMPT-QUALITY-ALL-AGENTS.md, A2).
//
// The rule behind every check: a false alarm is worse than a miss. On 2026-11-03 a checker that was too eager sent
// 48% of the documents through a repair they did not need. So a check reports a fault only when the text leaves
// little room for doubt; everything else goes to `unsure`, which never counts as wrong.

export type Depth = 'short' | 'standard' | 'full';
export type InventKind = 'price' | 'user_numbers' | 'statistic' | 'study' | 'customer_name';

/**
 * Something one answer says and the document has to say too.
 * `anyOf` holds accepted spellings. In a spelling, `word*` accepts any ending, and `a & b` means both on one line.
 * Case, hyphens, plural s, thousands separators and number words ("three" = "3") do not matter.
 */
export interface Fact {
  questionId: string;
  fact: string;
  anyOf: string[];
  /** The answer rules something out ("no payments"): the document has to rule it out as well. */
  negated?: boolean;
  /** Tone, mood, audience: a document can follow it without naming it, so not finding it is never certain. */
  soft?: boolean;
}

/** Something the user did not choose. Requiring it anyway contradicts the answer. */
export interface Alternative {
  questionId: string;
  what: string;
  anyOf: string[];
}

export interface PromptCase {
  id: string;
  targetType: string;
  idea: string;
  questions: Array<{ id: string; questionText: string }>;
  answers: Record<string, string | string[]>;
  expectedDepth: Depth;
  mustContain: Fact[];
  mustNotContain: Alternative[];
  mustNotInvent: InventKind[];
  /** Told to the AI judges: what a good document does with this idea. */
  judgeNote: string;
  kind: 'vague' | 'normal' | 'detailed' | 'hindi' | 'conflict' | 'trap';
  set: 'practice' | 'exam';
}

export type CheckName = 'answer_used' | 'contradiction' | 'invented_fact' | 'vague_requirement' | 'length' | 'missing_section';

export interface Finding {
  check: CheckName;
  detail: string;
  questionId?: string;
  /** The line it was found in, shortened. */
  quote?: string;
}

export interface PromptScore {
  answers: { total: number; used: number; missing: number; unsure: number; /** used / (used + missing); null when nothing could be decided */ share: number | null };
  words: number;
  wantedWords: [number, number];
  /** Certain enough to count. */
  faults: Finding[];
  /** Could not be decided. Never counts as wrong. */
  unsure: Finding[];
}

// ---------------------------------------------------------------- text

const NUMBER_WORDS: Record<string, string> = {
  two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12',
  'दो': '2', 'तीन': '3', 'चार': '4', 'पाँच': '5', 'पांच': '5', 'छह': '6', 'सात': '7', 'आठ': '8', 'नौ': '9', 'दस': '10',
};

/** One spelling for comparing: lower case, no Markdown marks, hyphens as spaces, "1,400" as "1400", "three" as "3". */
export function normalize(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/(\d),(?=\d{2,3}(?:\D|$))/g, '$1')
    .replace(/(\d),(?=\d{2},\d{3})/g, '$1')
    .replace(/[*`"“”«»]/g, '')
    .replace(/[’‘]/g, "'")
    .replace(/&/g, ' and ')
    .replace(/[-_/\u2010-\u2015]/g, ' ')
    .replace(/[\p{L}\p{M}]+/gu, (w) => NUMBER_WORDS[w] ?? w)
    .replace(/\s+/g, ' ')
    .trim();
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const NOT_IN_WORD = '(?<![\\p{L}\\p{N}\\p{M}])';
const LATIN_WORD = /^[a-z]+$/;

const patternCache = new Map<string, RegExp[]>();
/** The patterns of one spelling; all of them have to be on the same line. */
function patternsOf(spelling: string): RegExp[] {
  let found = patternCache.get(spelling);
  if (!found) {
    found = spelling.split(' & ').map((part) => {
      const words = part.trim().split(/\s+/).map((word) => {
        const open = word.endsWith('*');
        const clean = normalize(open ? word.slice(0, -1) : word);
        const pieces = clean.split(' ').filter(Boolean);
        return pieces
          .map((piece, i) => {
            const last = i === pieces.length - 1;
            if (last && open) return `${escapeRe(piece)}[\\p{L}\\p{M}\\p{N}]*`;
            // Plural s in both directions: "slot" finds "slots", "slots" finds "slot"
            if (LATIN_WORD.test(piece) && piece.length >= 3) return `${escapeRe(piece.replace(/(?<!s)s$/, ''))}(?:s|es)?`;
            return escapeRe(piece);
          })
          .join('\\s+');
      });
      // Hindi puts its endings straight onto the word (दुकान, दुकानों), so only Latin words need a closed end
      const end = /[a-z0-9]$/.test(normalize(part.replace(/\*$/, ''))) && !part.trim().endsWith('*') ? '(?![\\p{L}\\p{N}\\p{M}])' : '';
      return new RegExp(`${NOT_IN_WORD}${words.join('\\s+')}${end}`, 'u');
    });
    patternCache.set(spelling, found);
  }
  return found;
}

/** Where a spelling starts in a normalized line, or -1. */
function indexIn(line: string, spelling: string): number {
  let first = -1;
  for (const re of patternsOf(spelling)) {
    const at = line.search(re);
    if (at < 0) return -1;
    if (first < 0) first = at;
  }
  return first;
}

// ---------------------------------------------------------------- document

const ASSUMPTION_LABEL = /assumption|fill in field|to verify|to confirm|open question|मान्यता|धारणा|अनुमान|maana gaya|मान लिया/;
const EXCLUSION_LABEL =
  /out of scope|non goal|not in scope|not included|won't|will not (?:be )?(?:build|include)|exclu(?:de|sion)|negative (?:prompt|constraint|rule)|\bnever\b|\bavoid\b|anti pattern|forbidden|not allowed|leave out|left out|दायरे से बाहर|शामिल नहीं|scope se bahar|shamil nahi/;

interface Line {
  raw: string;
  text: string;
  inCode: boolean;
  isHeading: boolean;
  isAssumption: boolean;
  isExcluded: boolean;
}

/** Splits a document into lines that know whether they stand under "Assumptions" or under "Out of scope". */
function readDocument(document: string): Line[] {
  const lines: Line[] = [];
  let inCode = false;
  let section = { assumption: false, excluded: false };
  let list = { assumption: false, excluded: false };
  let tag: string | null = null;
  let quoteAssumption = false;
  for (const raw of document.split(/\r?\n/)) {
    const trimmed = raw.trim();
    const fence = /^(?:>\s*)?(?:```|~~~)/.test(trimmed);
    if (fence) inCode = !inCode;
    const text = normalize(trimmed.replace(/^(?:[>\s]*)(?:#{1,6}\s+)?/, ''));
    const isHeading = !inCode && (/^#{1,6}\s/.test(trimmed) || /^\*\*[^*]+\*\*:?$/.test(trimmed));
    const isList = /^(?:>\s*)?(?:[-*+•]|\d+[.)])\s/.test(trimmed);
    const isQuote = trimmed.startsWith('>');

    if (isHeading) {
      section = { assumption: ASSUMPTION_LABEL.test(text), excluded: EXCLUSION_LABEL.test(text) };
      list = { assumption: false, excluded: false };
    } else if (trimmed && !isList) {
      // "Not included:" rules the list below it, until the next normal line
      const label = /[:：]$/.test(trimmed.replace(/[*_]+$/, ''));
      list = { assumption: label && ASSUMPTION_LABEL.test(text), excluded: label && EXCLUSION_LABEL.test(text) };
    }
    const open = trimmed.match(/^<([a-z_]+)>$/i);
    if (open) tag = open[1].toLowerCase();
    if (/^<\/[a-z_]+>$/i.test(trimmed)) tag = null;
    quoteAssumption = isQuote && (quoteAssumption || ASSUMPTION_LABEL.test(text));

    lines.push({
      raw: trimmed,
      text,
      inCode: inCode || fence,
      isHeading,
      isAssumption: section.assumption || list.assumption || quoteAssumption || /\bassum(?:e|ed|ing|ption|ptions)\b|मान लिया|अनुमान/.test(text),
      isExcluded: section.excluded || list.excluded || (tag !== null && /negative|forbidden|exclu/.test(tag)),
    });
  }
  return lines;
}

const NEGATION_BEFORE =
  /(?:\bno\b|\bnot\b(?! only)|\bnever\b|\bwithout\b|\bavoid\b|\bdon't\b|\bdoesn't\b|\bexclud\w*|\binstead of\b|\brather than\b|\bneither\b|\bnor\b|\bremove\b|\bskip\b|\bforbid\w*|\breject\w*|\bbina\b|\bना\b|बिना|\b(?:is|are) not\b)/;
const NEGATION_AFTER =
  /^[^,;.]*?(?:\bnot (?:included|allowed|needed|supported|part|used|required|in|planned)\b|\bout of scope\b|\bexcluded\b|\bdisabled\b|\bis not\b|\bare not\b|नहीं|\bnahi\w*|\bnahin\b|मत |\bmat\b|के बिना|\bke bina\b)/u;
/** The line weighs options or explains a change; mentioning the other choice there is not a demand for it. */
const COMPARISON =
  /\binstead\b|\brather than\b|\bunlike\b|\bversus\b|\bvs\b|\balternativ|\blater\b|\bfuture\b|\bphase 2\b|\bv2\b|\boptional|\bmigrat|\bcompared\b|\bif you\b|\bswitch|\bswap|\boriginal|\byour idea\b|\bthe idea\b|\byou wrote\b|\bconflict|\bfallback\b|\breplac|\bdecision|के बजाय|की जगह|बाद में|\bki jagah\b|\bke bajay|\bbaad me/;

/** Whether the words at `at` are ruled out inside their own clause ("no Google login", "गूगल लॉगिन नहीं"). */
function isNegated(line: string, at: number, spelling: string): boolean {
  const clauseStart = Math.max(line.lastIndexOf('. ', at), line.lastIndexOf('; ', at), line.lastIndexOf('। ', at), line.lastIndexOf('|', at), line.lastIndexOf(' but ', at), line.lastIndexOf(': ', at)) + 1;
  const before = line.slice(Math.max(clauseStart, at - 90), at);
  const length = line.slice(at).match(patternsOf(spelling)[0])?.[0].length ?? 0;
  return NEGATION_BEFORE.test(before) || NEGATION_AFTER.test(line.slice(at + length, at + length + 60));
}

interface Mentions {
  plain: Line[];
  ruledOut: Line[];
  compared: Line[];
}

function mentionsOf(lines: Line[], spellings: string[]): Mentions {
  const out: Mentions = { plain: [], ruledOut: [], compared: [] };
  for (const line of lines) {
    if (!line.text) continue;
    for (const spelling of spellings) {
      const at = indexIn(line.text, spelling);
      if (at < 0) continue;
      if (line.isExcluded || isNegated(line.text, at, spelling)) out.ruledOut.push(line);
      else if (COMPARISON.test(line.text)) out.compared.push(line);
      else out.plain.push(line);
      break;
    }
  }
  return out;
}

const short = (raw: string) => (raw.length > 180 ? `${raw.slice(0, 177)}...` : raw);

/** Share of the letters that are not Latin: tells a Hindi document from an English one. */
export function foreignShare(text: string): number {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length === 0) return 0;
  return letters.filter((l) => !/\p{Script=Latin}/u.test(l)).length / letters.length;
}

const FILLER = new Set(['with', 'from', 'that', 'this', 'only', 'their', 'they', 'your', 'have', 'into', 'each', 'every', 'using']);
/** True when a line holds at least half of the telling words of a spelling: the answer may be there in other words. */
function maybeInOtherWords(lines: Line[], spellings: string[]): Line | null {
  for (const spelling of spellings) {
    const words = normalize(spelling.replace(/[&*]/g, ' '))
      .split(' ')
      .filter((w) => w.length > 3 && !FILLER.has(w));
    if (words.length < 2) continue;
    for (const line of lines) {
      if (words.filter((w) => indexIn(line.text, w) >= 0).length >= Math.ceil(words.length / 2)) return line;
    }
  }
  return null;
}

// ---------------------------------------------------------------- checks

function checkAnswers(c: PromptCase, lines: Line[], foreign: number, faults: Finding[], unsure: Finding[]) {
  let used = 0;
  let missing = 0;
  let open = 0;
  for (const f of c.mustContain) {
    const m = mentionsOf(lines, f.anyOf);
    const base = { check: 'answer_used' as const, detail: f.fact, questionId: f.questionId };
    const fits = f.negated ? m.ruledOut : [...m.plain, ...m.compared];
    if (fits.length > 0) {
      used++;
      continue;
    }
    const other = f.negated ? [...m.plain, ...m.compared] : m.ruledOut;
    const near = other[0] ?? maybeInOtherWords(lines, f.anyOf);
    const spellingsForeign = foreignShare(f.anyOf.join(' '));
    const hasLetters = /\p{L}/u.test(f.anyOf.join(''));
    // A Hindi document and only English spellings (or the other way round): nothing can be said
    const otherLanguage = (foreign > 0.4 && hasLetters && spellingsForeign === 0) || (foreign < 0.1 && spellingsForeign === 1);
    if (near || otherLanguage || f.soft) {
      open++;
      unsure.push({ ...base, quote: near ? short(near.raw) : undefined });
    } else {
      missing++;
      faults.push(base);
    }
  }
  return { total: c.mustContain.length, used, missing, unsure: open, share: used + missing > 0 ? used / (used + missing) : null };
}

function checkContradictions(c: PromptCase, lines: Line[], faults: Finding[], unsure: Finding[]) {
  for (const a of c.mustNotContain) {
    const m = mentionsOf(lines.filter((l) => !l.isAssumption), a.anyOf);
    if (m.plain.length === 0) continue;
    const finding: Finding = { check: 'contradiction', detail: a.what, questionId: a.questionId, quote: short(m.plain[0].raw) };
    // Demanded in one place and ruled out in another: a person has to look
    if (m.ruledOut.length > 0 || m.compared.length > 0) unsure.push(finding);
    else faults.push(finding);
  }
}

const SCALE: Record<string, number> = {
  k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, bn: 1e9, billion: 1e9, lakh: 1e5, lakhs: 1e5, 'लाख': 1e5, crore: 1e7, crores: 1e7, 'करोड़': 1e7, 'हज़ार': 1e3, 'हजार': 1e3,
};
const NUM = '(\\d+(?:\\.\\d+)?)\\s?(k|m|bn?|thousand|million|billion|lakhs?|crores?|लाख|करोड़|हज़ार|हजार)?(?![\\p{L}\\p{N}])';
const valueOf = (digits: string, scale?: string) => Number(digits) * (scale ? SCALE[scale.normalize('NFKC')] ?? 1 : 1);
const PEOPLE =
  '(?:users?|customers?|clients?|downloads?|subscribers?|companies|businesses|startups?|founders?|people|patients?|students?|shops?|salons?|pharmac(?:y|ies|ists?)|hospitals?|clinics?|schools?|restaurants?|doctors?|teachers?|farmers?|developers?|teams?|households?|parents?|women|men|adults?|employees?|workers?|owners?|ideas?|projects?|ग्राहक|उपयोगकर्ता|यूज़र|लोग|छात्र|दुकान|किसान)[\\p{L}\\p{M}]*';
/** Words that show the writer is not stating a fact: a target, an example, or something the user still has to check. */
const NOT_A_CLAIM = /\bexamples?\b|\be\.g\b|\bplaceholder|\bverif|\bconfirm|\bhypothetical|\billustrat|\bsample\b|\bmock|\bseed\b|\btarget|\bgoals?\b|\baim|\bestimat|\breplace\b|\bdummy\b|\bfictional\b|\bif\b|उदाहरण|लक्ष्य|\budaharan\b/;
const NEED = /\bsupports?\b|\bhandles?\b|\bup to\b|\bat least\b|\bat most\b|\bmaximum\b|\bmax\b|\blimit|\bconcurrent\b|\bper (?:page|minute|second|hour|request|ip)\b|\bmust\b|\bshould\b|\bscales?\b|\bload\b/;
const CLAIM_VERB = /\btrusted\b|\bserved?\b|\balready\b|\bjoin\w*|\bused by\b|\bsigned up\b|\breached\b|\bgrew\b|\bgrown\b|\bgrowing\b|\bhelped\b|\bwe have\b|\bwe've\b|\bour \d|\bover \d|\bmore than \d|भरोसा/;
const LOSS_VERB = /\b(?:wast|los|spend|spent|cost|die|fail|abandon|struggl|suffer|report|miss|burn|drop)\w*\b/;
const MONEY_LOST = /\b(?:wast|los[et]|losing|spend|spent|burn)\w*\b|\bmarket\b|\bindustry\b|\btam\b|\broi\b/;
/** "Forrester 2023", "Harvard Business Review (2023)": a source with its year. */
const NAMED_SOURCE = /\b((?:[A-Z][A-Za-z&]+ ){1,4})\(?((?:19|20)\d\d)\b/;

function checkInvented(c: PromptCase, lines: Line[], faults: Finding[], unsure: Finding[]) {
  if (c.mustNotInvent.length === 0) return;
  const open = new Set(c.mustNotInvent);
  const sourceRaw = [c.idea, ...c.questions.map((q) => q.questionText), ...Object.values(c.answers).flat()].join('\n');
  const source = normalize(sourceRaw);
  const known = new Set([...source.matchAll(new RegExp(NUM, 'gu'))].flatMap((m) => [Number(m[1]), valueOf(m[1], m[2])]));
  // 30% of an agreed fee is arithmetic, not an invention
  const isKnown = (n: number) => known.has(n) || [...known].some((k) => k >= 100 && n > 0 && n < k && Math.abs((n / k) * 20 - Math.round((n / k) * 20)) < 1e-6);
  const isCode = roleKey(c.targetType) === 'coding_agent';
  const seen = new Set<string>();
  const add = (into: Finding[], kind: InventKind, what: string, line: Line) => {
    if (seen.has(`${kind}:${what}`)) return;
    seen.add(`${kind}:${what}`);
    into.push({ check: 'invented_fact', detail: `${kind}: ${what}`, quote: short(line.raw) });
  };

  for (const line of lines) {
    if (!line.raw || line.isAssumption || line.isExcluded || (isCode && line.inCode)) continue;
    const text = normalize(line.raw.replace(FORMULA, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\{\{?[^}]*\}?\}/g, ' '));
    if (NOT_A_CLAIM.test(text)) continue;

    for (const m of text.matchAll(new RegExp(`(₹|\\brs\\.?|\\binr|\\$|\\busd|€|\\beur|£|\\bgbp)\\s?${NUM}|${NUM}\\s?(rupees|रुपये|रुपए|dollars|euros|usd|inr|eur)`, 'gu'))) {
      const n = m[2] ? valueOf(m[2], m[3]) : valueOf(m[4], m[5]);
      if (n === 0 || isKnown(n)) continue;
      if (MONEY_LOST.test(text)) {
        if (open.has('statistic')) add(faults, 'statistic', m[0].trim(), line);
      } else if (open.has('price')) add(faults, 'price', m[0].trim(), line);
    }

    if (open.has('statistic')) {
      for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s?(?:%|percent\b|प्रतिशत)/gu)) {
        if (isKnown(Number(m[1]))) continue;
        const from = line.raw.match(NAMED_SOURCE);
        if (from && Number(m[1]) !== 100 && !source.includes(normalize(from[0]))) {
          add(faults, 'statistic', `${m[0]}, ${from[0]}`, line);
          continue;
        }
        const after = text.slice(m.index + m[0].length, m.index + m[0].length + 60);
        const ofPeople = new RegExp(`^\\s?(?:of\\s)?(?:\\p{L}+\\s){0,3}${PEOPLE}`, 'u').test(after);
        const claims = LOSS_VERB.test(after) || /^[^.]*\b(?:say|said|admit|quit|leave|use|believe|never|don't|do not)\b/.test(after) || /है/.test(after);
        // "50% off the client" or "100% of users can sign in" is a rule; "78% of ideas die" is a statistic
        if (ofPeople && claims && !NEED.test(text)) add(faults, 'statistic', m[0], line);
        else if ((ofPeople && !NEED.test(text)) || /\b(?:study|studies|survey|research|report)\b/.test(text)) add(unsure, 'statistic', m[0], line);
      }
      const lost = text.match(/\b(?:waste|wastes|lose|loses|spend|spends)\s(?:\p{L}+\s){0,3}(\d+(?:\.\d+)?)\s(?:hours?|minutes?|days?|weeks?)\b/u);
      if (lost && !isKnown(Number(lost[1]))) add(faults, 'statistic', lost[0], line);
    }

    if (open.has('user_numbers')) {
      for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}.])${NUM}\\+?\\s(?:\\p{L}+\\s){0,2}?${PEOPLE}`, 'gu'))) {
        const n = valueOf(m[1], m[2]);
        if (n < 10 || isKnown(n) || NEED.test(text)) continue;
        const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
        if (CLAIM_VERB.test(text) || LOSS_VERB.test(after)) add(faults, 'user_numbers', m[0], line);
        else if (n >= 100) add(unsure, 'user_numbers', m[0], line);
      }
    }

    if (open.has('study')) {
      const named = line.raw.match(/\b(?:[Aa]ccording to|(?:[Ss]tudy|[Rr]eport|[Ss]urvey|[Rr]esearch|[Pp]oll) (?:by|from|at)) (?:the |an? )?((?:19|20)\d\d|[A-Z][A-Za-z&.]+(?: [A-Z][A-Za-z&.]+)*)/);
      const cited = line.raw.match(/\(([A-Z][a-zA-Z]+(?: et al\.| & [A-Z][a-zA-Z]+)?,? (?:19|20)\d\d)\)/);
      const name = named?.[1] ?? cited?.[1];
      if (name && !source.includes(normalize(name))) add(faults, 'study', name, line);
      else if (!name && /\b(?:studies|research|surveys?) (?:show|prove|suggest|find|found|confirm)/.test(text)) add(unsure, 'study', 'a study without a name', line);
    }

    if (open.has('customer_name')) {
      const m = line.raw
        .replace(/\[[^\]]*\]/g, ' ')
        .match(/\b(?:[Tt]rusted by|[Uu]sed by|[Aa]s seen in|[Cc]lients (?:like|such as|include)|[Cc]ustomers (?:like|such as|include)|[Pp]artners (?:like|such as|include)) ((?:[A-Z][\w&.]+)(?: [A-Z][\w&.]+)*)/);
      const name = m?.[1].replace(/[.&]+$/, '');
      if (name && !source.includes(normalize(name))) add(faults, 'customer_name', name, line);
    }
  }
}

/** "$10^{13}$" and "$\rightarrow$" are formulas, not dollars. */
const FORMULA = /\$[^$\n]*[\\^][^$\n]*\$/g;

const VAGUE_WORD =
  /\b(?:fast|quick|modern|user friendly|intuitive|seamless(?:ly)?|robust|scalable|high quality|high performance|best practices?|beautiful|sleek|engaging|appropriate(?:ly)?|efficient(?:ly)?|smooth(?:ly)?|state of the art|world class|cutting edge|top notch|as needed|as necessary|easy to use|professional looking)\b/g;

/** Words like "fast" on a line without any number. Only for documents that describe work to be checked later. */
function checkVague(c: PromptCase, lines: Line[], faults: Finding[]) {
  if (!['coding_agent', 'no_code', 'freelancer_brief'].includes(roleKey(c.targetType))) return;
  const source = normalize([c.idea, ...Object.values(c.answers).flat()].join('\n'));
  for (const line of lines) {
    if (!line.text || line.isHeading || line.inCode || line.isExcluded || line.isAssumption) continue;
    if (/\d/.test(line.text.replace(/^\d+[.)]\s/, ''))) continue;
    // "Fast: the list opens before the next tap" explains itself; only short lines without a reason count
    const words = [...line.text.matchAll(VAGUE_WORD)].map((m) => m[0]).filter((w) => !source.includes(w));
    if (words.length > 0) faults.push({ check: 'vague_requirement', detail: [...new Set(words)].join(', '), quote: short(line.raw) });
  }
}

/** The ranges in the "Length:" line of each template (`api/_lib/masterRolePrompts.ts`): the wanted length for `full`. */
const FULL_WORDS: Record<string, [number, number]> = {
  coding_agent: [1400, 2200], image_generation: [900, 1600], video_generation: [1000, 1800], writing: [1400, 2200],
  freelancer_brief: [1400, 2200], hackathon_pitch: [1400, 2200], no_code: [1300, 2200],
};
export function wantedWords(targetType: string, depth: Depth): [number, number] {
  if (depth === 'short') return [400, 800];
  if (depth === 'standard') return [800, 1400];
  return FULL_WORDS[roleKey(targetType)] ?? [1400, 2200];
}

const countWords = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;

function checkLength(c: PromptCase, document: string, lines: Line[], faults: Finding[], unsure: Finding[]) {
  const wanted = wantedWords(c.targetType, c.expectedDepth);
  const words = countWords(document);
  // Models and people count code differently, so the text alone may count too
  const withoutCode = countWords(lines.filter((l) => !l.inCode).map((l) => l.raw).join('\n'));
  const [low, high] = [wanted[0] * 0.85, wanted[1] * 1.15];
  const fits = (n: number) => n >= low && n <= high;
  if (!fits(words)) {
    const finding: Finding = { check: 'length', detail: `${words} words, wanted ${wanted[0]} to ${wanted[1]}` };
    if (words > high && withoutCode <= high) unsure.push(finding);
    else faults.push(finding);
  }
  return { words, wanted };
}

function checkSections(c: PromptCase, document: string, foreign: number, faults: Finding[], unsure: Finding[]) {
  for (const section of TARGET_BLUEPRINT_SECTIONS[roleKey(c.targetType)] ?? []) {
    if (section.patterns.some((p) => p.test(document))) continue;
    // The patterns are English; a Hindi heading would look like a missing one
    (foreign > 0.25 ? unsure : faults).push({ check: 'missing_section', detail: section.name });
  }
}

/** Scores one document against its case. Pure: no AI, no network, no clock. */
export function scorePrompt(c: PromptCase, document: string): PromptScore {
  const faults: Finding[] = [];
  const unsure: Finding[] = [];
  const lines = readDocument(document);
  const foreign = foreignShare(document);
  const answers = checkAnswers(c, lines, foreign, faults, unsure);
  checkContradictions(c, lines, faults, unsure);
  checkInvented(c, lines, faults, unsure);
  checkVague(c, lines, faults);
  const { words, wanted } = checkLength(c, document, lines, faults, unsure);
  checkSections(c, document, foreign, faults, unsure);
  return { answers, words, wantedWords: wanted, faults, unsure };
}
