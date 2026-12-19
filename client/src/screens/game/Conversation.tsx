import { useState } from 'react';
import { LIMITS } from '@shared/constants';
import type { QuestionItem, QuestionKind, RoomView, YesNo } from '@shared/types';
import { Icon } from '../../components/Icon';
import { Segmented, Spinner } from '../../components/ui';
import { useStickToBottom } from '../../hooks';
import { api, errorText } from '../../net';
import { useStore } from '../../store';
import { PlayerLine, YESNO_LABEL, YESNO_TONE, usePlayers } from './parts';

/** Chronological shared Q&A log. The setter gets reply controls inline. */
export function Conversation({ room }: { room: RoomView }) {
  const round = room.round!;
  const get = usePlayers(room);
  const isSetter = round.setterId === room.meId;
  const ref = useStickToBottom<HTMLDivElement>(round.questions.length + round.questions.filter((q) => q.reply).length);
  const setter = get(round.setterId);

  return (
    <div ref={ref} className="scroll-area h-full px-1" data-testid="conversation">
      {round.questions.length === 0 ? (
        <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-3 px-6 text-center text-soft-dim">
          <Icon name="chat" size={30} />
          <p className="text-[15px]">
            {isSetter ? '等待其他玩家提問…' : `向 ${setter?.name ?? '出題者'} 提出第一個問題吧！`}
            <br />
            <span className="text-[13px]">
              {room.settings.questionMode === 'yesno'
                ? '本房間只能問是非題'
                : room.settings.questionMode === 'open'
                  ? '本房間只能問開放式問題'
                  : '可以問是非題，也可以問開放式問題'}
            </span>
          </p>
        </div>
      ) : (
        <ol className="space-y-4 py-3">
          {round.questions.map((q) => (
            <QuestionRow key={q.id} q={q} room={room} isSetter={isSetter} />
          ))}
        </ol>
      )}
    </div>
  );
}

function QuestionRow({ q, room, isSetter }: { q: QuestionItem; room: RoomView; isSetter: boolean }) {
  const get = usePlayers(room);
  const asker = get(q.askerId);
  const setter = get(room.round!.setterId);
  const mine = q.askerId === room.meId;
  return (
    <li className="animate-fade-up" data-testid="question">
      <div className="mb-1.5 flex items-center gap-2">
        <PlayerLine p={asker} size={24} />
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${q.kind === 'yesno' ? 'bg-sky-400/10 text-sky-300' : 'bg-accent-500/15 text-accent-300'}`}>
          {q.kind === 'yesno' ? '是非題' : '開放式'}
        </span>
      </div>
      <div className={`ml-8 inline-block max-w-[calc(100%-2rem)] rounded-2xl rounded-tl-md border px-4 py-2.5 text-[15px] leading-relaxed ${mine ? 'border-accent-400/20 bg-accent-500/[0.1]' : 'border-white/[0.06] bg-white/[0.04]'} text-soft`}>
        {q.text}
      </div>
      <div className="ml-8 mt-2">
        {q.reply ? (
          <div className="flex items-start gap-2">
            <Icon name="chevron" size={14} className="mt-1.5 shrink-0 text-soft-dim" />
            <div className="flex flex-wrap items-center gap-2" data-testid="reply">
              <span className="text-[12px] text-soft-dim">{setter?.name ?? '出題者'}：</span>
              {q.reply.yesno && <span className={`rounded-lg border px-2.5 py-0.5 text-[14px] font-bold ${YESNO_TONE[q.reply.yesno]}`}>{YESNO_LABEL[q.reply.yesno]}</span>}
              {q.reply.text && <span className="text-[15px] text-soft">{q.reply.text}</span>}
            </div>
          </div>
        ) : isSetter ? (
          <ReplyControls q={q} />
        ) : (
          <span className="inline-flex animate-pulse-soft items-center gap-1.5 text-[13px] text-soft-dim">
            <Icon name="clock" size={13} />
            等待出題者回覆…
          </span>
        )}
      </div>
    </li>
  );
}

function ReplyControls({ q }: { q: QuestionItem }) {
  const toast = useStore((s) => s.toast);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const send = async (yesno?: YesNo, t?: string) => {
    setBusy(yesno ?? 'text');
    try {
      await api.reply(q.id, yesno, t);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(null);
    }
  };

  const yesNoButtons = (
    <div className="flex gap-2">
      {(['yes', 'no', 'unsure'] as YesNo[]).map((v) => (
        <button
          key={v}
          disabled={!!busy}
          onClick={() => send(v, q.kind === 'open' ? text.trim() || undefined : undefined)}
          className={`flex h-10 min-w-[64px] items-center justify-center rounded-xl border px-3 text-[15px] font-bold transition active:scale-95 disabled:opacity-50 ${YESNO_TONE[v]}`}
        >
          {busy === v ? <Spinner size={16} /> : YESNO_LABEL[v]}
        </button>
      ))}
    </div>
  );

  if (q.kind === 'yesno') return <div data-testid="reply-controls">{yesNoButtons}</div>;

  return (
    <form
      data-testid="reply-controls"
      className="flex flex-col gap-2 rounded-2xl border border-accent-400/20 bg-ink-950/50 p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) void send(undefined, text.trim());
      }}
    >
      <div className="flex gap-2">
        <input
          className="field h-10 py-2"
          value={text}
          maxLength={LIMITS.replyMax}
          placeholder="輸入你的回答"
          enterKeyHint="send"
          onChange={(e) => setText(e.target.value)}
          aria-label="回覆內容"
        />
        <button type="submit" disabled={!text.trim() || !!busy} className="flex h-10 w-12 shrink-0 items-center justify-center rounded-xl bg-accent-500 text-white disabled:bg-ink-700 disabled:text-soft-dim" aria-label="送出回覆">
          {busy === 'text' ? <Spinner size={16} /> : <Icon name="send" size={18} />}
        </button>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[12px] text-soft-dim">或快速回覆</span>
        {yesNoButtons}
      </div>
    </form>
  );
}

/** Ask a question (never a guess — guesses have their own composer). */
export function QuestionComposer({ room }: { room: RoomView }) {
  const toast = useStore((s) => s.toast);
  const mode = room.settings.questionMode;
  const [kind, setKind] = useState<QuestionKind>(mode === 'open' ? 'open' : 'yesno');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const pending = room.round!.questions.filter((q) => q.askerId === room.meId && !q.reply).length;
  const effectiveKind: QuestionKind = mode === 'both' ? kind : mode;

  const submit = async () => {
    const t = text.trim();
    if (!t) return;
    setBusy(true);
    try {
      await api.askQuestion(effectiveKind, t);
      setText((cur) => (cur.trim() === t ? '' : cur));
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="space-y-2"
      data-testid="question-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {mode === 'both' && (
        <Segmented
          size="sm"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'yesno', label: '是非題' },
            { value: 'open', label: '開放式問題' },
          ]}
        />
      )}
      <div className="flex items-center gap-2">
        <input
          className="field h-12"
          value={text}
          maxLength={LIMITS.questionMax}
          placeholder={effectiveKind === 'yesno' ? '問一個是非題，例如：它是動物嗎？' : '自由提問，例如：通常在哪裡看得到？'}
          enterKeyHint="send"
          aria-label="輸入問題"
          onChange={(e) => setText(e.target.value)}
        />
        <button
          type="submit"
          disabled={!text.trim() || busy || pending >= 3}
          className="flex h-12 shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.08] px-4 font-semibold text-soft transition active:scale-95 disabled:opacity-40"
        >
          {busy ? <Spinner size={16} /> : <Icon name="chat" size={18} />}
          提問
        </button>
      </div>
      {pending >= 3 && <p className="text-[12px] text-warn">你有 3 個問題等待回覆，請稍候再問。</p>}
    </form>
  );
}
