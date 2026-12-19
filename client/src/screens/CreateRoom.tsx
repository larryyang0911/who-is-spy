import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_SETTINGS } from '@shared/constants';
import type { RoomSettings } from '@shared/types';
import { Screen } from '../components/Layout';
import { ProfileFields } from '../components/ProfileFields';
import { SettingsForm } from '../components/SettingsForm';
import { Button, SectionTitle } from '../components/ui';
import { api, errorText } from '../net';
import { useStore } from '../store';

export default function CreateRoom() {
  const navigate = useNavigate();
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const toast = useStore((s) => s.toast);
  const conn = useStore((s) => s.conn);
  const [name, setName] = useState(profile.name);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [settings, setSettings] = useState<RoomSettings>({ ...DEFAULT_SETTINGS, gameMode: 'impostor' });
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return toast('請先輸入你的名字', 'warn');
    setProfile({ name: name.trim(), avatar });
    setBusy(true);
    try {
      const r = await api.createRoom(settings);
      navigate(`/room/${r.room.code}`, { replace: true });
    } catch (e) {
      toast(errorText(e), 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="建立房間"
      back="/"
      wide
      footer={
        <Button size="lg" block icon="sparkle" loading={busy} disabled={conn !== 'online'} onClick={submit}>
          {conn === 'online' ? '建立房間' : '連線中…'}
        </Button>
      }
    >
      <div className="grid gap-6 pt-2 md:grid-cols-2 md:gap-8">
        <section>
          <SectionTitle>玩家資料</SectionTitle>
          <div className="surface p-5">
            <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} autoFocus={!profile.name} />
          </div>
        </section>
        <section>
          <SectionTitle>遊戲設定</SectionTitle>
          <div className="surface">
            <SettingsForm value={settings} onChange={setSettings} />
          </div>
          <p className="mt-3 px-1 text-[13px] text-soft-dim">建立後仍可在等待大廳修改設定。</p>
        </section>
      </div>
    </Screen>
  );
}
