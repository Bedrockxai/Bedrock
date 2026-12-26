import { describe, expect, it } from 'vitest';
import { buildDocumentPrompt, chooseDepth, DEPTH_WORDS, LEFT_OUT_WHEN_SHORT, readDepth, templateForDepth } from '../depth.js';
import { findMissingSections, templateSections } from '../documentRepair.js';
import { headingWords, readAssumptions } from '../documentSections.js';
import { SAFETY_ANSWER_RULE } from '../contentRules.js';
import { getUseCaseProfile } from '../useCaseProfiles.js';
import { inferRoleFromDocument, TARGET_BLUEPRINT_SECTIONS } from '../validation.js';
import { ALL_TYPES, goodDocument } from './goodDocument.js';

const pick = (...values: Array<string | string[]>) => values.map((value) => ({ value, options: ['A', 'B', 'C'] }));

describe('chooseDepth', () => {
  it.each<[string, Parameters<typeof chooseDepth>, string]>([
    ['one word', ['chess', [], '', 'auto'], 'short'],
    ['one word with three quick answers', ['chess', pick('A', 'B', 'Not sure, choose for me'), '', 'auto'], 'short'],
    ['skipped and open answers decide nothing', ['app for my gym', pick('', 'Not sure, choose for me', 'पता नहीं', [], '', '', '', ''), '', 'auto'], 'short'],
    ['a described project', ['A booking website for my hair salon in Next.js where customers pick a stylist and a time', pick('A', 'B', 'only women can book, and the owner sees every appointment'), '', 'auto'], 'standard'],
    ['the corrected summary counts', ['salon', pick('A', 'B', 'C'), 'A booking website for my hair salon where customers pick a stylist and a time and pay a part before', 'auto'], 'standard'],
    ['many decisions', ['A multi-clinic booking system with SMS reminders, staff roles and strict patient privacy, built without any developer', pick('A', 'B', ['A', 'B', 'C'], 'Patients see only their own appointments; receptionists manage the calendar of their clinic; doctors see their own patients; admins manage staff'), '', 'auto'], 'full'],
    ['asked for', ['a detailed spec for a todo app', [], '', 'auto'], 'full'],
    ['a long idea in Hindi', ['मेरे सैलून के लिए एक ऐप '.repeat(14), [], '', 'auto'], 'full'],
    ['a long idea in Japanese', ['美容院の予約アプリを作りたいです。'.repeat(10), [], '', 'auto'], 'full'],
    ['the choice of the user wins', ['chess', [], '', 'full'], 'full'],
    ['the choice of the user wins', ['a detailed spec '.repeat(50), [], '', 'short'], 'short'],
  ])('%s', (_name, args, expected) => expect(chooseDepth(...args)).toBe(expected));

  it('everything that is no known length is "auto"', () => {
    for (const v of [undefined, null, '', 'SHORT', 'long', 1, {}, ['short'], 'auto', 'constructor']) expect(readDepth(v)).toBe('auto');
    expect(readDepth('standard')).toBe('standard');
  });
});

describe.each(ALL_TYPES)('%s', (type) => {
  const full = getUseCaseProfile(type).synthesisPrompt;
  const range = /- Length: about ([\d,]+ to [\d,]+) words/g;

  it('full is the template as it is', () => expect(templateForDepth(type, 'full')).toBe(full));

  it.each(['short', 'standard'] as const)('%s: one length, and everything outside the amounts stays', (depth) => {
    const text = templateForDepth(type, depth);
    expect([...text.matchAll(range)].map((m) => m[1])).toEqual([DEPTH_WORDS[depth]]);
    expect(text.match(/### CONTENT DEPTH TARGETS/g)).toHaveLength(1);
    // The rules before and the silent check after the blueprint are the same
    expect(text.slice(0, text.indexOf('### CONTENT DEPTH'))).toBe(full.slice(0, full.indexOf('### CONTENT DEPTH')));
    expect(text.slice(text.indexOf('### PRE-FLIGHT'))).toBe(full.slice(full.indexOf('### PRE-FLIGHT')));
    const old = [...full.matchAll(range)][0][1];
    expect(buildDocumentPrompt(type, depth)).not.toContain(old);
    expect(text).toMatch(/^> Assumptions/m);
  });

  it('standard keeps the whole blueprint; short leaves out only what no check needs', () => {
    const blueprint = (t: string) => t.slice(t.indexOf('### MANDATORY STRUCTURAL'), t.indexOf('### PRE-FLIGHT'));
    expect(blueprint(templateForDepth(type, 'standard'))).toBe(blueprint(full));
    const headings = (t: string) => blueprint(t).match(/^## \d+\. .*$/gm)!;
    const short = headings(templateForDepth(type, 'short'));
    const leftOut = LEFT_OUT_WHEN_SHORT[type].map(headingWords);
    expect(short.map(headingWords)).toEqual(headings(full).map(headingWords).filter((h) => !leftOut.includes(h)));
    expect(short.map((h) => parseInt(h.slice(3)))).toEqual(short.map((_, i) => i + 1));
    // Every name in the list exists, and none is a section that the checks look for
    for (const h of leftOut) {
      const section = templateSections(type).find((s) => headingWords(s.heading) === h);
      expect(section, h).toBeDefined();
      for (const r of TARGET_BLUEPRINT_SECTIONS[type]) expect(r.patterns.some((p) => p.test(section!.heading)), `${h}: ${r.name}`).toBe(false);
    }
  });

  it.each(['short', 'standard', 'full'] as const)('a complete %s document has no fault, and its type is recognised', (depth) => {
    const doc = goodDocument(type, 'One location, because the user named one.', depth);
    expect(findMissingSections(doc, type)).toEqual([]);
    expect(inferRoleFromDocument(doc)).toBe(type);
    expect(readAssumptions(doc)[0].text).toBe('One location, because the user named one.');
  });

  it('the safety rule stays at the end', () => {
    for (const depth of ['short', 'standard', 'full'] as const) expect(buildDocumentPrompt(type, depth, 'FACTS').endsWith(SAFETY_ANSWER_RULE)).toBe(true);
  });
});
