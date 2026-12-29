export type AgentInteractionState =
  | 'idle'
  | 'scanning'
  | 'reading'
  | 'resolving'
  | 'targeting'
  | 'clicking'
  | 'typing'
  | 'selecting'
  | 'scrolling'
  | 'navigating'
  | 'verifying'
  | 'success'
  | 'error';

export interface AgentVisualStatePayload {
  state: AgentInteractionState;
  targetText?: string;
  /** Viewport-relative coordinates matching getBoundingClientRect(). */
  targetRect?: {
    top: number;
    left: number;
    width: number;
    height: number;
  } | null;
  targetElementId?: string;
  message?: string;
  timestamp: number;
}

type Listener = (payload: AgentVisualStatePayload) => void;

let currentStatePayload: AgentVisualStatePayload = {
  state: 'idle',
  timestamp: Date.now(),
};

let _agentSessionActive = false;

export function setAgentSessionActive(active: boolean): void {
  _agentSessionActive = active;
  // Never float a permanent scanning cursor just because the AI drawer opened.
  // Always clear the overlay immediately when the drawer closes.
  if (!active) {
    setAgentVisualState('idle');
  }
}

export function isAgentSessionActive(): boolean {
  return _agentSessionActive;
}

const listeners = new Set<Listener>();

export function getAgentVisualState(): AgentVisualStatePayload {
  return currentStatePayload;
}

export function setAgentVisualState(
  state: AgentInteractionState,
  options: {
    targetText?: string;
    targetDomNode?: HTMLElement | null;
    targetRect?: { top: number; left: number; width: number; height: number } | null;
    targetElementId?: string;
    message?: string;
  } = {}
): void {
  let rect = options.targetRect || null;

  if (!rect && options.targetDomNode && typeof window !== 'undefined') {
    try {
      const r = options.targetDomNode.getBoundingClientRect();
      // Keep viewport-relative coordinates so fixed overlay never drifts on scroll
      rect = {
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      };
    } catch {
      rect = null;
    }
  }

  currentStatePayload = {
    state,
    targetText: options.targetText,
    targetRect: rect,
    targetElementId: options.targetElementId,
    message: options.message,
    timestamp: Date.now(),
  };

  listeners.forEach((fn) => {
    try {
      fn(currentStatePayload);
    } catch (err) {
      console.error('[AgentVisualState Listener Error]:', err);
    }
  });
}

export function subscribeAgentVisualState(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function resetAgentVisualState(): void {
  setAgentVisualState('idle');
}

let _scanProgress = { current: 0, total: 0 };

export function getScanProgress(): { current: number; total: number } {
  return { ..._scanProgress };
}

export function emitScanEvent(
  element: HTMLElement,
  label: string,
  state: 'scanning' | 'reading' = 'reading'
): void {
  if (!_agentSessionActive) return;
  setAgentVisualState(state, {
    targetText: label,
    targetDomNode: element,
    message: state === 'scanning' ? 'Scanning page...' : `Reading: ${label}`,
  });
}

export function emitScanEventAsync(
  element: HTMLElement,
  label: string,
  delayMs = 80,
  state: 'scanning' | 'reading' = 'reading'
): Promise<void> {
  if (!_agentSessionActive) return Promise.resolve();
  emitScanEvent(element, label, state);
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

export function emitScanSequence(
  elements: Array<{ el: HTMLElement; label: string }>,
  intervalMs = 120
): () => void {
  if (!_agentSessionActive || elements.length === 0) return () => {};
  let cancelled = false;
  let idx = 0;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let rafId: number | null = null;
  _scanProgress = { current: 0, total: elements.length };

  const step = () => {
    if (cancelled || idx >= elements.length || !_agentSessionActive) return;
    const { el, label } = elements[idx];
    _scanProgress.current = idx + 1;
    emitScanEvent(el, label, idx === 0 ? 'scanning' : 'reading');
    idx++;
    if (idx < elements.length) {
      timerId = setTimeout(() => {
        if (!cancelled) rafId = requestAnimationFrame(step);
      }, intervalMs);
    } else {
      _scanProgress = { current: 0, total: 0 };
    }
  };

  rafId = requestAnimationFrame(step);
  return () => {
    cancelled = true;
    if (timerId) clearTimeout(timerId);
    if (rafId) cancelAnimationFrame(rafId);
    _scanProgress = { current: 0, total: 0 };
  };
}
