import { documentLines, readAssumptions, splitSections } from './documentSections.js';
import { findMissingSections, templateSections, type DocumentFault } from './documentRepair.js';
import { getUseCaseProfile } from './useCaseProfiles.js';

/**
 * Checks without AI whether a document uses the user's answers and invents nothing. In doubt a check stays silent:
 * a fault that is missed costs little, a repair of a good document costs time, money and sometimes good text.
 */

export interface CheckedQuestion {
  id: string;
  questionText: string;
  options?: string[];
}
export interface CheckedAnswer {
  questionId: string;
  value: string | string[];
}
export interface CheckInput {
  idea: string;
  /** The corrected "Here is what I understood" */
  understanding?: string;
  questions: CheckedQuestion[];
  answers: CheckedAnswer[];
  targetType: string;
}

// ---------------------------------------------------------------- names and numbers

/**
 * Names that exclude each other inside a group: who chose Drizzle did not choose Prisma. A name in no group (React,
 * TypeScript, Stripe …) can stand next to others, so it can be missing but never contradict.
 * Each name: how it is found in a text, in lower case.
 */
const GROUPS: Record<string, Record<string, RegExp>> = {
  orm: { 'Drizzle ORM': /\bdrizzle\b/, 'Prisma ORM': /\bprisma\b/, TypeORM: /\btypeorm\b/, Sequelize: /\bsequelize\b/, SQLAlchemy: /\bsqlalchemy\b/ },
  database: { PostgreSQL: /\b(?:postgres(?:ql)?|neon|supabase)\b/, MySQL: /\b(?:mysql|mariadb)\b/, MongoDB: /\bmongo(?:db|ose)?\b/, SQLite: /\bsqlite\b/, Firebase: /\b(?:firebase|firestore)\b/, DynamoDB: /\bdynamodb\b/ },
  webFramework: { 'Next.js': /\bnext\.?js\b|\bapp router\b/, Nuxt: /\bnuxt(?:\.?js)?\b/, SvelteKit: /\bsveltekit\b/, Remix: /\bremix\b(?! (?:the|a|of|it))/, Astro: /\bastro\b/, Angular: /\bangular\b/ },
  backend: { FastAPI: /\bfast ?api\b/, Django: /\bdjango\b/, Flask: /\bflask\b/, Express: /\bexpress(?:\.js)?\b/, NestJS: /\bnest\.?js\b/, Laravel: /\blaravel\b/, 'Ruby on Rails': /\b(?:ruby on )?rails\b/, 'Spring Boot': /\bspring boot\b/ },
  mobile: { 'React Native': /\breact native\b|\bexpo\b/, Flutter: /\bflutter\b/, SwiftUI: /\bswiftui\b/, 'Jetpack Compose': /\bjetpack compose\b/ },
  noCode: { Bubble: /\bbubble(?:\.io)?\b/, FlutterFlow: /\bflutterflow\b/, Webflow: /\bwebflow\b/, Softr: /\bsoftr\b/, Glide: /\bglide\b/, Adalo: /\badalo\b/, WordPress: /\bwordpress\b/, Wix: /\bwix\b/, Squarespace: /\bsquarespace\b/ },
  ratio: { '16:9': /\b16 ?[:x] ?9\b/, '9:16': /\b9 ?[:x] ?16\b/, '1:1': /\b1 ?: ?1\b/, '4:5': /\b4 ?: ?5\b/, '4:3': /\b4 ?: ?3\b/, '3:2': /\b3 ?: ?2\b/, '21:9': /\b21 ?: ?9\b/ },
};
const OTHER_NAMES: Record<string, RegExp> = {
  React: /\breact\b/, Vue: /\bvue(?:\.?js)?\b/, Svelte: /\bsvelte/, Vite: /\bvite\b/, TypeScript: /\btypescript\b|\btsx?\b|\.tsx?\b/, Python: /\bpython\b|\.py\b/, 'Node.js': /\bnode(?:\.?js)?\b/,
  Java: /\bjava\b/, Kotlin: /\bkotlin\b/, Swift: /\bswift\b/, Rust: /\brust\b/, PHP: /\bphp\b/, 'C#': /\bc#|\.net\b/, Golang: /\bgolang\b|\bgo (?:1\.\d+|service|server|module)/,
  Supabase: /\bsupabase\b/, Xano: /\bxano\b/, Airtable: /\bairtable\b/, Zapier: /\bzapier\b/, Stripe: /\bstripe\b/, Razorpay: /\brazorpay\b/, PayPal: /\bpaypal\b/, Shopify: /\bshopify\b/,
  WooCommerce: /\bwoo ?commerce\b/, WhatsApp: /\bwhats ?app\b/, Telegram: /\btelegram\b/, Slack: /\bslack\b/, Twilio: /\btwilio\b/, Redis: /\bredis\b/, Docker: /\bdocker/, Clerk: /\bclerk\b/, Auth0: /\bauth0\b/,
  Tailwind: /\btailwind/, Zod: /\bzod\b/, Unity: /\bunity\b/, Godot: /\bgodot\b/, 'Unreal Engine': /\bunreal\b/, Electron: /\belectron\b/, Tauri: /\btauri\b/,
};
interface Name {
  name: string;
  group?: string;
  found: RegExp;
}
const NAMES: Name[] = [
  ...Object.entries(GROUPS).flatMap(([group, names]) => Object.entries(names).map(([name, found]) => ({ name, group, found }))),
  ...Object.entries(OTHER_NAMES).map(([name, found]) => ({ name, found })),
];

const NEGATION =
  /\b(?:no(?!-)|not|never|none|nor|don'?t|doesn'?t|do not|must not|cannot|can't|won'?t|avoid\w*|without|instead|rather than|unlike|except|exclud\w*|forbid\w*|forbidden|prohibit\w*|ban(?:ned|s)?|reject\w*|alternativ\w*|optional\w*|later|future|out of scope|replac\w*|migrat\w*|legacy|formerly|if (?:you|the)|kein\w*|nicht|ohne|sin|nunca|evita\w*|sans|jamais|senza|sem|nahi|nahin|mat)\b|नहीं|बिना|मत /i;
const NEGATIVE_HEADING = /never|anti.?pattern|out of scope|not (?:included|allowed|do)|non.?goals?|forbid|prohibit|exclu|avoid|negative|alternativ|reject|pitfall|mistake|risk|don'?t|limits?\b|later|future|assumption|variation/i;

/** One kind of hyphen, without a change of length: some models write "2‑week" and "Next‑level" with special ones. */
const plainHyphens = (text: string): string => text.replace(/[\u2010-\u2015\u2212]/g, '-');

/** Digits of other scripts as 0-9, thousands separators gone: "१०", "1,000" and "1.000" are compared as 10 and 1000. */
const plainDigits = (text: string): string =>
  plainHyphens(text)
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/(?<![\d.,])(\d{1,3})((?:[,.]\d{2,3})+)(?![\d]|[.,]\d)/g, (all, first: string, rest: string) => (/^(?:[,.]\d{3})+$|^(?:,\d{2})*,\d{3}$/.test(rest) ? first + rest.replace(/[,.]/g, '') : all));

const numbersOf = (text: string): Set<string> => new Set((plainDigits(text).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(',', '.').replace(/^0+(?=\d)/, '')));

const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];

// ---------------------------------------------------------------- the document

interface CheckedLine {
  text: string;
  lower: string;
  inCode: boolean;
  /** Heading line of the section (level 1 or 2) */
  section: string;
  /** Says what not to do, what comes later or what was decided for the user */
  negative: boolean;
}

interface CheckedDocument {
  lower: string;
  numbers: Set<string>;
  lines: CheckedLine[];
  sections: Array<{ heading: string; text: string }>;
  english: boolean;
  latin: boolean;
}

const COMMON_ENGLISH = /^(?:the|and|of|to|a|in|for|is|with|that|on|as|by|or|each|every|must|use)$/;

function readDocument(original: string): CheckedDocument {
  const document = plainHyphens(original);
  const sections = splitSections(document).filter((s) => s.level <= 2);
  const lower = document.toLowerCase();
  const letters = document.match(/\p{L}/gu)?.length ?? 0;
  const latinLetters = document.match(/[a-z\u00c0-\u024f]/gi)?.length ?? 0;
  const words = lower.match(/[a-z]+/g) ?? [];

  let at = -1;
  let label = '';
  // The headings stay as they are written: a repair finds its section by them
  const headingAt = (i: number) => (i < 0 ? '' : original.slice(sections[i].start, sections[i].start + sections[i].heading.length));
  const lines = documentLines(document).map((l): CheckedLine => {
    while (at + 1 < sections.length && sections[at + 1].start <= l.start) {
      at++;
      label = '';
    }
    const text = l.text.slice(0, 2_000);
    // A sub-heading, a bold label or an introduction ("Never use:") speaks for the lines after it
    if (/^\s*(?:#{1,6}\s|\*\*[^*]{1,80}\*\*:?\s*$|[^|]{1,120}:\s*$|> *\*{0,2}assumptions)/i.test(text)) label = text;
    const heading = headingAt(at);
    return {
      text,
      lower: text.toLowerCase(),
      inCode: l.inCode,
      section: heading,
      negative: NEGATION.test(text) || NEGATIVE_HEADING.test(heading) || NEGATIVE_HEADING.test(label) || NEGATION.test(label),
    };
  });
  return {
    lower,
    numbers: numbersOf(document),
    lines,
    sections: sections.map((s, i) => ({ heading: headingAt(i), text: document.slice(s.start, s.end).toLowerCase() })),
    english: words.length > 0 && words.filter((w) => COMMON_ENGLISH.test(w)).length / words.length > 0.08,
    latin: letters > 0 && latinLetters / letters > 0.7,
  };
}

// ---------------------------------------------------------------- the answers

/** "Not sure, choose for me" and the usual ways to say it, also in other languages */
const LEFT_OPEN =
  /^\W*(?:(?:i(?:'?m| am)? )?not sure|(?:i )?don'?t know|no idea|unsure|no preference|(?:you|please) (?:choose|decide|pick)|(?:choose|decide|pick) for me|up to you|whatever|skip|egal|weiß nicht|(?:ich )?weiss nicht|keine ahnung|nicht sicher|no (?:lo )?sé|no estoy segur|je ne sais pas|pas sûr|não sei|non (?:lo )?so|pata nahi|pata nahin|nahi pata|aap (?:chun|decide|bata)|मुझे नहीं पता|पता नहीं|मालूम नहीं|निश्चित नहीं|आप (?:चुन|तय))/i;

export const isLeftOpen = (value: string | string[]): boolean => {
  const parts = (Array.isArray(value) ? value : [value]).map((v) => v.trim()).filter(Boolean);
  return parts.length === 0 || (parts.length === 1 && parts[0].length < 80 && LEFT_OPEN.test(parts[0]));
};

const textOf = (value: string | string[]): string => (Array.isArray(value) ? value.join('\n') : value);
/** What is said, without the examples and details in brackets */
const withoutBrackets = (text: string): string => text.replace(/\([^()]*\)/g, ' ');

/** Clauses in which a name or number is not a wish: "no Firebase", "maybe Stripe", "Stripe or PayPal" */
const UNCERTAIN = /\b(?:or|maybe|perhaps|possibly|e\.?g\.?|for example|such as|like|similar|currently|already|moving from|switch\w* from|if possible)\b/i;

function namesIn(text: string): { wanted: Name[]; refused: Name[] } {
  const wanted: Name[] = [];
  const refused: Name[] = [];
  for (const clause of withoutBrackets(plainHyphens(text)).split(/[\n;]|[.,!?](?=\s|$)|\bbut\b/i)) {
    const lower = clause.toLowerCase();
    const found = NAMES.filter((n) => n.found.test(lower));
    if (!found.length) continue;
    // "no-code" refuses nothing
    if (/\b(?:no(?!-)|not|never|without|avoid|don'?t)\b/i.test(clause)) refused.push(...found);
    else if (!UNCERTAIN.test(clause)) wanted.push(...found);
  }
  return { wanted, refused: refused.filter((r) => !wanted.includes(r)) };
}

const UNIT_SECONDS: Record<string, number> = { second: 1, minute: 60, hour: 3_600, day: 86_400, week: 604_800 };
/** Numbers that say something only together with their unit; versions, sizes and lens values are left alone. */
const MEASURE = /(\d+(?:[.,]\d+)?)\s*[-–]?\s*(%|percent|(?:second|minute|hour|day|week)s?|words?|scenes?|slides?|pages?)(?![\p{L}])/giu;
const MONEY = /(?:[$€£₹]|\b(?:usd|eur|gbp|inr|rs\.?)\s?)(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s?(?:[$€£₹]|(?:usd|eur|gbp|inr|dollars?|euros?|pounds?|rupees?)\b)/gi;

/** The other ways to write the same length of time: 2 weeks = 14 days, 30 seconds = 0:30 */
function measureInDocument(value: number, unit: string, doc: CheckedDocument): boolean {
  const forms = new Set([value]);
  const seconds = UNIT_SECONDS[unit] ? value * UNIT_SECONDS[unit] : 0;
  if (seconds) for (const s of Object.values(UNIT_SECONDS)) if (seconds % s === 0) forms.add(seconds / s);
  if (unit === 'week') forms.add(value * 5);
  return [...forms].some((n) => doc.numbers.has(String(n)) || (n <= 12 && new RegExp(`\\b${NUMBER_WORDS[n]}\\b`).test(doc.lower)));
}

/** Measures and amounts of an answer that are not in the document. A long free text also tells background: silent. */
function missingNumbers(text: string, doc: CheckedDocument): string[] {
  const plain = plainDigits(text);
  const missing: string[] = [];
  for (const m of plain.matchAll(MONEY)) if (!doc.numbers.has(String(Number((m[1] ?? m[2]).replace(',', '.'))))) missing.push(m[0].trim());
  if (text.length <= 120 && !UNCERTAIN.test(withoutBrackets(text))) {
    for (const m of plain.matchAll(MEASURE)) {
      const value = Number(m[1].replace(',', '.'));
      if (!measureInDocument(value, m[2].toLowerCase().replace(/s$/, ''), doc)) missing.push(m[0].trim());
    }
  }
  return missing;
}

const STOP_WORDS = new Set('about after also and are for from have into its just like more must not only our out she that the their them then they this very want what when which will with without you your'.split(' '));
const contentWords = (text: string): string[] => [...new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((w) => !STOP_WORDS.has(w)).map((w) => w.replace(/(?:ing|ed|es|s)$/, '')))];

export type AnswerState = 'used' | 'missing' | 'unsure' | 'open';
export interface AnswerUse {
  questionId: string;
  state: AnswerState;
  /** What of the answer is not in the document, only with 'missing' */
  missing?: string[];
}

/** For each answer: is it in the document? `open`: the user left the decision to Bedrock. */
export function checkAnswers(document: string, input: CheckInput): AnswerUse[] {
  return answerUses(readDocument(document), input);
}

function answerUses(doc: CheckedDocument, input: CheckInput): AnswerUse[] {
  const given = input.answers.filter((a) => !isLeftOpen(a.value));
  const open = [
    ...input.questions.filter((q) => q.questionText && !given.some((a) => a.questionId === q.id)).map((q) => q.id),
    ...input.answers.filter((a) => isLeftOpen(a.value) && !input.questions.some((q) => q.id === a.questionId)).map((a) => a.questionId),
  ];
  const wantedBy = new Map(given.map((a) => [a, namesIn(textOf(a.value)).wanted]));

  const uses = given.map((a, i): AnswerUse => {
    const text = textOf(a.value);
    const wanted = wantedBy.get(a)!;
    // A later answer that names something else of the same kind wins, so the earlier one may be gone
    const overruled = (n: Name) => n.group && given.some((b, j) => j > i && wantedBy.get(b)!.some((m) => m.group === n.group && m !== n));
    // "Webflow + Wized / Xano" and two of a kind in one answer are alternatives: one of them is enough
    const alternative = (n: Name) => n.group && wanted.some((m) => m !== n && m.group === n.group && m.found.test(doc.lower));
    const gone = wanted.filter((n) => !n.found.test(doc.lower) && !overruled(n) && !alternative(n)).map((n) => n.name);
    const missing = [...gone, ...missingNumbers(text, doc)];
    if (missing.length) return doc.latin ? { questionId: a.questionId, state: 'missing', missing } : { questionId: a.questionId, state: 'unsure' };
    if (wanted.length || doc.lower.includes(text.trim().toLowerCase())) return { questionId: a.questionId, state: 'used' };
    const words = contentWords(withoutBrackets(text));
    const share = words.length ? words.filter((w) => doc.lower.includes(w)).length / words.length : 0;
    return { questionId: a.questionId, state: words.length >= 2 && share >= 0.7 ? 'used' : 'unsure' };
  });
  return [...uses, ...open.map((questionId): AnswerUse => ({ questionId, state: 'open' }))];
}

// ---------------------------------------------------------------- faults

/** The section that is most about these words; the first numbered section when none stands out. */
function sectionAbout(doc: CheckedDocument, text: string, targetType: string): string {
  const words = contentWords(text);
  const numbered = doc.sections.filter((s) => s.heading.startsWith('## '));
  let best = { heading: (numbered[0] ?? doc.sections[0])?.heading ?? templateSections(targetType)[0]?.heading ?? '', score: 0 };
  for (const s of numbered) {
    const heading = s.heading.toLowerCase();
    const score = words.reduce((sum, w) => sum + (heading.includes(w) ? 3 : s.text.includes(w) ? 1 : 0), 0);
    if (score > best.score) best = { heading: s.heading, score };
  }
  return best.heading;
}

const affirmed = (doc: CheckedDocument, found: RegExp): CheckedLine[] => doc.lines.filter((l) => !l.negative && found.test(l.lower) && !/\b(?:tests?|mock\w*|example|e\.g\.)\b/.test(l.lower));

const optionsOf = (question: CheckedQuestion | undefined, id: string, targetType: string): string[] =>
  question?.options?.length ? question.options : (getUseCaseProfile(targetType).fallbackQuestions.find((q) => q.id === id && (!question || q.questionText === question.questionText))?.options ?? []);

/** An alternative that the user did not choose, or refused, and that the document recommends. */
function findContradictions(doc: CheckedDocument, uses: AnswerUse[], input: CheckInput): DocumentFault[] {
  const everything = `${input.idea}\n${input.understanding ?? ''}\n${input.answers.map((a) => textOf(a.value)).join('\n')}`;
  const said = everything.toLowerCase();
  const faults: DocumentFault[] = [];
  const add = (questionId: string, lines: CheckedLine[], detail: string) => {
    const counts = new Map<string, number>();
    for (const l of lines) counts.set(l.section, (counts.get(l.section) ?? 0) + 1);
    const [section] = [...counts].sort((a, b) => b[1] - a[1])[0];
    if (section && !faults.some((f) => f.questionId === questionId)) faults.push({ check: 'contradiction', section, questionId, detail });
  };

  for (const answer of input.answers) {
    if (isLeftOpen(answer.value)) continue;
    const text = textOf(answer.value);
    const { wanted, refused } = namesIn(text);
    for (const n of refused) {
      const lines = affirmed(doc, n.found);
      if (doc.english && lines.length >= 2) add(answer.questionId, lines, `The user refused ${n.name} ("${text}"), but the section uses it.`);
    }
    // Several choices are no "either … or"
    if (Array.isArray(answer.value) && answer.value.length > 1) continue;

    const question = input.questions.find((q) => q.id === answer.questionId);
    const options = optionsOf(question, answer.questionId, input.targetType).filter((o) => o.trim().toLowerCase() !== text.trim().toLowerCase());
    const use = uses.find((u) => u.questionId === answer.questionId);
    for (const option of options) {
      for (const other of namesIn(option).wanted) {
        const chosen = wanted.find((n) => n.group && n.group === other.group);
        // Only where the user chose something else of the same kind, and never named this one anywhere
        if (!chosen || chosen === other || other.found.test(said)) continue;
        const lines = affirmed(doc, other.found);
        const chosenIsGone = !chosen.found.test(doc.lower);
        if (chosenIsGone ? lines.length >= 1 : other.group !== 'ratio' && doc.english && lines.length >= 3) {
          add(answer.questionId, lines, `The user chose "${text}", not ${other.name}. The section recommends ${other.name}.`);
        }
      }
      // An option without a known name: only when its exact words are there and the chosen ones are not
      const phrase = option.trim().toLowerCase();
      if (use?.state !== 'used' && !namesIn(option).wanted.length && /\S\s+\S/.test(phrase) && phrase.length >= 10 && !isLeftOpen(option) && !said.includes(phrase)) {
        const lines = doc.lines.filter((l) => !l.negative && l.lower.includes(phrase));
        if (lines.length) add(answer.questionId, lines, `The user chose "${text}", not "${option}". The section says "${option}".`);
      }
    }
  }
  return faults;
}

/** A goal, a limit, an example or a field to fill in is no claim about the world. */
const NO_CLAIM =
  /\b(?:target\w*|goals?|aim\w*|objective|kpis?|metric\w*|up to|at least|at most|under|below|less than|fewer than|more than \d+ (?:lines|words)|max(?:imum)?|min(?:imum)?|limit\w*|threshold|budget|cap(?:ped)?|concurrent|simultaneous|per (?:page|request|minute|second|day)|support\w*|handle\w*|scale\w*|e\.g\.|for example|example|sample|placeholder|seed\w*|mock\w*|test\w*|assum\w*|estimat\w*|if|should|must|verify|to be confirmed|tbd|hypothe\w*|deposit|upfront|milestone|late fee|penalty|revision)\b|≤|≥|<|>/i;
const CLAIMED_PEOPLE =
  /\b(?:already|currently|today|trusted by|used by|loved by|serv(?:e|es|ing)|reach(?:ed|es)?|grew to|signed up|onboarded|has|have|with over|more than|over)\b[^.|\n]{0,40}?\b(\d+(?:[.,]\d+)?)\s?(?:k|m|million|thousand|\+)?\+?\s+(?:\w+\s){0,2}?(?:users|customers|clients|subscribers|downloads|members|patients|farmers|companies|businesses|teams)\b/gi;
const CLAIMED_SHARE = /(\d+(?:[.,]\d+)?)\s?(?:%|percent)\s(?:of\s(?:all\s|the\s|our\s)?(?:\w+\s){0,2}?(?:users|people|customers|clients|companies|businesses|patients|farmers|developers|teams|adults|students|workers|employees|households|respondents|readers)|(?:market|growth|increase|decrease|drop|rise|higher|lower|faster|cheaper|more likely)\b)/gi;
const CLAIMED_STUDY = /\b(?:according to|(?:study|survey|report|research)\b[^.|\n]{0,60}?\b(?:found|shows?|showed|proves?|reveals?|by|from))[^.|\n]{0,80}?\b(\d+(?:[.,]\d+)?)/gi;
/** Tens of millions of people are a claim, also without "already" or "trusted by" */
const CLAIMED_CROWD = /\b(\d+(?:[.,]\d+)?)\s?(?:million|billion|crore|lakh)\s+(?:\w+\s){0,2}?(?:users|people|customers|clients|patients|farmers|businesses|companies|developers|students|households)\b/gi;
const CLAIMED_MONEY = new RegExp(`(?:${MONEY.source})\\s?(?:k\\b|m\\b|b\\b|bn\\b|million|billion|trillion|crore|lakh)?`, 'gi');
const MAGNITUDE = /(?:million|billion|trillion|crore|lakh|bn|(?<=[\d\s])[kmb])$/i;

/** Numbers about the real world that the user did not give. Versions, ports, times and sizes are not among them. */
function findInventedFacts(doc: CheckedDocument, input: CheckInput): DocumentFault[] {
  const known = `${input.idea}\n${input.understanding ?? ''}\n${input.answers.map((a) => textOf(a.value)).join('\n')}\n${input.questions.map((q) => q.questionText).join('\n')}`;
  const given = numbersOf(known);
  const knownMagnitude = /\d\s?(?:k|m|b|bn|million|billion|trillion|crore|lakh)\b/i.test(known);
  // Shares and sums of an amount the user gave are calculated, not invented
  const gaveMoney = [...plainDigits(known).matchAll(MONEY)].length > 0;
  const faults = new Map<string, string[]>();
  for (const l of doc.lines) {
    if (l.inCode || l.negative || !/\d/.test(l.text)) continue;
    // Bracketed fields are for the user to fill in; `$1` is code, `$125/hour` is a price
    const text = plainDigits(l.text)
      .replace(/^[\s>]+|<[^<>]{1,40}>|\[[^\]]*\]/g, ' ')
      .replace(/`([^`]*)`/g, (_, code: string) => (/^[$€£₹]\d{2,}(?:\/\w+)?$/.test(code) ? code : ' '));
    if (NO_CLAIM.test(text)) continue;
    const claims = [CLAIMED_PEOPLE, CLAIMED_CROWD, CLAIMED_SHARE, CLAIMED_STUDY, ...(gaveMoney ? [] : [CLAIMED_MONEY])].flatMap((re) => [...text.matchAll(re)]);
    for (const m of claims) {
      const number = String(Number((m[1] ?? m[2]).replace(',', '.')));
      // "$2B" is not known because a "2" stands somewhere in the answers
      if (number === '0' || (given.has(number) && (knownMagnitude || !MAGNITUDE.test(m[0].trim())))) continue;
      faults.set(l.section, [...(faults.get(l.section) ?? []), m[0].trim()]);
    }
  }
  return [...faults]
    .filter(([section]) => section)
    .map(([section, claims]) => ({
      check: 'invented_fact',
      section,
      detail: `The user did not give these facts: ${[...new Set(claims)].slice(0, 8).map((c) => `"${c.slice(0, 120)}"`).join(', ')}. Replace each with a bracketed field, or remove it.`,
    }));
}

/** Answers that are missing, and decisions the user left open that are listed nowhere. */
function findUnusedAnswers(doc: CheckedDocument, document: string, uses: AnswerUse[], input: CheckInput): DocumentFault[] {
  const questionText = (id: string) => input.questions.find((q) => q.id === id)?.questionText || id;
  const faults = uses
    .filter((u) => u.state === 'missing')
    .map((u): DocumentFault => {
      const answer = textOf(input.answers.find((a) => a.questionId === u.questionId)!.value);
      return {
        check: 'answer_used',
        section: sectionAbout(doc, `${questionText(u.questionId)} ${answer}`, input.targetType),
        questionId: u.questionId,
        detail: `The user answered "${answer.slice(0, 600)}" to the question "${questionText(u.questionId).slice(0, 300)}". Not in the document: ${u.missing!.join(', ')}. Write it in here.`,
      };
    });
  const open = uses.filter((u) => u.state === 'open');
  const top = doc.sections[0]?.heading;
  if (open.length && top && doc.english && !readAssumptions(document).length) {
    faults.push({
      check: 'answer_used',
      section: top,
      questionId: open[0].questionId,
      detail: `The user left these decisions to you: ${open.slice(0, 6).map((u) => `"${questionText(u.questionId).slice(0, 200)}"`).join(', ')}. The note that starts with "> Assumptions:" must list what the document decided for each, one line each, with the reason.`,
    });
  }
  return faults;
}

/** Every fault that is worth a repair, as `improveDocument` needs them. */
export function checkDocument(document: string, input: CheckInput): DocumentFault[] {
  const doc = readDocument(document);
  const uses = answerUses(doc, input);
  const contradictions = findContradictions(doc, uses, input);
  // The same answer is reported once: where the wrong choice stands
  const unused = findUnusedAnswers(doc, document, uses, input).filter((f) => !contradictions.some((c) => c.questionId === f.questionId));
  return [...contradictions, ...findInventedFacts(doc, input), ...unused, ...findMissingSections(document, input.targetType)];
}

const VAGUE = /\b(?:fast|quick(?:ly)?|modern|user.friendly|intuitive|scalable|secure|robust|high.quality|engaging|professional|seamless(?:ly)?|efficient(?:ly)?|performant|responsive|clean)\b/gi;

/** Requirements with a word nobody can check. Only for Security's score: it starts no repair and is not sent to clients. */
export function findVagueRequirements(document: string): Array<{ section: string; words: string[] }> {
  return readDocument(document)
    .lines.filter((l) => !l.negative && /\b(?:must|shall|should|needs? to|has to|ensure|make sure)\b/i.test(l.text) && !/\d/.test(l.text))
    .map((l) => ({ section: l.section, words: [...new Set((l.lower.match(VAGUE) ?? []))] }))
    .filter((v) => v.words.length > 0);
}
