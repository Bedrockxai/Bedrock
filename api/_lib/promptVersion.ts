/**
 * Name of the current prompt texts, sent with every document and stored with its usage record, so that a rating can be
 * matched to the prompts that caused it. Raise it with every change of a prompt text: year, month, letter.
 * `__tests__/promptVersion.test.ts` holds a hash of all prompt texts per version and fails when they change without
 * a new name. Letters, digits, ".", "_" and "-" only, at most 32 (the database refuses anything else).
 */
export const PROMPT_VERSION = '2026-12-b';
