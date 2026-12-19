import NodeAndPythonPlayground from '@/features/runtimes/components/NodeAndPythonPlayground';

export const metadata = {
  title: 'Node.js & Python .venv Playground | Debuggerzz',
  description: 'Browser WebContainer Node.js runtime + Python FastAPI Swagger /docs .venv sandbox.',
};

export default function NodePlaygroundPage() {
  return (
    <div style={{ padding: '0 0 var(--space-xl) 0', width: '100%' }}>
      <NodeAndPythonPlayground />
    </div>
  );
}

