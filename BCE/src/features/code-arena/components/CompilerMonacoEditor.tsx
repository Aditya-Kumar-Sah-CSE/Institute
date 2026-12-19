'use client';

import '@/lib/monacoInit';
import Editor from '@monaco-editor/react';
import { useEffect, useRef } from 'react';

interface CompilerMonacoEditorProps {
  language: string;
  value: string;
  onChange: (value: string) => void;
  onEditorReady: (editor: any, monaco: any) => void;
}

/**
 * Lazy-loaded Monaco Editor wrapper for the Personal Compiler.
 * Defers downloading @monaco-editor/react AND the 1,780-line IntelliSense
 * completion provider until after the editor component mounts.
 */
export default function CompilerMonacoEditor({
  language,
  value,
  onChange,
  onEditorReady,
}: CompilerMonacoEditorProps) {
  const mountedRef = useRef(true);
  const monacoInstanceRef = useRef<any>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  return (
    <Editor
      height="100%"
      theme="vs-dark"
      language={language}
      value={value}
      onChange={(nextVal) => onChange(nextVal ?? '')}
      onMount={(editor, monaco) => {
        monacoInstanceRef.current = monaco;
        onEditorReady(editor, monaco);

        // Load IntelliSense provider definitions lazily after editor is interactive
        const loadIntelliSense = () => {
          if (!mountedRef.current || !monacoInstanceRef.current) return;
          void import('../lib/monacoIntelliSense')
            .then((mod) => {
              if (mountedRef.current && monacoInstanceRef.current) {
                mod.registerMonacoIntelliSense(monacoInstanceRef.current);
              }
            })
            .catch(() => {
              // Non-critical enhancement; basic Monaco editing remains active
            });
        };

        const win = window as Window & {
          requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        };
        if (typeof win.requestIdleCallback === 'function') {
          win.requestIdleCallback(loadIntelliSense, { timeout: 1200 });
        } else {
          setTimeout(loadIntelliSense, 150);
        }
      }}
      options={{
        automaticLayout: true,
        minimap: { enabled: false },
        fontSize: 14,
        glyphMargin: true,
        quickSuggestions: { other: true, comments: false, strings: false },
        suggestOnTriggerCharacters: true,
        parameterHints: { enabled: true },
        wordBasedSuggestions: 'currentDocument',
        tabCompletion: 'on',
        acceptSuggestionOnEnter: 'on',
        autoClosingBrackets: 'always',
        autoClosingQuotes: 'always',
        scrollBeyondLastLine: false,
      }}
    />
  );
}

