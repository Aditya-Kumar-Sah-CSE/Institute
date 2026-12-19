import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Code2 } from 'lucide-react';
import { createClient, getUser } from '@/lib/supabase/server';
import { getOrCreateProfile } from '@/lib/profile';
import { isFeatureAllowed } from '@/lib/feature-flags';
import {
  getWorkspaceTree,
  readWorkspaceFile,
  type ClientFileItem,
} from '@/features/code-arena/workspace-db';
import LockedFeatureScreen from '@/components/ui/LockedFeatureScreen';
import PersonalCompiler from '@/features/code-arena/components/PersonalCompiler';
import UserAvatar from '@/components/shared/UserAvatar';
import '@/features/code-arena/components/PersonalCompiler.css';

function findDefaultFile(nodes: ClientFileItem[]): ClientFileItem | null {
  for (const n of nodes) {
    if (n.kind === 'file' && n.path === 'main.cpp') return n;
    if (n.children) {
      const hit = findDefaultFile(n.children);
      if (hit) return hit;
    }
  }
  for (const n of nodes) {
    if (n.kind === 'file') return n;
    if (n.children) {
      const hit = findDefaultFile(n.children);
      if (hit) return hit;
    }
  }
  return null;
}

export default async function CompilerPage() {
  const [supabase, user] = await Promise.all([createClient(), getUser()]);
  if (!user) redirect('/login');

  // Reuses React cache() profile from DashboardLayout (zero extra profiles roundtrip)
  const userProfile = await getOrCreateProfile(user);

  // Run feature check and workspace metadata fetch in parallel (content loaded only for active file)
  const [isAllowed, initialCloudFiles] = await Promise.all([
    isFeatureAllowed('compiler', null, null, null, user.email, userProfile?.role),
    getWorkspaceTree(supabase, user.id, { includeContent: false }).catch((err) => {
      console.warn('Notice fetching workspace metadata:', err);
      return [] as ClientFileItem[];
    }),
  ]);

  if (!isAllowed) {
    return <LockedFeatureScreen featureName="Compiler" />;
  }

  const initialActiveFile = findDefaultFile(initialCloudFiles);
  let initialActiveContent: string | null = null;
  if (initialActiveFile) {
    try {
      initialActiveContent = await readWorkspaceFile(supabase, user.id, initialActiveFile.path);
    } catch {
      initialActiveContent = null;
    }
  }

  const profileName = userProfile?.display_name || userProfile?.full_name || userProfile?.name || 'Coder';
  const profileAvatar = userProfile?.avatar_url || '';

  return (
    <div className="code-arena-page ide-mode">
      {/* Compact IDE Header Bar */}
      <header className="code-arena-header-compact">
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Link
            href="/code-arena"
            className="oj-icon-btn"
            title="Back to Code Arena"
            aria-label="Back to Code Arena"
            style={{ textDecoration: 'none' }}
          >
            <ArrowLeft size={16} />
          </Link>
          <h1 className="compiler-page-badge">
            <Code2 size={13} aria-hidden="true" />
            <span>Personal Sandbox Compiler</span>
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Link
            href="/code-arena/profile"
            className="oj-icon-btn profile-avatar-btn"
            style={{ overflow: 'hidden', position: 'relative', width: '32px', height: '32px', borderRadius: '50%', flexShrink: 0, padding: 0 }}
            title={`View Profile: ${profileName}`}
            aria-label={`View Profile: ${profileName}`}
          >
            <UserAvatar url={profileAvatar} name={profileName} size={32} />
          </Link>
        </div>
      </header>

      <div className="code-arena-workspace-container">
        <PersonalCompiler
          currentUserId={user.id}
          initialCloudFiles={initialCloudFiles}
          initialActiveFile={initialActiveFile}
          initialActiveContent={initialActiveContent}
        />
      </div>
    </div>
  );
}
