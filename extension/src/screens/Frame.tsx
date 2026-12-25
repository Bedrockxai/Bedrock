import type { ReactNode, RefObject } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useShared, useStore } from '../app/useApp';
import { IconButton } from '../components/IconButton';
import { Page } from '../components/Page';
import { Title } from '../components/Title';
import { Toast } from '../components/Toast';
import { TopBar } from '../components/TopBar';
import { en } from '../strings/en';

interface Props {
  top: ReactNode;
  dock?: ReactNode;
  /** Something else that floats above the dock. */
  above?: ReactNode;
  children: ReactNode;
  scroll?: RefObject<HTMLElement | null>;
}

/** A page with the messages of the app on it. */
export function Frame({ above, ...page }: Props) {
  const { ui } = useShared();
  const { toast } = useStore(ui.state);
  return (
    <Page
      {...page}
      above={
        <>
          {above}
          {toast && <Toast key={toast.id} toast={toast} onGone={ui.dropToast} />}
        </>
      }
    />
  );
}

/** A page that lies over the flow, with a way back to it. In the browser's own settings there is nothing to go back to. */
export function SubPage({ title, dock, children }: { title: string; dock?: ReactNode; children: ReactNode }) {
  const { ui, host } = useShared();
  const back = host !== 'options' && <IconButton label={en.menu.back} icon={<ArrowLeft size={21} className="rtl:-scale-x-100" />} onClick={ui.back} />;
  return (
    <Frame top={<TopBar left={back || <span className="w-11" />} title={<Title className="text-[1.0625rem] leading-6">{title}</Title>} />} dock={dock}>
      <div className="animate-rise pb-6 pt-2">{children}</div>
    </Frame>
  );
}
