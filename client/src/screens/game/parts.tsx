import type { PublicPlayer, RoomView, YesNo } from '@shared/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { formatSeconds, useCountdown } from '../../hooks';

export const YESNO_LABEL: Record<YesNo, string> = { yes: '是', no: '否', unsure: '不確定' };
export const YESNO_TONE: Record<YesNo, string> = {
  yes: 'bg-ok/15 text-ok border-ok/25',
  no: 'bg-bad/15 text-bad border-bad/25',
  unsure: 'bg-warn/15 text-warn border-warn/25',
};

export function Timer({ endsAt, total, compact }: { endsAt: number; total: number; compact?: boolean }) {
  const left = useCountdown(endsAt);
  const pct = total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
  const urgent = left <= 10;
  const r = 15;
  const c = 2 * Math.PI * r;
  return (
    <div
      className={`flex items-center gap-2 rounded-full border px-2.5 py-1 ${urgent ? 'border-bad/30 bg-bad/10 text-bad' : 'border-white/10 bg-white/[0.05] text-soft'}`}
      role="timer"
      aria-label={`剩餘 ${left} 秒`}
      data-testid="timer"
    >
      <svg width={compact ? 22 : 26} height={compact ? 22 : 26} viewBox="0 0 36 36" className="-rotate-90">
        <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeOpacity=".18" strokeWidth="4" />
        <circle
          cx="18"
          cy="18"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="4"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - pct)}
          style={{ transition: 'stroke-dashoffset 250ms linear' }}
        />
      </svg>
      <span className={`tabular font-display font-semibold ${compact ? 'text-[15px]' : 'text-[17px]'} ${urgent ? 'animate-pulse-soft' : ''}`}>{formatSeconds(left)}</span>
    </div>
  );
}

export function usePlayers(room: RoomView) {
  const map = new Map(room.players.map((p) => [p.id, p]));
  return (id: string): PublicPlayer | undefined => map.get(id);
}

export function PlayersPanel({ room, dense }: { room: RoomView; dense?: boolean }) {
  const round = room.round;
  const correctIds = new Set(round?.guesses.filter((g) => g.correct).map((g) => g.playerId));
  const sorted = [...room.players].sort((a, b) => b.score - a.score);
  return (
    <ul className="space-y-2" data-testid="players-panel">
      {sorted.map((p, i) => {
        const setter = round?.setterId === p.id;
        const correct = correctIds.has(p.id);
        return (
          <li
            key={p.id}
            className={`flex items-center gap-3 rounded-xl border px-3 transition ${dense ? 'py-2' : 'py-2.5'} ${
              setter ? 'border-accent-400/30 bg-accent-500/[0.08]' : correct ? 'border-ok/20 bg-ok/[0.06]' : 'border-white/[0.05] bg-white/[0.02]'
            }`}
          >
            <span className="tabular w-4 text-center text-[13px] font-semibold text-soft-dim">{i + 1}</span>
            <Avatar avatar={p.avatar} size={dense ? 34 : 38} online={p.online} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[14px] font-semibold text-soft">{p.name}</span>
                {p.id === room.meId && <span className="text-[11px] text-soft-dim">你</span>}
                {p.isHost && <Icon name="crown" size={13} className="shrink-0 text-warn" />}
              </div>
              <div className="text-[12px] text-soft-dim">
                {setter ? <span className="text-accent-300">出題者</span> : correct ? <span className="text-ok">本回合已猜中</span> : !p.online ? <span className="text-warn">離線中</span> : '猜題中'}
              </div>
            </div>
            <span className="tabular font-display text-[17px] font-bold text-soft">{p.score}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function PlayerLine({ p, size = 28 }: { p?: PublicPlayer; size?: number }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-2">
      <Avatar avatar={p?.avatar ?? 'fox'} size={size} online={p?.online ?? false} />
      <span className="truncate text-[13px] font-semibold text-soft-muted">{p?.name ?? '（已離開）'}</span>
    </span>
  );
}
