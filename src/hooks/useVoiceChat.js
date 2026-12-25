import { useEffect, useRef, useState, useCallback } from 'react';
import { ref, onValue, set, push, onChildAdded, remove } from 'firebase/database';
import { db } from '../firebase'; // apni firebase file ka path check kar lein

const iceServers = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

export function useVoiceChat(roomId, role) {
  const [micOn, setMicOn] = useState(false);
  const [error, setError] = useState('');
  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteAudioRef = useRef(null);

  const otherRole = role === 'X' ? 'O' : 'X';

  const cleanup = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setMicOn(false);
  }, []);

  const toggleMic = useCallback(async () => {
    if (!db || !roomId || (role !== 'X' && role !== 'O')) return;

    // Agar mic pehle se on hai to mute/unmute karein
    if (localStreamRef.current) {
      const audioTrack = localStreamRef.current.getAudioTracks()[0];
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled;
        setMicOn(audioTrack.enabled);
      }
      return;
    }

    try {
      setError('');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;
      setMicOn(true);

      const pc = new RTCPeerConnection(iceServers);
      pcRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (event) => {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = event.streams[0];
        }
      };

      const callRef = ref(db, `rooms/${roomId}/voice`);
      const myCandidatesRef = ref(db, `rooms/${roomId}/voice/candidates/${role}`);
      const otherCandidatesRef = ref(db, `rooms/${roomId}/voice/candidates/${otherRole}`);

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          push(myCandidatesRef, event.candidate.toJSON());
        }
      };

      // Player X offer banata hai, Player O answer deta hai
      if (role === 'X') {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await set(ref(db, `rooms/${roomId}/voice/offer`), offer);

        onValue(ref(db, `rooms/${roomId}/voice/answer`), async (snap) => {
          const answer = snap.val();
          if (answer && !pc.currentRemoteDescription) {
            await pc.setRemoteDescription(new RTCSessionDescription(answer));
          }
        });
      } else {
        onValue(ref(db, `rooms/${roomId}/voice/offer`), async (snap) => {
          const offer = snap.val();
          if (offer && !pc.currentRemoteDescription) {
            await pc.setRemoteDescription(new RTCSessionDescription(offer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await set(ref(db, `rooms/${roomId}/voice/answer`), answer);
          }
        });
      }

      onChildAdded(otherCandidatesRef, async (snap) => {
        const candidate = snap.val();
        if (candidate && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(candidate));
          } catch (e) {}
        }
      });

      // Room exit hone par cleanup
      return () => {
        remove(callRef).catch(() => {});
        cleanup();
      };
    } catch (err) {
      setError('Mic permission allow karein');
      cleanup();
    }
  }, [roomId, role, otherRole, cleanup]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  return { micOn, toggleMic, remoteAudioRef, voiceError: error };
}
