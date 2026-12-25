import { useState } from 'react';
import { Ellipsis, ExternalLink, FileDown } from 'lucide-react';
import type { FlowOf } from '../app/state';
import { useApp } from '../app/useApp';
import type { Deliver } from '../app/useDeliver';
import { Button } from '../components/Button';
import { CopyButton } from '../components/CopyButton';
import { IconButton } from '../components/IconButton';
import { en } from '../strings/en';
import { More } from './More';
import { OpenIn } from './OpenIn';

interface Props {
  flow: FlowOf<'result'>;
  deliver: Deliver;
  plain: boolean;
  onPlain(plain: boolean): void;
}

/** The row above the text. */
export function ResultTools({ flow, deliver, plain, onPlain }: Props) {
  const { ui } = useApp();
  const [open, setOpen] = useState<'more' | 'openIn' | null>(null);
  const close = () => setOpen(null);
  return (
    <div className="-mx-2.5 flex flex-1 flex-wrap items-center">
      <CopyButton label={en.result.copyPrompt} done={en.result.copied} onCopy={deliver.copy} />
      <IconButton label={en.result.export} icon={<FileDown size={18} />} onClick={() => ui.open('export')} />
      <IconButton label={en.result.more} icon={<Ellipsis size={18} />} onClick={() => setOpen('more')} />
      <Button kind="quiet" className="ms-auto" icon={<ExternalLink size={16} />} onClick={() => setOpen('openIn')}>
        {en.result.openIn}
      </Button>
      {open === 'more' && <More flow={flow} deliver={deliver} plain={plain} onPlain={onPlain} onClose={close} />}
      {open === 'openIn' && <OpenIn copy={deliver.copy} onClose={close} />}
    </div>
  );
}
