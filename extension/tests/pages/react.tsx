import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { startReport } from './report';

let current = '';
const report = startReport(() => current);

/** A text box that React controls: what is not in its state is thrown away at the next change. */
function Chat() {
  const [text, setText] = useState('');
  current = text;
  return (
    <>
      <textarea
        aria-label="Message"
        placeholder="Ask anything"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.shiftKey) return;
          e.preventDefault();
          report.sends++;
          setText('');
        }}
      />
      <output>{text.length}</output>
    </>
  );
}

const root = document.querySelector('#root');
if (root) flushSync(() => createRoot(root).render(<Chat />));
