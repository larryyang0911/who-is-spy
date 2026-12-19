import { useEffect, useState } from 'react';
import { LIMITS } from '@shared/constants';
import type { RoomView } from '@shared/types';
import { Icon } from '../../components/Icon';
import { Spinner } from '../../components/ui';
import { useStickToBottom } from '../../hooks';
import { api, errorText } from '../../net';
import { useStore } from '../../store';
import { PlayerLine, usePlayers } from './parts';

/** Feed of every guess in this round. Correct guess text stays hidden until reveal. */
export function GuessFeed({ room }: { room: RoomView }) {
  const round = room.round!;
  const get = usePlayers(room);
  const ref = useStickToBottom<HTMLDivElement>(round.guesses.length);
  return (
    <div ref={ref} className="scroll-area h-full" data-testid="guess-feed">
      {round.guesses.length === 0 ? (
        <div className="flex h-full min-h-[120px] flex-col items-center justify-center gap-2 text-center text-[14px] text-soft-dim">
          <Icon name="target" size={26} />
          還沒有人猜答案
        </div>
      ) : (
        <ol className="space-y-2 py-2">
          {round.guesses.map((g) => (
            <li key={g.id} className={`flex animate-fade-up items-center gap-2 rounded-xl border px-3 py-2 ${g.correct ? 'border-ok/25 bg-ok/[0.08]' : 'border-white/[0.05] bg-white/[0.02]'}`}>
              <PlayerLine p={get(g.playerId)} size={24} />
              <span className="min-w-0 flex-1 truncate text-right text-[14px]">
                {g.correct ? (
                  <span className="font-semibold text-ok">猜對了！+{g.points}</span>
                ) : (
                  <span className="text-soft-muted line-through decoration-bad/60">{g.text}</span>
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Submit a guess (separate from asking questions). */
export function GuessComposer({ room }: { room: RoomView }) {
  const toast = useStore((s) => s.toast);
  const flash = useStore((s) => s.guessFlash);
  const round = room.round!;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake, setShake] = useState(false);
  const max = room.settings.maxGuesses;
  const left = max > 0 ? Math.max(0, max - round.myGuessCount) : null;

  useEffect(() => {
    if (flash && !flash.correct) {
      setShake(true);
      const t = setTimeout(() => setShake(false), 400);
      return () => clearTimeout(t);
    }
  }, [flash]);

  if (round.iAmCorrect) {
    return (
      <div className="flex animate-pop items-center gap-3 rounded-2xl border border-ok/30 bg-ok/10 px-4 py-3" data-testid="guess-correct">
        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-ok/20 text-ok">
          <Icon name="check" size={22} strokeWidth={2.4} />
        </span>
        <div>
          <div className="font-semibold text-ok">你猜對了！</div>
          <div className="text-[13px] text-soft-muted">等待其他玩家，或回合時間結束</div>
        </div>
      </div>
    );
  }

  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    try {
      const r = await api.guess(t);
      // Only clear if the player hasn't started typing something else meanwhile.
      setText((cur) => (cur.trim() === t ? '' : cur));
      if (!r.correct) toast(`「${t}」不是答案`, 'info');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      data-testid="guess-composer"
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className={`flex items-center gap-2 ${shake ? 'animate-shake' : ''}`}>
        <input
          className="field h-12 border-accent-400/25 bg-accent-500/[0.06]"
          value={text}
          maxLength={LIMITS.guessMax}
          placeholder="輸入你的答案"
          enterKeyHint="go"
          autoComplete="off"
          autoCorrect="off"
          aria-label="輸入答案"
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          disabled={!text.trim() || busy || left === 0}
          className="flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-b from-[#e9a8fb] to-accent-500 px-4 font-semibold text-white shadow-glow transition active:scale-95 disabled:from-ink-700 disabled:to-ink-700 disabled:text-soft-dim disabled:shadow-none"
        >
          {busy ? <Spinner size={16} /> : <Icon name="target" size={18} />}
          猜答案
        </button>
      </div>
      <p className="text-[12px] text-soft-dim">{left === null ? '可以無限次猜測，猜錯不扣分' : left === 0 ? '本回合猜測次數已用完' : `本回合還可以猜 ${left} 次`}</p>
    </form>
  );
}

export function GuessPanel({ room }: { room: RoomView }) {
  const isSetter = room.round!.setterId === room.meId;
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {!isSetter && <GuessComposer room={room} />}
      <div className="min-h-0 flex-1">
        <GuessFeed room={room} />
      </div>
    </div>
  );
}

