import { useState } from 'react';
import { LAST_CHANCE_SECONDS, LIMITS, REVEAL_SECONDS } from '@shared/constants';
import type { ImpostorRoundView, ImpostorSummary, RoomView } from '@shared/types';
import { Avatar } from '../../components/Avatar';
import { Icon } from '../../components/Icon';
import { Badge, Button, IconButton, Spinner } from '../../components/ui';
import { LeaveDialog } from '../../components/RoomDialogs';
import { useCountdown, useMediaQuery } from '../../hooks';
import { api, errorText } from '../../net';
import { useStore } from '../../store';
import { Timer, usePlayers } from './parts';

const PHASE_LABEL: Record<string, string> = {
  preparing: 'AI 出題中',
  answering: '回答問題',
  voting: '投票找臥底',
  last_chance: '臥底的最後機會',
  reveal: '公布結果',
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
        <RoleCard view={view} />
        <QuestionCard view={view} />
        {round.phase === 'answering' && <AnswerPanel room={room} view={view} />}
        {round.phase === 'voting' && <VotePanel room={room} view={view} />}
        {round.phase === 'last_chance' && <LastChancePanel room={room} view={view} />}
        {round.phase === 'reveal' && (
          <div className="surface p-5 text-center text-soft-muted">{round.summary ? '本回合提前結束' : '結算中…'}</div>
        )}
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
  const s = room.settings;
  const total =
    round.phase === 'answering' ? s.answerSeconds : round.phase === 'voting' ? s.voteSeconds : round.phase === 'last_chance' ? LAST_CHANCE_SECONDS : 0;
  return (
    <header className="pt-safe px-safe shrink-0 border-b border-white/[0.06] bg-ink-900/60 backdrop-blur-xl">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3">
        <IconButton icon="logout" label="離開房間" onClick={onLeave} className="-ml-2 rotate-180" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[12px] text-soft-dim">
            <span className="tabular font-semibold text-accent-300" data-testid="round-label">
              第 {round.index + 1} / {round.total} 回合
            </span>
            <span>·</span>
            <span>AI 臥底</span>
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
      <h2 className="font-display text-[22px] font-bold text-soft">AI 正在出題…</h2>
      <p className="max-w-sm text-[15px] text-soft-muted">每回合都是全新的題目。準備好之後，每個人會拿到自己的身分卡。</p>
    </section>
  );
}

function RoleCard({ view }: { view: ImpostorRoundView }) {
  const [hidden, setHidden] = useState(false);
  if (view.myRole === 'spectator') {
    return (
      <section className="surface flex items-center gap-3 p-4" data-testid="role-card" data-role="spectator">
        <Icon name="eye" size={22} className="text-soft-dim" />
        <div>
          <div className="font-semibold text-soft">觀戰中</div>
          <div className="text-[13px] text-soft-muted">你在回合中途加入，下一回合就能參加。</div>
        </div>
      </section>
    );
  }
  const impostor = view.myRole === 'impostor';
  return (
    <section
      className={`surface animate-scale-in relative overflow-hidden p-5 ${impostor ? 'border-bad/30 bg-bad/[0.07]' : 'border-accent-400/25'}`}
      data-testid="role-card"
      data-role={view.myRole ?? ''}
    >
      <div className="flex items-start justify-between gap-3">
        <Badge tone={impostor ? 'bad' : 'accent'}>{impostor ? '你是臥底' : '你是平民'}</Badge>
        <button
          type="button"
          onClick={() => setHidden(!hidden)}
          className="-m-2 flex items-center gap-1 rounded-lg p-2 text-[12px] text-soft-dim hover:text-soft"
          aria-label={hidden ? '顯示身分' : '隱藏身分'}
        >
          <Icon name={hidden ? 'eye' : 'eyeOff'} size={16} />
          {hidden ? '顯示' : '隱藏'}
        </button>
      </div>
      {hidden ? (
        <div className="py-6 text-center text-soft-dim">身分已隱藏，別讓旁邊的人偷看！</div>
      ) : impostor ? (
        <div className="mt-3">
          <div className="text-[13px] text-soft-muted">你不知道答案，只知道類別提示：</div>
          <div className="mt-1 break-words font-display text-[30px] font-bold text-soft" data-testid="impostor-hint">
            {view.hint}
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-soft-muted">看看大家怎麼回答，想辦法混進去。被抓到的話，還有一次猜答案的機會！</p>
        </div>
      ) : (
        <div className="mt-3">
          <div className="text-[13px] text-soft-muted">秘密答案</div>
          <div className="mt-1 break-words font-display text-[34px] font-bold text-soft" data-testid="crew-secret">
            {view.secret}
          </div>
          <p className="mt-2 text-[13px] leading-relaxed text-soft-muted">
            臥底只知道類別「{view.hint}」。回答要讓夥伴認出你，但別讓臥底猜到答案！
          </p>
        </div>
      )}
    </section>
  );
}

function QuestionCard({ view }: { view: ImpostorRoundView }) {
  return (
    <section className="surface p-5" data-testid="public-question">
      <div className="flex items-center gap-2 text-[12px] text-soft-dim">
        <Icon name="question" size={15} />
        公開問題
        {view.categoryLabel && <span className="rounded-full bg-white/[0.06] px-2 py-0.5">{view.categoryLabel}</span>}
        {view.source && (
          <span className="ml-auto inline-flex items-center gap-1 text-accent-300">
            <Icon name="sparkle" size={13} />
            {view.source === 'ai' ? 'AI 生成' : '精選題庫'}
          </span>
        )}
      </div>
      <p className="mt-2 text-[20px] font-semibold leading-snug text-soft">{view.question}</p>
    </section>
  );
}

function AnswerPanel({ room, view }: { room: RoomView; view: ImpostorRoundView }) {
  const toast = useStore((s) => s.toast);
  const mine = view.answers.find((a) => a.playerId === room.meId);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const done = view.answers.filter((a) => a.submitted).length;
  const participant = view.participants.includes(room.meId);

  const submit = async () => {
    if (!text.trim()) return toast('請輸入你的回答', 'warn');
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
        <span>用一個詞或短句回答</span>
        <span className="tabular">
          {done} / {view.participants.length} 已作答
        </span>
      </div>
      {!participant ? (
        <p className="text-soft-muted">等待其他玩家作答…</p>
      ) : mine?.submitted && !editing ? (
        <div className="flex items-center gap-3">
          <Icon name="check" size={20} className="shrink-0 text-ok" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] text-soft-dim">你的回答</div>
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
            placeholder={view.myRole === 'impostor' ? '想辦法混進去…' : '輸入你的回答'}
            autoComplete="off"
            enterKeyHint="send"
            aria-label="你的回答"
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
  const participant = view.participants.includes(room.meId);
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
        <span>{participant ? (view.myVote ? '已投票，可以改投' : '討論一下，誰的回答最可疑？') : '大家正在投票…'}</span>
        <span className="tabular">
          {view.voted.length} / {view.participants.length} 已投票
        </span>
      </div>
      <ul className="space-y-2">
        {view.answers.map((a) => {
          const p = get(a.playerId);
          const me = a.playerId === room.meId;
          const selected = view.myVote === a.playerId;
          return (
            <li key={a.playerId}>
              <button
                type="button"
                disabled={!participant || me || busy !== null}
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
                  <div className={`truncate text-[16px] font-semibold ${a.text ? 'text-soft' : 'text-soft-dim'}`}>{a.text ?? '（未作答）'}</div>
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

function LastChancePanel({ room, view }: { room: RoomView; view: ImpostorRoundView }) {
  const toast = useStore((s) => s.toast);
  const get = usePlayers(room);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const accused = view.lastChancePlayerId;
  if (accused !== room.meId) {
    return (
      <section className="surface p-5 text-center" data-testid="last-chance-wait">
        <div className="font-display text-[20px] font-bold text-soft">{get(accused ?? '')?.name ?? '臥底'} 是臥底！</div>
        <p className="mt-1 text-soft-muted">正在猜秘密答案，猜中就能反敗為勝…</p>
      </section>
    );
  }
  return (
    <section className="surface border-bad/30 p-5" data-testid="last-chance">
      <div className="font-display text-[20px] font-bold text-soft">你被抓到了！</div>
      <p className="mt-1 text-[14px] text-soft-muted">最後機會：根據大家的回答，猜出秘密答案。只有一次機會！</p>
      <form
        className="mt-4 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setBusy(true);
          try {
            const r = await api.lastChance(text.trim());
            toast(r.correct ? `猜中了！+${r.points}` : '沒猜中…', r.correct ? 'success' : 'warn');
          } catch (err) {
            toast(errorText(err), 'error');
            setBusy(false);
          }
        }}
      >
        <input
          className="field h-12 flex-1"
          value={text}
          maxLength={LIMITS.guessMax}
          placeholder="秘密答案是…"
          autoComplete="off"
          aria-label="猜秘密答案"
          onChange={(e) => setText(e.target.value)}
        />
        <Button type="submit" variant="guess" icon="target" loading={busy} disabled={!text.trim()}>
          猜
        </Button>
      </form>
    </section>
  );
}

function headline(s: ImpostorSummary, endReason: string, names: (id: string) => string) {
  if (endReason === 'impostor_left') return { title: '臥底離開了', tone: 'text-soft' };
  if (endReason === 'not_enough_players') return { title: '玩家人數不足', tone: 'text-soft' };
  if (s.caught && s.lastChance?.correct) return { title: '臥底被抓，但猜中答案！', tone: 'text-warn' };
  if (s.caught) return { title: '抓到臥底了！', tone: 'text-ok' };
  if (!s.accusedId) return { title: '平手！臥底成功逃脫', tone: 'text-bad' };
  return { title: `抓錯人了！${names(s.accusedId)} 不是臥底`, tone: 'text-bad' };
}

export function ImpostorResults({ room, summary: s }: { room: RoomView; summary: ImpostorSummary }) {
  const round = room.round!;
  const get = usePlayers(room);
  const toast = useStore((st) => st.toast);
  const left = useCountdown(round.phaseEndsAt);
  const [busy, setBusy] = useState(false);
  const isHost = room.hostId === room.meId;
  const isLast = round.index + 1 >= round.total;
  const nameOf = (id: string) => get(id)?.name ?? s.answers.find((a) => a.playerId === id)?.name ?? '（已離開）';
  const h = headline(s, round.summary!.endReason, nameOf);
  const impostorIds = new Set(s.impostors.map((i) => i.playerId));
  const votesFor = (id: string) => s.votes.filter((v) => v.targetId === id).map((v) => v.voterId);
  const pointsOf = (id: string) => s.points.filter((p) => p.playerId === id).reduce((a, p) => a + p.points, 0);
  const myPoints = pointsOf(room.meId);

  return (
    <section className="surface animate-scale-in overflow-hidden" data-testid="impostor-results">
      <div className="bg-gradient-to-b from-accent-500/[0.14] to-transparent px-6 pb-6 pt-8 text-center">
        <div className={`font-display text-[22px] font-bold ${h.tone}`}>{h.title}</div>
        <div className="mt-5 text-[14px] text-soft-muted">秘密答案是</div>
        <div className={`mt-2 break-words font-display text-[40px] font-bold leading-tight text-soft sm:text-[48px] animate-pop`} data-testid="revealed-answer">
          {round.summary!.answer}
        </div>
        <div className="mt-2 text-[13px] text-soft-dim">
          問題：{s.question} · 臥底提示：{s.hint}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[14px] text-soft-muted">
          臥底：
          {s.impostors.map((i) => (
            <span key={i.playerId} className="inline-flex items-center gap-1.5 rounded-full bg-bad/10 px-2.5 py-1 text-bad">
              <Avatar avatar={get(i.playerId)?.avatar ?? 'fox'} size={20} />
              {i.name}
            </span>
          ))}
        </div>
        {s.lastChance && (
          <div className="mt-3 text-[14px] text-soft-muted">
            最後一猜：「{s.lastChance.guess ?? '（沒有作答）'}」
            <span className={s.lastChance.correct ? 'ml-1 font-semibold text-warn' : 'ml-1 text-soft-dim'}>{s.lastChance.correct ? '猜中了！' : '沒猜中'}</span>
          </div>
        )}
        {myPoints > 0 && (
          <div className="mx-auto mt-4 inline-flex animate-pop items-center gap-2 rounded-full bg-ok/15 px-4 py-1.5 text-[14px] font-semibold text-ok">
            <Icon name="check" size={16} /> 你得到 +{myPoints}
          </div>
        )}
      </div>

      <div className="border-t border-white/[0.06] px-5 py-4">
        <div className="mb-3 text-[13px] font-semibold text-soft-dim">大家的回答與得票</div>
        <ul className="space-y-2">
          {s.answers.map((a) => {
            const voters = votesFor(a.playerId);
            const pts = pointsOf(a.playerId);
            return (
              <li key={a.playerId} className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${impostorIds.has(a.playerId) ? 'border-bad/30 bg-bad/[0.06]' : 'border-white/[0.05]'}`}>
                <Avatar avatar={get(a.playerId)?.avatar ?? 'fox'} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[12px] text-soft-dim">
                    <span className="truncate">{a.name}</span>
                    {impostorIds.has(a.playerId) && <span className="font-semibold text-bad">臥底</span>}
                  </div>
                  <div className="truncate text-[15px] font-semibold text-soft">{a.text ?? '（未作答）'}</div>
                </div>
                {voters.length > 0 && (
                  <span className="flex items-center -space-x-1.5" title={voters.map(nameOf).join('、')}>
                    {voters.slice(0, 4).map((v) => (
                      <Avatar key={v} avatar={get(v)?.avatar ?? 'fox'} size={20} />
                    ))}
                    <span className="tabular pl-2.5 text-[12px] text-soft-dim">{voters.length} 票</span>
                  </span>
                )}
                {pts > 0 && <span className="tabular w-9 text-right font-semibold text-ok">+{pts}</span>}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-col items-center gap-3 border-t border-white/[0.06] px-6 py-5 sm:flex-row sm:justify-between">
        <span className="text-[14px] text-soft-muted" data-testid="next-countdown">
          {isLast ? `${left} 秒後公布最終排名` : `${left} 秒後 AI 出下一題`}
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
  );
}

function ImpostorPlayers({ room, dense }: { room: RoomView; dense?: boolean }) {
  const round = room.round!;
  const view = round.impostor!;
  const answered = new Set(view.answers.filter((a) => a.submitted).map((a) => a.playerId));
  const voted = new Set(view.voted);
  const participants = new Set(view.participants);
  const sorted = [...room.players].sort((a, b) => b.score - a.score);
  const status = (id: string, online: boolean) => {
    if (round.phase === 'preparing') return '準備中';
    if (!participants.has(id)) return '觀戰中';
    if (!online) return '離線中';
    if (round.phase === 'answering') return answered.has(id) ? '已作答' : '作答中…';
    if (round.phase === 'voting') return voted.has(id) ? '已投票' : '投票中…';
    return '';
  };
  return (
    <ul className="space-y-2" data-testid="players-panel">
      {sorted.map((p, i) => {
        const st = status(p.id, p.online);
        const done = st === '已作答' || st === '已投票';
        return (
          <li key={p.id} className={`flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-3 ${dense ? 'py-2' : 'py-2.5'}`}>
            <span className="tabular w-4 text-center text-[13px] font-semibold text-soft-dim">{i + 1}</span>
            <Avatar avatar={p.avatar} size={dense ? 32 : 36} online={p.online} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="truncate text-[14px] font-semibold text-soft">{p.name}</span>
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
