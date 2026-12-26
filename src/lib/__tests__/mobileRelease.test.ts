import { describe, expect, it, vi } from 'vitest';
import { MOBILE_VERSION, mobileDownloadUrl } from '../downloads';
import { deviceKind, findMobileRelease, newestMobileVersion } from '../mobileRelease';

const refs = (...tags: string[]) => tags.map((t) => ({ ref: 'refs/tags/' + t }));
const json = (body: unknown, ok = true) => ({ ok, json: async () => body });
const answers = (...list: unknown[]) => vi.fn(async () => list.shift()) as unknown as typeof fetch;
const withApp = (v: string) => ({ assets: [{ browser_download_url: mobileDownloadUrl(v) }] });

describe('phone release on the download page', () => {
  it('sorts by version and ignores desktop tags', () => {
    expect(newestMobileVersion(refs('mobile-v1.2.0', 'mobile-v1.10.0', 'v9.9.9', 'mobile-vnext'))).toEqual(['1.10.0', '1.2.0']);
    expect(newestMobileVersion({ message: 'rate limit' })).toEqual([]);
  });
  it('offers the newest version that has the app attached', async () => {
    expect(await findMobileRelease(answers(json(refs('mobile-v1.2.0', 'mobile-v1.3.0')), json({ assets: [] }), json(withApp('1.2.0'))))).toEqual({ version: '1.2.0', url: mobileDownloadUrl('1.2.0') });
  });
  it('leaves the built-in version in place when GitHub has no answer', async () => {
    expect(await findMobileRelease(answers(json({}, false)))).toBeNull();
    expect(await findMobileRelease((async () => { throw new Error('offline'); }) as typeof fetch)).toBeNull();
    expect(MOBILE_VERSION).toBe('1.2.3');
    expect(mobileDownloadUrl(MOBILE_VERSION)).toMatch(/^https:\/\/github\.com\/Bedrockxai\/Bedrock\/releases\/download\/mobile-v\d+\.\d+\.\d+\/Bedrock-Mobile\.apk$/);
  });
  it('recognises the device', () => {
    expect(deviceKind('Mozilla/5.0 (Linux; Android 15; Pixel 9)')).toBe('android');
    expect(deviceKind('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')).toBe('ios');
    expect(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(deviceKind('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('other');
    expect(deviceKind('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('other');
  });
});
