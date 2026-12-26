import { baseKeymap, chainCommands, exitCode } from 'prosemirror-commands';
import { history, redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Schema, type NodeSpec } from 'prosemirror-model';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { startReport } from './report';

const nodes: Record<string, NodeSpec> = {
  doc: { content: 'paragraph+' },
  paragraph: { content: 'inline*', group: 'block', parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
  text: { group: 'inline' },
};
const breaks: Record<string, NodeSpec> = { hard_break: { inline: true, group: 'inline', selectable: false, parseDOM: [{ tag: 'br' }], toDOM: () => ['br'] } };
const asked = new URLSearchParams(location.search);
/** The way chat boxes set it up: paragraphs and line breaks only, Enter sends. Some have no line breaks, only paragraphs. */
const schema = new Schema({ nodes: { ...nodes, ...(asked.has('paragraphs') ? {} : breaks) } });

// A busy browser reports a new selection late, and this report is the only way the editor learns about it
if (asked.has('late')) {
  let passing = false;
  const later = () => {
    passing = true;
    document.dispatchEvent(new Event('selectionchange'));
    passing = false;
  };
  window.addEventListener(
    'selectionchange',
    (event) => {
      if (passing) return;
      event.stopImmediatePropagation();
      setTimeout(later, Number(asked.get('late')));
    },
    true,
  );
}

const place = document.querySelector('#editor');
if (!place) throw new Error('No place for the editor');
const report = startReport(() => view.state.doc.textBetween(0, view.state.doc.content.size, '\n', '\n'));
const send = (state: EditorState, dispatch?: EditorView['dispatch']) => {
  report.sends++;
  dispatch?.(state.tr.delete(0, state.doc.content.size));
  return true;
};
const breakLine = chainCommands(exitCode, (state, dispatch) => {
  const { hard_break: node } = state.schema.nodes;
  dispatch?.((node ? state.tr.replaceSelectionWith(node.create()) : state.tr.split(state.selection.from)).scrollIntoView());
  return true;
});
const view = new EditorView(place, {
  state: EditorState.create({ schema, plugins: [history(), keymap({ 'Mod-z': undo, 'Mod-y': redo, 'Shift-Enter': breakLine, Enter: send }), keymap(baseKeymap)] }),
  attributes: { class: 'box', role: 'textbox', 'aria-label': 'Message' },
});
report.put = (text) => {
  const lines = text.split('\n').map((line) => schema.node('paragraph', null, line ? [schema.text(line)] : []));
  view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, lines));
};
