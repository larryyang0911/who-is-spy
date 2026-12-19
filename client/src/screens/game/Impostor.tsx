import { useState } from 'react';
import { ELIMINATED_SECONDS, LIMITS, REVEAL_SECONDS } from '@shared/constants';
import type { ImpostorRoundView, ImpostorSummary, ImpostorTurnRecord, RoomView } from '@shared/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Badge, Button, IconButton, Spinner } from '../../components/ui';
import { LeaveDialog } from '../../components/RoomDialogs';
import { useCountdown, useMediaQuery } from '../../hooks';
import { api, errorText } from '../../net';
import { useStore } from '../../store';
import { Timer, usePlayers } from './parts';

const PHASE_LABEL: Record<string, string> = {
  preparing: 'AI 準備詞語中',
  answering: '描述你的詞語',
  voting: '投票',
  eliminated: '投票結果',
  reveal: '公布身分',
};

export function ImpostorGame({ room }: { room: RoomView }) {
  const round = room.round!;
  const view = round.impostor!;
  const [leaving, setLeaving] = useState(false);
  const tablet = useMediaQuery('(min-width: 768px)');

  const main =
    round.phase === 'preparing' ? (
      <PreparingCard />
    ) : round.phase === 'reveal' && round.summary?.impostor ? (
      <ImpostorResults room={room} summary={round.summary.impostor} />
    ) : (
      <div className="flex flex-col gap-4">
        <WordCard view={view} />
        {round.phase === 'answering' && <DescribePanel room={room} view={view} />}
        {round.phase === 'voting' && <VotePanel room={room} view={view} />}
        {round.phase === 'eliminated' && <EliminatedCard room={room} view={view} />}
        {round.phase === 'reveal' && (
          <div className="surface p-5 text-center text-soft-muted">{round.summary ? '這一局提前結束' : '結算中…'}</div>
        )}
        <TurnHistory room={room} turns={view.pastTurns} />
      </div>
    );

  return (
    <div className="flex h-full flex-col" data-testid="impostor-game">
      <TopBar room={room} onLeave={() => setLeaving(true)} />
      <div className="scroll-area px-safe pb-safe-2 min-h-0 flex-1">
        {tablet ? (
          <div className="mx-auto grid max-w-5xl grid-cols-[minmax(0,1fr)_300px] gap-5 py-4">
            <div className="min-w-0">{main}</div>
            <aside>
              <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-soft-dim">玩家</h3>
              <ImpostorPlayers room={room} />
            </aside>
          </div>
        ) : (
          <div className="mx-auto flex max-w-xl flex-col gap-4 py-3">
            {main}
            <ImpostorPlayers room={room} dense />
          </div>
        )}
      </div>
      <LeaveDialog open={leaving} onClose={() => setLeaving(false)} />
    </div>
  );
}

function TopBar({ room, onLeave }: { room: RoomView; onLeave: () => void }) {
  const round = room.round!;
  const view = round.impostor!;
  const s = room.settings;
  const total =
    round.phase === 'answering' ? s.answerSeconds : round.phase === 'voting' ? s.voteSeconds : round.phase === 'eliminated' ? ELIMINATED_SECONDS : 0;
  return (
    <header className="pt-safe px-safe shrink-0 border-b border-white/[0.06] bg-ink-900/60 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3">
        <IconButton icon="logout" label="離開房間" onClick={onLeave} className="-ml-2 rotate-180" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[12px] text-soft-dim">
            <span className="tabular font-semibold text-accent-300" data-testid="round-label">
              第 {round.index + 1} / {round.total} 局
            </span>
            {view.turn > 0 && round.phase !== 'reveal' && (
              <>
                <span>·</span>
                <span className="tabular" data-testid="turn-label">
                  第 {view.turn} 輪
                </span>
              </>
            )}
          </div>
          <div className="truncate text-[14px] font-semibold text-soft">{PHASE_LABEL[round.phase] ?? ''}</div>
        </div>
        {total > 0 && <Timer endsAt={round.phaseEndsAt} total={total} compact />}
      </div>
    </header>
  );
}

function PreparingCard() {
  return (
    <section className="surface animate-fade-up flex flex-col items-center gap-4 px-6 py-12 text-center" data-testid="impostor-preparing">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent-500/15 text-accent-300 shadow-glow">
        <Spinner size={28} />
      </div>
      <h2 className="font-display text-[22px] font-bold text-soft">AI 正在準備詞語…</h2>
      <p className="max-w-sm text-[15px] text-soft-muted">每一局都是一組新的相近詞語。準備好之後，每個人會拿到自己的詞。</p>
    </section>
  );
}

function WordCard({ view }: { view: ImpostorRoundView }) {
  const [hidden, setHidden] = useState(false);
  if (view.myRole === 'spectator') {
    return (
      <section className="surface flex items-center gap-3 p-4" data-testid="word-card" data-state="spectator">
        <Icon name="eye" size={22} className="text-soft-dim" />
        <div>
          <div className="font-semibold text-soft">觀戰中</div>
          <div className="text-[13px] text-soft-muted">你在這一局中途加入，下一局就能參加。</div>
        </div>
      </section>
    );
  }
  const out = !view.alive;
  return (
    <section
      className={`surface animate-scale-in relative overflow-hidden p-5 ${out ? 'opacity-80' : 'border-accent-400/25'}`}
      data-testid="word-card"
      data-state={out ? 'out' : 'alive'}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={out ? 'neutral' : 'accent'}>{out ? '你已出局' : '你的詞語'}</Badge>
          {view.categoryLabel && <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[12px] text-soft-dim">{view.categoryLabel}</span>}
          {view.source && (
            <span className="inline-flex items-center gap-1 text-[12px] text-accent-300">
              <Icon name="sparkle" size={13} />
              {view.source === 'ai' ? 'AI 生成' : '精選題庫'}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setHidden(!hidden)}
          className="-m-2 flex items-center gap-1 rounded-lg p-2 text-[12px] text-soft-dim hover:text-soft"
          aria-label={hidden ? '顯示詞語' : '隱藏詞語'}
        >
          <Icon name={hidden ? 'eye' : 'eyeOff'} size={16} />
          {hidden ? '顯示' : '隱藏'}
        </button>
      </div>
      {hidden ? (
        <div className="py-6 text-center text-soft-dim">詞語已隱藏，別讓旁邊的人偷看！</div>
      ) : (
        <div className="mt-3">
          <div className="break-words font-display text-[36px] font-bold text-soft" data-testid="my-word">
            {view.myWord}
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-soft-muted">
            {out
              ? '你不能再描述或投票了，看看大家能不能找出臥底吧。身分會在這一局結束時公布。'
              : `場上有 ${view.impostorCount} 位臥底拿到相近但不同的詞，而且沒有人知道自己是不是臥底。描述你的詞語，但不要直接說出來！`}
          </p>
        </div>
      )}
    </section>
  );
}

function DescribePanel({ room, view }: { room: RoomView; view: ImpostorRoundView }) {
  const toast = useStore((s) => s.toast);
  const mine = view.descriptions.find((a) => a.playerId === room.meId);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const done = view.descriptions.filter((a) => a.submitted).length;
  const canPlay = view.myRole === 'player' && view.alive;

  const submit = async () => {
    if (!text.trim()) return toast('請輸入你的描述', 'warn');
    setBusy(true);
    try {
      await api.impostorAnswer(text.trim());
      setEditing(false);
      setText('');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="surface p-5" data-testid="answer-panel">
      <div className="mb-3 flex items-center justify-between text-[13px] text-soft-dim">
        <span>用一句話描述你的詞語</span>
        <span className="tabular">
          {done} / {view.descriptions.length} 已描述
        </span>
      </div>
      {!canPlay ? (
        <p className="text-soft-muted">等待其他玩家描述…</p>
      ) : mine?.submitted && !editing ? (
        <div className="flex items-center gap-3">
          <Icon name="check" size={20} className="shrink-0 text-ok" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-soft-dim">你的描述</div>
            <div className="truncate text-[17px] font-semibold text-soft" data-testid="my-answer">
              {mine.text}
            </div>
          </div>
          <Button size="sm" variant="secondary" icon="edit" onClick={() => setEditing(true)}>
            修改
          </Button>
        </div>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <input
            className="field h-12 flex-1"
            value={text}
            maxLength={LIMITS.impostorAnswerMax}
            placeholder="例如：夏天很常吃"
            autoComplete="off"
            enterKeyHint="send"
            aria-label="你的描述"
            onChange={(e) => setText(e.target.value)}
          />
          <Button type="submit" icon="send" loading={busy} disabled={!text.trim()}>
            送出
          </Button>
        </form>
      )}
    </section>
  );
}

function VotePanel({ room, view }: { room: RoomView; view: ImpostorRoundView }) {
  const toast = useStore((s) => s.toast);
  const get = usePlayers(room);
  const [busy, setBusy] = useState<string | null>(null);
  const canVote = view.myRole === 'player' && view.alive;
  const voted = new Set(view.voted);

  const vote = async (id: string) => {
    setBusy(id);
    try {
      await api.vote(id);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="surface p-5" data-testid="vote-panel">
      <div className="mb-3 flex items-center justify-between text-[13px] text-soft-dim">
        <span>{canVote ? (view.myVote ? '已投票，可以改投' : '誰的描述最可疑？投票送出局！') : '大家正在投票…'}</span>
        <span className="tabular">
          {view.voted.length} / {view.descriptions.length} 已投票
        </span>
      </div>
      <ul className="space-y-2">
        {view.descriptions.map((a) => {
          const p = get(a.playerId);
          const me = a.playerId === room.meId;
          const selected = view.myVote === a.playerId;
          const gone = !view.aliveIds.includes(a.playerId);
          return (
            <li key={a.playerId}>
              <button
                type="button"
                disabled={!canVote || me || gone || busy !== null}
                onClick={() => void vote(a.playerId)}
                data-testid="vote-option"
                aria-pressed={selected}
                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition ${
                  selected ? 'border-bad/50 bg-bad/10' : 'border-white/[0.06] bg-white/[0.02] enabled:hover:border-white/15'
                } disabled:cursor-default`}
              >
                <Avatar avatar={p?.avatar ?? 'fox'} size={34} online={p?.online} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[13px] text-soft-dim">
                    <span className="truncate">{p?.name ?? '（已離開）'}</span>
                    {me && <span>（你）</span>}
                    {voted.has(a.playerId) && <Icon name="check" size={13} className="text-ok" />}
                  </div>
                  <div className={`truncate text-[16px] font-semibold ${a.text ? 'text-soft' : 'text-soft-dim'}`}>{a.text ?? '（沒有描述）'}</div>
                </div>
                {busy === a.playerId ? <Spinner size={18} /> : selected ? <Badge tone="bad">你的票</Badge> : null}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function EliminatedCard({ room, view }: { room: RoomView; view: ImpostorRoundView }) {
  const get = usePlayers(room);
  const out = view.lastEliminatedId;
  const p = out ? get(out) : undefined;
  return (
    <section className="surface animate-scale-in p-6 text-center" data-testid="eliminated-card">
      {out ? (
        <>
          <Avatar avatar={p?.avatar ?? 'fox'} size={56} />
          <div className="mt-3 font-display text-[22px] font-bold text-soft">
            {out === room.meId ? '你被投出局了' : `${p?.name ?? '（已離開）'} 被投出局了`}
          </div>
          <p className="mt-1 text-[14px] text-soft-muted">這位玩家是平民還是臥底？要等這一局結束才會公布。</p>
        </>
      ) : (
        <>
          <div className="font-display text-[22px] font-bold text-soft">平票！這一輪沒有人出局</div>
          <p className="mt-1 text-[14px] text-soft-muted">再描述一輪，看看誰露出馬腳。</p>
        </>
      )}
      <p className="mt-4 text-[13px] text-soft-dim">下一輪即將開始…</p>
    </section>
  );
}

function TurnHistory({ room, turns }: { room: RoomView; turns: ImpostorTurnRecord[] }) {
  const get = usePlayers(room);
  if (!turns.length) return null;
  return (
    <section className="surface p-5" data-testid="turn-history">
      <div className="mb-3 text-[13px] font-semibold text-soft-dim">前幾輪的描述</div>
      <div className="space-y-4">
        {[...turns].reverse().map((t) => (
          <TurnBlock key={t.turn} turn={t} nameOf={(id) => get(id)?.name ?? '（已離開）'} avatarOf={(id) => get(id)?.avatar ?? 'fox'} />
        ))}
      </div>
    </section>
  );
}

function TurnBlock({
  turn: t,
  nameOf,
  avatarOf,
  spies,
}: {
  turn: ImpostorTurnRecord;
  nameOf: (id: string) => string;
  avatarOf: (id: string) => string;
  spies?: Set<string>;
}) {
  const votesFor = (id: string) => t.votes.filter((v) => v.targetId === id).length;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[12px] text-soft-dim">
        <span className="font-semibold">第 {t.turn} 輪</span>
        <span>{t.eliminatedId ? `${nameOf(t.eliminatedId)} 出局` : '平票，沒有人出局'}</span>
      </div>
      <ul className="space-y-1.5">
        {t.descriptions.map((d) => {
          const n = votesFor(d.playerId);
          const out = t.eliminatedId === d.playerId;
          return (
            <li
              key={d.playerId}
              className={`flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 ${
                spies?.has(d.playerId) ? 'border-bad/30 bg-bad/[0.06]' : 'border-white/[0.05]'
              } ${out ? 'opacity-70' : ''}`}
            >
              <Avatar avatar={avatarOf(d.playerId)} size={24} />
              <span className="w-16 shrink-0 truncate text-[12px] text-soft-dim">{nameOf(d.playerId)}</span>
              <span className={`min-w-0 flex-1 truncate text-[14px] ${d.text ? 'text-soft' : 'text-soft-dim'}`}>{d.text ?? '（沒有描述）'}</span>
              {n > 0 && <span className="tabular shrink-0 text-[12px] text-soft-dim">{n} 票</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function headline(s: ImpostorSummary) {
  if (s.winner === 'civilians') return { title: '平民獲勝！臥底全部被找出來了', tone: 'text-ok' };
  if (s.winner === 'spies') return { title: '臥底獲勝！成功混到最後', tone: 'text-bad' };
  return { title: '這一局提前結束', tone: 'text-soft' };
}

/** Keep revealed words on one line in the two-column layout, even on narrow phones. */
function revealSize(word: string): string {
  const n = Array.from(word).length;
  if (n <= 3) return 'text-[30px]';
  if (n === 4) return 'text-[24px] sm:text-[30px]';
  if (n <= 6) return 'text-[19px] sm:text-[26px]';
  return 'text-[16px] sm:text-[22px]';
}

export function ImpostorResults({ room, summary: s }: { room: RoomView; summary: ImpostorSummary }) {
  const round = room.round!;
  const get = usePlayers(room);
  const toast = useStore((st) => st.toast);
  const left = useCountdown(round.phaseEndsAt);
  const [busy, setBusy] = useState(false);
  const isHost = room.hostId === room.meId;
  const isLast = round.index + 1 >= round.total;
  const nameOf = (id: string) => get(id)?.name ?? s.players.find((p) => p.playerId === id)?.name ?? '（已離開）';
  const avatarOf = (id: string) => get(id)?.avatar ?? 'fox';
  const h = headline(s);
  const spies = new Set(s.impostors.map((i) => i.playerId));
  const pointsOf = (id: string) => s.points.filter((p) => p.playerId === id).reduce((a, p) => a + p.points, 0);
  const myPoints = pointsOf(room.meId);

  return (
    <section className="surface animate-scale-in overflow-hidden" data-testid="impostor-results" data-winner={s.winner ?? ''}>
      <div className="bg-gradient-to-b from-accent-500/[0.14] to-transparent px-6 pb-6 pt-8 text-center">
        <div className={`font-display text-[22px] font-bold ${h.tone}`}>{h.title}</div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.03] p-4">
            <div className="text-[13px] text-soft-muted">平民的詞</div>
            <div className={`mt-1 break-words font-display font-bold leading-tight text-soft animate-pop ${revealSize(s.civilianWord)}`} data-testid="revealed-civilian">
              {s.civilianWord}
            </div>
          </div>
          <div className="rounded-2xl border border-bad/30 bg-bad/[0.07] p-4">
            <div className="text-[13px] text-soft-muted">臥底的詞</div>
            <div className={`mt-1 break-words font-display font-bold leading-tight text-bad animate-pop ${revealSize(s.spyWord)}`} data-testid="revealed-spy">
              {s.spyWord}
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[14px] text-soft-muted">
          臥底：
          {s.impostors.map((i) => (
            <span key={i.playerId} className="inline-flex items-center gap-1.5 rounded-full bg-bad/10 px-2.5 py-1 text-bad">
              <Avatar avatar={avatarOf(i.playerId)} size={20} />
              {i.name}
            </span>
          ))}
        </div>
        {myPoints > 0 && (
          <div className="mx-auto mt-4 inline-flex animate-pop items-center gap-2 rounded-full bg-ok/15 px-4 py-1.5 text-[14px] font-semibold text-ok">
            <Icon name="check" size={16} /> 你得到 +{myPoints}
          </div>
        )}
      </div>

      <div className="border-t border-white/[0.06] px-5 py-4">
        <div className="mb-3 text-[13px] font-semibold text-soft-dim">每個人的身分</div>
        <ul className="space-y-2">
          {s.players.map((p) => {
            const pts = pointsOf(p.playerId);
            return (
              <li
                key={p.playerId}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${p.spy ? 'border-bad/30 bg-bad/[0.06]' : 'border-white/[0.05]'}`}
                data-testid="result-player"
              >
                <Avatar avatar={avatarOf(p.playerId)} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[12px] text-soft-dim">
                    <span className="truncate">{p.name}</span>
                    <span className={p.spy ? 'font-semibold text-bad' : 'text-soft-muted'}>{p.spy ? '臥底' : '平民'}</span>
                  </div>
                  <div className="truncate text-[15px] font-semibold text-soft">
                    {p.word}
                    <span className="ml-2 text-[12px] font-normal text-soft-dim">
                      {p.eliminatedTurn ? `第 ${p.eliminatedTurn} 輪出局` : '存活到最後'}
                    </span>
                  </div>
                </div>
                {pts > 0 && <span className="tabular w-9 text-right font-semibold text-ok">+{pts}</span>}
              </li>
            );
          })}
        </ul>
      </div>

      {s.turns.length > 0 && (
        <div className="space-y-4 border-t border-white/[0.06] px-5 py-4">
          <div className="text-[13px] font-semibold text-soft-dim">每一輪的描述</div>
          {s.turns.map((t) => (
            <TurnBlock key={t.turn} turn={t} nameOf={nameOf} avatarOf={avatarOf} spies={spies} />
          ))}
        </div>
      )}

      <div className="flex flex-col items-center gap-3 border-t border-white/[0.06] px-6 py-5 sm:flex-row sm:justify-between">
        <span className="text-[14px] text-soft-muted" data-testid="next-countdown">
          {isLast ? `${left} 秒後公布最終排名` : `${left} 秒後開始下一局`}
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
            {isLast ? '查看最終排名' : '立即開始下一局'}
          </Button>
        )}
      </div>
      <div className="h-1 bg-white/[0.04]">
        <div className="h-full bg-accent-500/60 transition-all duration-300" style={{ width: `${(left / REVEAL_SECONDS) * 100}%` }} />
      </div>
    </section>
  );
}

function ImpostorPlayers({ room, dense }: { room: RoomView; dense?: boolean }) {
  const round = room.round!;
  const view = round.impostor!;
  const described = new Set(view.descriptions.filter((a) => a.submitted).map((a) => a.playerId));
  const voted = new Set(view.voted);
  const participants = new Set(view.participants);
  const alive = new Set(view.aliveIds);
  const sorted = [...room.players].sort((a, b) => b.score - a.score);
  const status = (id: string, online: boolean) => {
    if (round.phase === 'preparing') return '準備中';
    if (!participants.has(id)) return '觀戰中';
    if (round.phase !== 'reveal' && !alive.has(id)) return '已出局';
    if (!online) return '離線中';
    if (round.phase === 'answering') return described.has(id) ? '已描述' : '描述中…';
    if (round.phase === 'voting') return voted.has(id) ? '已投票' : '投票中…';
    return '';
  };
  return (
    <ul className="space-y-2" data-testid="players-panel">
      {sorted.map((p, i) => {
        const st = status(p.id, p.online);
        const done = st === '已描述' || st === '已投票';
        const out = st === '已出局';
        return (
          <li
            key={p.id}
            className={`flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 ${dense ? 'py-2' : 'py-2.5'} ${out ? 'opacity-50' : ''}`}
            data-testid="player-row"
            data-out={out ? 'true' : 'false'}
          >
            <span className="tabular w-4 text-center text-[13px] font-semibold text-soft-dim">{i + 1}</span>
            <Avatar avatar={p.avatar} size={dense ? 32 : 36} online={p.online} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className={`truncate text-[14px] font-semibold text-soft ${out ? 'line-through' : ''}`}>{p.name}</span>
                {p.id === room.meId && <span className="text-[11px] text-soft-dim">你</span>}
                {p.isHost && <Icon name="crown" size={13} className="shrink-0 text-warn" />}
              </div>
              {st && <div className={`text-[12px] ${done ? 'text-ok' : 'text-soft-dim'}`}>{st}</div>}
            </div>
            <span className="tabular font-display text-[17px] font-bold text-soft">{p.score}</span>
          </li>
        );
      })}
    </ul>
  );
}
