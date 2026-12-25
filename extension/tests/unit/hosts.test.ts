import { describe, expect, it } from 'vitest';
import { SITE_MATCHES, siteOf } from '../../src/sites/hosts';
import { adapterFor } from '../../src/sites/registry';

describe('which site an address belongs to', () => {
  it.each([
    ['https://chatgpt.com/', 'chatgpt'],
    ['https://chatgpt.com/c/123?x=1#y', 'chatgpt'],
    ['https://claude.ai/new', 'claude'],
    ['https://lovable.dev/projects/1', 'lovable'],
    ['https://bolt.new/~/abc', 'bolt'],
    ['https://v0.app/chat', 'v0'],
    ['https://CHATGPT.com/', 'chatgpt'],
  ])('%s', (address, id) => {
    expect(siteOf(address)?.id).toBe(id);
  });

  it.each([
    'https://chatgpt.com.example.org/',
    'https://notchatgpt.com/',
    'https://example.org/chatgpt.com',
    'https://example.org/?u=https://chatgpt.com/',
    'https://chatgpt.com@example.org/',
    'https://help.chatgpt.com/',
    'https://chatgpt.com:8443/',
    'https://chatgpt.com./',
    'http://chatgpt.com/',
    'ftp://chatgpt.com/',
    'chrome://version/',
    'javascript:alert(1)//chatgpt.com',
    'about:blank',
    'chatgpt.com',
    '',
  ])('%s is none of them', (address) => {
    expect(siteOf(address)).toBeNull();
  });

  it('asks the browser only for the exact hosts', () => {
    expect(SITE_MATCHES).toEqual(['https://chatgpt.com/*', 'https://claude.ai/*', 'https://lovable.dev/*', 'https://bolt.new/*', 'https://v0.app/*']);
  });

  it('treats every other page the same', () => {
    expect(adapterFor('https://example.org/').id).toBe('generic');
    expect(adapterFor('not an address').id).toBe('generic');
  });
});
