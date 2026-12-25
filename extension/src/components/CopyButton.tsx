import { Check, Copy } from 'lucide-react';
import { useBriefly } from '../lib/hooks';
import { IconButton } from './IconButton';

interface Props {
  label: string;
  /** Takes the place of the name for a moment. */
  done: string;
  /** False when the browser did not allow it. */
  onCopy(): Promise<boolean>;
  size?: number;
  className?: string;
}

/** Shows for a moment that it worked, right where the person looks. */
export function CopyButton({ label, done, onCopy, size = 18, className = '' }: Props) {
  const [copied, show] = useBriefly();
  return <IconButton className={className} label={copied ? done : label} icon={copied ? <Check size={size} className="text-accent" /> : <Copy size={size} />} onClick={() => void onCopy().then((worked) => worked && show())} />;
}
