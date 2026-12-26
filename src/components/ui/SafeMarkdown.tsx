import { useMemo } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { prepareSafeMarkdown } from '../../lib/safeMarkdown';

interface SafeMarkdownProps {
  children: string;
  components?: Components;
}

export function SafeMarkdown({ children, components }: SafeMarkdownProps) {
  const prepared = useMemo(() => prepareSafeMarkdown(children || ''), [children]);

  if (prepared.mode === 'plain') {
    return (
      <div className="whitespace-pre-wrap break-words font-sans text-zinc-200 leading-relaxed">
        {prepared.text}
      </div>
    );
  }

  return <ReactMarkdown components={components}>{prepared.text}</ReactMarkdown>;
}
