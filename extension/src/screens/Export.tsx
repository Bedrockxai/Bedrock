import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useApp, useStore } from '../app/useApp';
import { useDeliver } from '../app/useDeliver';
import { Button } from '../components/Button';
import { CodeBlock } from '../components/CodeBlock';
import { Group } from '../components/Group';
import { Notice } from '../components/Notice';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { buildExport, EXPORT_TARGETS, extractPromptVariables, modelsFor, type ExportTarget } from '../lib/exports';
import { en } from '../strings/en';
import { SubPage } from './Frame';

const FIRST = EXPORT_TARGETS.find((t) => t.id === 'markdown') ?? (EXPORT_TARGETS[0] as ExportTarget);

function Exporter({ prompt, idea }: { prompt: string; idea: string }) {
  const { panel, ui, outside } = useApp();
  const { copyText } = useDeliver(prompt, idea);
  const [format, setFormat] = useState(FIRST);
  const [model, setModel] = useState<string>();
  const [open, setOpen] = useState<'format' | 'model' | null>(null);
  const models = modelsFor(format.id);
  // A model that the new format does not know stays chosen, and comes back with a format that does
  const named = models.find((m) => m.id === model);
  const file = useMemo(() => buildExport(format, prompt, idea, named?.id), [format, prompt, idea, named]);
  const missing = extractPromptVariables(prompt);
  const close = () => setOpen(null);

  return (
    <SubPage
      title={en.exports.title}
      dock={
        <Button
          kind="main"
          className="w-full"
          icon={<Download size={18} />}
          onClick={() => {
            outside.download(file.name, file.mime, file.text);
            panel.copied();
            ui.toast(en.exports.downloaded(file.name));
          }}
        >
          {en.exports.download(file.name)}
        </Button>
      }
    >
      <Group title={en.exports.formatTitle} {...(models.length ? { note: en.exports.modelNote } : {})}>
        <Row title={en.exports.format} value={format.name} leads="choice" onClick={() => setOpen('format')} />
        {models.length > 0 && <Row title={en.exports.model} value={named?.name ?? en.exports.modelDefault} leads="choice" onClick={() => setOpen('model')} />}
      </Group>
      {missing.length > 0 && (
        <div className="pb-4">
          <Notice text={en.exports.fill(missing.join(', '))} />
        </div>
      )}
      <CodeBlock name={file.name} text={file.text} wrap={format.language === 'markdown'} copyLabel={en.result.copy} copiedLabel={en.result.copied} onCopy={copyText} />
      {open === 'format' && (
        <Sheet title={en.exports.formatTitle} onClose={close}>
          {EXPORT_TARGETS.map((t) => (
            <Row
              key={t.id}
              title={t.name}
              detail={t.description}
              chosen={t.id === format.id}
              onClick={() => {
                setFormat(t);
                close();
              }}
            />
          ))}
        </Sheet>
      )}
      {open === 'model' && (
        <Sheet title={en.exports.modelTitle} onClose={close}>
          {[{ id: undefined, name: en.exports.modelDefault }, ...models].map((m) => (
            <Row
              key={m.name}
              title={m.name}
              {...(m.id ? { detail: m.id } : {})}
              chosen={m.id === named?.id}
              onClick={() => {
                setModel(m.id);
                close();
              }}
            />
          ))}
        </Sheet>
      )}
    </SubPage>
  );
}

export default function Export() {
  const { flow } = useStore(useApp().panel.state);
  return flow.screen === 'result' ? <Exporter prompt={flow.prompt} idea={flow.idea} /> : null;
}
