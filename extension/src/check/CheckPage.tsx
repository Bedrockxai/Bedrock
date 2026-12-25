import { useEffect, useRef, useState } from 'react';
import { outside } from '../app/outside';
import { Button } from '../components/Button';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { SITES } from '../sites/hosts';
import { wrong, type Finding } from './finding';
import { browserName, checkOpen, comeBack, onPages, openPages, type OpenPage } from './run';

/** The words of this page are here and not in src/strings/en.ts, because no store package has it. */
const TITLE = 'Try Bedrock on real sites';
const ABOUT = [
  'Some sites only open for a person who is signed in. So this page tries Bedrock in your own browser, on the pages you open.',
  'On each page it writes a line into the empty message box, puts a long sample prompt in, takes it out again and leaves the box empty. It never sends a message, and it does not read your chats.',
];
const place = ({ page, window }: Finding) => `${page === 'start' ? 'a new chat' : 'an old chat or project'}, ${window[0]} pixels wide`;

interface Result {
  title: string;
  problems: string[];
}

export function CheckPage() {
  const [pages, setPages] = useState<OpenPage[]>([]);
  const [now, setNow] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const findings = useRef<Finding[]>([]);

  useEffect(() => {
    const read = () => void openPages().then(setPages);
    read();
    return onPages(read);
  }, []);

  const check = async () => {
    findings.current = [];
    setResults([]);
    for (const [i, page] of pages.entries()) {
      setNow(`${page.site.name}, page ${i + 1} of ${pages.length}`);
      try {
        await checkOpen(page, (finding) => {
          findings.current.push(finding);
          setResults((all) => [...all, { title: `${page.site.name}: ${place(finding)}`, problems: wrong(finding) }]);
        });
      } catch (error) {
        setResults((all) => [...all, { title: page.site.name, problems: [`The check stopped: ${error instanceof Error ? error.message : String(error)}`] }]);
      }
    }
    setNow(null);
    await comeBack();
  };

  const save = () => {
    const day = new Date().toISOString().slice(0, 10);
    const browser = browserName();
    const report = { made: day, browser, version: outside.version(), findings: findings.current };
    outside.download(`bedrock-check-${browser.toLowerCase().replaceAll(' ', '-')}-${day}.json`, 'application/json', JSON.stringify(report, null, 2));
  };

  return (
    <main className="mx-auto max-w-[42rem] px-4 pb-16 pt-10">
      <h1 className="px-3 font-display text-title font-semibold">{TITLE}</h1>
      {ABOUT.map((text) => (
        <p key={text} className="px-3 pt-3 text-muted text-sub">
          {text}
        </p>
      ))}
      <div className="pt-8">
        <Group title="1. Open the pages" note="On each site open a new chat and one of your old chats or projects, in this browser. Leave the message boxes empty.">
          {SITES.map(({ id, name, host }) => {
            const open = pages.filter((p) => p.site.id === id).length;
            return <Row key={id} title={name} value={open === 0 ? 'none open' : `${open} open`} leads="out" onClick={() => void outside.openTab(`https://${host}/`)} />;
          })}
        </Group>
      </div>
      <Button kind="main" className="w-full" busy={now !== null} disabled={!pages.length} onClick={() => void check()}>
        2. Check the open pages
      </Button>
      <p role="status" className="px-3 pb-6 pt-2 text-small text-faint">
        {now ? `Checking ${now}. Please do not type or click until this page comes back.` : 'The browser goes through the pages by itself and makes the window narrow for a moment. Each page takes about half a minute.'}
      </p>
      {results.length > 0 && (
        <Group title="What was found">
          {results.map(({ title, problems }, i) => (
            <div key={i} className="px-3 py-2.5">
              <p className="text-action font-medium">{title}</p>
              {problems.length === 0 ? (
                <p className="text-small text-sub">Everything works.</p>
              ) : (
                problems.map((problem) => (
                  <p key={problem} className="text-small text-bad">
                    {problem}
                  </p>
                ))
              )}
            </div>
          ))}
        </Group>
      )}
      {results.length > 0 && !now && (
        <>
          <Button kind="main" className="w-full" onClick={save}>
            3. Save the report
          </Button>
          <p className="px-3 pt-2 text-small text-faint">
            A file in your downloads. It holds sizes, yes and no, and common words from the names of the sites’ buttons. It holds no text from your chats, no names, no titles and no addresses.
          </p>
        </>
      )}
    </main>
  );
}
