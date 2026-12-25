import { Copy, FolderOpen, Trash2 } from 'lucide-react';
import { Row } from '../components/Row';
import { Sheet } from '../components/Sheet';
import { en } from '../strings/en';

interface Props {
  onOpen(): void;
  onCopy(): void;
  onRemove(): void;
  onClose(): void;
}

/** What can be done with a prompt in a list. */
export function PromptSheet({ onOpen, onCopy, onRemove, onClose }: Props) {
  const then = (act: () => void) => () => {
    onClose();
    act();
  };
  return (
    <Sheet title={en.recent.what} onClose={onClose}>
      <Row title={en.recent.open} icon={<FolderOpen size={20} />} onClick={then(onOpen)} />
      <Row title={en.recent.copy} icon={<Copy size={20} />} onClick={then(onCopy)} />
      <Row title={en.recent.remove} icon={<Trash2 size={20} />} danger onClick={then(onRemove)} />
    </Sheet>
  );
}
