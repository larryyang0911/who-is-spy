import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Screen } from '../components/Layout';
import { Button, SectionTitle, Sheet, Toggle } from '../components/ui';
import { clearAllData } from '../lib/storage';
import { fx } from '../lib/feedback';
import { useStore } from '../store';

export default function AppSettingsScreen() {
  const navigate = useNavigate();
  const s = useStore((st) => st.appSettings);
  const set = useStore((st) => st.setAppSettings);
  const conn = useStore((st) => st.conn);
  const [confirm, setConfirm] = useState(false);
  const canVibrate = typeof navigator !== 'undefined' && 'vibrate' in navigator;

  return (
    <Screen title="設定" back>
      <div className="space-y-6 pt-2">
        <section>
          <SectionTitle>音效與回饋</SectionTitle>
          <div className="surface divide-y divide-white/[0.05] px-5">
            <Toggle
              label="音效"
              hint="猜對、新問題、回合開始時播放提示音"
              checked={s.sound}
              onChange={(v) => {
                set({ sound: v });
                if (v) setTimeout(() => fx.correct(), 50);
              }}
            />
            <Toggle label="震動回饋" hint={canVibrate ? '在支援的裝置上震動' : '此瀏覽器不支援震動（iOS Safari）'} checked={s.haptics} onChange={(v) => set({ haptics: v })} />
          </div>
        </section>
        <section>
          <SectionTitle>顯示</SectionTitle>
          <div className="surface px-5">
            <Toggle label="減少動態效果" hint="關閉轉場與動畫" checked={s.reducedMotion} onChange={(v) => set({ reducedMotion: v })} />
          </div>
        </section>
        <section>
          <SectionTitle>關於</SectionTitle>
          <div className="surface divide-y divide-white/[0.05] px-5 text-[15px]">
            <Info label="版本" value="1.0.0" />
            <Info label="語言" value="繁體中文（台灣）" />
            <Info label="伺服器連線" value={conn === 'online' ? '已連線' : conn === 'connecting' ? '連線中…' : '未連線'} tone={conn === 'online' ? 'text-ok' : 'text-warn'} />
          </div>
        </section>
        <section>
          <SectionTitle>資料</SectionTitle>
          <div className="surface p-5">
            <p className="mb-4 text-[14px] text-soft-muted">名字、頭像、遊戲紀錄與設定只儲存在這台裝置上。</p>
            <Button variant="danger" block onClick={() => setConfirm(true)}>
              清除此裝置的所有資料
            </Button>
          </div>
        </section>
      </div>

      <Sheet open={confirm} onClose={() => setConfirm(false)} title="確定要清除資料？">
        <p className="mb-5 text-[15px] text-soft-muted">這會刪除你的暱稱、頭像、遊戲紀錄與設定，且無法復原。</p>
        <div className="grid grid-cols-2 gap-3 pb-2">
          <Button variant="secondary" onClick={() => setConfirm(false)}>
            取消
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              clearAllData();
              navigate('/', { replace: true });
              window.location.reload();
            }}
          >
            清除
          </Button>
        </div>
      </Sheet>
    </Screen>
  );
}

function Info({ label, value, tone = 'text-soft-muted' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between">
      <span className="text-soft">{label}</span>
      <span className={tone}>{value}</span>
    </div>
  );
}
