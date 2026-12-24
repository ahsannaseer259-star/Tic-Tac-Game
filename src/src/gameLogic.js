export const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export const AVATARS = [
  { id: 'fox', emoji: '🦊', label: 'Fox', bg: '#7c2d12' },
  { id: 'owl', emoji: '🦉', label: 'Owl', bg: '#1e3a8a' },
  { id: 'panda', emoji: '🐼', label: 'Panda', bg: '#1f2937' },
  { id: 'tiger', emoji: '🐯', label: 'Tiger', bg: '#9a3412' },
  { id: 'cat', emoji: '🐱', label: 'Cat', bg: '#4c1d95' },
  { id: 'eagle', emoji: '🦅', label: 'Eagle', bg: '#064e3b' },
  { id: 'lion', emoji: '🦁', label: 'Lion', bg: '#78350f' },
  { id: 'wolf', emoji: '🐺', label: 'Wolf', bg: '#334155' },
];

export function checkWinner(board) {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return { winner: board[a], line };
    }
  }
  if (board.every((cell) => cell === 'X' || cell === 'O')) {
    return { winner: 'draw', line: [] };
  }
  return { winner: null, line: [] };
}

export function generateRoomId() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < 6; i += 1) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export function extractRoomIdFromLocation() {
  const pathMatch = window.location.pathname.match(/\/game\/([A-Za-z0-9_-]+)/i);
  if (pathMatch && pathMatch[1]) {
    return pathMatch[1].toUpperCase();
  }
  const params = new URLSearchParams(window.location.search);
  const queryRoom = params.get('room');
  return queryRoom ? queryRoom.trim().toUpperCase() : null;
}

export function buildShareUrl(roomId) {
  return `${window.location.origin}/game/${encodeURIComponent(roomId)}`;
}

export function buildWhatsAppUrl(roomId, hostName) {
  const url = buildShareUrl(roomId);
  const text = `${hostName || 'Your friend'} invited you to play TIC TAC TOE ARENA!\nTap to join instantly: ${url}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function createEmptyBoard() {
  return ['', '', '', '', '', '', '', '', ''];
}

// Lightweight Web Audio API sound synthesizer (no external MP3 files needed)
class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration = 0.08, type = 'sine', volume = 0.14, delay = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playMove(symbol) {
    if (symbol === 'X') {
      this.tone(520, 0.09, 'triangle', 0.14, 0);
      this.tone(680, 0.08, 'sine', 0.08, 0.04);
    } else {
      this.tone(420, 0.1, 'sine', 0.15, 0);
      this.tone(350, 0.09, 'triangle', 0.08, 0.04);
    }
  }

  playJoin() {
    this.tone(440, 0.09, 'sine', 0.11, 0);
    this.tone(660, 0.12, 'sine', 0.12, 0.09);
  }

  playWin() {
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.tone(freq, 0.18, 'triangle', 0.16, i * 0.08);
    });
  }

  playLose() {
    [330, 293.66, 261.63].forEach((freq, i) => {
      this.tone(freq, 0.18, 'sine', 0.12, i * 0.1);
    });
  }

  playDraw() {
    this.tone(392, 0.12, 'triangle', 0.12, 0);
    this.tone(392, 0.18, 'triangle', 0.1, 0.14);
  }
}

export const sound = new SoundEngine();
