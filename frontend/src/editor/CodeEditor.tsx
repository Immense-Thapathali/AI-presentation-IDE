import { useEffect, useRef } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState, type Extension } from '@codemirror/state';
import { StreamLanguage } from '@codemirror/language';
import { python } from '@codemirror/lang-python';
import { stex } from '@codemirror/legacy-modes/mode/stex';
import { linter, forceLinting, type Diagnostic as LintDiagnostic } from '@codemirror/lint';
import type { Diagnostic } from '../api/types';
import type { EditorLanguage } from './language';

function languageExtension(language: EditorLanguage): Extension[] {
  switch (language) {
    case 'python':
      return [python()];
    case 'latex':
      return [StreamLanguage.define(stex)];
    default:
      return [];
  }
}

export function CodeEditor({
  path,
  value,
  language,
  diagnostics,
  jumpToLine,
  onJumpHandled,
  readOnly = false,
  onChange,
}: {
  path: string;
  value: string;
  language: EditorLanguage;
  diagnostics: Diagnostic[];
  jumpToLine?: { line?: number; column?: number };
  onJumpHandled?: () => void;
  readOnly?: boolean;
  onChange: (value: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const diagnosticsRef = useRef(diagnostics);
  onChangeRef.current = onChange;
  diagnosticsRef.current = diagnostics;

  useEffect(() => {
    if (!containerRef.current) return;
    const toLintDiagnostics = (view: EditorView): LintDiagnostic[] =>
      diagnosticsRef.current.map((diagnostic) => {
        const lineNumber = Math.min(Math.max(diagnostic.line ?? 1, 1), view.state.doc.lines);
        const line = view.state.doc.line(lineNumber);
        const from = Math.min(line.from + Math.max((diagnostic.column ?? 1) - 1, 0), line.to);
        return {
          from,
          to: Math.min(from + 1, line.to),
          severity: diagnostic.severity === 'info' ? 'info' : diagnostic.severity,
          message: diagnostic.message,
        };
      });

    const view = new EditorView({
      parent: containerRef.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          ...languageExtension(language),
          EditorView.lineWrapping,
          EditorState.readOnly.of(readOnly),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
          linter((lintView) => toLintDiagnostics(lintView)),
        ],
      }),
    });
    viewRef.current = view;
    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // The editor view is recreated whenever the open file or its language changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, language, readOnly]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== value) {
      view.dispatch({ changes: { from: 0, to: current.length, insert: value } });
    }
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (view) forceLinting(view);
  }, [diagnostics]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || !jumpToLine?.line) return;
    const lineNumber = Math.min(Math.max(jumpToLine.line, 1), view.state.doc.lines);
    const line = view.state.doc.line(lineNumber);
    const pos = Math.min(line.from + Math.max((jumpToLine.column ?? 1) - 1, 0), line.to);
    view.dispatch({ selection: { anchor: pos }, scrollIntoView: true });
    view.focus();
    onJumpHandled?.();
  }, [jumpToLine, onJumpHandled]);

  return <div className="code-editor" ref={containerRef} aria-label={`Source editor for ${path}`} />;
}

export default CodeEditor;
