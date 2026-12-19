import { useState } from 'react';
import { LIMITS } from '@shared/constants';
import type { RoomView } from '@shared/types';
import { Button } from '../../components/ui';
import { Icon } from '../../components/Icon';
import { Avatar } from '../../components/Avatar';
import { api, errorText } from '../../net';
import { useStore } from '../../store';
import { Timer, usePlayers } from './parts';

const IDEAS = ['珍珠奶茶', '長頸鹿', '台北 101', '周杰倫', '哈利波特', '電風扇', '夜市', '聖誕節', '鋼琴', '便利商店', '颱風', '自由'];

export function SecretEntry({ room }: { room: RoomView }) {
  const toast = useStore((s) => s.toast);
  const [answer, setAnswer] = useState('');
  const [alts, setAlts] = useState<string[]>([]);
  const [altDraft, setAltDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [ideas] = useState(() => [...IDEAS].sort(() => 0.5 - Math.random()).slice(0, 4));
  const round = room.round!;

  const addAlt = () => {
    const v = altDraft.trim();
    if (!v) return;
    if (alts.length >= LIMITS.alternativesMax) return toast(`最多 ${LIMITS.alternativesMax} 個其他答案`, 'warn');
    if (!alts.includes(v) && v !== answer.trim()) setAlts([...alts, v]);
    setAltDraft('');
  };

  const submit = async () => {
    if (!answer.trim()) return toast('請輸入秘密答案', 'warn');
    setBusy(true);
    try {
      const pending = altDraft.trim() ? [...alts, altDraft.trim()] : alts;
      await api.submitAnswer({ answer: answer.trim(), alternatives: pending });
    } catch (e) {
      toast(errorText(e), 'error');
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5 py-4" data-testid="secret-entry">
      <div className="animate-fade-up text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-500/15 text-accent-300 shadow-glow">
          <Icon name="eyeOff" size={26} />
        </div>
        <h2 className="font-display text-[24px] font-bold text-soft">輪到你出題了</h2>
        <p className="mt-2 text-[15px] text-soft-muted">輸入一個秘密答案，只有你看得到。可以是任何東西！</p>
        <div className="mt-4 flex justify-center">
          <Timer endsAt={round.phaseEndsAt} total={room.settings.setterSeconds} />
        </div>
      </div>

      <div className="surface space-y-5 p-5">
        <div>
          <label className="label" htmlFor="secret">
            秘密答案
          </label>
          <input
            id="secret"
            className="field h-14 text-[18px] font-semibold"
            value={answer}
            maxLength={LIMITS.answerMax}
            placeholder="例如：珍珠奶茶"
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="done"
            onChange={(e) => setAnswer(e.target.value)}
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <span className="py-1 text-[12px] text-soft-dim">需要靈感？</span>
            {ideas.map((idea) => (
                <button key={idea} type="button" onClick={() => setAnswer(idea)} className="rounded-full border border-white/10 px-3 py-1 text-[13px] text-soft-muted transition hover:border-accent-400/40 hover:text-soft">
                  {idea}
                </button>
              ))}
          </div>
        </div>

        <div>
          <label className="label" htmlFor="alt">
            其他可接受的答案（選填）
          </label>
          <div className="flex gap-2">
            <input
              id="alt"
              className="field"
              value={altDraft}
              maxLength={LIMITS.answerMax}
              placeholder="例如：bubble tea、波霸奶茶"
              autoComplete="off"
              enterKeyHint="enter"
              onChange={(e) => setAltDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addAlt();
                }
              }}
            />
            <Button variant="secondary" icon="plus" onClick={addAlt} aria-label="新增其他答案" className="shrink-0 px-4">
              新增
            </Button>
          </div>
          {alts.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {alts.map((a) => (
                <span key={a} className="inline-flex items-center gap-1 rounded-full bg-accent-500/15 py-1 pl-3 pr-1 text-[13px] text-accent-300">
                  {a}
                  <button onClick={() => setAlts(alts.filter((x) => x !== a))} className="rounded-full p-1 hover:bg-white/10" aria-label={`移除 ${a}`}>
                    <Icon name="close" size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}
          <p className="mt-2 text-[12px] text-soft-dim">比對時會忽略大小寫、空白與標點符號。</p>
        </div>

        <Button size="lg" block icon="check" loading={busy} disabled={!answer.trim()} onClick={submit}>
          確定題目
        </Button>
      </div>
    </div>
  );
}

export function WaitingForSetter({ room }: { room: RoomView }) {
  const get = usePlayers(room);
  const round = room.round!;
  const setter = get(round.setterId);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 py-10 text-center" data-testid="waiting-setter">
      <div className="relative">
        <span className="absolute inset-0 animate-ping rounded-full bg-accent-500/20" />
        <Avatar avatar={setter?.avatar ?? 'fox'} size={88} ring="accent" online={setter?.online} />
      </div>
      <div>
        <h2 className="font-display text-[22px] font-bold text-soft">{setter?.name ?? '出題者'} 正在想題目…</h2>
        <p className="mt-2 text-[15px] text-soft-muted">{setter?.online === false ? '出題者暫時斷線，等待重新連線' : '準備好你的問題，題目出好後就能開始提問'}</p>
      </div>
      <Timer endsAt={round.phaseEndsAt} total={room.settings.setterSeconds} />
    </div>
  );
}

/** The setter's own secret, blurred by default so people looking at the screen can't peek. */
export function SecretBanner({ answer, alternatives }: { answer: string; alternatives: string[] }) {
  const [show, setShow] = useState(false);
  return (
    <button
      onClick={() => setShow(!show)}
      className="flex w-full items-center gap-3 rounded-xl border border-accent-400/25 bg-accent-500/[0.08] px-4 py-2.5 text-left"
      aria-label={show ? '隱藏答案' : '顯示答案'}
      data-testid="secret-banner"
    >
      <Icon name={show ? 'eye' : 'eyeOff'} size={18} className="shrink-0 text-accent-300" />
      <span className="text-[12px] font-medium text-accent-300">你的答案</span>
      <span className={`min-w-0 flex-1 truncate font-semibold text-soft transition ${show ? '' : 'select-none blur-[6px]'}`}>
        {answer}
        {alternatives.length > 0 && <span className="ml-2 text-[13px] font-normal text-soft-muted">（{alternatives.join('、')}）</span>}
      </span>
      <span className="shrink-0 text-[12px] text-soft-dim">{show ? '點擊隱藏' : '點擊顯示'}</span>
    </button>
  );
}
