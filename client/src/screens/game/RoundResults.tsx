import { useState } from 'react';
import { REVEAL_SECONDS } from '@shared/constants';
import type { RoomView, RoundEndReason } from '@shared/types';
import { Avatar } from '../../components/Avatar';
import { Button } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { useCountdown } from '../../hooks';
import { api, errorText } from '../../net';
import { useStore } from '../../store';
import { PlayersPanel, usePlayers } from './parts';

export function reasonText(reason: RoundEndReason, firstName?: string) {
  switch (reason) {
    case 'all_correct':
      return '所有人都猜中了！';
    case 'first_correct':
      return `${firstName ?? '有人'} 搶先猜中！`;
    case 'timeout':
      return '時間到！';
    case 'setter_left':
      return '出題者離開了，本回合提前結束';
    case 'setter_timeout':
      return '出題者沒有在時間內出題';
    case 'not_enough_players':
      return '玩家人數不足';
    case 'voted':
      return '投票結束';
    case 'impostor_left':
      return '臥底離開了，本回合提前結束';
  }
}

export function RoundResults({ room }: { room: RoomView }) {
  const round = room.round!;
  const s = round.summary!;
  const get = usePlayers(room);
  const toast = useStore((st) => st.toast);
  const left = useCountdown(round.phaseEndsAt);
  const [busy, setBusy] = useState(false);
  const isHost = room.hostId === room.meId;
  const isLast = round.index + 1 >= round.total;
  const setter = get(s.setterId);
  const myCorrect = s.correct.find((c) => c.playerId === room.meId);

  return (
    <div className="mx-auto grid w-full max-w-5xl gap-6 py-4 lg:grid-cols-[1.3fr_1fr]" data-testid="round-results">
      <section className="surface animate-scale-in overflow-hidden">
        <div className="bg-gradient-to-b from-accent-500/[0.14] to-transparent px-6 pb-6 pt-8 text-center">
          <div className="text-[13px] font-semibold uppercase tracking-[0.2em] text-soft-dim">
            第 {round.index + 1} 回合 · {reasonText(s.endReason, s.correct[0]?.name)}
          </div>
          {s.answer ? (
            <>
              <div className="mt-5 text-[14px] text-soft-muted">答案是</div>
              <div className="mt-2 animate-pop break-words font-display text-[40px] font-bold leading-tight text-soft sm:text-[52px]" data-testid="revealed-answer">
                {s.answer}
              </div>
              {s.alternatives.length > 0 && <div className="mt-2 text-[14px] text-soft-dim">也接受：{s.alternatives.join('、')}</div>}
            </>
          ) : (
            <div className="mt-6 flex flex-col items-center gap-2 text-soft-muted">
              <Icon name="clock" size={30} />
              <span>本回合沒有題目</span>
            </div>
          )}
          <div className="mt-5 flex items-center justify-center gap-2 text-[14px] text-soft-muted">
            <Avatar avatar={setter?.avatar ?? 'fox'} size={26} />
            出題者 {s.setterName}
            {s.setterPoints > 0 && <span className="font-semibold text-accent-300">+{s.setterPoints}</span>}
          </div>
          {myCorrect && (
            <div className="mx-auto mt-4 inline-flex animate-pop items-center gap-2 rounded-full bg-ok/15 px-4 py-1.5 text-[14px] font-semibold text-ok">
              <Icon name="check" size={16} /> 你猜對了 +{myCorrect.points}
            </div>
          )}
        </div>

        <div className="border-t border-white/[0.06] px-6 py-5">
          <div className="mb-3 text-[13px] font-semibold text-soft-dim">
            猜中的玩家（{s.correct.length}）· {s.questionCount} 個問題 · {s.guessCount} 次猜測
          </div>
          {s.correct.length === 0 ? (
            <p className="text-[15px] text-soft-muted">這回合沒有人猜中。</p>
          ) : (
            <ol className="space-y-2">
              {s.correct.map((c, i) => (
                <li key={c.playerId} className="flex items-center gap-3">
                  <span className="tabular w-5 text-[13px] text-soft-dim">{i + 1}</span>
                  <Avatar avatar={get(c.playerId)?.avatar ?? 'fox'} size={30} />
                  <span className="flex-1 truncate text-[15px] text-soft">{c.name}</span>
                  {i === 0 && <span className="rounded bg-warn/15 px-1.5 py-0.5 text-[11px] font-semibold text-warn">最快</span>}
                  <span className="tabular font-semibold text-ok">+{c.points}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="flex flex-col items-center gap-3 border-t border-white/[0.06] px-6 py-5 sm:flex-row sm:justify-between">
          <span className="text-[14px] text-soft-muted" data-testid="next-countdown">
            {isLast ? `${left} 秒後公布最終排名` : `${left} 秒後進入下一回合`}
          </span>
          {isHost && (
            <Button
              variant="secondary"
              icon={isLast ? 'trophy' : 'play'}
              loading={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api.nextRound();
                } catch (e) {
                  toast(errorText(e), 'error');
                } finally {
                  setBusy(false);
                }
              }}
            >
              {isLast ? '查看最終排名' : '立即開始下一回合'}
            </Button>
          )}
        </div>
        <div className="h-1 bg-white/[0.04]">
          <div className="h-full bg-accent-500/60 transition-all duration-300" style={{ width: `${(left / REVEAL_SECONDS) * 100}%` }} />
        </div>
      </section>

      <section>
        <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-soft-dim">目前排名</h3>
        <PlayersPanel room={room} />
      </section>
    </div>
  );
}
