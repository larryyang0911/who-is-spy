import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { Standing } from '@shared/types';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { Screen } from '../components/Layout';
import { Button, SectionTitle } from '../components/ui';
import { api, errorText } from '../net';
import { useStore } from '../store';
import { reasonText } from './game/RoundResults';

export default function FinalLeaderboard() {
  const navigate = useNavigate();
  const room = useStore((s) => s.room)!;
  const toast = useStore((s) => s.toast);
  const [busy, setBusy] = useState<'again' | 'leave' | null>(null);
  const standings = room.standings ?? [];
  const impostorMode = room.history.some((h) => h.impostor);
  const isHost = room.hostId === room.meId;
  const me = standings.find((s) => s.playerId === room.meId);
  const podium = [standings[1], standings[0], standings[2]];

  const leave = async () => {
    setBusy('leave');
    await api.leaveRoom().catch(() => {});
    navigate('/', { replace: true });
  };

  return (
    <Screen
      title="最終排名"
      wide
      right={<span className="pr-1 font-display text-[13px] tracking-[0.15em] text-soft-dim">{room.code}</span>}
      footer={
        <div className="grid grid-cols-2 gap-3">
          <Button variant="secondary" size="lg" icon="door" loading={busy === 'leave'} onClick={leave}>
            返回主選單
          </Button>
          {isHost ? (
            <Button
              size="lg"
              icon="play"
              loading={busy === 'again'}
              onClick={async () => {
                setBusy('again');
                try {
                  await api.restart();
                } catch (e) {
                  toast(errorText(e), 'error');
                } finally {
                  setBusy(null);
                }
              }}
            >
              再玩一局
            </Button>
          ) : (
            <div className="flex items-center justify-center rounded-2xl border border-white/[0.06] px-3 text-center text-[13px] text-soft-dim">等待房主開新局</div>
          )}
        </div>
      }
    >
      <div className="pt-2" data-testid="final-leaderboard">
        <section className="animate-fade-up text-center">
          <Icon name="trophy" size={34} className="mx-auto text-warn" />
          <h2 className="mt-3 font-display text-[28px] font-bold text-soft">{standings[0]?.name ?? '—'} 獲勝！</h2>
          {me && (
            <p className="mt-1 text-[15px] text-soft-muted">
              你獲得第 <span className="font-semibold text-soft">{me.rank}</span> 名，共 <span className="font-semibold text-accent-300">{me.score}</span> 分
            </p>
          )}
        </section>

        <section className="mx-auto mt-8 grid max-w-xl grid-cols-3 items-end gap-3">
          {podium.map((s, i) => (s ? <Podium key={s.playerId} s={s} place={[2, 1, 3][i]} delay={[150, 0, 300][i]} /> : <div key={`empty-${i}`} />))}
        </section>

        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          <section>
            <SectionTitle>完整排名</SectionTitle>
            <div className="surface overflow-hidden">
              <table className="w-full text-left text-[14px]">
                <thead className="text-[12px] text-soft-dim">
                  <tr className="border-b border-white/[0.06]">
                    <th className="px-4 py-3 font-medium">名次</th>
                    <th className="px-2 py-3 font-medium">玩家</th>
                    <th className="px-2 py-3 text-right font-medium">{impostorMode ? '投中臥底' : '猜中'}</th>
                    <th className="px-2 py-3 text-right font-medium">{impostorMode ? '當臥底' : '出題'}</th>
                    <th className="px-4 py-3 text-right font-medium">分數</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.map((s) => (
                    <tr key={s.playerId} className={`border-b border-white/[0.04] last:border-0 ${s.playerId === room.meId ? 'bg-accent-500/[0.07]' : ''}`}>
                      <td className="tabular px-4 py-3 font-semibold text-soft-muted">{s.rank}</td>
                      <td className="px-2 py-3">
                        <span className="flex items-center gap-2">
                          <Avatar avatar={s.avatar} size={28} />
                          <span className="truncate font-medium text-soft">{s.name}</span>
                        </span>
                      </td>
                      <td className="tabular px-2 py-3 text-right text-soft-muted">{s.correctGuesses}</td>
                      <td className="tabular px-2 py-3 text-right text-soft-muted">{s.setterRounds}</td>
                      <td className="tabular px-4 py-3 text-right font-display text-[16px] font-bold text-soft">{s.score}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <SectionTitle>{impostorMode ? '每一局的詞語' : '每回合答案'}</SectionTitle>
            <ol className="space-y-2">
              {room.history.map((h) => (
                <li key={h.index} className="surface flex items-center gap-3 p-3">
                  <span className="tabular flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-[13px] font-semibold text-soft-muted">{h.index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-soft">{h.impostor ? `${h.impostor.civilianWord} vs ${h.impostor.spyWord}` : h.answer ?? '（未出題）'}</div>
                    <div className="truncate text-[12px] text-soft-dim">
                      {h.impostor
                        ? `${h.impostor.categoryLabel} · 臥底：${h.impostor.impostors.map((i) => i.name).join('、')}`
                        : `出題：${h.setterName} · ${reasonText(h.endReason, h.correct[0]?.name)}`}
                    </div>
                  </div>
                  <span className="shrink-0 text-[13px] text-soft-muted">
                    {h.impostor ? (h.impostor.winner === 'civilians' ? '平民獲勝' : h.impostor.winner === 'spies' ? '臥底獲勝' : '提前結束') : `${h.correct.length} 人猜中`}
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>
    </Screen>
  );
}

function Podium({ s, place, delay }: { s: Standing; place: number; delay: number }) {
  const heights = { 1: 'h-32', 2: 'h-24', 3: 'h-20' } as Record<number, string>;
  const tones = { 1: 'from-warn/30 to-warn/5 border-warn/30', 2: 'from-slate-300/20 to-transparent border-slate-300/20', 3: 'from-orange-400/20 to-transparent border-orange-400/20' } as Record<number, string>;
  return (
    <div className="flex animate-fade-up flex-col items-center" style={{ animationDelay: `${delay}ms` }}>
      <Avatar avatar={s.avatar} size={place === 1 ? 68 : 54} ring={place === 1 ? 'accent' : 'none'} />
      <div className="mt-2 w-full truncate text-center text-[14px] font-semibold text-soft">{s.name}</div>
      <div className="tabular text-[13px] text-soft-muted">{s.score} 分</div>
      <div className={`mt-2 flex w-full items-start justify-center rounded-t-2xl border border-b-0 bg-gradient-to-b pt-3 ${heights[place]} ${tones[place]}`}>
        <span className="font-display text-[26px] font-bold text-soft">{place}</span>
      </div>
    </div>
  );
}
