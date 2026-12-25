import { Button } from './Button';
import { Sheet } from './Sheet';

export interface Question {
  title: string;
  body?: string;
  yes: string;
  no: string;
  /** Something is deleted. Then Enter alone does not do it. */
  danger?: boolean;
  onYes(): void;
  onNo?(): void;
}

interface Props extends Question {
  onNo(): void;
  /** Escape, or a tap beside it. */
  onClose(): void;
}

/** A question that has to be answered first. */
export function Ask({ title, body, yes, no, danger = false, onYes, onNo, onClose }: Props) {
  return (
    <Sheet title={title} {...(body ? { body } : {})} onClose={onClose}>
      <div className="flex flex-col gap-2 px-3 pb-2 pt-1">
        <Button kind={danger ? 'danger' : 'main'} onClick={onYes}>
          {yes}
        </Button>
        <Button
          ref={(button) => {
            button?.toggleAttribute('autofocus', danger);
          }}
          onClick={onNo}
        >
          {no}
        </Button>
      </div>
    </Sheet>
  );
}
