type SkeletonVariant =
  | 'grid'
  | 'sheets'
  | 'list'
  | 'problems'
  | 'detail'
  | 'profile'
  | 'table'
  | 'settings'
  | 'lesson'
  | 'hub'
  | 'auth'
  | 'chat';

interface PageSkeletonProps {
  variant?: SkeletonVariant;
  label?: string;
  wide?: boolean;
}

function CardSkeletonLines({ showFooter = true }: { showFooter?: boolean }) {
  return (
    <div className="ui-skeleton-card">
      <div className="ui-skeleton-row-main">
        <div className="ui-skeleton ui-skeleton--circle" />
        <div className="ui-skeleton-row-text">
          <div className="ui-skeleton ui-skeleton--line" style={{ width: '68%', height: '16px' }} />
          <div className="ui-skeleton ui-skeleton--line" style={{ width: '42%' }} />
        </div>
      </div>
      <div className="ui-skeleton ui-skeleton--line" />
      <div className="ui-skeleton ui-skeleton--line" style={{ width: '78%' }} />
      {showFooter && (
        <div className="ui-skeleton-toolbar" style={{ justifyContent: 'space-between', marginTop: '4px' }}>
          <div className="ui-skeleton ui-skeleton--pill" style={{ width: '82px', height: '24px' }} />
          <div className="ui-skeleton ui-skeleton--btn" style={{ width: '96px', height: '32px' }} />
        </div>
      )}
    </div>
  );
}

function RowSkeleton({ withBadge = true }: { withBadge?: boolean }) {
  return (
    <div className="ui-skeleton-row">
      <div className="ui-skeleton-row-main">
        <div className="ui-skeleton ui-skeleton--circle" style={{ width: '28px', height: '28px' }} />
        <div className="ui-skeleton-row-text">
          <div className="ui-skeleton ui-skeleton--line" style={{ width: '56%', height: '15px' }} />
          <div className="ui-skeleton-toolbar">
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '64px', height: '18px' }} />
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '74px', height: '18px' }} />
          </div>
        </div>
      </div>
      {withBadge && (
        <div className="ui-skeleton-toolbar">
          <div className="ui-skeleton ui-skeleton--pill" style={{ width: '58px', height: '24px' }} />
          <div className="ui-skeleton ui-skeleton--btn" style={{ width: '94px', height: '32px' }} />
        </div>
      )}
    </div>
  );
}

export default function PageSkeleton({
  variant = 'grid',
  label = 'Loading content...',
  wide = false,
}: PageSkeletonProps) {
  return (
    <div
      className={wide ? 'ui-skeleton-page ui-skeleton-page--wide' : 'ui-skeleton-page'}
      role="status"
      aria-busy="true"
      aria-label={label}
    >
      <span className="sr-only">{label}</span>

      {variant === 'hub' && (
        <>
          <div className="ui-skeleton" style={{ height: '44px', width: '100%', borderRadius: '10px' }} />
          <div className="ui-skeleton" style={{ height: '188px', width: '100%', borderRadius: '16px' }} />
          <div className="ui-skeleton-stat-grid">
            <CardSkeletonLines />
            <CardSkeletonLines />
            <CardSkeletonLines />
            <CardSkeletonLines />
          </div>
        </>
      )}

      {variant === 'sheets' && (
        <>
          <div className="ui-skeleton-header">
            <div className="ui-skeleton ui-skeleton--title" />
            <div className="ui-skeleton ui-skeleton--line" style={{ width: 'min(420px, 85%)' }} />
          </div>
          <div className="ui-skeleton-toolbar">
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '88px' }} />
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '112px' }} />
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '124px' }} />
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '92px' }} />
            <div className="ui-skeleton ui-skeleton--pill" style={{ width: '100px' }} />
          </div>
          <div className="ui-skeleton ui-skeleton--line" style={{ width: '180px', height: '18px', marginTop: '4px' }} />
          <div className="ui-skeleton-grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardSkeletonLines key={i} />
            ))}
          </div>
        </>
      )}

      {variant === 'grid' && (
        <>
          <div className="ui-skeleton-header">
            <div className="ui-skeleton ui-skeleton--title" />
            <div className="ui-skeleton ui-skeleton--line" style={{ width: 'min(380px, 80%)' }} />
          </div>
          <div className="ui-skeleton-grid">
            {Array.from({ length: 6 }).map((_, i) => (
              <CardSkeletonLines key={i} />
            ))}
          </div>
        </>
      )}

      {variant === 'problems' && (
        <>
          <div className="ui-skeleton-header">
            <div className="ui-skeleton ui-skeleton--title" />
            <div className="ui-skeleton-toolbar">
              <div className="ui-skeleton" style={{ height: '38px', width: 'min(320px, 100%)', borderRadius: '8px' }} />
              <div className="ui-skeleton ui-skeleton--pill" style={{ width: '100px', height: '34px' }} />
              <div className="ui-skeleton ui-skeleton--pill" style={{ width: '92px', height: '34px' }} />
              <div className="ui-skeleton ui-skeleton--pill" style={{ width: '88px', height: '34px' }} />
            </div>
          </div>
          <div className="ui-skeleton-list">
            {Array.from({ length: 8 }).map((_, i) => (
              <RowSkeleton key={i} />
            ))}
          </div>
        </>
      )}

      {variant === 'list' && (
        <>
          <div className="ui-skeleton-header">
            <div className="ui-skeleton ui-skeleton--title" />
            <div className="ui-skeleton ui-skeleton--line" style={{ width: 'min(340px, 75%)' }} />
          </div>
          <div className="ui-skeleton-list">
            {Array.from({ length: 5 }).map((_, i) => (
              <RowSkeleton key={i} withBadge={false} />
            ))}
          </div>
        </>
      )}

      {variant === 'table' && (
        <>
          <div className="ui-skeleton-header">
            <div className="ui-skeleton ui-skeleton--title" />
            <div className="ui-skeleton-toolbar">
              <div className="ui-skeleton ui-skeleton--pill" style={{ width: '110px', height: '32px' }} />
              <div className="ui-skeleton ui-skeleton--pill" style={{ width: '110px', height: '32px' }} />
            </div>
          </div>
          <div className="ui-skeleton-grid" style={{ alignItems: 'end' }}>
            <div className="ui-skeleton" style={{ height: '120px', borderRadius: '12px' }} />
            <div className="ui-skeleton" style={{ height: '152px', borderRadius: '12px' }} />
            <div className="ui-skeleton" style={{ height: '104px', borderRadius: '12px' }} />
          </div>
          <div className="ui-skeleton-list">
            {Array.from({ length: 6 }).map((_, i) => (
              <RowSkeleton key={i} />
            ))}
          </div>
        </>
      )}

      {variant === 'detail' && (
        <>
          <div className="ui-skeleton" style={{ height: '140px', width: '100%', borderRadius: '12px' }} />
          <div className="ui-skeleton-list">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="ui-skeleton-card">
                <div className="ui-skeleton ui-skeleton--line" style={{ width: '48%', height: '16px' }} />
                <div className="ui-skeleton ui-skeleton--line" />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: '72%' }} />
              </div>
            ))}
          </div>
        </>
      )}

      {variant === 'profile' && (
        <>
          <div className="ui-skeleton-profile-hero">
            <div className="ui-skeleton ui-skeleton--circle" style={{ width: '72px', height: '72px' }} />
            <div className="ui-skeleton-row-text">
              <div className="ui-skeleton ui-skeleton--title" style={{ width: '200px' }} />
              <div className="ui-skeleton ui-skeleton--line" style={{ width: 'min(300px, 75%)' }} />
              <div className="ui-skeleton-toolbar">
                <div className="ui-skeleton ui-skeleton--pill" style={{ width: '78px', height: '24px' }} />
                <div className="ui-skeleton ui-skeleton--pill" style={{ width: '92px', height: '24px' }} />
              </div>
            </div>
          </div>
          <div className="ui-skeleton-stat-grid">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="ui-skeleton-card">
                <div className="ui-skeleton ui-skeleton--line" style={{ width: '50%' }} />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: '72%', height: '24px' }} />
              </div>
            ))}
          </div>
          <div className="ui-skeleton-grid ui-skeleton-grid--2">
            <div className="ui-skeleton" style={{ height: '180px', borderRadius: '12px' }} />
            <div className="ui-skeleton" style={{ height: '180px', borderRadius: '12px' }} />
          </div>
        </>
      )}

      {variant === 'settings' && (
        <>
          <div className="ui-skeleton-header">
            <div className="ui-skeleton ui-skeleton--title" style={{ width: '180px' }} />
            <div className="ui-skeleton ui-skeleton--line" style={{ width: 'min(320px, 80%)' }} />
          </div>
          <div className="ui-skeleton" style={{ height: '92px', width: '100%', borderRadius: '12px' }} />
          <div className="ui-skeleton-grid ui-skeleton-grid--2">
            <div className="ui-skeleton" style={{ height: '220px', borderRadius: '12px' }} />
            <div className="ui-skeleton" style={{ height: '220px', borderRadius: '12px' }} />
          </div>
        </>
      )}

      {variant === 'auth' && (
        <div className="ui-skeleton-auth-wrap">
          <div className="ui-skeleton-auth-card">
            <div className="ui-skeleton ui-skeleton--circle" style={{ width: '56px', height: '56px', alignSelf: 'center' }} />
            <div className="ui-skeleton ui-skeleton--title" style={{ width: '58%', alignSelf: 'center' }} />
            <div className="ui-skeleton ui-skeleton--line" style={{ width: '76%', alignSelf: 'center' }} />
            <div className="ui-skeleton" style={{ height: '42px', width: '100%', borderRadius: '8px', marginTop: '6px' }} />
            <div className="ui-skeleton" style={{ height: '42px', width: '100%', borderRadius: '8px' }} />
            <div className="ui-skeleton ui-skeleton--btn" style={{ height: '42px', width: '100%', marginTop: '4px' }} />
          </div>
        </div>
      )}

      {variant === 'chat' && (
        <div className="ui-skeleton-chat-shell">
          <div className="ui-skeleton-chat-list">
            <div className="ui-skeleton" style={{ height: '36px', width: '100%', borderRadius: '8px' }} />
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="ui-skeleton-row-main" style={{ padding: '6px 0' }}>
                <div className="ui-skeleton ui-skeleton--circle" style={{ width: '36px', height: '36px' }} />
                <div className="ui-skeleton-row-text">
                  <div className="ui-skeleton ui-skeleton--line" style={{ width: '62%' }} />
                  <div className="ui-skeleton ui-skeleton--line" style={{ width: '84%', height: '10px' }} />
                </div>
              </div>
            ))}
          </div>
          <div className="ui-skeleton-chat-pane">
            <div className="ui-skeleton-row-main" style={{ paddingBottom: '10px', borderBottom: '1px solid var(--border)' }}>
              <div className="ui-skeleton ui-skeleton--circle" style={{ width: '36px', height: '36px' }} />
              <div className="ui-skeleton-row-text">
                <div className="ui-skeleton ui-skeleton--line" style={{ width: '160px', height: '14px' }} />
                <div className="ui-skeleton ui-skeleton--line" style={{ width: '96px', height: '10px' }} />
              </div>
            </div>
            <div className="ui-skeleton-chat-messages">
              <div className="ui-skeleton ui-skeleton-bubble" style={{ width: '58%' }} />
              <div className="ui-skeleton ui-skeleton-bubble ui-skeleton-bubble--self" style={{ width: '48%' }} />
              <div className="ui-skeleton ui-skeleton-bubble" style={{ width: '66%' }} />
              <div className="ui-skeleton ui-skeleton-bubble ui-skeleton-bubble--self" style={{ width: '52%' }} />
            </div>
            <div className="ui-skeleton" style={{ height: '44px', width: '100%', borderRadius: '10px', marginTop: 'auto' }} />
          </div>
        </div>
      )}

      {variant === 'lesson' && (
        <>
          <div className="ui-skeleton" style={{ height: '48px', width: '100%', borderRadius: '10px' }} />
          <div className="ui-skeleton-lesson-split">
            <div className="ui-skeleton-card" style={{ minHeight: '340px' }}>
              <div className="ui-skeleton ui-skeleton--title" style={{ width: '72%' }} />
              <div className="ui-skeleton ui-skeleton--line" />
              <div className="ui-skeleton ui-skeleton--line" style={{ width: '92%' }} />
              <div className="ui-skeleton ui-skeleton--line" style={{ width: '84%' }} />
              <div className="ui-skeleton" style={{ height: '150px', width: '100%', marginTop: '8px' }} />
            </div>
            <div className="ui-skeleton-card" style={{ minHeight: '340px' }}>
              <div className="ui-skeleton-toolbar" style={{ justifyContent: 'space-between' }}>
                <div className="ui-skeleton ui-skeleton--pill" style={{ width: '110px' }} />
                <div className="ui-skeleton ui-skeleton--btn" style={{ width: '88px', height: '30px' }} />
              </div>
              <div className="ui-skeleton" style={{ flex: 1, minHeight: '240px', width: '100%' }} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

