import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { registerRichText } from '@lexical/rich-text';
import { $getRoot, COMMAND_PRIORITY_HIGH, createEditor, KEY_ENTER_COMMAND } from 'lexical';
import { startReport } from './report';

const place = document.querySelector<HTMLElement>('#editor');
if (!place) throw new Error('No place for the editor');
const editor = createEditor({ namespace: 'chat', onError: (error) => { throw error; } });
editor.setRootElement(place);
registerRichText(editor);
registerHistory(editor, createEmptyHistoryState(), 300);

const report = startReport(() => editor.getEditorState().read(() => $getRoot().getTextContent()));
editor.registerCommand(
  KEY_ENTER_COMMAND,
  (event) => {
    if (event?.shiftKey) return false;
    event?.preventDefault();
    report.sends++;
    $getRoot().clear();
    return true;
  },
  COMMAND_PRIORITY_HIGH,
);
