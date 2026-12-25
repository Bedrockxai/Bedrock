import { describe, expect, it } from 'vitest';
import { InsertResult, MAX_TEXT, readMessage, Replies, schema } from '../../src/messaging/protocol';
import { captured, HASH, ID, messages } from './samples';

describe('messages', () => {
  it.each(Object.entries(messages))('%s: a correct one is taken', (_, message) => {
    expect(readMessage(message)).toEqual(message);
  });

  it.each(Object.entries(messages))('%s: refused without a request id', (_, message) => {
    const { requestId: _gone, ...rest } = message;
    expect(readMessage(rest)).toBeNull();
  });

  it.each([
    ['nothing', undefined],
    ['text', 'panel/insert'],
    ['a name that every object has', { type: 'constructor', requestId: ID }],
    ['an unknown type', { type: 'panel/deleteAll', requestId: ID }],
    ['an insert without text', { ...messages['panel/insert'], text: '' }],
    ['an insert that is too long', { ...messages['panel/insert'], text: 'x'.repeat(MAX_TEXT + 1) }],
    ['a short hash', { ...messages['panel/insert'], expectedHash: 'abc' }],
    ['a hash with other characters', { ...messages['panel/insert'], expectedHash: 'Z'.repeat(64) }],
    ['a box id that is no id', { ...messages['panel/undo'], fieldId: '../7' }],
    ['a site that is not known', { ...messages['content/open'], captured: { ...captured, site: 'evil' } }],
    ['a site name that is too long', { ...messages['content/open'], captured: { ...captured, siteName: 'x'.repeat(61) } }],
    ['a code with characters that do not belong there', { ...messages['content/connect'], code: 'one time code <b>' }],
    ['a code that is too short to be one', { ...messages['content/connect'], code: 'abc' }],
    ['a state of another length', { ...messages['content/connect'], state: 's'.repeat(42) }],
    ['a question for something else than drafts and links', { ...messages['panel/session'], key: 'session.token' }],
    ['an empty token', { ...messages['panel/getToken'], refused: '' }],
    ['a negative length', { ...messages['content/open'], captured: { ...captured, length: -1 } }],
  ])('refuses %s', (_, message) => {
    expect(readMessage(message)).toBeNull();
  });

  it('drops fields nobody asked for', () => {
    const parsed = readMessage({ ...messages['panel/capture'], url: 'https://example.org/secret' });
    expect(parsed).toEqual(messages['panel/capture']);
  });
});

describe('answers', () => {
  it('has one for every message', () => {
    expect(Object.keys(Replies).sort()).toEqual(Object.keys(messages).sort());
  });

  it('knows four results of an insert', () => {
    expect(schema(InsertResult).safeParse({ status: 'inserted', method: 'native' }).success).toBe(true);
    expect(schema(InsertResult).safeParse({ status: 'inserted', method: 'magic' }).success).toBe(false);
    expect(schema(InsertResult).safeParse({ status: 'failed', reason: 'x'.repeat(201) }).success).toBe(false);
    expect(schema(InsertResult).safeParse({ status: 'changed' }).success).toBe(true);
    expect(HASH).toHaveLength(64);
  });
});
