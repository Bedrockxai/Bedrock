/**
 * Texts that are close to each other. ProseMirror compares the old text with the new one, and takes a change of nothing
 * but a line break for a press of Enter, which sends the message in a chat. (Security review of 2026-12-26, point 1.)
 */
const TEXTS = [
  'one two',
  'one',
  'one\ntwo',
  'one\n\ntwo',
  'one\n\n\ntwo',
  '\none\ntwo',
  'one\ntwo\nthree',
  'one\n\ntwo\nthree',
  'one\ntwo\n\nthree',
  'one\n\ntwo\n\nthree',
  // The review's own example, and the same with one and two empty lines more
  '# Goal\nA list for students\n# Rules\nKeep it simple',
  '# Goal\nA list for students\n\n# Rules\nKeep it simple',
  '# Goal\n\nA list for students\n\n# Rules\n\nKeep it simple',
];

/**
 * `typed`: the person has `first` in the box, and the prompt replaces it. `twice`: both are prompts, one after the other
 * into an empty box, as with Insert, Change, Insert. The editor builds the two differently, and only one of them may fail.
 */
export const PAIRS = (['typed', 'twice'] as const).flatMap((way) =>
  (way === 'typed' ? ['', ...TEXTS] : TEXTS).flatMap((first) => TEXTS.filter((second) => second !== first).map((second) => ({ way, first, second }))),
);

/** The review's own texts, one after the other. For editors that are slow. */
export const REVIEW = PAIRS.filter(({ way, first, second }) => way === 'twice' && first.startsWith('#') && second.startsWith('#'));

export interface Look {
  text: string;
  sends: number;
}
interface Page {
  /** Gives the editor a text, without the extension. */
  give(text: string): Promise<void>;
  insert(text: string): Promise<{ status: string; method?: string }>;
  undo(): Promise<{ status: string; method?: string }>;
  look(): Promise<Look>;
}

/**
 * After it has sent once, the editor does not do it again for a while. So the number of lines says little, only none is good.
 * Goes through all of them. Returns one line for each that sent something, lost something or did not work. */
export async function tryPairs({ give, insert, undo, look }: Page, same = (shown: string, wanted: string) => shown === wanted, pairs = PAIRS): Promise<string[]> {
  const wrong: string[] = [];
  let before = (await look()).sends;
  for (const { way, first, second } of pairs) {
    const mine = way === 'typed' ? first : '';
    await give(mine);
    const steps = way === 'twice' ? [first, second] : [second];
    const seen: string[] = [];
    let ok = true;
    const check = async (what: string, { status, method }: { status: string; method?: string }, wanted: string) => {
      const { text, sends } = await look();
      ok &&= status === 'inserted' && same(text, wanted) && sends === before;
      seen.push(`${what} ${method ?? status} ${JSON.stringify(text)}${sends === before ? '' : ' SENT'}`);
      before = sends;
    };
    for (const text of steps) await check('insert', await insert(text), text);
    await check('undo', await undo(), mine);
    if (!ok) wrong.push(`${way} ${JSON.stringify(first)} -> ${JSON.stringify(second)}: ${seen.join(', ')}`);
  }
  return wrong;
}
