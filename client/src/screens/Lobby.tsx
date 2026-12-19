import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { IMPOSTOR_MIN_PLAYERS, MIN_PLAYERS } from '@shared/constants';
import type { PublicPlayer } from '@shared/types';
import { Avatar } from '../components/Avatar';
import { Icon } from '../components/Icon';
import { Screen } from '../components/Layout';
import { EditProfileDialog, LeaveDialog } from '../components/RoomDialogs';
import { settingsSummary } from '../components/SettingsForm';
import { Badge, Button, IconButton, SectionTitle } from '../components/ui';
import { copyText, shareInvite } from '../lib/share';
import { api, errorText } from '../net';
import { useMe, useStore } from '../store';

export default function Lobby() {
  const navigate = useNavigate();
  const room = useStore((s) => s.room)!;
  const toast = useStore((s) => s.toast);
  const me = useMe();
  const [leaving, setLeaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const isHost = room.hostId === room.meId;
  const others = room.players.filter((p) => p.id !== room.hostId);
  const notReady = others.filter((p) => !p.ready);
  const minPlayers = room.settings.gameMode === 'impostor' ? IMPOSTOR_MIN_PLAYERS : MIN_PLAYERS;
  const enough = room.players.length >= minPlayers;
  const canStart = isHost && enough && notReady.length === 0;
  const startHint = !enough ? `至少需要 ${minPlayers} 位玩家` : notReady.length ? `等待 ${notReady.length} 位玩家準備` : '所有人都準備好了！';

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  const emptySlots = Math.max(0, room.settings.maxPlayers - room.players.length);

  return (
    <Screen
      title="等待大廳"
      back
      onBack={() => setLeaving(true)}
      wide
      right={
        <>
          <IconButton icon="edit" label="編輯個人資料" onClick={() => setEditing(true)} />
          <IconButton icon="settings" label="遊戲設定" onClick={() => navigate(`/room/${room.code}/settings`)} />
        </>
      }
      footer={
        isHost ? (
          <div className="flex flex-col gap-2">
            <Button size="lg" block icon="play" disabled={!canStart} loading={busy} onClick={() => act(api.startGame)}>
              開始遊戲
            </Button>
            <p className={`text-center text-[13px] ${canStart ? 'text-ok' : 'text-soft-dim'}`}>{startHint}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Button size="lg" block variant={me?.ready ? 'secondary' : 'primary'} icon={me?.ready ? 'close' : 'check'} loading={busy} onClick={() => act(() => api.setReady(!me?.ready))}>
              {me?.ready ? '取消準備' : '我準備好了'}
            </Button>
            <p className="text-center text-[13px] text-soft-dim">{me?.ready ? '等待房主開始遊戲…' : '準備好後房主就能開始遊戲'}</p>
          </div>
        )
      }
    >
      <div className="grid gap-6 pt-2 lg:grid-cols-[360px_1fr] lg:gap-8">
        <div className="space-y-6">
          <section className="surface animate-fade-up overflow-hidden">
            <div className="bg-gradient-to-br from-accent-500/15 via-transparent to-transparent p-5 text-center">
              <div className="text-[12px] font-semibold uppercase tracking-[0.2em] text-soft-dim">房間代碼</div>
              <div className="mt-2 font-display text-[52px] font-bold leading-none tracking-[0.18em] text-soft" data-testid="room-code">
                {room.code}
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <Button
                  variant="secondary"
                  icon="copy"
                  onClick={async () => toast((await copyText(room.code)) ? '已複製房間代碼' : '無法複製，請手動輸入', 'success')}
                >
                  複製代碼
                </Button>
                <Button
                  variant="secondary"
                  icon="share"
                  onClick={async () => {
                    const r = await shareInvite(room.code);
                    if (r === 'copied') toast('已複製邀請連結', 'success');
                    else if (r === 'failed') toast('無法分享，請直接告訴朋友房間代碼', 'warn');
                  }}
                >
                  邀請朋友
                </Button>
              </div>
            </div>
          </section>

          <section>
            <SectionTitle
              right={
                <button onClick={() => navigate(`/room/${room.code}/settings`)} className="flex items-center gap-1 text-[13px] text-accent-300 hover:text-accent-400">
                  {isHost ? '調整' : '查看'}
                  <Icon name="chevron" size={14} />
                </button>
              }
            >
              遊戲設定
            </SectionTitle>
            <div className="surface flex flex-wrap gap-2 p-4">
              {settingsSummary(room.settings).map((t) => (
                <Badge key={t}>{t}</Badge>
              ))}
              <Badge tone="accent">共 {room.settings.gameMode === 'impostor' ? room.settings.impostorRounds : room.players.length * room.settings.roundsPerPlayer} {room.settings.gameMode === 'impostor' ? '局' : '回合'}</Badge>
            </div>
          </section>
        </div>

        <section>
          <SectionTitle right={<span className="tabular text-[13px] text-soft-dim">{room.players.length} / {room.settings.maxPlayers}</span>}>玩家</SectionTitle>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4" data-testid="lobby-players">
            {room.players.map((p, i) => (
              <PlayerCard key={p.id} p={p} me={p.id === room.meId} index={i} onEdit={() => setEditing(true)} />
            ))}
            {Array.from({ length: emptySlots }).map((_, i) => (
              <li key={`empty-${i}`} className="flex min-h-[148px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/[0.08] text-[13px] text-soft-dim">
                <Icon name="plus" size={18} />
                等待加入
              </li>
            ))}
          </ul>
        </section>
      </div>

      <LeaveDialog open={leaving} onClose={() => setLeaving(false)} />
      {editing && <EditProfileDialog open={editing} onClose={() => setEditing(false)} />}
    </Screen>
  );
}

function PlayerCard({ p, me, index, onEdit }: { p: PublicPlayer; me: boolean; index: number; onEdit: () => void }) {
  return (
    <li
      className={`surface relative flex min-h-[148px] animate-scale-in flex-col items-center justify-center gap-2.5 p-4 text-center ${me ? 'border-accent-400/30' : ''}`}
      style={{ animationDelay: `${index * 40}ms` }}
    >
      {p.isHost && (
        <span className="absolute left-3 top-3 text-warn" title="房主">
          <Icon name="crown" size={17} />
        </span>
      )}
      {me && (
        <button onClick={onEdit} className="absolute right-2 top-2 rounded-lg p-1.5 text-soft-dim hover:bg-white/[0.06] hover:text-soft" aria-label="編輯個人資料">
          <Icon name="edit" size={15} />
        </button>
      )}
      <Avatar avatar={p.avatar} size={56} online={p.online} ring={p.ready || p.isHost ? 'ok' : 'none'} />
      <div className="w-full truncate text-[15px] font-semibold text-soft">
        {p.name}
        {me && <span className="ml-1 text-[12px] font-normal text-soft-dim">（你）</span>}
      </div>
      {!p.online ? <Badge tone="warn">離線</Badge> : p.isHost ? <Badge tone="accent">房主</Badge> : p.ready ? <Badge tone="ok">已準備</Badge> : <Badge>未準備</Badge>}
    </li>
  );
}
