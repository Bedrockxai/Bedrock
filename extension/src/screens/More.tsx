import { FileText, Flag, ListChecks, Pencil, SquarePen, Undo2 } from 'lucide-react';
import type { FlowOf } from '../app/state';
import { useApp, useLeave, useStore } from '../app/useApp';
import type { Deliver } from '../app/useDeliver';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { en } from '../strings/en';

interface Props {
  flow: FlowOf<'result'>;
  deliver: Deliver;
  plain: boolean;
  onPlain(plain: boolean): void;
  onClose(): void;
}

export function More({ flow, deliver, plain, onPlain, onClose }: Props) {
  const { panel, outside } = useApp();
  const leave = useLeave();
  const { inserted } = useStore(panel.state);
  const pick = (then: () => void) => () => {
    onClose();
    then();
  };
  return (
    <Sheet title={en.more.title} onClose={onClose}>
      {inserted && <Row title={en.more.undoInsert} detail={en.more.undoInsertDetail} icon={<Undo2 size={20} />} onClick={pick(() => void deliver.undo())} />}
      <Row title={en.more.editIdea} icon={<Pencil size={20} />} onClick={pick(() => leave(() => panel.send({ type: 'editIdea' })))} />
      {flow.questions.length > 0 && <Row title={en.more.editAnswers} icon={<ListChecks size={20} />} onClick={pick(() => leave(() => panel.send({ type: 'back' })))} />}
      <Row title={plain ? en.more.formatted : en.more.plain} icon={<FileText size={20} />} onClick={pick(() => onPlain(!plain))} />
      <Row title={en.more.startNew} icon={<SquarePen size={20} />} onClick={pick(() => leave(() => panel.send({ type: 'new' })))} />
      <Row title={en.more.report} detail={en.more.reportDetail} icon={<Flag size={20} />} onClick={pick(() => outside.mail(en.more.reportSubject))} />
    </Sheet>
  );
}
