import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { ConnectionBanner, Toasts } from './components/Layout';
import { useVisualViewport } from './hooks';
import { unlockAudio } from './lib/feedback';
import { useStore } from './store';
import MainMenu from './screens/MainMenu';
import CreateRoom from './screens/CreateRoom';
import JoinRoom from './screens/JoinRoom';
import RoomScreen from './screens/RoomScreen';
import GameSettingsScreen from './screens/GameSettingsScreen';
import Profile from './screens/Profile';
import AppSettingsScreen from './screens/AppSettings';

export default function App() {
  useVisualViewport();
  const reducedMotion = useStore((s) => s.appSettings.reducedMotion);

  useEffect(() => {
    document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    const unlock = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  return (
    <>
      <Routes>
        <Route path="/" element={<MainMenu />} />
        <Route path="/create" element={<CreateRoom />} />
        <Route path="/join" element={<JoinRoom />} />
        <Route path="/join/:code" element={<JoinRoom />} />
        <Route path="/room/:code" element={<RoomScreen />} />
        <Route path="/room/:code/settings" element={<GameSettingsScreen />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/settings" element={<AppSettingsScreen />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ConnectionBanner />
      <Toasts />
    </>
  );
}
