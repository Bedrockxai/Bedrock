import { baseKeymap, chainCommands, exitCode } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Schema } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { startReport } from './report';

/** The way chat boxes set it up: paragraphs and line breaks only, Enter sends. */
const schema = new Schema({
  nodes: {
    doc: { content: 'paragraph+' },
    paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
    text: { group: 'inline' },
    hard_break: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] },
  },
});

const place = document.querySelector('#editor');
if (!place) throw new Error('No place for the editor');
const report = startReport(() => view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n'));
const send = (state: EditorState, dispatch?: EditorView['dispatch']) => {
  report.sends++;
  dispatch?.(state.tr.delete(0, state.doc.content.size));
  return true;
};
const breakLine = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(schema.nodes.hard_break.create()).scrollIntoView());
  return true;
});
const view = new EditorView(place, {
  state: EditorState.create({ schema, plugins: [history(), keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Enter': breakLine, Enter: send }), keymap(baseKeymap)] }),
  attributes: { class: 'box', role: 'textbox', 'aria-label': 'Message' },
});
