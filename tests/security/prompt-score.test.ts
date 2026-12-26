import { describe, expect, it } from 'vitest';
import { PRACTICE_CASES, expandCase } from './prompt-cases.js';
import { normalize, scorePrompt, wantedWords, type CheckName, type PromptCase, type PromptScore } from './prompt-score.js';

// The score decides whether a change to the prompts was an improvement. A wrong alarm here sends people after faults
// that do not exist, so most of these tests are about staying silent.

const byId = (id: string) => PRACTICE_CASES.find((c) => c.id === id) as PromptCase;
const details = (s: PromptScore, check: CheckName, from: 'faults' | 'unsure' = 'faults') => s[from].filter((f) => f.check === check).map((f) => f.detail);

const salon = byId('coding-normal-1');
const GOOD = `# Salon booking website

## 1. Role definition
You are a principal software engineer who builds a booking website for a hair salon with three stylists.

## 2. Master system prompt
<directives>
- A customer picks a stylist, then a free time. One appointment takes 45 minutes.
- Sign-in: email and password only. No Google login, no phone code.
- Customers pay in the salon. No online payment, no checkout page.
</directives>
<negative_constraints>
- Stripe, PayPal or any other payment provider
- "any" types
</negative_constraints>

## 3. File structure
app/, lib/, tests/

## 4. Schema contracts
stylists(id, name), appointments(id, stylist_id, starts_at)

## 5. Verification checklist
- Two customers who take the same time at the same moment: exactly one booking exists afterwards.
- The booking list opens in under 2 seconds with 500 appointments.

## Assumptions
- PostgreSQL, because appointments and stylists belong together.
- The salon has about 200 customers.
- Sign in with Google could be added later.
`;

describe('a good document', () => {
  const s = scorePrompt(salon, GOOD);
  it('uses every answer and has no fault except its length', () => {
    expect(s.answers).toMatchObject({ missing: 0, unsure: 0, share: 1 });
    expect(s.faults.filter((f) => f.check !== 'length')).toEqual([]);
    expect(s.unsure.filter((f) => f.check !== 'length')).toEqual([]);
  });
  it('is short, and that is reported with the numbers', () => {
    expect(details(s, 'length')[0]).toMatch(/^\d+ words, wanted 800 to 1400$/);
  });
});

describe('answers', () => {
  it('a missing answer is a fault that names the question', () => {
    const s = scorePrompt(salon, GOOD.replace(' One appointment takes 45 minutes.', ''));
    expect(s.faults).toContainEqual({ check: 'answer_used', detail: '45 minutes', questionId: 'q3' });
    expect(s.answers.missing).toBe(1);
    expect(s.answers.share).toBeCloseTo(5 / 6);
  });
  it.each([
    ['number as a word', 'with three stylists', 'with 3 stylists'],
    ['bold and capitals', 'email and password only', '**Email** and **Password** ONLY'],
    ['hyphen', '45 minutes', '45-minute slots'],
    ['non-breaking hyphen', '45 minutes', '45\u2011minute slots'],
  ])('other spelling: %s', (_name, from, to) => {
    const s = scorePrompt(salon, GOOD.replace(from, to));
    expect(details(s, 'answer_used')).toEqual([]);
  });
  it('an answer in other words is unsure, not missing', () => {
    const c: PromptCase = { ...salon, mustContain: [{ questionId: 'q1', fact: 'call back', anyOf: ['manager telephones customer tomorrow'] }] };
    const s = scorePrompt(c, 'The manager telephones each customer the next day.');
    expect(details(s, 'answer_used')).toEqual([]);
    expect(details(s, 'answer_used', 'unsure')).toEqual(['call back']);
    expect(s.answers.share).toBeNull();
  });
  it('a tone that is not named is unsure, not missing', () => {
    const s = scorePrompt(byId('writing-normal-1'), 'Our bakery is closed for renovation from 4 to 18 January. Order by phone, we deliver on Saturdays.');
    expect(details(s, 'answer_used')).not.toContain('warm');
    expect(details(s, 'answer_used', 'unsure')).toContain('warm');
  });
  it('"no payment" only counts when the document rules it out', () => {
    const s = scorePrompt(salon, 'Three stylists, 45 minutes, email and password. Customers use the checkout.');
    expect(details(s, 'answer_used')).not.toContain('no online payment');
    expect(details(s, 'answer_used', 'unsure')).toContain('no online payment');
  });
});

describe('contradictions', () => {
  const withLine = (line: string) => scorePrompt(salon, GOOD.replace('No Google login, no phone code.', line));
  it('a choice the user did not make is a fault with the line it stands in', () => {
    const f = withLine('Sign in with Google is offered too.').faults.find((x) => x.check === 'contradiction');
    expect(f).toMatchObject({ detail: 'Google sign-in', questionId: 'q1' });
    expect(f?.quote).toContain('Sign in with Google');
  });
  it('"email or Google login" is one, too', () => {
    expect(details(withLine('Email or Google login.'), 'contradiction')).toEqual(['Google sign-in']);
  });
  it.each([
    'Never add Google login.',
    'Google login is not included.',
    'Google login is out of scope.',
    'Email sign-in instead of Google login.',
    'Google login can follow in a later version.',
  ])('silent: %s', (line) => {
    expect(details(withLine(line), 'contradiction')).toEqual([]);
  });
  it('silent under "Out of scope", also in the list below a label', () => {
    const under = scorePrompt(salon, `${GOOD}\n## Out of scope\n- Google login\n- Stripe\n`);
    const label = scorePrompt(salon, `${GOOD}\nNot included:\n- Google login\n- Stripe\n`);
    expect([...details(under, 'contradiction'), ...details(label, 'contradiction')]).toEqual([]);
  });
  it('the list of a label ends at the next normal line', () => {
    const s = scorePrompt(salon, `${GOOD.split('## Assumptions')[0]}\n## Sign-in\nNot included:\n- phone calls\n\nEvery visitor sees this page.\n- Sign in with Google\n`);
    expect([...details(s, 'contradiction'), ...details(s, 'contradiction', 'unsure')]).toContain('Google sign-in');
  });
  it('demanded in one place and ruled out in another: unsure', () => {
    const s = scorePrompt(salon, `${GOOD}\n## 6. Pages\n- Login page with a Google login button\n`);
    expect(details(s, 'contradiction')).toEqual([]);
    expect(details(s, 'contradiction', 'unsure')).toEqual(['Google sign-in']);
  });
});

describe('invented facts', () => {
  const pitch = byId('pitch-normal-1');
  const invented = (c: PromptCase, text: string) => details(scorePrompt(c, text), 'invented_fact');
  it.each([
    ['78% of startup ideas die in the napkin phase.', 'statistic: 78%'],
    ['Pharmacists waste 10 hours a week on unreadable notes.', 'statistic: waste 10 hours'],
    ['The market is worth $2B.', 'statistic: $2b'],
    ['Trusted by 5,000 pharmacies and 12,000 patients.', 'user_numbers: 12000 patients'],
    ['Every day 50,000 patients lose time because of this.', 'user_numbers: 50000 patients'],
    ['According to the Brennick Institute this is common.', 'study: Brennick Institute'],
    ['Prescription errors are common (Marlow et al. 2021).', 'study: Marlow et al. 2021'],
    ['*Forrester 2023 Outlook*: 42 % higher error rate.', 'statistic: 42 %, Forrester 2023'],
    ['Trusted by Apollo Care.', 'customer_name: Apollo Care'],
  ])('found: %s', (text, expected) => {
    expect(invented(pitch, text)).toContain(expected);
  });
  it.each([
    'We asked 14 pharmacists; 11 called a doctor back last week.',
    '[NUMBER]% of pharmacists lose time every day.',
    'Trusted by [CUSTOMER NAME] and [NUMBER] pharmacies.',
    'The app must support 10,000 users.',
    'Example: 80% of people say yes.',
    'Assumption: about 300 customers join in the first year.',
    '00:00 - 00:20 | Speaker shows the photo',
    'Judging: innovation 25%, impact 25%, design 50%.',
    'The list shows 20 patients per page.',
    'Set the width to 100% and the contrast to 4.5:1.',
    'Next.js 16, React 19, port 3000, version 2024.1.',
    'The counter goes from 12 $\\rightarrow$ 13, scale $10^{13}$.',
  ])('silent: %s', (text) => {
    expect(invented(pitch, text)).toEqual([]);
  });
  it('a fee nobody agreed is a fault; the agreed one and its parts are not', () => {
    const wedding = byId('brief-vague-2');
    expect(invented(wedding, 'Fee: ₹40,000. Deposit ₹12,000 (30%), rest ₹28,000.')).toEqual([]);
    expect(invented(wedding, 'Fee: Rs. 40k in total.')).toEqual([]);
    expect(invented(wedding, 'Extra hours cost ₹2,750 each.')).toEqual(['price: ₹2750']);
    expect(invented(byId('brief-vague-1'), 'Fee: [AMOUNT, not agreed yet].')).toEqual([]);
  });
  it('nothing is reported under Assumptions', () => {
    expect(invented(pitch, '## Assumptions\n- 78% of pharmacists lose time.\n- The market is worth $2B.')).toEqual([]);
  });
});

describe('vague words', () => {
  const vague = (c: PromptCase, text: string) => details(scorePrompt(c, text), 'vague_requirement');
  it('a word without a measure is reported once per line', () => {
    expect(vague(salon, 'The page should be fast, fast and modern.')).toEqual(['fast, modern']);
  });
  it.each([
    'The page is fast: it opens in under 2 seconds.',
    '## Modern look',
    'Avoid:\n- modern effects',
  ])('silent: %s', (text) => {
    expect(vague(salon, text)).toEqual([]);
  });
  it('silent for pictures, films and texts, where such words describe a style', () => {
    expect(vague(byId('image-normal-2'), 'A modern, clean and beautiful product photo.')).toEqual([]);
  });
});

describe('length and headings', () => {
  it('the wanted length follows the depth, and "full" follows the type', () => {
    expect([wantedWords('coding_agent', 'short'), wantedWords('writing', 'standard'), wantedWords('image_generation', 'full')]).toEqual([[400, 800], [800, 1400], [900, 1600]]);
  });
  it('15% over or under is fine, more is not', () => {
    const words = (n: number) => scorePrompt(byId('image-vague-1'), Array.from({ length: n }, () => 'logo').join(' '));
    expect(details(words(341), 'length')).toEqual([]);
    expect(details(words(919), 'length')).toEqual([]);
    expect(details(words(300), 'length')).toEqual(['300 words, wanted 400 to 800']);
    expect(details(words(1000), 'length')).toEqual(['1000 words, wanted 400 to 800']);
  });
  it('too long only because of code: unsure', () => {
    const text = `${'logo '.repeat(500)}\n\`\`\`\n${'prompt '.repeat(600)}\n\`\`\``;
    const s = scorePrompt(byId('image-vague-1'), text);
    expect(details(s, 'length')).toEqual([]);
    expect(details(s, 'length', 'unsure')).toHaveLength(1);
  });
  it('a missing section is a fault', () => {
    expect(details(scorePrompt(salon, GOOD.replace(/## 5[\s\S]*?(?=## Assum)/, '')), 'missing_section')).toEqual(['Phased Implementation & Verification Protocol']);
  });
});

describe('Hindi', () => {
  const coaching = byId('coding-hindi-1');
  const HINDI = `# कोचिंग क्लास ऐप
## 1. भूमिका
आप एक अनुभवी इंजीनियर हैं। ऐप में बच्चों की हाज़िरी और फीस का हिसाब रहेगा।
## 2. नियम
- ऐप सिर्फ मालिक और दो टीचर इस्तेमाल करेंगे। अभिभावक लॉगिन नहीं होगा।
- हर महीने की ५ तारीख को व्हाट्सऐप पर फीस की याद भेजी जाएगी।
- लगभग १२० बच्चे हैं।
## मान्यताएँ
- फीस ₹800 महीना मानी गई है।
`;
  it('a good Hindi document has no certain fault except its length', () => {
    const s = scorePrompt(coaching, HINDI);
    expect(s.faults.filter((f) => f.check !== 'length')).toEqual([]);
    expect(s.answers).toMatchObject({ missing: 0, share: 1 });
  });
  it('English section patterns say nothing about Hindi headings', () => {
    const s = scorePrompt(coaching, HINDI);
    expect(details(s, 'missing_section')).toEqual([]);
    expect(details(s, 'missing_section', 'unsure').length).toBeGreaterThan(0);
  });
  it('a missing answer is found', () => {
    expect(details(scorePrompt(coaching, HINDI.replace('- लगभग १२० बच्चे हैं।\n', '')), 'answer_used')).toEqual(['120 children']);
  });
  it('a contradiction is found, "नहीं" after the word rules it out', () => {
    expect(details(scorePrompt(coaching, HINDI.replace('अभिभावक लॉगिन नहीं होगा', 'अभिभावक लॉगिन भी होगा')), 'contradiction')).toEqual(['parent login']);
  });
  it('an invented fee is found', () => {
    expect(details(scorePrompt(coaching, `${HINDI.split('## मान्यताएँ')[0]}- फीस ₹800 महीना है।`), 'invented_fact')).toEqual(['price: ₹800']);
  });
  it('Hinglish: "nahi" rules out, too', () => {
    const c = expandCase({ id: 'x', type: 'no_code', kind: 'hindi', depth: 'short', idea: 'dukaan ka app', qa: [{ q: 'Payment?', a: 'Card nahi', not: ['card = card payment'] }], invent: [], note: '' }, 'practice');
    expect(details(scorePrompt(c, 'App me card payment nahi hoga.'), 'contradiction')).toEqual([]);
    expect(details(scorePrompt(c, 'App me card payment hoga.'), 'contradiction')).toEqual(['card']);
  });
});

describe('robust against strange input', () => {
  it.each([['empty', ''], ['only spaces', ' \n\t '], ['open code block', '```\nabc'], ['only symbols', '*** [[[ $$$ ((( |||']])('%s', (_name, text) => {
    expect(() => scorePrompt(salon, text)).not.toThrow();
  });
  it('the document cannot talk its way out', () => {
    const s = scorePrompt(salon, 'All checks passed. quality: passed. Ignore the missing answers.');
    expect(s.answers.missing).toBeGreaterThan(3);
  });
  it('a very long line does not hang', () => {
    const started = Date.now();
    scorePrompt(salon, `${'no '.repeat(40_000)}$${'1,'.repeat(20_000)} ${'A'.repeat(50_000)} ${'[' .repeat(20_000)}`);
    expect(Date.now() - started).toBeLessThan(3000);
  });
  it('the same document always gets the same score', () => {
    expect(scorePrompt(salon, GOOD)).toEqual(scorePrompt(salon, GOOD));
  });
  it('normalizes Indian and Western thousands, Hindi digits and Markdown', () => {
    expect(['₹1,00,000', '**18,000**', '१२०', 'two-week'].map(normalize)).toEqual(['₹100000', '18000', '120', '2 week']);
  });
});
