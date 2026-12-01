import UnifiedLabWorkspace from '@/components/lab/UnifiedLabWorkspace';

export const metadata = {
  title: 'SQL + LaTeX Lab | SmartLearn',
  description: 'Unified interactive SQL sandbox and Voice-controlled LaTeX/KaTeX editor.',
};

export default function UnifiedLabPage() {
  return (
    <div style={{ padding: '0 0 var(--space-xl) 0', width: '100%' }}>
      <UnifiedLabWorkspace initialTab="sql" />
    </div>
  );
}

