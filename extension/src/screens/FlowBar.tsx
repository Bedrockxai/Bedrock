import { useState } from 'react';
import { ChevronDown, Menu as MenuIcon, SquarePen } from 'lucide-react';
import type { Mode } from '../api/schemas';
import { useApp, useLeave, useStore } from '../app/useApp';
import { IconButton } from '../components/IconButton';
import { TopBar } from '../components/TopBar';
import { en } from '../strings/en';
import { Menu } from './Menu';
import { ModePicker } from './ModePicker';

/** The bar of every screen of the flow. What the prompt is for can only be changed at the start. */
export function FlowBar({ mode }: { mode: Mode }) {
  const { panel } = useApp();
  const leave = useLeave();
  const { flow } = useStore(panel.state);
  const [open, setOpen] = useState<'menu' | 'modes' | null>(null);
  const close = () => setOpen(null);
  const name = en.modes.names[mode];
  const blank = flow.screen === 'home' && !flow.draft && !flow.asked;
  return (
    <>
      <TopBar
        left={<IconButton label={en.menu.open} icon={<MenuIcon size={21} />} onClick={() => setOpen('menu')} />}
        title={
          flow.screen === 'home' ? (
            <button type="button" aria-label={en.modes.change(name)} onClick={() => setOpen('modes')} className="flex min-h-11 min-w-0 items-center gap-1.5 rounded-full px-4 transition-colors duration-fast hover:bg-raised">
              <span className="truncate">{name}</span>
              <ChevronDown size={17} aria-hidden="true" className="shrink-0 text-sub" />
            </button>
          ) : (
            <span className="truncate text-sub">{name}</span>
          )
        }
        right={!blank && <IconButton label={en.menu.newPrompt} icon={<SquarePen size={19} />} onClick={() => leave(() => panel.send({ type: 'new' }))} />}
      />
      {open === 'menu' && <Menu onClose={close} />}
      {open === 'modes' && <ModePicker mode={mode} onClose={close} />}
    </>
  );
}
