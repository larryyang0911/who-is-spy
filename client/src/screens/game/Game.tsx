import { useEffect, useMemo, useRef, useState } from 'react';
import type { RoomView } from '@shared/types';
import { Avatar } from '../../components/Avatar';
import { Icon, type IconName } from '../../components/Icon';
import { IconButton } from '../../components/ui';
import { LeaveDialog } from '../../components/RoomDialogs';
import { useMediaQuery } from '../../hooks';
import { useStore } from '../../store';
import { Conversation, QuestionComposer } from './Conversation';
import { GuessComposer, GuessFeed } from './GuessPanel';
import { PlayersPanel, Timer, usePlayers } from './parts';
import { ImpostorGame } from './Impostor';
import { RoundResults } from './RoundResults';
import { SecretBanner, SecretEntry, WaitingForSetter } from './SecretEntry';

type Tab = 'chat' | 'guess' | 'players';

export default function Game() {
  const room = useStore((s) => s.room)!;
  if (room.round?.impostor) return <ImpostorGame room={room} />;
  return <ClassicGame room={room} />;
}

function ClassicGame({ room }: { room: RoomView }) {
  const round = room.round!;
  const [leaving, setLeaving] = useState(false);
  const tablet = useMediaQuery('(min-width: 768px)');

  return (
    <div className="flex h-full flex-col">
      <TopBar room={room} onLeave={() => setLeaving(true)} />
      <div className="min-h-0 flex-1">
        {round.phase === 'setting' ? (
          <div className="scroll-area px-safe h-full">
            {round.setterId === room.meId ? (
              <SecretEntry room={room} />
            ) : tablet ? (
              <div className="mx-auto grid h-full max-w-5xl grid-cols-[1fr_320px] gap-6">
                <WaitingForSetter room={room} />
                <aside className="py-6">
                  <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-soft-dim">排名</h3>
                  <PlayersPanel room={room} />
                </aside>
              </div>
            ) : (
              <div className="flex h-full flex-col">
                <WaitingForSetter room={room} />
                <div className="pb-safe-2">
                  <PlayersPanel room={room} dense />
                </div>
              </div>
            )}
          </div>
        ) : round.phase === 'reveal' ? (
          <div className="scroll-area px-safe pb-safe-2 h-full">
            <RoundResults room={room} />
          </div>
        ) : tablet ? (
          <AskingTablet room={room} />
        ) : (
          <AskingPhone room={room} />
        )}
      </div>
      <LeaveDialog open={leaving} onClose={() => setLeaving(false)} />
    </div>
  );
}

function TopBar({ room, onLeave }: { room: RoomView; onLeave: () => void }) {
  const round = room.round!;
  const get = usePlayers(room);
  const setter = get(round.setterId);
  const total = round.phase === 'setting' ? room.settings.setterSeconds : round.phase === 'asking' ? room.settings.roundSeconds : 0;
  const phaseLabel = ({ setting: '出題中', asking: '提問・猜答案', reveal: '公布答案' } as Record<string, string>)[round.phase] ?? '';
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
            <span className="truncate">{phaseLabel}</span>
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <Avatar avatar={setter?.avatar ?? 'fox'} size={20} online={setter?.online} />
            <span className="truncate text-[14px] font-semibold text-soft">
              出題者：{setter?.name ?? '—'}
              {round.setterId === room.meId && <span className="ml-1 text-accent-300">（你）</span>}
            </span>
          </div>
        </div>
        {round.phase !== 'reveal' && <Timer endsAt={round.phaseEndsAt} total={total} compact />}
      </div>
    </header>
  );
}

/** iPhone: one panel at a time with a bottom tab bar; composer sits right above it. */
function AskingPhone({ room }: { room: RoomView }) {
  const round = room.round!;
  const isSetter = round.setterId === room.meId;
  const [tab, setTab] = useState<Tab>('chat');
  const pendingForSetter = round.questions.filter((q) => !q.reply).length;

  // Unread counters for inactive tabs
  const seen = useRef({ chat: 0, guess: 0 });
  const chatCount = round.questions.length + round.questions.filter((q) => q.reply).length;
  const guessCount = round.guesses.length;
  if (tab === 'chat') seen.current.chat = chatCount;
  if (tab === 'guess') seen.current.guess = guessCount;
  useEffect(() => {
    seen.current = { chat: 0, guess: 0 };
  }, [round.index]);

  const tabs: { id: Tab; label: string; icon: IconName; badge?: number }[] = [
    { id: 'chat', label: isSetter ? '回覆問題' : '問答', icon: 'chat', badge: isSetter ? pendingForSetter : tab === 'chat' ? 0 : chatCount - seen.current.chat },
    { id: 'guess', label: isSetter ? '猜測紀錄' : '猜答案', icon: 'target', badge: tab === 'guess' ? 0 : guessCount - seen.current.guess },
    { id: 'players', label: '排名', icon: 'trophy' },
  ];

  return (
    <div className="flex h-full flex-col">
      {isSetter && round.mySecret && (
        <div className="px-safe shrink-0 pt-3">
          <SecretBanner answer={round.mySecret.answer} alternatives={round.mySecret.alternatives} />
        </div>
      )}
      <div className="px-safe min-h-0 flex-1 pt-1">
        {tab === 'chat' && <Conversation room={room} />}
        {tab === 'guess' && (
          <div className="h-full py-2">
            <GuessFeed room={room} />
          </div>
        )}
        {tab === 'players' && (
          <div className="scroll-area h-full py-3">
            <PlayersPanel room={room} />
          </div>
        )}
      </div>
      {!isSetter && tab !== 'players' && (
        <div className="px-safe shrink-0 border-t border-white/[0.06] bg-ink-900/80 pb-2 pt-3 backdrop-blur-xl">
          {tab === 'chat' ? <QuestionComposer room={room} /> : <GuessComposer room={room} />}
        </div>
      )}
      <nav className="pb-safe shrink-0 border-t border-white/[0.06] bg-ink-950/90 backdrop-blur-xl" role="tablist">
        <div className="grid grid-cols-3">
          {tabs.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`relative flex h-[58px] flex-col items-center justify-center gap-1 text-[11px] font-medium transition ${tab === t.id ? 'text-accent-300' : 'text-soft-dim'}`}
            >
              <span className="relative">
                <Icon name={t.icon} size={22} />
                {t.badge ? (
                  <span className="absolute -right-3 -top-1.5 min-w-[18px] rounded-full bg-accent-500 px-1 text-[10px] font-bold leading-[18px] text-white">{t.badge > 99 ? '99+' : t.badge}</span>
                ) : null}
              </span>
              {t.label}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

/** iPad / desktop: split panels. Two columns in portrait, three in landscape. */
function AskingTablet({ room }: { room: RoomView }) {
  const round = room.round!;
  const isSetter = round.setterId === room.meId;
  const pending = round.questions.filter((q) => !q.reply).length;
  const wide = useMediaQuery('(min-width: 1100px)');

  const conversation = (
    <section className="surface flex min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-soft">
          <Icon name="chat" size={18} className="text-accent-300" />
          {isSetter ? '回覆問題' : '問答'}
        </h2>
        {isSetter && pending > 0 && <span className="rounded-full bg-accent-500 px-2 py-0.5 text-[12px] font-bold text-white">{pending} 待回覆</span>}
      </div>
      <div className="min-h-0 flex-1 px-3">
        <Conversation room={room} />
      </div>
      {!isSetter && (
        <div className="shrink-0 border-t border-white/[0.06] p-3">
          <QuestionComposer room={room} />
        </div>
      )}
    </section>
  );

  const guess = (
    <section className="surface flex min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <Icon name="target" size={18} className="text-[#f0abfc]" />
        <h2 className="text-[15px] font-semibold text-soft">{isSetter ? '猜測紀錄' : '猜答案'}</h2>
      </div>
      {!isSetter && (
        <div className="shrink-0 border-b border-white/[0.06] p-3">
          <GuessComposer room={room} />
        </div>
      )}
      <div className="min-h-0 flex-1 px-3">
        <GuessFeed room={room} />
      </div>
    </section>
  );

  const players = (
    <section className="surface flex min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-2 border-b border-white/[0.06] px-4 py-3">
        <Icon name="trophy" size={18} className="text-warn" />
        <h2 className="text-[15px] font-semibold text-soft">排名</h2>
      </div>
      <div className="scroll-area min-h-0 flex-1 p-3">
        <PlayersPanel room={room} dense />
      </div>
    </section>
  );

  const secret = isSetter && round.mySecret ? <SecretBanner answer={round.mySecret.answer} alternatives={round.mySecret.alternatives} /> : null;

  const layout = useMemo(() => (wide ? 'wide' : 'split'), [wide]);

  return (
    <div className="px-safe pb-safe-2 mx-auto flex h-full max-w-6xl flex-col gap-3 pt-3">
      {secret && <div className="shrink-0">{secret}</div>}
      {layout === 'wide' ? (
        <div className="grid min-h-0 flex-1 grid-cols-[260px_minmax(0,1fr)_340px] gap-3">
          {players}
          {conversation}
          {guess}
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(280px,38%)] gap-3">
          {conversation}
          <div className="grid min-h-0 grid-rows-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3">
            {guess}
            {players}
          </div>
        </div>
      )}
    </div>
  );
}
