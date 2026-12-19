import UnifiedLabWorkspace from '@/components/lab/UnifiedLabWorkspace';

export const metadata = {
  title: 'SQL Lab | Debuggerzz',
  description: 'Interactive SQL sandbox.',
};

export default function UnifiedLabPage() {
  return (
    <div style={{ padding: '0 0 var(--space-xl) 0', width: '100%' }}>
      <UnifiedLabWorkspace />
    </div>
  );
}

