import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import type { RoomSettings } from '@shared/types';
import { Screen } from '../components/Layout';
import { SettingsForm } from '../components/SettingsForm';
import { Button } from '../components/ui';
import { api, errorText } from '../net';
import { useStore } from '../store';

export default function GameSettingsScreen() {
  const code = (useParams().code ?? '').toUpperCase();
  const navigate = useNavigate();
  const room = useStore((s) => s.room);
  const toast = useStore((s) => s.toast);
  const [draft, setDraft] = useState<RoomSettings | null>(room?.settings ?? null);
  const [busy, setBusy] = useState(false);

  // Follow server changes while not editing (e.g. another device of the host).
  useEffect(() => {
    if (room && !draft) setDraft(room.settings);
  }, [room, draft]);

  if (!room || room.code !== code) return <Navigate to={`/room/${code}`} replace />;
  const isHost = room.hostId === room.meId;
  const editable = isHost && room.status === 'lobby';
  const value = draft ?? room.settings;
  const dirty = JSON.stringify(value) !== JSON.stringify(room.settings);

  const save = async () => {
    setBusy(true);
    try {
      await api.updateSettings(value);
      toast('設定已更新', 'success');
      navigate(`/room/${code}`);
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="遊戲設定"
      back={`/room/${code}`}
      footer={
        editable ? (
          <Button size="lg" block icon="check" disabled={!dirty} loading={busy} onClick={save}>
            儲存設定
          </Button>
        ) : undefined
      }
    >
      <div className="pt-2">
        {!editable && (
          <p className="mb-4 rounded-xl border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-[14px] text-soft-muted">
            {room.status !== 'lobby' ? '遊戲進行中無法修改設定。' : '只有房主可以修改設定。'}
          </p>
        )}
        <div className="surface">
          <SettingsForm value={value} onChange={setDraft} disabled={!editable} minPlayers={room.players.length} />
        </div>
        {editable && <p className="mt-3 px-1 text-[13px] text-soft-dim">儲存後，其他玩家需要重新按下「準備」。</p>}
      </div>
    </Screen>
  );
}
