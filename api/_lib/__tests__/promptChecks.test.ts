import { describe, expect, it } from 'vitest';
import { checkAnswers, checkDocument, findVagueRequirements, isLeftOpen, type CheckInput } from '../promptChecks.js';
import { getUseCaseProfile } from '../useCaseProfiles.js';
import { ALL_TYPES, goodDocument } from './goodDocument.js';

const STACK = {
  id: 'tech_stack',
  questionText: 'Which framework?',
  options: ['Next.js 16 App Router + Server Actions + Drizzle ORM', 'Python / FastAPI / Pydantic AI Agents', 'React 19 / Vite'],
};
const ORM = { id: 'orm', questionText: 'Which database access?', options: ['PostgreSQL + Prisma ORM', 'PostgreSQL + Drizzle ORM', 'In-memory SQLite'] };
const input = (answers: Record<string, string | string[]>, more: Partial<CheckInput> = {}): CheckInput => ({
  idea: 'a booking app for my salon',
  questions: [STACK, ORM].filter((q) => q.id in answers),
  answers: Object.entries(answers).map(([questionId, value]) => ({ questionId, value })),
  targetType: 'coding_agent',
  ...more,
});
const doc = (...lines: string[]) =>
  `# Salon - Rulebook\n> Assumptions: The app has one location, because the user named one salon.\n\n## 1. Topology\nThe app is for the owner of the salon and for the customers. It is built with the parts that are listed here.\n${lines.join('\n')}\n\n## 2. Rules\nEach page of the app is on the server and must use the data of the salon.\n`;
const answerFaults = (document: string, i: CheckInput) => checkDocument(document, i).filter((f) => f.check !== 'missing_section');

describe('answers', () => {
  it('a chosen name that is not in the document is missing, with the names that are gone', () => {
    const i = input({ orm: 'PostgreSQL + Drizzle ORM' });
    expect(checkAnswers(doc('Data: Postgres with Drizzle.'), i)).toEqual([{ questionId: 'orm', state: 'used' }]);
    expect(checkAnswers(doc('Data: Postgres.'), i)).toEqual([{ questionId: 'orm', state: 'missing', missing: ['Drizzle ORM'] }]);
    expect(answerFaults(doc('Data: Postgres.'), i)).toMatchObject([{ check: 'answer_used', questionId: 'orm' }]);
  });

  it.each([
    ['2-Week Sprint (50% upfront, 50% on delivery)', 'The work takes 14 days. Payment: 50% at the start, 50% at the end.', true],
    ['2-Week Sprint (50% upfront, 50% on delivery)', 'The work takes two weeks, half of the fee first.', false],
    ['2-week sprint', 'Ten working days.', true],
    ['30 seconds', 'Clip from 0:00 to 0:30.', true],
    ['1,500 words', 'Length: 1500 words.', true],
    ['1.500 words', 'Length: 1,500 words.', true],
    ['The fee is ₹50,000', 'Fee: 50000 rupees.', true],
    ['The fee is ₹50,000', 'Fee: to be agreed.', false],
    ['10-second clip, 16:9', '0:00-0:10, ratio 16 : 9.', true],
    ['10-second clip, 16:9', 'Ten seconds, wide.', false],
    ['three scenes, 5 minutes', 'Three scenes in five minutes.', true],
  ])('numbers with a unit: "%s" in "%s": %s', (answer, text, used) => {
    expect(checkAnswers(doc(text), input({ q: answer }))[0].state !== 'missing').toBe(used);
  });

  it('in doubt it stays silent', () => {
    for (const answer of [
      'Clients see their next visit and can move it', // free text, other words
      'maybe Stripe or PayPal',
      'like Airbnb, we use Slack for example',
      'We opened the salon 12 years ago with a lot of hope, and since then we have had more and more people every single year, so the phone rings all day.',
      'ग्राहक अपना समय चुन सकते हैं', 'Los clientes eligen la hora', 'customer apna time choose kare',
      'React 19 / Vite', // versions are no requirement
    ]) {
      expect(answerFaults(doc('It is made with React and Vite, and a customer picks a time.'), input({ q: answer })), answer).toEqual([]);
    }
    // Hindi document: names may be written in another script
    expect(answerFaults('# सैलून\n## १. ढांचा\nयह ऐप सैलून के ग्राहकों के लिए है। डेटा पोस्टग्रेस में रहता है और ड्रिज़ल से पढ़ा जाता है।\n## २. नियम\nहर पेज सर्वर पर है।', input({ orm: 'PostgreSQL + Drizzle ORM' }))).toEqual([]);
  });

  it('a later answer wins over an earlier one of the same kind', () => {
    const i = input({ tech_stack: STACK.options[0], orm: 'PostgreSQL + Prisma ORM' });
    expect(answerFaults(doc('Next.js, Postgres and Prisma.'), i)).toEqual([]);
  });
});

describe('contradictions', () => {
  const chosen = input({ orm: 'PostgreSQL + Drizzle ORM' });
  it('an option that was not chosen and is recommended', () => {
    const faults = answerFaults(doc('- Data: PostgreSQL with Prisma.', '- Run `prisma migrate dev`.'), chosen);
    expect(faults).toEqual([{ check: 'contradiction', section: '## 1. Topology', questionId: 'orm', detail: expect.stringContaining('not Prisma ORM') }]);
  });
  it('is fine in a "never" list, out of scope, as an assumption, or in a comparison', () => {
    for (const line of ['Never use Prisma.', 'Drizzle instead of Prisma.', '**Never do this:**\n- Prisma\n- Prisma again\n- raw Prisma', '### Out of scope\nPrisma\nPrisma Studio\nPrisma client', 'Alternatives: Prisma']) {
      expect(answerFaults(doc('PostgreSQL with Drizzle.', line), chosen), line).toEqual([]);
    }
  });
  it('is fine when the user named it somewhere, or chose several', () => {
    expect(answerFaults(doc('PostgreSQL with Prisma and Drizzle.', 'Prisma', 'Prisma', 'Prisma'), { ...chosen, idea: 'move my app from Prisma' })).toEqual([]);
    expect(answerFaults(doc('PostgreSQL, Drizzle.', 'SQLite', 'SQLite', 'SQLite'), input({ orm: ['PostgreSQL + Drizzle ORM', 'none'] }))).toEqual([]);
  });
  it('a name the user refused', () => {
    expect(answerFaults(doc('Firebase stores the data.', 'Log in with Firebase.'), input({ q: 'no Firebase please' }))).toMatchObject([{ check: 'contradiction' }]);
    // "no-code" refuses nothing
    expect(answerFaults(doc('Xano stores the data.', 'Log in with Xano.'), input({ q: 'Xano or another no-code backend' }))).toEqual([]);
  });
  it('an option without a known name, only with its exact words', () => {
    const login = { id: 'login', questionText: 'How do people sign in?', options: ['Email and password', 'A link by email', 'Not sure, choose for me'] };
    const i = input({ login: 'A link by email' }, { questions: [login] });
    expect(answerFaults(doc('People sign in with email and password.'), i)).toMatchObject([{ check: 'contradiction', questionId: 'login' }]);
    expect(answerFaults(doc('People get a magic link in their inbox.'), i)).toEqual([]);
  });
});

describe('open questions', () => {
  it.each(['', '  ', 'Not sure, choose for me', "I don't know", 'you decide', 'पता नहीं, आप चुनें', 'No sé, elige tú', 'Weiß nicht, entscheide du', 'pata nahi, aap decide karo'])('"%s" is a decision for Bedrock', (value) =>
    expect(isLeftOpen(value)).toBe(true));
  it.each(['Not sure customers will pay online, so also cash', 'email', ['a', 'b']])('"%s" is an answer', (value) => expect(isLeftOpen(value.length > 40 ? `${value} and many other things that are explained here in detail` : value)).toBe(false));

  it('must be listed under Assumptions, also when the question was skipped', () => {
    const noNote = doc('Postgres.').replace(/^> .*\n/m, '');
    for (const i of [input({ orm: 'Not sure, choose for me' }), input({}, { questions: [ORM] })]) {
      expect(answerFaults(doc('Postgres.'), i)).toEqual([]);
      expect(answerFaults(noNote, i)).toMatchObject([{ check: 'answer_used', section: '# Salon - Rulebook', questionId: 'orm' }]);
    }
    expect(answerFaults(noNote, input({}))).toEqual([]);
  });
});

describe('invented facts', () => {
  const facts = (line: string, more: Partial<CheckInput> = {}) => checkDocument(doc(line), input({}, more)).filter((f) => f.check === 'invented_fact');
  it.each([
    'Change requests cost $150 per hour.', 'Change requests cost `$125/hour`.', 'A $2B market.', '80% of salon owners lose customers, so 80% of customers leave.', 'Trusted by 12,000 customers.',
    'Over 5 million people book by phone.', 'According to a 2023 survey, 61 owners agree.', '> Hook: 500 million people wait on the phone.', 'Fee: 900 euros', '₹40,000 per month',
  ])('%s', (line) => expect(facts(line)).toHaveLength(1));

  it.each([
    'The page loads in 200 ms.', 'React 19, Node 24, port 5432, 35mm lens, 1080p.', 'Goal: 80% of users finish the booking.', 'The server handles 10,000 concurrent users.', 'Fee: [AMOUNT, e.g. $150] per hour.',
    'At most 100 customers per page.', 'Test coverage of 80%.', '`WHERE id = $1`', '```ts\nconst price = "$25"; // trusted by 900 customers\n```', '20% negative space, 50% opacity', '50% deposit, 50% on delivery', 'Never write "trusted by 900 customers".',
    'Users have 3 roles.', 'Use it if it has over 500 customers.', '$0 at the start',
  ])('is silent: %s', (line) => expect(facts(line)).toEqual([]));

  it('numbers of the user are facts, and shares of their price are calculated', () => {
    expect(facts('Trusted by 1,200 customers. Fee $2,000, first part $600.', { idea: 'salon with 1200 customers, budget is 2000 dollars' })).toEqual([]);
    expect(facts('Trusted by 1200 customers.', { idea: 'सैलून, १२०० ग्राहक' })).toEqual([]);
    // a 2 in the idea does not make "$2B" known
    expect(facts('A $2B market.', { idea: 'salon with 2 stylists' })).toHaveLength(1);
  });
});

describe('complete documents', () => {
  it.each(ALL_TYPES)('%s: no fault, whatever language the answers have', (type) => {
    const { fallbackQuestions } = getUseCaseProfile(type);
    const questions = fallbackQuestions.map(({ id, questionText, options }) => ({ id, questionText, options }));
    for (const value of ['Not sure, choose for me', 'ग्राहक और मालिक', 'jo sabse aasan ho']) {
      const answers = questions.map((q) => ({ questionId: q.id, value }));
      expect(checkDocument(goodDocument(type, 'One location, because the user named one salon.'), { idea: 'salon', questions, answers, targetType: type }), value).toEqual([]);
    }
  });
});

it('vague words are listed for the score only', () => {
  const d = doc('The page must be fast and modern.', 'The page must load fast, in 200 ms.', 'A fast car.');
  expect(findVagueRequirements(d)).toEqual([{ section: '## 1. Topology', words: ['fast', 'modern'] }]);
  expect(checkDocument(d, input({})).map((f) => f.check)).not.toContain('vague_requirement');
});

it('long and strange texts are quick', () => {
  const texts = ['$1,111,111'.repeat(10_000), 'over '.repeat(20_000), 'study by '.repeat(12_000), '1,111.'.repeat(16_000), '('.repeat(100_000), 'no sure '.repeat(12_000), '9 % '.repeat(25_000), 'has 1 million a b '.repeat(6_000), `${'a study found that\n'.repeat(5_000)}`];
  for (const t of texts) {
    const started = performance.now();
    checkDocument(`# T\n## 1. A\n${t}`, input({ orm: 'PostgreSQL + Drizzle ORM', q: t.slice(0, 5_000) }));
    expect(performance.now() - started, t.slice(0, 20)).toBeLessThan(1_500);
  }
});
