import React, { useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  Copy,
  Check,
  Share2,
  Volume2,
  VolumeX,
  RotateCcw,
  LogOut,
  Users,
  Trophy,
  History,
  Shuffle,
  Wifi,
  WifiOff,
  Sparkles,
  Plus,
  LogIn,
  Mic,
  MicOff,
} from 'lucide-react';
import {
  AVATARS,
  buildShareUrl,
  buildWhatsAppUrl,
  createEmptyBoard,
  extractRoomIdFromLocation,
  sound,
} from './gameLogic';
import { useGameRoom } from './hooks/useGameRoom';
import { useVoiceChat } from './hooks/useVoiceChat';

function getAvatar(id) {
  return AVATARS.find((a) => a.id === id) || AVATARS[0];
}

export default function App() {
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem('ttt_arena_name') || '';
    } catch {
      return '';
    }
  });
  const [avatar, setAvatar] = useState(() => {
    try {
      return localStorage.getItem('ttt_arena_avatar') || AVATARS[0].id;
    } catch {
      return AVATARS[0].id;
    }
  });
  const [muted, setMuted] = useState(() => {
    try {
      return localStorage.getItem('ttt_arena_muted') === '1';
    } catch {
      return false;
    }
  });
  const [pendingRoomId, setPendingRoomId] = useState(() => extractRoomIdFromLocation());
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState('play'); // 'play' | 'leaderboard' | 'history'
  const [toast, setToast] = useState('');
  const prevBoardCountRef = useRef(0);
  const prevStatusRef = useRef('');
  const prevOpponentRef = useRef(false);

  const {
    authReady,
    connected,
    roomId,
    room,
    role,
    error,
    setError,
    loading,
    leaderboard,
    history,
    matchmaking,
    createRoom,
    joinRoom,
    makeMove,
    requestRematch,
    leaveRoom,
    findRandomOpponent,
  } = useGameRoom({ nickname, avatar });

  const { micOn, toggleMic, remoteAudioRef, voiceError } = useVoiceChat(roomId, role);

  useEffect(() => {
    if (voiceError) {
      setError(voiceError);
    }
  }, [voiceError, setError]);

  useEffect(() => {
    sound.muted = muted;
    try {
      localStorage.setItem('ttt_arena_muted', muted ? '1' : '0');
    } catch {
      // ignore
    }
  }, [muted]);

  useEffect(() => {
    try {
      localStorage.setItem('ttt_arena_name', nickname);
    } catch {
      // ignore
    }
  }, [nickname]);

  useEffect(() => {
    try {
      localStorage.setItem('ttt_arena_avatar', avatar);
    } catch {
      // ignore
    }
  }, [avatar]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? '' : cur)), 2400);
  };

  // Auto-rejoin room on refresh if user was already part of that room
  useEffect(() => {
    if (!authReady || !pendingRoomId || roomId) return;
    // If nickname is already saved, auto-join seamlessly!
    if (nickname.trim()) {
      joinRoom(pendingRoomId, nickname, avatar);
      setPendingRoomId(null);
    }
  }, [authReady, pendingRoomId, roomId, nickname, avatar, joinRoom]);

  const board = useMemo(() => {
    if (!room?.board) return createEmptyBoard();
    return Array.isArray(room.board)
      ? room.board
      : Object.values(room.board);
  }, [room?.board]);

  // Sound effects & confetti triggers on state changes
  useEffect(() => {
    if (!room) {
      prevBoardCountRef.current = 0;
      prevStatusRef.current = '';
      prevOpponentRef.current = false;
      return;
    }

    const filledCount = board.filter((c) => c === 'X' || c === 'O').length;
    if (filledCount > prevBoardCountRef.current && filledCount > 0) {
      const lastSymbol = room.currentTurn === 'X' ? 'O' : 'X';
      sound.playMove(room.winner && room.winner !== 'draw' ? room.winner : lastSymbol);
    }
    prevBoardCountRef.current = filledCount;

    const hasOpponent = Boolean(room.players?.O);
    if (hasOpponent && !prevOpponentRef.current && role === 'X') {
      sound.playJoin();
      showToast(`${room.players.O.name} joined the game!`);
    }
    prevOpponentRef.current = hasOpponent;

    if (room.status === 'finished' && prevStatusRef.current !== 'finished') {
      if (room.winner === 'draw') {
        sound.playDraw();
      } else if (room.winner === role) {
        sound.playWin();
        confetti({
          particleCount: 110,
          spread: 75,
          origin: { y: 0.62 },
        });
      } else if (role !== 'spectator') {
        sound.playLose();
      } else {
        sound.playWin();
        confetti({
          particleCount: 70,
          spread: 60,
          origin: { y: 0.62 },
        });
      }
    }
    prevStatusRef.current = room.status;
  }, [room, board, role]);

  const handleCopyLink = async () => {
    if (!roomId) return;
    const url = buildShareUrl(roomId);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      showToast('Invitation link copied!');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      const input = document.createElement('input');
      input.value = url;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      showToast('Invitation link copied!');
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleCreate = async () => {
    const cleanName = nickname.trim() || 'Player 1';
    setNickname(cleanName);
    await createRoom(cleanName, avatar);
  };

  const handleJoinSubmit = async (e) => {
    e.preventDefault();
    const target = (pendingRoomId || joinCode).trim().toUpperCase();
    if (!target) {
      setError('Enter a room code or open a shared invite link.');
      return;
    }
    const cleanName = nickname.trim() || 'Player 2';
    setNickname(cleanName);
    const ok = await joinRoom(target, cleanName, avatar);
    if (ok) {
      setPendingRoomId(null);
      setJoinCode('');
    }
  };

  const handleRandomMatch = async () => {
    const cleanName = nickname.trim() || 'Challenger';
    setNickname(cleanName);
    await findRandomOpponent(cleanName, avatar);
  };

  const myStats = useMemo(() => {
    const wins = history.filter((h) => h.outcome === 'win').length;
    const losses = history.filter((h) => h.outcome === 'loss').length;
    const draws = history.filter((h) => h.outcome === 'draw').length;
    return { wins, losses, draws };
  }, [history]);

  const playerX = room?.players?.X;
  const playerO = room?.players?.O;
  const isMyTurn = room?.status === 'playing' && room?.currentTurn === role;
  const winLine = room?.winLine || [];

  const getStatusText = () => {
    if (!room) return '';
    if (room.status === 'waiting') return 'Waiting for Opponent to join...';
    if (room.status === 'finished') {
      if (room.winner === 'draw') return "It's a Draw! Well played.";
      const winnerName = room.players?.[room.winner]?.name || `Player ${room.winner}`;
      if (room.winner === role) return 'Victory! You won this round 🎉';
      if (role === 'spectator') return `${winnerName} wins!`;
      return `${winnerName} wins this round`;
    }
    if (role === 'spectator') {
      const turnName = room.players?.[room.currentTurn]?.name || `Player ${room.currentTurn}`;
      return `Spectating • ${turnName}'s turn`;
    }
    return isMyTurn ? 'Your turn!' : `${room.players?.[room.currentTurn]?.name || 'Opponent'}'s turn`;
  };

  return (
    <div className="app-shell">
      <div className="ambient-glow glow-1" />
      <div className="ambient-glow glow-2" />

      <header className="top-bar">
        <div className="brand" onClick={() => !room && setActiveTab('play')}>
          <span className="brand-icon">
            <Sparkles size={18} />
          </span>
          <span className="brand-text">TIC TAC TOE ARENA</span>
        </div>

        <div className="top-actions">
          <span
            className={`conn-pill ${connected ? 'online' : 'offline'}`}
            title={connected ? 'Live sync connected' : 'Reconnecting...'}
          >
            {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span className="conn-label">{connected ? 'Live' : 'Offline'}</span>
          </span>
          <button
            className="icon-btn"
            onClick={() => setMuted((m) => !m)}
            aria-label={muted ? 'Unmute sounds' : 'Mute sounds'}
          >
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
        </div>
      </header>

      <main className="main-content">
        {error && (
          <div className="alert-banner" role="alert">
            <span>{error}</span>
            <button onClick={() => setError('')} aria-label="Dismiss error">
              ×
            </button>
          </div>
        )}

        {toast && <div className="toast">{toast}</div>}

        {/* Hidden audio element for remote player's voice */}
        <audio ref={remoteAudioRef} autoPlay playsInline />

        {/* GAME SCREEN */}
        {room && roomId ? (
          <section className="card game-card">
            <div className="room-meta">
              <div className="room-code-badge">
                Room <strong>{roomId}</strong>
                {role === 'spectator' && <span className="spectator-chip">Spectator</span>}
              </div>
              <div className="room-meta-actions">
                {(role === 'X' || role === 'O') && (
                  <button
                    className="mini-btn"
                    onClick={toggleMic}
                    aria-label={micOn ? 'Mute microphone' : 'Unmute microphone'}
                  >
                    {micOn ? <Mic size={14} /> : <MicOff size={14} />}
                    {micOn ? 'Mic On' : 'Mic Off'}
                  </button>
                )}
                <button className="mini-btn" onClick={handleCopyLink}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  {copied ? 'Copied' : 'Copy Link'}
                </button>
                <button className="mini-btn danger" onClick={leaveRoom}>
                  <LogOut size={14} />
                  Exit
                </button>
              </div>
            </div>

            {/* Player Cards & Live Score */}
            <div className="players-row">
              <div
                className={`player-card x-side ${
                  room.status === 'playing' && room.currentTurn === 'X' ? 'active-turn' : ''
                }`}
              >
                <div
                  className="avatar-bubble"
                  style={{ backgroundColor: getAvatar(playerX?.avatar).bg }}
                >
                  {getAvatar(playerX?.avatar).emoji}
                </div>
                <div className="player-info">
                  <div className="player-name">
                    {playerX?.name || 'Player X'}
                    {role === 'X' && <span className="you-tag">You</span>}
                  </div>
                  <div className="player-sub">
                    <span className="symbol-x">X</span>
                    <span className={`dot ${playerX?.online ? 'on' : 'off'}`} />
                  </div>
                </div>
                <div className="score-num">{room.scores?.X ?? 0}</div>
              </div>

              <div className="vs-divider">
                <span>VS</span>
                <small>{room.scores?.draws ?? 0} Draw</small>
              </div>

              <div
                className={`player-card o-side ${
                  room.status === 'playing' && room.currentTurn === 'O' ? 'active-turn' : ''
                }`}
              >
                <div
                  className="avatar-bubble"
                  style={{
                    backgroundColor: playerO ? getAvatar(playerO.avatar).bg : '#1e293b',
                  }}
                >
                  {playerO ? getAvatar(playerO.avatar).emoji : '⏳'}
                </div>
                <div className="player-info">
                  <div className="player-name">
                    {playerO?.name || 'Waiting...'}
                    {role === 'O' && <span className="you-tag">You</span>}
                  </div>
                  <div className="player-sub">
                    <span className="symbol-o">O</span>
                    {playerO && <span className={`dot ${playerO.online ? 'on' : 'off'}`} />}
                  </div>
                </div>
                <div className="score-num">{room.scores?.O ?? 0}</div>
              </div>
            </div>

            {/* Turn / Status Indicator */}
            <div
              className={`status-bar ${
                room.status === 'finished'
                  ? 'status-finished'
                  : isMyTurn
                    ? 'status-my-turn'
                    : ''
              }`}
            >
              {getStatusText()}
            </div>

            {/* Waiting for Opponent Share Box */}
            {room.status === 'waiting' && (
              <div className="share-box">
                <p>Share this link with a friend. They open it, enter a name, and play instantly!</p>
                <div className="share-url-row">
                  <input readOnly value={buildShareUrl(roomId)} aria-label="Game invite URL" />
                </div>
                <div className="share-buttons">
                  <button className="btn btn-primary" onClick={handleCopyLink}>
                    {copied ? <Check size={17} /> : <Copy size={17} />}
                    {copied ? 'Link Copied!' : 'Copy Link'}
                  </button>
                  <a
                    className="btn btn-whatsapp"
                    href={buildWhatsAppUrl(roomId, nickname)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Share2 size={17} />
                    WhatsApp Share
                  </a>
                </div>
              </div>
            )}

            {/* 3x3 Board */}
            <div className="board" role="grid" aria-label="Tic Tac Toe board">
              {board.map((cell, idx) => {
                const isWinCell = winLine.includes(idx);
                const disabled = !isMyTurn || cell !== '' || room.status !== 'playing';
                return (
                  <button
                    key={idx}
                    role="gridcell"
                    className={`cell ${cell ? `filled ${cell.toLowerCase()}` : ''} ${
                      isWinCell ? 'win-cell' : ''
                    } ${!disabled ? 'playable' : ''}`}
                    disabled={disabled}
                    onClick={() => makeMove(idx)}
                    aria-label={`Cell ${idx + 1}${cell ? `, ${cell}` : ', empty'}`}
                  >
                    {cell && <span className="mark">{cell}</span>}
                  </button>
                );
              })}
            </div>

            {/* Rematch / Actions */}
            {room.status === 'finished' && role !== 'spectator' && (
              <div className="rematch-row">
                <button
                  className="btn btn-primary full"
                  onClick={requestRematch}
                  disabled={room.rematch?.[role]}
                >
                  <RotateCcw size={18} />
                  {room.rematch?.[role]
                    ? 'Waiting for opponent...'
                    : room.rematch?.[role === 'X' ? 'O' : 'X']
                      ? 'Accept Rematch!'
                      : 'Rematch'}
                </button>
              </div>
            )}

            {role === 'spectator' && (
              <p className="spectator-note">
                This room already has two players. You can watch live, or exit to create your own room.
              </p>
            )}
          </section>
        ) : (
          /* LOBBY / MAIN SCREEN */
          <section className="lobby-wrap">
            <div className="hero-text">
              <div className="hero-badge">Real-Time Multiplayer</div>
              <h1>TIC TAC TOE ARENA</h1>
              <p>Create a room, send the link on WhatsApp, and play live with friends on any phone.</p>
            </div>

            <div className="tab-bar">
              <button
                className={activeTab === 'play' ? 'tab active' : 'tab'}
                onClick={() => setActiveTab('play')}
              >
                <Users size={15} /> Play
              </button>
              <button
                className={activeTab === 'leaderboard' ? 'tab active' : 'tab'}
                onClick={() => setActiveTab('leaderboard')}
              >
                <Trophy size={15} /> Leaderboard
              </button>
              <button
                className={activeTab === 'history' ? 'tab active' : 'tab'}
                onClick={() => setActiveTab('history')}
              >
                <History size={15} /> History
              </button>
            </div>

            {activeTab === 'play' && (
              <div className="card lobby-card">
                <label className="field-label" htmlFor="nickname-input">
                  Enter Your Nickname
                </label>
                <input
                  id="nickname-input"
                  className="text-input"
                  type="text"
                  maxLength={20}
                  placeholder="e.g. Alex, Sara, Omar..."
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                />

                <div className="field-label">Pick Your Avatar</div>
                <div className="avatar-grid">
                  {AVATARS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`avatar-pick ${avatar === item.id ? 'selected' : ''}`}
                      style={{ backgroundColor: item.bg }}
                      onClick={() => setAvatar(item.id)}
                      aria-label={item.label}
                    >
                      {item.emoji}
                    </button>
                  ))}
                </div>

                {pendingRoomId ? (
                  <form onSubmit={handleJoinSubmit} className="invite-join-box">
                    <p>
                      You were invited to room <strong>{pendingRoomId}</strong>
                    </p>
                    <button className="btn btn-primary full" type="submit" disabled={loading || !authReady}>
                      <LogIn size={18} />
                      {loading ? 'Joining...' : 'Join Game Now'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost full"
                      onClick={() => {
                        setPendingRoomId(null);
                        window.history.replaceState({}, '', '/');
                      }}
                    >
                      Cancel Invite
                    </button>
                  </form>
                ) : (
                  <>
                    <button
                      className="btn btn-primary full"
                      onClick={handleCreate}
                      disabled={loading || !authReady}
                    >
                      <Plus size={19} />
                      {loading ? 'Creating Room...' : 'Create New Game'}
                    </button>

                    <button
                      className="btn btn-secondary full"
                      onClick={handleRandomMatch}
                      disabled={loading || matchmaking || !authReady}
                    >
                      <Shuffle size={17} />
                      {matchmaking ? 'Finding Opponent...' : 'Quick Random Match'}
                    </button>

                    <div className="or-divider">
                      <span>or join with code</span>
                    </div>

                    <form className="join-form" onSubmit={handleJoinSubmit}>
                      <input
                        className="text-input uppercase"
                        type="text"
                        placeholder="ROOM12"
                        maxLength={10}
                        value={joinCode}
                        onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      />
                      <button
                        className="btn btn-outline"
                        type="submit"
                        disabled={loading || !authReady || !joinCode.trim()}
                      >
                        Join Game
                      </button>
                    </form>
                  </>
                )}

                <div className="stats-strip">
                  <div>
                    <strong>{myStats.wins}</strong>
                    <span>Wins</span>
                  </div>
                  <div>
                    <strong>{myStats.losses}</strong>
                    <span>Losses</span>
                  </div>
                  <div>
                    <strong>{myStats.draws}</strong>
                    <span>Draws</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'leaderboard' && (
              <div className="card list-card">
                <h2>Colleagues Leaderboard</h2>
                {leaderboard.length === 0 ? (
                  <p className="empty-state">No matches recorded yet. Play a game to claim #1!</p>
                ) : (
                  <div className="lb-list">
                    {leaderboard.map((entry, idx) => {
                      const av = getAvatar(entry.avatar);
                      return (
                        <div key={entry.id} className="lb-row">
                          <span className="rank">#{idx + 1}</span>
                          <span className="lb-avatar" style={{ backgroundColor: av.bg }}>
                            {av.emoji}
                          </span>
                          <span className="lb-name">{entry.name || 'Player'}</span>
                          <span className="lb-score">
                            {entry.wins || 0}W / {entry.losses || 0}L
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'history' && (
              <div className="card list-card">
                <h2>Recent Match History</h2>
                {history.length === 0 ? (
                  <p className="empty-state">Your finished matches will appear here.</p>
                ) : (
                  <div className="lb-list">
                    {history.map((item) => (
                      <div key={item.id} className="lb-row">
                        <span className={`outcome-pill ${item.outcome}`}>
                          {item.outcome.toUpperCase()}
                        </span>
                        <span className="lb-name">
                          vs {item.opponent} <small>({item.as})</small>
                        </span>
                        <span className="lb-room">#{item.roomId}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
