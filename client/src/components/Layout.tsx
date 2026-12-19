import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconButton, Spinner } from './ui';
import { Icon } from './Icon';
import { useStore } from '../store';
import { api } from '../net';

/** Standard page: safe-area header, scrollable body, optional sticky footer. */
export function Screen({
  title,
  back,
  onBack,
  right,
  footer,
  children,
  wide,
  bodyClassName = '',
}: {
  title?: ReactNode;
  back?: string | boolean;
  onBack?: () => void;
  right?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
  wide?: boolean;
  bodyClassName?: string;
}) {
  const navigate = useNavigate();
  const goBack = () => {
    if (onBack) return onBack();
    if (typeof back === 'string') navigate(back);
    else navigate(-1);
  };
  return (
    <div className="flex h-full flex-col">
      {(title || back || right) && (
        <header className="pt-safe px-safe shrink-0">
          <div className={`mx-auto flex h-14 items-center gap-1 ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}>
            {back ? <IconButton icon="back" label="返回" onClick={goBack} className="-ml-2" /> : <span className="w-1" />}
            <h1 className="min-w-0 flex-1 truncate font-display text-[17px] font-semibold text-soft">{title}</h1>
            <div className="flex items-center gap-1">{right}</div>
          </div>
        </header>
      )}
      <main className={`scroll-area px-safe min-h-0 flex-1 ${bodyClassName}`}>
        <div className={`mx-auto w-full pb-6 ${wide ? 'max-w-6xl' : 'max-w-2xl'}`}>{children}</div>
      </main>
      {footer && (
        <footer className="px-safe pb-safe-2 shrink-0 border-t border-white/[0.06] bg-ink-900/80 pt-3 backdrop-blur-xl">
          <div className="mx-auto w-full max-w-xl">{footer}</div>
        </footer>
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const dismiss = useStore((s) => s.dismissToast);
  const icon = { info: 'info', success: 'check', error: 'close', warn: 'info' } as const;
  const tone = {
    info: 'text-accent-300',
    success: 'text-ok',
    error: 'text-bad',
    warn: 'text-warn',
  };
  return (
    <div
      className="pointer-events-none fixed inset-x-0 z-[60] flex flex-col items-center gap-2 px-4"
      style={{ top: 'calc(var(--vv-top) + var(--safe-top) + 60px)' }}
      aria-live="polite"
    >
      {toasts.map((t) => (
        <button
          key={t.id}
          onClick={() => dismiss(t.id)}
          className="surface-strong pointer-events-auto flex max-w-md animate-fade-up items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-[13px] text-soft"
        >
          <Icon name={icon[t.kind]} size={18} className={`shrink-0 ${tone[t.kind]}`} />
          <span>{t.text}</span>
        </button>
      ))}
    </div>
  );
}

export function ConnectionBanner() {
  const conn = useStore((s) => s.conn);
  const inRoom = useStore((s) => !!s.session);
  const replaced = useStore((s) => s.replaced);

  if (replaced) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink-950/90 p-6 backdrop-blur" style={{ top: 'var(--vv-top)', height: 'var(--app-height)' }}>
        <div className="surface-strong max-w-sm animate-scale-in p-6 text-center">
          <Icon name="link" size={28} className="mx-auto mb-3 text-accent-300" />
          <h2 className="mb-2 font-display text-lg font-semibold">已在其他視窗開啟</h2>
          <p className="mb-5 text-[14px] text-soft-muted">你的遊戲身分正在另一個分頁或裝置上使用。</p>
          <button className="h-12 w-full rounded-xl bg-accent-500 font-semibold text-white" onClick={() => api.reclaim()}>
            在這裡繼續遊戲
          </button>
        </div>
      </div>
    );
  }

  if (conn === 'online' || !inRoom) return null;
  return (
    <div className="fixed inset-x-0 z-[55] flex justify-center px-4" style={{ top: 'calc(var(--vv-top) + max(var(--safe-top), 6px) + 6px)' }}>
      <div className="flex items-center gap-2 rounded-full border border-warn/30 bg-ink-900/95 px-4 py-2 text-[13px] text-warn shadow-card backdrop-blur">
        {conn === 'connecting' ? <Spinner size={14} /> : <Icon name="wifiOff" size={15} />}
        {conn === 'connecting' ? '重新連線中…' : '連線中斷，正在嘗試重新連線'}
      </div>
    </div>
  );
}

export function FullscreenMessage({ children }: { children: ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center text-soft-muted">{children}</div>;
}
