import { useEffect, useState } from 'react';
import { useShared, useStore } from '../app/useApp';
import { Group } from '../components/Group';
import { Row } from '../components/Row';
import { SegmentedControl } from '../components/SegmentedControl';
import { Sheet } from '../components/Sheet';
import { Toggle } from '../components/Toggle';
import { SIGN_IN, SOURCE_URL } from '../config';
import { SITES } from '../sites/hosts';
import { Background, TextSize, type Settings as Values } from '../storage/settings';
import { en } from '../strings/en';
import { AccountGroup } from './AccountGroup';
import { SubPage } from './Frame';

/** The keys can be changed in the browser while this page is open. */
function useShortcut(): string | null {
  const { outside } = useShared();
  const [keys, setKeys] = useState<string | null>(null);
  useEffect(() => {
    const read = () => void outside.shortcut().then(setKeys);
    read();
    addEventListener('focus', read);
    return () => removeEventListener('focus', read);
  }, [outside]);
  return keys;
}

export default function Settings() {
  const { panel, settings, ui, outside } = useShared();
  const values = useStore(settings);
  const keys = useShortcut();
  const [picks, setPicks] = useState(false);
  const words = en.settings;
  const set = (change: Partial<Values>) => settings.set({ ...values, ...change });

  const keep = (on: boolean) => {
    // Drafts have another place now, so what is open is written there
    if (on) {
      set({ keepDrafts: true });
      void panel?.save();
      return;
    }
    ui.ask({
      title: words.askForget,
      body: words.askForgetBody,
      yes: words.forgetYes,
      no: words.forgetNo,
      danger: true,
      onYes: () => {
        // First the setting, so that nothing new is written while the old is deleted
        set({ keepDrafts: false });
        void outside.forgetPrompts().then(() => panel?.save());
      },
    });
  };
  const clear = () =>
    ui.ask({
      title: words.askClear,
      body: words.askClearBody,
      yes: words.clearYes,
      no: words.clearNo,
      danger: true,
      onYes: () => void outside.clearLocal().then(() => ui.toast(words.cleared)),
    });

  return (
    <SubPage title={words.title}>
      <Group title={words.appearance}>
        <Row title={words.background} value={words.backgrounds[values.background]} leads="choice" onClick={() => setPicks(true)} />
        <SegmentedControl title={words.textSize} value={values.textSize} options={TextSize.options.map((value) => ({ value, label: words.textSizes[value] }))} onChange={(textSize) => set({ textSize })} />
        <Toggle title={words.reduceMotion} detail={words.reduceMotionDetail} on={values.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
      </Group>

      <Group title={words.sites} note={words.sitesNote}>
        {SITES.filter((site) => site.button).map(({ id, name }) => (
          <Toggle key={id} title={name} on={!values.hiddenSites.includes(id)} onChange={(on) => set({ hiddenSites: on ? values.hiddenSites.filter((s) => s !== id) : [...values.hiddenSites, id] })} />
        ))}
      </Group>

      <Group title={words.shortcut} note={outside.inSidebar() ? `${words.shortcutNote} ${words.shortcutSidebar}` : words.shortcutNote}>
        <Row title={words.shortcutTitle} value={keys ?? words.shortcutNone} leads="out" onClick={() => void outside.changeShortcut()} />
      </Group>

      <Group title={words.privacy} note={words.privacyNote}>
        <Toggle title={words.keepDrafts} detail={words.keepDraftsDetail} on={values.keepDrafts} onChange={keep} />
        <Row title={words.clear} detail={words.clearDetail} danger onClick={clear} />
      </Group>

      {SIGN_IN && <AccountGroup />}

      <Group title={words.about}>
        <p className="flex min-h-[3.25rem] items-center justify-between px-3 text-action font-medium">
          {words.version} <span className="text-muted font-normal text-sub">{outside.version()}</span>
        </p>
        <Row title={words.source} leads="out" onClick={() => void outside.openTab(SOURCE_URL)} />
        <Row title={words.privacyPolicy} leads="out" onClick={() => void outside.openWeb('/privacy')} />
        <Row title={words.terms} leads="out" onClick={() => void outside.openWeb('/terms')} />
        <Row title={words.support} leads="out" onClick={() => outside.mail(words.supportSubject)} />
      </Group>

      {picks && (
        <Sheet title={words.background} onClose={() => setPicks(false)}>
          {Background.options.map((background) => (
            <Row
              key={background}
              title={words.backgrounds[background]}
              icon={<span data-background={background} className="block size-5 rounded-full border border-faint bg-raised" />}
              chosen={background === values.background}
              onClick={() => {
                set({ background });
                setPicks(false);
              }}
            />
          ))}
        </Sheet>
      )}
    </SubPage>
  );
}
