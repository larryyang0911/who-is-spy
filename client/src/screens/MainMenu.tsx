import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar } from '../components/Avatar';
import { Icon, type IconName } from '../components/Icon';
import { Button, Sheet } from '../components/ui';
import { useStore } from '../store';
import { IMPOSTOR_MIN_PLAYERS, IMPOSTOR_SCORING, LAST_CHANCE_SECONDS, MAX_PLAYERS } from '@shared/constants';

export default function MainMenu() {
  const navigate = useNavigate();
  const profile = useStore((s) => s.profile);
  const session = useStore((s) => s.session);
  const room = useStore((s) => s.room);
  const [rules, setRules] = useState(false);

  return (
    <div className="flex h-full flex-col">
      <header className="pt-safe px-safe shrink-0">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between">
          <button
            onClick={() => navigate('/profile')}
            className="-ml-1 flex items-center gap-2.5 rounded-full py-1 pl-1 pr-3 transition hover:bg-white/[0.05]"
            aria-label="個人檔案"
          >
            <Avatar avatar={profile.avatar} size={34} />
            <span className="max-w-[140px] truncate text-[14px] font-medium text-soft">{profile.name || '設定暱稱'}</span>
          </button>
          <button onClick={() => navigate('/settings')} aria-label="設定" className="flex h-11 w-11 items-center justify-center rounded-xl text-soft-muted hover:bg-white/[0.06] hover:text-soft">
            <Icon name="settings" size={21} />
          </button>
        </div>
      </header>

      <main className="scroll-area px-safe min-h-0 flex-1">
        <div className="mx-auto grid min-h-full max-w-5xl items-center gap-10 py-6 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          <section className="animate-fade-up text-center lg:text-left">
            <Logo />
            <h1 className="mt-7 font-display text-[40px] font-bold leading-[1.02] tracking-[-0.02em] text-soft sm:text-[56px] lg:text-[64px]">
              誰是
              <span className="bg-gradient-to-r from-[#fb7185] via-accent-400 to-accent-300 bg-clip-text text-transparent">臥底</span>
            </h1>
            <p className="mx-auto mt-4 max-w-sm text-[16px] leading-relaxed text-soft-muted lg:mx-0">
              AI 每回合出一個新題目，只有臥底不知道答案。
              <br className="hidden sm:block" />
              聽大家怎麼回答，把混在你們之中的臥底找出來！
            </p>
          </section>

          <section className="mx-auto w-full max-w-md animate-fade-up [animation-delay:80ms]">
            {session && room && (
              <button
                onClick={() => navigate(`/room/${room.code}`)}
                className="surface mb-4 flex w-full items-center gap-3 p-4 text-left transition hover:bg-white/[0.06]"
              >
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent-500/15 text-accent-300">
                  <Icon name="door" />
                </span>
                <span className="flex-1">
                  <span className="block text-[15px] font-semibold text-soft">回到房間 {room.code}</span>
                  <span className="block text-[13px] text-soft-dim">{room.status === 'playing' ? '遊戲進行中' : room.status === 'finished' ? '查看結果' : '等待大廳'}</span>
                </span>
                <Icon name="chevron" className="text-soft-dim" />
              </button>
            )}
            <div className="surface space-y-3 p-5">
              <Button size="lg" block icon="plus" onClick={() => navigate('/create')}>
                建立房間
              </Button>
              <Button size="lg" block variant="secondary" icon="users" onClick={() => navigate('/join')}>
                加入房間
              </Button>
            </div>
            <nav className="mt-4 grid grid-cols-3 gap-3">
              <MenuTile icon="question" label="玩法說明" onClick={() => setRules(true)} />
              <MenuTile icon="user" label="個人檔案" onClick={() => navigate('/profile')} />
              <MenuTile icon="settings" label="設定" onClick={() => navigate('/settings')} />
            </nav>
          </section>
        </div>
      </main>

      <footer className="pb-safe-2 px-safe shrink-0 pt-2 text-center text-[12px] text-soft-dim">支援 iPhone・iPad・電腦瀏覽器，免安裝</footer>

      <Sheet open={rules} onClose={() => setRules(false)} title="玩法說明">
        <ol className="space-y-4 pb-4 text-[15px] leading-relaxed text-soft-muted">
          <Rule n={1} title="建立或加入房間">房主建立房間並分享 4 碼房間代碼，{IMPOSTOR_MIN_PLAYERS}–{MAX_PLAYERS} 位玩家加入並按下「準備」。</Rule>
          <Rule n={2} title="看你的身分">每回合 AI 出一個秘密答案。平民看得到答案；臥底只看得到類別提示（例如「冰品」），不知道答案是什麼。</Rule>
          <Rule n={3} title="回答公開問題">所有人回答同一個問題（例如「你覺得什麼季節最適合吃它？」）。平民要讓夥伴認出你，但別說得太白讓臥底猜到；臥底要想辦法混進去。</Rule>
          <Rule n={4} title="投票抓臥底">大家的回答公開後，投票選出你覺得是臥底的人。票數相同就沒有人被抓。</Rule>
          <Rule n={5} title="臥底的最後機會">被抓到的臥底還有 {LAST_CHANCE_SECONDS} 秒可以猜答案，猜中就能反敗為勝。</Rule>
          <Rule n={6} title="計分">
            投中臥底的平民 +{IMPOSTOR_SCORING.correctVote}，沒被抓到的臥底 +{IMPOSTOR_SCORING.impostorEscape}，被抓但猜中答案的臥底 +{IMPOSTOR_SCORING.impostorSteal}。所有回合結束後，分數最高者獲勝！
          </Rule>
        </ol>
      </Sheet>
    </div>
  );
}

function Rule({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-500/15 text-[13px] font-bold text-accent-300">{n}</span>
      <span>
        <span className="block font-semibold text-soft">{title}</span>
        {children}
      </span>
    </li>
  );
}

function MenuTile({ icon, label, onClick }: { icon: IconName; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="surface flex flex-col items-center gap-2 py-4 text-[13px] text-soft-muted transition hover:bg-white/[0.06] hover:text-soft active:scale-[0.98]">
      <Icon name={icon} size={22} />
      {label}
    </button>
  );
}

export function Logo({ size = 64 }: { size?: number }) {
  return (
    <div className="inline-flex" style={{ width: size, height: size }}>
      <svg viewBox="0 0 512 512" width={size} height={size} aria-hidden="true">
        <defs>
          <linearGradient id="lg-bg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#1a1530" />
            <stop offset="1" stopColor="#0f1528" />
          </linearGradient>
          <linearGradient id="lg-ac" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fb7185" />
            <stop offset="1" stopColor="#7c3aed" />
          </linearGradient>
        </defs>
        <rect width="512" height="512" rx="120" fill="url(#lg-bg)" stroke="rgba(255,255,255,0.08)" strokeWidth="6" />
        <path d="M84 238C84 176 166 160 256 192C346 160 428 176 428 238C428 306 368 340 304 320C282 313 270 296 256 296C242 296 230 313 208 320C144 340 84 306 84 238Z" fill="url(#lg-ac)" />
        <ellipse cx="184" cy="250" rx="46" ry="30" fill="#0f1226" />
        <ellipse cx="328" cy="250" rx="46" ry="30" fill="#0f1226" />
        <circle cx="196" cy="252" r="11" fill="#e9eaf3" />
        <circle cx="340" cy="252" r="11" fill="#e9eaf3" />
      </svg>
    </div>
  );
}
