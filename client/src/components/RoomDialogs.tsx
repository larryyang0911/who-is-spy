import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Sheet } from './ui';
import { ProfileFields } from './ProfileFields';
import { api, errorText } from '../net';
import { useMe, useStore } from '../store';

export function LeaveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const status = useStore((s) => s.room?.status);
  const [busy, setBusy] = useState(false);
  return (
    <Sheet open={open} onClose={onClose} title="離開房間？">
      <p className="mb-5 text-[15px] text-soft-muted">
        {status === 'playing' ? '遊戲正在進行中，離開後你的分數與出題順序將被移除。' : '你可以之後再用房間代碼重新加入。'}
      </p>
      <div className="grid grid-cols-2 gap-3 pb-2">
        <Button variant="secondary" onClick={onClose}>
          留下來
        </Button>
        <Button
          variant="danger"
          loading={busy}
          onClick={async () => {
            setBusy(true);
            await api.leaveRoom().catch(() => {});
            setBusy(false);
            onClose();
            navigate('/', { replace: true });
          }}
        >
          離開
        </Button>
      </div>
    </Sheet>
  );
}

export function EditProfileDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const me = useMe();
  const status = useStore((s) => s.room?.status);
  const setProfile = useStore((s) => s.setProfile);
  const toast = useStore((s) => s.toast);
  const [name, setName] = useState(me?.name ?? '');
  const [avatar, setAvatar] = useState(me?.avatar ?? 'fox');
  const [busy, setBusy] = useState(false);
  const playing = status === 'playing';

  return (
    <Sheet open={open} onClose={onClose} title="編輯個人資料">
      <div className="pb-2">
        <ProfileFields name={name} avatar={avatar} onName={setName} onAvatar={setAvatar} />
        {playing && <p className="mt-3 text-[13px] text-soft-dim">遊戲進行中只能更換頭像。</p>}
        <Button
          className="mt-5"
          block
          loading={busy}
          onClick={async () => {
            if (!name.trim()) return toast('名字不能是空白', 'warn');
            setBusy(true);
            try {
              await api.updateProfile(playing ? { avatar } : { name: name.trim(), avatar });
              setProfile(playing ? { avatar } : { name: name.trim(), avatar });
              onClose();
            } catch (e) {
              toast(errorText(e), 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          儲存
        </Button>
      </div>
    </Sheet>
  );
}
