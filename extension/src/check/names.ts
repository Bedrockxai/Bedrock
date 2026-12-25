/**
 * Words that sites use for their own controls. In the names of buttons and boxes only these are written down. Everything
 * else becomes x, because a name can also hold the title of a project or the name of a person.
 */
export const COMMON: readonly string[] =
  `a action actions add advanced agent all an and anything app apps area ask assistant at attach attached attachment attachments audio auto bar body bottom box build
  button camera canvas card chat chatgpt choose claude clear close code collapse command composer connect connectors container content context conversation create
  current deep default design dialog dictate dictation disabled drop dropdown edit editor effort empty enable enter expand extended field file files fixed focus for
  footer form from gpt grid group haiku header help hidden home how i icon idea image images import in inner input inserted instant is item label layout leading left
  library line link list listening live long lovable main make media menu message mic microphone mode model more my new of off on open options or opus outer page
  panel paste photo photos picker placeholder plan plus pop popover portal pro profile project prompt prosemirror publish quick reasoning recent record remove reply
  request research right root row screen screenshot scroll search section select selected selector send session settings share short show side sidebar skill skills
  slash slot sonnet source speech start stop style submit suggestion suggestions surface switch tab task template text textarea textbox the theme think thinking this
  tiptap to today toggle tool toolbar tools top trailing trigger try turn type undo unified up upload use user view visual voice wait web what with workspace wrapper
  write you your`
    .split(/\s+/);

/** Keeps the common words of a name. "Attach Anna's file" becomes "Attach xxxx'x file". */
export const withoutNames = (name: string): string =>
  name.replace(/\p{Lu}?[\p{Ll}\p{M}]+|[\p{L}\p{M}]+/gu, (word) => (COMMON.includes(word.toLowerCase()) ? word : 'x'.repeat(word.length))).replace(/\p{N}/gu, '0');
