import { useEffect, useRef } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { FullscreenMessage } from '../components/Layout';
import { Spinner } from '../components/ui';
import { useStore } from '../store';
import Lobby from './Lobby';
import Game from './game/Game';
import FinalLeaderboard from './FinalLeaderboard';

export default function RoomScreen() {
  const code = (useParams().code ?? '').toUpperCase();
  const room = useStore((s) => s.room);
  const session = useStore((s) => s.session);
  const restoring = useStore((s) => s.restoring);
  const conn = useStore((s) => s.conn);
  const wasInRoom = useRef(false);

  const here = room && room.code === code;
  useEffect(() => {
    if (here) wasInRoom.current = true;
  }, [here]);

  if (here) {
    if (room.status === 'lobby') return <Lobby />;
    if (room.status === 'playing') return <Game />;
    return <FinalLeaderboard />;
  }

  if (session && session.code === code && (restoring || conn !== 'online')) {
    return (
      <FullscreenMessage>
        <Spinner size={28} />
        <p>{conn === 'online' ? '正在回到房間…' : '正在連線到伺服器…'}</p>
      </FullscreenMessage>
    );
  }

  // Left the room / room closed → back to the menu. Otherwise this is an invite link.
  if (wasInRoom.current) return <Navigate to="/" replace />;
  return <Navigate to={`/join/${code}`} replace />;
}
