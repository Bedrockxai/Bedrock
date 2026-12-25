import { ArrowLeft } from 'lucide-react';
import type { FlowOf } from '../app/state';
import { useApp, useStore } from '../app/useApp';
import { useSignIn } from '../app/useSignIn';
import { Button } from '../components/Button';
import { DotField } from '../components/DotField';
import { IconButton } from '../components/IconButton';
import { Logo } from '../components/Logo';
import { Title } from '../components/Title';
import { TopBar } from '../components/TopBar';
import { en } from '../strings/en';
import { Frame } from './Frame';

/** The server wants to know who is asking. What the person has written waits behind this screen. */
export function SignIn({ flow: { from } }: { flow: FlowOf<'error'> }) {
  const { panel, outside } = useApp();
  const { saved } = useStore(panel.state);
  const { going, start } = useSignIn();
  const answered = from.screen === 'writing' && from.questions.length > 0;
  const why = `${en.error.messages.SIGNED_OUT()}${saved ? ` ${answered ? en.error.saved : en.error.savedIdea}` : ''}`;
  const back = <IconButton label={answered ? en.error.back : en.error.backToIdea} icon={<ArrowLeft size={21} className="rtl:-scale-x-100" />} onClick={() => panel.send({ type: 'back' })} />;
  return (
    <Frame top={<TopBar left={back} title={null} />}>
      <DotField />
      <div className="flex flex-1 animate-rise flex-col items-center justify-center gap-4 py-6 text-center">
        <Logo size={60} />
        <div className="space-y-2">
          <Title about="why">{en.name}</Title>
          <p className="max-w-[20rem] text-balance text-body text-sub">{en.signIn.body}</p>
        </div>
      </div>
      <div className="flex flex-col gap-2 pb-2">
        <p id="why" className="self-center text-balance rounded-2xl bg-bg px-3 py-1 text-center text-muted text-text">
          {going ? en.signIn.going : why}
        </p>
        <Button kind="main" onClick={start}>
          {en.signIn.go}
        </Button>
        <nav aria-label={en.signIn.footer} className="flex flex-wrap justify-center self-center rounded-3xl bg-bg">
          <Button kind="quiet" onClick={() => void outside.openWeb('/privacy')}>
            {en.settings.privacyPolicy}
          </Button>
          <Button kind="quiet" onClick={() => void outside.openWeb('/terms')}>
            {en.settings.terms}
          </Button>
          <Button kind="quiet" onClick={() => outside.mail(en.settings.supportSubject)}>
            {en.settings.support}
          </Button>
        </nav>
      </div>
    </Frame>
  );
}
