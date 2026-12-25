import { useShared, useStore } from '../app/useApp';
import { useSignIn } from '../app/useSignIn';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { en } from '../strings/en';

/** Who is signed in, and the way in and out. */
export function AccountGroup() {
  const { account, ui, outside } = useShared();
  const person = useStore(account);
  const { start } = useSignIn();
  const words = en.settings;

  const leave = () => {
    outside.signOut().then(
      (told) => ui.toast(told ? words.signedOut : words.signedOutHere, told ? {} : { ms: 12_000 }),
      (error: unknown) => {
        console.error('Signing out did not work', error instanceof Error ? error.message : error);
        ui.toast(en.error.messages.UNKNOWN());
      },
    );
    ui.ask({ title: words.askDelete, body: words.askDeleteBody, yes: words.deleteYes, no: words.deleteNo, danger: true, onYes: () => void outside.deletePrompts() });
  };
  const signOut = () => ui.ask({ title: words.askSignOut, body: words.askSignOutBody, yes: words.signOutYes, no: words.signOutNo, onYes: leave });

  return (
    <Group title={words.account} {...(person ? {} : { note: words.accountNote })}>
      {person && (
        <div className="flex min-h-[3.25rem] flex-col justify-center px-3 py-2.5">
          <p className="text-action font-medium [overflow-wrap:anywhere]">{person.email}</p>
          <p className="text-small text-sub">{words.plan(person.plan)}</p>
        </div>
      )}
      {person && <Row title={words.manage} leads="out" onClick={() => void outside.openWeb('/app/settings')} />}
      {/* One button for both, so the keyboard stays where it is when the person has signed out */}
      <Row title={person ? words.signOut : en.signIn.go} {...(person ? {} : { leads: 'out' as const })} onClick={person ? signOut : start} />
    </Group>
  );
}
