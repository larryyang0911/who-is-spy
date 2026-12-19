import { AVATARS, AVATAR_EMOJI, AVATAR_TINT, isAvatar } from '@shared/constants';
import { fx } from '../lib/feedback';

export function Avatar({
  avatar,
  size = 44,
  online = true,
  ring,
  className = '',
}: {
  avatar: string;
  size?: number;
  online?: boolean;
  ring?: 'accent' | 'ok' | 'none';
  className?: string;
}) {
  const id = isAvatar(avatar) ? avatar : 'fox';
  const [a, b] = AVATAR_TINT[id];
  const rings = { accent: 'ring-2 ring-accent-400 ring-offset-2 ring-offset-ink-900', ok: 'ring-2 ring-ok/80 ring-offset-2 ring-offset-ink-900', none: '' };
  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full ${rings[ring ?? 'none']} ${online ? '' : 'opacity-45 grayscale'} ${className}`}
      style={{
        width: size,
        height: size,
        background: `linear-gradient(140deg, ${a}, ${b})`,
        boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.12)',
      }}
      aria-hidden="true"
    >
      <span style={{ fontSize: size * 0.52, lineHeight: 1 }}>{AVATAR_EMOJI[id]}</span>
    </span>
  );
}

export function AvatarPicker({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid grid-cols-4 gap-3 sm:grid-cols-8" role="radiogroup" aria-label="選擇頭像">
      {AVATARS.map((id) => {
        const active = id === value;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={id}
            onClick={() => {
              fx.tap();
              onChange(id);
            }}
            className={`flex aspect-square items-center justify-center rounded-2xl border transition active:scale-95 ${
              active ? 'border-accent-400/70 bg-accent-500/15' : 'border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.06]'
            }`}
          >
            <Avatar avatar={id} size={44} />
          </button>
        );
      })}
    </div>
  );
}
