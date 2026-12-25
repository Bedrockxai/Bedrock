import { createServer, request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HOSTILE, PLANTS, WRITTEN, type Seen } from '../api.ts';
import { expect, launch, onSite, pressButton, test } from '../chromium.ts';
import { ORIGIN } from '../server.ts';

const text = () => window.report.text();
/** The mark that hostile code would leave. */
const ran = () => (window as unknown as { ran?: number }).ran;

test('a prompt full of code is shown as text. Nothing in it runs, in the panel or in the page', async ({ extension }) => {
  await extension.forget();
  const page = await extension.openSite('/pages/prosemirror.html', 'Message', 'plants [clear] [write:hostile]');
  const panel = await extension.openSmallWindow();
  // The panel's own files come from the extension itself. Everything else counts
  const asked: string[] = [];
  panel.on('request', (r) => r.url().startsWith(`chrome-extension://${extension.id}/`) || asked.push(new URL(r.url()).origin));
  await expect(panel.getByRole('heading', { name: 'Your prompt', exact: true })).toBeVisible();
  const main = panel.getByRole('main');
  for (const words of ['<script>window.ran=2</script>', '<img src=x onerror="window.ran=1">', '<svg onload="window.ran=4">', '<script>window.ran=7</script>']) await expect(main.getByText(words, { exact: false }).first()).toBeVisible();
  await expect(main.locator('script, img, iframe, object, embed, svg script, [onload], [onerror], [style]')).toHaveCount(0);
  // An ordinary address may be opened, by a press. The picture behind it was never asked for
  const links = await main.locator('a').evaluateAll((all) => all.map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]));
  expect(links).toEqual([['https://example.org/picture.png', '_blank', 'noopener noreferrer']]);
  await main.getByText('press me (javascript:window.ran=3)').click();
  expect(await panel.evaluate(ran)).toBeUndefined();
  expect(asked.filter((origin) => origin !== ORIGIN)).toEqual([]);

  await panel.getByRole('button', { name: 'Insert into 127.0.0.1' }).click();
  await expect(panel.getByText('Inserted.').first()).toBeVisible();
  expect(await page.evaluate(text)).toBe(HOSTILE);
  expect(await page.evaluate(ran)).toBeUndefined();
  await expect(page.locator('main script, main img, main iframe, main svg')).toHaveCount(0);
  await panel.close();
  await page.close();
});

/** Everything the browser asks for goes through here, whichever part of it asks. Only the test server is let through. */
async function recorder() {
  const asked = new Set<string>();
  const proxy = createServer((req, res) => {
    const url = new URL(req.url ?? '', ORIGIN);
    asked.add(url.host);
    if (url.origin !== ORIGIN) return void res.writeHead(502).end();
    const onward = request(url, { method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(res);
    });
    onward.on('error', () => res.destroy());
    res.on('close', () => onward.destroy());
    req.pipe(onward);
  });
  proxy.on('connect', (req, socket) => {
    asked.add(req.url ?? '');
    socket.end('HTTP/1.1 502 Not allowed\r\n\r\n');
  });
  await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
  return {
    asked,
    args: [`--proxy-server=127.0.0.1:${(proxy.address() as AddressInfo).port}`, '--proxy-bypass-list=<-loopback>'],
    close: () => (proxy.closeAllConnections(), proxy.close()),
  };
}

test('from the first press to the changed prompt, only Bedrock is contacted, and only with what it needs', async () => {
  test.setTimeout(120_000);
  const network = await recorder();
  const extension = await launch(undefined, { args: network.args });
  try {
    const idea = `${PLANTS} for the recorder`;
    const page = await onSite(extension, 'prosemirror.html', idea);
    await pressButton(page);
    const panel = await extension.sidePanel();
    for (let i = 0; i < 4; i++) {
      await panel.until((t) => t.includes(`${i + 1}/4`), `question ${i + 1}`);
      await panel.click('Skip');
    }
    await panel.click('Write my prompt');
    await panel.click('Insert into v0');
    await panel.until((t) => t.includes('Inserted.'), 'the word that it is in the page');
    expect(await page.evaluate(text)).toBe(WRITTEN);
    const settings = await extension.context.newPage();
    await settings.goto(`chrome-extension://${extension.id}/options.html`);
    await settings.getByRole('switch', { name: 'v0' }).waitFor();
    await settings.close();

    expect([...network.asked]).toEqual([new URL(ORIGIN).host]);
    const seen = ((await (await fetch(`${ORIGIN}/seen`)).json()) as Seen[]).filter((s) => JSON.stringify(s.body).includes(idea));
    expect(seen.map((s) => `${s.method} ${s.path}${s.query}`)).toEqual(['POST /api/ai/generate-questions', 'POST /api/ai/synthesize']);
    // The page is named by its short id only. Its address and title go nowhere
    for (const { body, headers } of seen) expect(JSON.stringify([body, { ...headers, host: '' }])).not.toMatch(/\/site\/|prosemirror|127\.0\.0\.1/i);
    await page.close();
  } finally {
    await extension.close();
    network.close();
  }
});
