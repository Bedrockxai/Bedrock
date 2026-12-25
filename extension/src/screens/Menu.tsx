import { ExternalLink, FileDown, History, Settings, SquarePen } from 'lucide-react';
import { useApp, useLeave, useStore } from '../app/useApp';
import { Logo } from '../components/Logo';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { en } from '../strings/en';

export function Menu({ onClose }: { onClose(): void }) {
  const { panel, ui, outside, host } = useApp();
  const leave = useLeave();
  const { flow } = useStore(panel.state);
  const pick = (then: () => unknown) => () => {
    onClose();
    then();
  };
  return (
    <Sheet title={en.name} icon={<Logo size={24} />} onClose={onClose}>
      <Row title={en.menu.newPrompt} icon={<SquarePen size={20} />} onClick={pick(() => leave(() => panel.send({ type: 'new' })))} />
      {/* The drawer is part of a web page. What is private stays out of it */}
      {host !== 'drawer' && <Row title={en.menu.recent} icon={<History size={20} />} onClick={pick(() => ui.open('recent'))} />}
      {flow.screen === 'result' && <Row title={en.menu.export} icon={<FileDown size={20} />} onClick={pick(() => ui.open('export'))} />}
      {host !== 'drawer' && <Row title={en.menu.settings} icon={<Settings size={20} />} onClick={pick(() => ui.open('settings'))} />}
      <Row title={en.menu.web} icon={<ExternalLink size={20} />} onClick={pick(() => outside.openWeb('/'))} />
    </Sheet>
  );
}
