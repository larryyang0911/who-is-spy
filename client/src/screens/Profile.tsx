import { useMemo, useState } from 'react';
import { Screen } from '../components/Layout';
import { ProfileFields } from '../components/ProfileFields';
import { Avatar } from '../components/Avatar';
import { Button, SectionTitle } from '../components/ui';
import { Icon } from '../components/Icon';
import { loadHistory } from '../lib/storage';
import { api, errorText } from '../net';
import { useStore } from '../store';

export default function Profile() {
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const toast = useStore((s) => s.toast);
  const room = useStore((s) => s.room);
  const [name, setName] = useState(profile.name);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [busy, setBusy] = useState(false);
  const history = useMemo(() => loadHistory(), []);

  const stats = useMemo(() => {
    const games = history.length;
    const wins = history.filter((h) => h.myRank === 1).length;
    const points = history.reduce((a, h) => a + h.myScore, 0);
    const correct = history.reduce((a, h) => a + (h.standings.find((s) => s.playerId === h.myPlayerId)?.correctGuesses ?? 0), 0);
    return { games, wins, points, correct };
  }, [history]);

  const dirty = name.trim() !== profile.name || avatar !== profile.avatar;
  const inGame = room?.status === 'playing';

  const save = async () => {
    if (!name.trim()) return toast('名字不能是空白', 'warn');
    setBusy(true);
    try {
      setProfile({ name: name.trim(), avatar });
      if (room) {
        // Name can only change outside a running game; avatar any time.
        await api.updateProfile(inGame ? { avatar } : { name: name.trim(), avatar });
      }
      toast('已儲存', 'success');
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="個人檔案"
      back
      wide
      footer={
        <Button size="lg" block icon="check" disabled={!dirty} loading={busy} onClick={save}>
          儲存
        </Button>
      }
    >
      <div className="grid gap-6 pt-2 md:grid-cols-[1fr_1fr] md:gap-8">
        <section>
          <div className="surface mb-6 flex items-center gap-4 p-5">
            <Avatar avatar={avatar} size={64} />
            <div className="min-w-0">
              <div className="truncate font-display text-xl font-semibold text-soft">{name || '未命名玩家'}</div>
              <div className="text-[13px] text-soft-dim">{inGame ? '遊戲進行中只能更換頭像' : '名字會顯示給房間內的其他玩家'}</div>
            </div>
          </div>
          <div className="surface p-5">
            <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
          </div>
        </section>

        <section>
          <SectionTitle>戰績（此裝置）</SectionTitle>
          <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-2 lg:grid-cols-4">
            <Stat label="遊戲場數" value={stats.games} />
            <Stat label="獲勝" value={stats.wins} />
            <Stat label="總得分" value={stats.points} />
            <Stat label="猜中次數" value={stats.correct} />
          </div>
          <SectionTitle>遊戲紀錄</SectionTitle>
          {history.length === 0 ? (
            <div className="surface flex flex-col items-center gap-2 p-8 text-center text-[14px] text-soft-dim">
              <Icon name="history" size={26} />
              完成一場遊戲後，紀錄會出現在這裡
            </div>
          ) : (
            <ul className="space-y-3">
              {history.map((h) => (
                <li key={h.id} className="surface p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[14px] font-semibold text-soft">
                      第 {h.myRank} 名 <span className="font-normal text-soft-dim">/ {h.players} 人</span>
                    </span>
                    <span className="text-[12px] text-soft-dim">{new Date(h.finishedAt).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                  </div>
                  <div className="flex items-center justify-between text-[13px] text-soft-muted">
                    <span className="truncate">答案：{h.rounds.map((r) => r.answer ?? '—').join('、') || '—'}</span>
                    <span className="ml-3 shrink-0 font-semibold text-accent-300">{h.myScore} 分</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Screen>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="surface p-4">
      <div className="tabular font-display text-2xl font-bold text-soft">{value}</div>
      <div className="mt-1 text-[12px] text-soft-dim">{label}</div>
    </div>
  );
}
