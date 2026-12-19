import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CODE_LENGTH } from '@shared/constants';
import { Screen } from '../components/Layout';
import { ProfileFields } from '../components/ProfileFields';
import { Button, SectionTitle } from '../components/ui';
import { api, errorText } from '../net';
import { useStore } from '../store';

const clean = (v: string) =>
  v
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, CODE_LENGTH);

export default function JoinRoom() {
  const navigate = useNavigate();
  const params = useParams();
  const [search] = useSearchParams();
  const profile = useStore((s) => s.profile);
  const setProfile = useStore((s) => s.setProfile);
  const toast = useStore((s) => s.toast);
  const conn = useStore((s) => s.conn);
  const [code, setCode] = useState(clean(params.code ?? search.get('code') ?? ''));
  const [name, setName] = useState(profile.name);
  const [avatar, setAvatar] = useState(profile.avatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const ready = code.length === CODE_LENGTH && name.trim().length > 0;

  const submit = async () => {
    if (!name.trim()) return toast('請先輸入你的名字', 'warn');
    if (code.length !== CODE_LENGTH) return setError(`房間代碼是 ${CODE_LENGTH} 個英文字母`);
    setProfile({ name: name.trim(), avatar });
    setBusy(true);
    setError('');
    try {
      const r = await api.joinRoom(code);
      navigate(`/room/${r.room.code}`, { replace: true });
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      title="加入房間"
      back="/"
      footer={
        <Button size="lg" block icon="users" loading={busy} disabled={!ready || conn !== 'online'} onClick={submit}>
          {conn === 'online' ? '加入房間' : '連線中…'}
        </Button>
      }
    >
      <div className="space-y-6 pt-2">
        <section>
          <SectionTitle>房間代碼</SectionTitle>
          <div className="surface p-5">
            <input
              aria-label="房間代碼"
              className={`field h-16 text-center font-display text-[30px] font-bold uppercase tracking-[0.5em] ${error ? 'animate-shake border-bad/50' : ''}`}
              value={code}
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="go"
              placeholder="ABCD"
              autoFocus={!code}
              onChange={(e) => {
                setCode(clean(e.target.value));
                setError('');
              }}
              onKeyDown={(e) => e.key === 'Enter' && ready && submit()}
            />
            {error ? (
              <p className="mt-3 text-center text-[14px] text-bad" role="alert">
                {error}
              </p>
            ) : (
              <p className="mt-3 text-center text-[13px] text-soft-dim">向房主索取 {CODE_LENGTH} 碼房間代碼或邀請連結</p>
            )}
          </div>
        </section>
        <section>
          <SectionTitle>玩家資料</SectionTitle>
          <div className="surface p-5">
            <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} autoFocus={!!code && !profile.name} />
          </div>
        </section>
      </div>
    </Screen>
  );
}
