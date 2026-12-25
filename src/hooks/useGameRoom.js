import { useEffect, useState, useCallback, useRef } from 'react';
import {
  ref,
  set,
  get,
  onValue,
  onDisconnect,
  runTransaction,
  update,
  remove,
  query,
  orderByChild,
  limitToLast,
} from 'firebase/database';
import { db, ensureAnonymousAuth, isFirebaseConfigured } from '../firebase';
import {
  checkWinner,
  createEmptyBoard,
  generateRoomId,
} from '../gameLogic';

const ROOM_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours expiration

export function useGameRoom({ nickname, avatar }) {
  const [uid, setUid] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [connected, setConnected] = useState(true);
  const [roomId, setRoomId] = useState(null);
  const [room, setRoom] = useState(null);
  const [role, setRole] = useState(null); // 'X' | 'O' | 'spectator' | null
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [leaderboard, setLeaderboard] = useState([]);
  const [history, setHistory] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('ttt_arena_history') || '[]');
    } catch {
      return [];
    }
  });
  const [matchmaking, setMatchmaking] = useState(false);
  const lastRecordedRoundRef = useRef('');

  // Initialize anonymous authentication
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      setError('Firebase credentials are missing. Copy .env.example to .env and add your Firebase config.');
      return;
    }

    ensureAnonymousAuth()
      .then((user) => {
        setUid(user.uid);
        setAuthReady(true);
      })
      .catch((err) => {
        setAuthReady(true);
        setError(`Authentication failed: ${err.message}`);
      });
  }, []);

  // Track real-time connection status
  useEffect(() => {
    if (!db) return undefined;
    const connRef = ref(db, '.info/connected');
    return onValue(connRef, (snap) => {
      setConnected(Boolean(snap.val()));
    });
  }, []);

  // Subscribe to leaderboard top 10
  useEffect(() => {
    if (!db) return undefined;
    const lbQuery = query(ref(db, 'leaderboard'), orderByChild('wins'), limitToLast(10));
    return onValue(lbQuery, (snap) => {
      const val = snap.val();
      if (!val) {
        setLeaderboard([]);
        return;
      }
      const list = Object.entries(val)
        .map(([id, entry]) => ({ id, ...entry }))
        .sort((a, b) => (b.wins || 0) - (a.wins || 0) || (a.losses || 0) - (b.losses || 0));
      setLeaderboard(list);
    });
  }, []);

  // Persist local match history & update Firebase leaderboard
  const recordResult = useCallback(
    async (roomData, myRole, currentRoomId) => {
      if (!roomData || !uid || !myRole || myRole === 'spectator') return;
      const roundKey = `${currentRoomId}_${roomData.round || 1}_${roomData.winner}`;
      if (lastRecordedRoundRef.current === roundKey) return;
      lastRecordedRoundRef.current = roundKey;

      const outcome =
        roomData.winner === 'draw'
          ? 'draw'
          : roomData.winner === myRole
            ? 'win'
            : 'loss';
      const opponentRole = myRole === 'X' ? 'O' : 'X';
      const opponentName = roomData.players?.[opponentRole]?.name || 'Opponent';

      const entry = {
        id: roundKey,
        roomId: currentRoomId,
        opponent: opponentName,
        outcome,
        as: myRole,
        timestamp: Date.now(),
      };

      setHistory((prev) => {
        const next = [entry, ...prev.filter((h) => h.id !== roundKey)].slice(0, 25);
        try {
          localStorage.setItem('ttt_arena_history', JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });

      if (db) {
        const statsRef = ref(db, `leaderboard/${uid}`);
        await runTransaction(statsRef, (current) => {
          const base = current || {
            name: nickname || 'Player',
            avatar: avatar || 'fox',
            wins: 0,
            losses: 0,
            draws: 0,
          };
          return {
            ...base,
            name: nickname || base.name,
            avatar: avatar || base.avatar,
            wins: (base.wins || 0) + (outcome === 'win' ? 1 : 0),
            losses: (base.losses || 0) + (outcome === 'loss' ? 1 : 0),
            draws: (base.draws || 0) + (outcome === 'draw' ? 1 : 0),
            updatedAt: Date.now(),
          };
        }).catch(() => {});
      }
    },
    [uid, nickname, avatar]
  );

  // Subscribe to current room + presence tracking
  useEffect(() => {
    if (!db || !roomId || !uid) return undefined;
    const roomRef = ref(db, `rooms/${roomId}`);

    const unsubscribe = onValue(
      roomRef,
      (snap) => {
        if (!snap.exists()) {
          setRoom(null);
          setRole(null);
          setError('Room not found or it has expired.');
          return;
        }
        const data = snap.val();
        setRoom(data);

        let detectedRole = 'spectator';
        if (data.players?.X?.uid === uid) detectedRole = 'X';
        else if (data.players?.O?.uid === uid) detectedRole = 'O';
        setRole(detectedRole);

        // Attach online presence + automatic disconnect marker
        if (detectedRole === 'X' || detectedRole === 'O') {
          const onlineRef = ref(db, `rooms/${roomId}/players/${detectedRole}/online`);
          const lastSeenRef = ref(db, `rooms/${roomId}/players/${detectedRole}/lastSeen`);
          set(onlineRef, true).catch(() => {});
          set(lastSeenRef, Date.now()).catch(() => {});
          onDisconnect(onlineRef).set(false).catch(() => {});
          onDisconnect(lastSeenRef).set(Date.now()).catch(() => {});
        }

        if (data.status === 'finished' && data.winner && detectedRole !== 'spectator') {
          recordResult(data, detectedRole, roomId);
        }
      },
      (err) => {
        setError(`Connection error: ${err.message}`);
      }
    );

    return () => {
      unsubscribe();
    };
  }, [roomId, uid, recordResult]);

  // Create a new room
  const createRoom = useCallback(
    async (customName, customAvatar, fixedId = null) => {
      if (!db || !uid) {
        setError('Still connecting to Firebase. Please wait a second.');
        return null;
      }
      setLoading(true);
      setError('');
      const newId = (fixedId || generateRoomId()).toUpperCase();
      const now = Date.now();
      const roomPayload = {
        id: newId,
        board: createEmptyBoard(),
        currentTurn: 'X',
        status: 'waiting',
        winner: null,
        winLine: [],
        round: 1,
        createdAt: now,
        updatedAt: now,
        expiresAt: now + ROOM_TTL_MS,
        scores: { X: 0, O: 0, draws: 0 },
        rematch: { X: false, O: false },
        players: {
          X: {
            uid,
            name: (customName || nickname || 'Player 1').trim().slice(0, 20),
            avatar: customAvatar || avatar || 'fox',
            online: true,
            lastSeen: now,
          },
        },
      };

      try {
        await set(ref(db, `rooms/${newId}`), roomPayload);
        setRoomId(newId);
        setRole('X');
        window.history.replaceState({}, '', `/game/${newId}`);
        return newId;
      } catch (err) {
        setError(`Could not create room: ${err.message}`);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [uid, nickname, avatar]
  );

  // Join an existing room (auto-assigns O if open; keeps X/O on refresh; marks 3rd player spectator)
  const joinRoom = useCallback(
    async (targetId, customName, customAvatar) => {
      const cleanId = (targetId || '').trim().toUpperCase();
      if (!cleanId) {
        setError('Please enter a valid room code.');
        return false;
      }
      if (!db || !uid) {
        setError('Still connecting to Firebase. Please wait a second.');
        return false;
      }
      setLoading(true);
      setError('');
      try {
        const roomRef = ref(db, `rooms/${cleanId}`);
        const snap = await get(roomRef);
        if (!snap.exists()) {
          setError(`Room "${cleanId}" does not exist or has expired.`);
          return false;
        }
        const existing = snap.val();
        if (existing.expiresAt && existing.expiresAt < Date.now()) {
          await remove(roomRef).catch(() => {});
          setError('This game room has expired. Create a new game to play.');
          return false;
        }

        const result = await runTransaction(roomRef, (current) => {
          if (!current) return current;
          const playerName = (customName || nickname || 'Player 2').trim().slice(0, 20);
          const playerAvatar = customAvatar || avatar || 'owl';
          const now = Date.now();

          if (current.players?.X?.uid === uid) {
            current.players.X.name = playerName;
            current.players.X.avatar = playerAvatar;
            current.players.X.online = true;
            current.players.X.lastSeen = now;
            current.updatedAt = now;
            return current;
          }
          if (current.players?.O?.uid === uid) {
            current.players.O.name = playerName;
            current.players.O.avatar = playerAvatar;
            current.players.O.online = true;
            current.players.O.lastSeen = now;
            current.updatedAt = now;
            return current;
          }
          if (!current.players?.O) {
            if (!current.players) current.players = {};
            current.players.O = {
              uid,
              name: playerName,
              avatar: playerAvatar,
              online: true,
              lastSeen: now,
            };
            current.status = 'playing';
            current.updatedAt = now;
            return current;
          }
          // Third player: do not modify board or player slots
          return current;
        });

        if (result.committed) {
          setRoomId(cleanId);
          window.history.replaceState({}, '', `/game/${cleanId}`);
          return true;
        }
        setError('Could not join the room. Please try again.');
        return false;
      } catch (err) {
        setError(`Failed to join room: ${err.message}`);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [uid, nickname, avatar]
  );

    // Make an instant validated move (Optimistic UI + fast sync)
  const makeMove = useCallback(
    async (index) => {
      if (!db || !roomId || !uid || !role || role === 'spectator' || !room) return false;
      if (room.status !== 'playing' || room.currentTurn !== role) return false;

      const rawBoard = room.board || createEmptyBoard();
      const board = Array.from({ length: 9 }, (_, i) => {
        const val = Array.isArray(rawBoard) ? rawBoard[i] : rawBoard[String(i)];
        return val === 'X' || val === 'O' ? val : '';
      });

      if (board[index] === 'X' || board[index] === 'O') return false;

      board[index] = role;
      const now = Date.now();
      const nextState = {
        ...room,
        board,
        updatedAt: now,
        expiresAt: now + ROOM_TTL_MS,
      };
      const updates = {
        [`board/${index}`]: role,
        updatedAt: now,
        expiresAt: now + ROOM_TTL_MS,
      };

      const { winner, line } = checkWinner(board);
      if (winner) {
        const scores = room.scores || { X: 0, O: 0, draws: 0 };
        const nextScores =
          winner === 'draw'
            ? { ...scores, draws: (scores.draws || 0) + 1 }
            : { ...scores, [winner]: (scores[winner] || 0) + 1 };

        nextState.status = 'finished';
        nextState.winner = winner;
        nextState.winLine = line || [];
        nextState.rematch = { X: false, O: false };
        nextState.scores = nextScores;

        updates.status = 'finished';
        updates.winner = winner;
        updates.winLine = line || [];
        updates.rematch = { X: false, O: false };
        updates.scores = nextScores;
      } else {
        const nextTurn = role === 'X' ? 'O' : 'X';
        nextState.currentTurn = nextTurn;
        updates.currentTurn = nextTurn;
      }

      // 1) Show X/O instantly on your own screen
      const previousRoom = room;
      setRoom(nextState);

      // 2) Send only the tapped cell to Firebase for fast sync
      try {
        await update(ref(db, `rooms/${roomId}`), updates);
        return true;
      } catch (err) {
        setRoom(previousRoom);
        setError(`Move failed: ${err.message}`);
        return false;
      }
    },
    [roomId, uid, role, room]
  );

  const requestRematch = useCallback(async () => {
    if (!db || !roomId || !uid || !role || role === 'spectator') return;
    const roomRef = ref(db, `rooms/${roomId}`);
    await runTransaction(roomRef, (current) => {
      if (!current) return current;
      const rematch = { ...(current.rematch || { X: false, O: false }), [role]: true };
      const opponentRole = role === 'X' ? 'O' : 'X';
      const bothReady = rematch.X && rematch.O;

      if (bothReady || !current.players?.[opponentRole]?.online) {
        current.board = createEmptyBoard();
        current.status = current.players?.O ? 'playing' : 'waiting';
        current.winner = null;
        current.winLine = [];
        current.round = (current.round || 1) + 1;
        // Alternate who starts each round for fairness
        current.currentTurn = current.round % 2 === 1 ? 'X' : 'O';
        current.rematch = { X: false, O: false };
        current.updatedAt = Date.now();
        current.expiresAt = Date.now() + ROOM_TTL_MS;
      } else {
        current.rematch = rematch;
        current.updatedAt = Date.now();
      }
      return current;
    });
  }, [roomId, uid, role]);

  // Leave current room cleanly
  const leaveRoom = useCallback(async () => {
    if (db && roomId && (role === 'X' || role === 'O')) {
      update(ref(db, `rooms/${roomId}/players/${role}`), {
        online: false,
        lastSeen: Date.now(),
      }).catch(() => {});
    }
    setRoomId(null);
    setRoom(null);
    setRole(null);
    setError('');
    window.history.replaceState({}, '', '/');
  }, [roomId, role]);

  // Optional Random Opponent Matchmaking
  const findRandomOpponent = useCallback(
    async (customName, customAvatar) => {
      if (!db || !uid) {
        setError('Connecting to Firebase...');
        return;
      }
      setMatchmaking(true);
      setError('');
      try {
        const queueRef = ref(db, 'matchmaking');
        const snap = await get(queueRef);
        const now = Date.now();
        const queue = snap.val() || {};

        // Look for an active waiting player (joined within last 2 minutes)
        const candidate = Object.values(queue).find(
          (entry) =>
            entry.uid !== uid &&
            now - (entry.createdAt || 0) < 2 * 60 * 1000 &&
            entry.roomId
        );

        if (candidate) {
          await remove(ref(db, `matchmaking/${candidate.uid}`)).catch(() => {});
          const joined = await joinRoom(candidate.roomId, customName, customAvatar);
          if (joined) {
            setMatchmaking(false);
            return;
          }
        }

        // Otherwise create a room and wait in queue
        const newRoomId = await createRoom(customName, customAvatar);
        if (newRoomId) {
          const myQueueRef = ref(db, `matchmaking/${uid}`);
          await set(myQueueRef, {
            uid,
            roomId: newRoomId,
            name: (customName || nickname || 'Player').slice(0, 20),
            avatar: customAvatar || avatar || 'fox',
            createdAt: now,
          });
          onDisconnect(myQueueRef).remove().catch(() => {});
        }
      } catch (err) {
        setError(`Matchmaking error: ${err.message}`);
      } finally {
        setMatchmaking(false);
      }
    },
    [uid, nickname, avatar, joinRoom, createRoom]
  );

  // Clean up matchmaking entry once second player joins
  useEffect(() => {
    if (db && uid && room?.players?.O) {
      remove(ref(db, `matchmaking/${uid}`)).catch(() => {});
    }
  }, [uid, room?.players?.O]);

  return {
    uid,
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
  };
}
