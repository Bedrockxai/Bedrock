import { useApp } from '../app/useApp';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { en } from '../strings/en';

/** Where a prompt can go next. The first five are the sites this extension works on, the others come from the app. */
const PLACES = [
  ['ChatGPT', 'https://chatgpt.com'],
  ['Claude', 'https://claude.ai/new'],
  ['Lovable', 'https://lovable.dev'],
  ['Bolt', 'https://bolt.new'],
  ['v0', 'https://v0.app'],
  ['Gemini', 'https://gemini.google.com/app'],
  ['Perplexity', 'https://www.perplexity.ai'],
  ['Grok', 'https://grok.com'],
] as const;

export function OpenIn({ copy, onClose }: { copy(): Promise<boolean>; onClose(): void }) {
  const { ui, outside } = useApp();
  const open = async (name: string, url: string) => {
    onClose();
    // Without the prompt in the clipboard the other page would be of no use
    if (!(await copy())) return;
    ui.toast(en.openIn.done(name));
    await outside.openTab(url);
  };
  return (
    <Sheet title={en.openIn.title} onClose={onClose}>
      {PLACES.map(([name, url]) => (
        <Row key={name} title={name} detail={new URL(url).hostname.replace(/^www\./, '')} leads="out" onClick={() => void open(name, url)} />
      ))}
    </Sheet>
  );
}
