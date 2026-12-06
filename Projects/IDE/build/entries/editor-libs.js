// Core editor: loaded on startup by js/editor.js and js/search.js.
export { EditorState } from '@codemirror/state';
export {
  EditorView, keymap, lineNumbers, highlightActiveLine,
  highlightActiveLineGutter, drawSelection
} from '@codemirror/view';
export { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
export {
  syntaxHighlighting, HighlightStyle, bracketMatching, foldGutter,
  foldKeymap, indentOnInput, indentUnit, StreamLanguage
} from '@codemirror/language';
export {
  closeBrackets, closeBracketsKeymap, autocompletion,
  completionKeymap, startCompletion
} from '@codemirror/autocomplete';
export { tags } from '@lezer/highlight';
export { SearchCursor } from '@codemirror/search';

export { javascript } from '@codemirror/lang-javascript';
export { html }       from '@codemirror/lang-html';
export { css }        from '@codemirror/lang-css';
export { python }     from '@codemirror/lang-python';
export { markdown }   from '@codemirror/lang-markdown';
export { json }       from '@codemirror/lang-json';
