const FIRST_IS_RTL = /^\P{L}*[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * Which way a text runs, by its first letter. `dir="auto"` does the same, but does not look into parts that have a
 * direction of their own, so it cannot be used for a quote or a table.
 */
export const directionOf = (text: string): 'ltr' | 'rtl' => (FIRST_IS_RTL.test(text) ? 'rtl' : 'ltr');
