import { LIMITS } from '@shared/constants';
import { AvatarPicker } from './Avatar';

export function ProfileFields({
  name,
  avatar,
  onName,
  onAvatar,
  autoFocus,
}: {
  name: string;
  avatar: string;
  onName: (v: string) => void;
  onAvatar: (v: string) => void;
  autoFocus?: boolean;
}) {
  return (
    <div className="space-y-5">
      <div>
        <label className="label" htmlFor="player-name">
          你的名字
        </label>
        <input
          id="player-name"
          className="field"
          value={name}
          maxLength={LIMITS.nameMax}
          placeholder="輸入暱稱"
          autoComplete="nickname"
          enterKeyHint="done"
          autoFocus={autoFocus}
          onChange={(e) => onName(e.target.value)}
        />
      </div>
      <div>
        <span className="label">選擇頭像</span>
        <AvatarPicker value={avatar} onChange={onAvatar} />
      </div>
    </div>
  );
}
