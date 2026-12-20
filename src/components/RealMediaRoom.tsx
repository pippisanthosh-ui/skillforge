import {useEffect, useRef, useState, type CSSProperties, type MutableRefObject} from 'react';
import {
  BarChart3,
  Check,
  ChevronDown,
  Copy,
  Hand,
  Lock,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  MoreHorizontal,
  Settings,
  ShieldCheck,
  Smile,
  Users,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import type {SessionFeedParticipant} from '../types';

export interface SignalMessage {
  from?: string;
  to?: string;
  kind?: string;
  signalKind?: string;
  payload?: unknown;
  role?: string;
}

export interface RealMediaControls {
  toggleMic: () => Promise<void>;
  toggleVideo: () => Promise<void>;
  toggleScreen: () => Promise<void>;
  stopScreen: () => Promise<void>;
  stopAllMedia: () => void;
}

export interface RealMediaState {
  micOn: boolean;
  videoOn: boolean;
  screenSharing: boolean;
}

interface RealMediaRoomProps {
  selfId: string;
  selfName: string;
  role: 'teacher' | 'student';
  participants: SessionFeedParticipant[];
  wsConnected?: boolean;
  /** Server-known presenter of the current screen share (for late joiners). */
  remoteScreenPresenterId?: string | null;
  /** Zoom-style: host locked the meeting (new members cannot join). */
  meetingLocked?: boolean;
  inviteUrl?: string;
  handRaised?: boolean;
  onToggleHand?: () => void;
  onLeaveMeeting?: () => void;
  onEndMeetingForAll?: () => void;
  endMeetingDisabled?: boolean;
  onOpenChat?: () => void;
  onOpenParticipants?: () => void;
  unreadChat?: number;
  onChatPolicyChange?: (enabled: boolean) => void;
  requestMeetingLock?: (locked: boolean) => Promise<boolean>;
  uploadRecording?: (blob: Blob) => Promise<boolean>;
  registerSignalHandler: (handler: (msg: SignalMessage) => void) => void;
  sendSignal: (msg: {to: string; kind: string; signalKind: string; payload?: unknown}) => void;
  controlsRef: MutableRefObject<RealMediaControls | null>;
  onMediaState: (state: RealMediaState) => void;
  onNotice?: (msg: string) => void;
  onLocalCameraStream?: (stream: MediaStream | null) => void;
  onLocalScreenStream?: (stream: MediaStream | null) => void;
}

type PeerKind = 'media' | 'screen';

interface PeerEntry {
  peerId: string;
  kind: PeerKind;
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  pendingIce: RTCIceCandidateInit[];
  remoteStream: MediaStream;
}

const ICE_SERVERS: RTCIceServer[] = [
  {urls: 'stun:stun.l.google.com:19302'},
  {urls: 'stun:stun1.l.google.com:19302'},
];

const REACTIONS = ['👍', '❤️', '👏', '😮', '🎉'];

function initials(name: string): string {
  const parts = name.split(' ').filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || 'SF';
}

function VideoTile({
  stream,
  mirror = false,
  muted = false,
  className = '',
  style,
}: {
  stream: MediaStream | null;
  mirror?: boolean;
  muted?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (ref.current && stream && ref.current.srcObject !== stream) {
      ref.current.srcObject = stream;
    }
    const el = ref.current;
    if (el && stream) {
      // Sound must be listenable by every member: remote tiles are never
      // muted here (only the local self-preview is muted, to avoid echo).
      if (!muted) {
        el.muted = false;
        el.volume = 1;
      }
      void el.play().catch(() => {
        // Autoplay with sound can need a user gesture in some browsers;
        // the next click in the room re-triggers play via re-render.
      });
    }
  }, [stream, muted]);
  if (!stream) return null;
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      style={style}
      className={`${mirror ? '-scale-x-100 ' : ''}${className}`}
    />
  );
}

export function RealMediaRoom({
  selfId,
  selfName,
  role,
  participants,
  wsConnected,
  remoteScreenPresenterId,
  meetingLocked,
  inviteUrl,
  handRaised,
  onToggleHand,
  onLeaveMeeting,
  onEndMeetingForAll,
  endMeetingDisabled,
  onOpenChat,
  onOpenParticipants,
  unreadChat,
  onChatPolicyChange,
  requestMeetingLock,
  uploadRecording,
  registerSignalHandler,
  sendSignal,
  controlsRef,
  onMediaState,
  onNotice,
  onLocalCameraStream,
  onLocalScreenStream,
}: RealMediaRoomProps) {
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [camStream, setCamStream] = useState<MediaStream | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [remoteMedia, setRemoteMedia] = useState<Record<string, MediaStream>>({});
  const [remoteScreen, setRemoteScreen] = useState<Record<string, MediaStream>>({});
  const [notice, setNotice] = useState('');
  const [reactions, setReactions] = useState<
    Array<{id: string; peerId: string; emoji: string; name: string}>
  >([]);
  const [showSettings, setShowSettings] = useState(false);
  const [mirrorSelf, setMirrorSelf] = useState(true);
  const [lowBandwidth, setLowBandwidth] = useState(false);
  const [allowStudentShare, setAllowStudentShare] = useState(true);
  const [stageFullscreen, setStageFullscreen] = useState(false);
  // Shared-screen/PPT stage zoom: 1 = Fit whole screen, >1 = larger than the
  // stage box so the viewer can scroll (wheel / scrollbar / touch) inside it.
  const [stageZoom, setStageZoom] = useState(1);
  // ---- Full Zoom-style toolbar + Settings ----
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    'general' | 'audio' | 'video' | 'share' | 'chat' | 'captions' | 'recording'
  >('general');
  const [devices, setDevices] = useState<{
    mics: MediaDeviceInfo[];
    cams: MediaDeviceInfo[];
    speakers: MediaDeviceInfo[];
  }>({mics: [], cams: [], speakers: []});
  const [micDeviceId, setMicDeviceId] = useState('');
  const [camDeviceId, setCamDeviceId] = useState('');
  const [echoOn, setEchoOn] = useState(true);
  const [noiseOn, setNoiseOn] = useState(true);
  const [autoGainOn, setAutoGainOn] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const [shareSoundOn, setShareSoundOn] = useState(true);
  const [shareOptimizeVideo, setShareOptimizeVideo] = useState(true);
  const [autoShowShare, setAutoShowShare] = useState(true);
  const [shareViewOpen, setShareViewOpen] = useState(true);
  const [chatAllowed, setChatAllowed] = useState(true);
  const [captionsOn, setCaptionsOn] = useState(false);
  const [captionLarge, setCaptionLarge] = useState(false);
  const [captionLine, setCaptionLine] = useState<{name: string; text: string; id: number} | null>(
    null,
  );
  const [displayName, setDisplayName] = useState(selfName);
  const [recording, setRecording] = useState(false);
  const [pinnedId, setPinnedId] = useState<string | null>(null);
  const [nameOverrides, setNameOverrides] = useState<Record<string, string>>({});
  const [menuOpen, setMenuOpen] = useState<
    'mic' | 'video' | 'security' | 'react' | 'more' | 'end' | null
  >(null);
  const [meetingLockedState, setMeetingLockedState] = useState(Boolean(meetingLocked));
  const [poll, setPoll] = useState<null | {
    pollId: string;
    question: string;
    options: string[];
    myVote: number | null;
    counts: number[] | null;
    closed: boolean;
  }>(null);
  const [showPollCreate, setShowPollCreate] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);

  const micDeviceRef = useRef('');
  const camDeviceRef = useRef('');
  const audioCfgRef = useRef({echo: true, noise: true, autoGain: true});
  const shareSoundRef = useRef(true);
  const shareOptimizeRef = useRef(true);
  const captionsOnRef = useRef(false);
  const displayNameRef = useRef(selfName);
  const recognitionRef = useRef<unknown>(null);
  const captionTimerRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const pollHostRef = useRef<{pollId: string; counts: number[]; voters: Set<string>} | null>(null);
  useEffect(() => {
    micDeviceRef.current = micDeviceId;
  }, [micDeviceId]);
  useEffect(() => {
    camDeviceRef.current = camDeviceId;
  }, [camDeviceId]);
  useEffect(() => {
    audioCfgRef.current = {echo: echoOn, noise: noiseOn, autoGain: autoGainOn};
  }, [echoOn, noiseOn, autoGainOn]);
  useEffect(() => {
    shareSoundRef.current = shareSoundOn;
  }, [shareSoundOn]);
  useEffect(() => {
    shareOptimizeRef.current = shareOptimizeVideo;
  }, [shareOptimizeVideo]);
  useEffect(() => {
    captionsOnRef.current = captionsOn;
  }, [captionsOn]);
  useEffect(() => {
    setMeetingLockedState(Boolean(meetingLocked));
  }, [meetingLocked]);
  useEffect(() => {
    setShareViewOpen(autoShowShare);
  }, [remoteScreenPresenterId]); // eslint-disable-line react-hooks/exhaustive-deps

  const camOnRef = useRef(false);
  const micOnRef = useRef(false);
  const sharingRef = useRef(false);
  const allowShareRef = useRef(true);
  const localCamRef = useRef<MediaStream | null>(null);
  const localMicRef = useRef<MediaStream | null>(null);
  const localScreenRef = useRef<MediaStream | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const screenPresenterRef = useRef<string | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const participantsRef = useRef<SessionFeedParticipant[]>(participants);
  participantsRef.current = participants;
  const prevActiveIdsRef = useRef<Set<string>>(new Set());

  const emitState = () => {
    onMediaState({
      micOn: micOnRef.current,
      videoOn: camOnRef.current,
      screenSharing: sharingRef.current,
    });
  };

  const showNotice = (msg: string) => {
    setNotice(msg);
    onNotice?.(msg);
  };

  const peerKey = (peerId: string, kind: PeerKind) => `${peerId}|${kind}`;

  const isInitiator = (peerId: string, kind: PeerKind) => {
    if (kind === 'screen') return screenPresenterRef.current === selfId;
    return selfId.localeCompare(peerId) < 0;
  };

  const refreshRemoteState = (kind: PeerKind) => {
    const next: Record<string, MediaStream> = {};
    for (const entry of peersRef.current.values()) {
      if (entry.kind === kind || (kind === 'media' && entry.kind === 'media')) {
        if (entry.remoteStream.getTracks().some((t) => t.readyState === 'live')) {
          next[entry.peerId] = entry.remoteStream;
        }
      }
    }
    if (kind === 'media') setRemoteMedia(next);
    else setRemoteScreen(next);
  };

  const closePeer = (peerId: string, kind?: PeerKind) => {
    for (const [key, entry] of Array.from(peersRef.current.entries())) {
      if (entry.peerId !== peerId) continue;
      if (kind && entry.kind !== kind) continue;
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
      peersRef.current.delete(key);
    }
    refreshRemoteState('media');
    refreshRemoteState('screen');
  };

  const flushIce = async (entry: PeerEntry) => {
    const queued = entry.pendingIce.splice(0, entry.pendingIce.length);
    for (const candidate of queued) {
      try {
        await entry.pc.addIceCandidate(candidate);
      } catch {
        // ignore stale candidate
      }
    }
  };

  const syncLocalTracks = (entry: PeerEntry) => {
    const desired: MediaStreamTrack[] = [];
    if (entry.kind === 'media') {
      localCamRef.current?.getTracks().forEach((t) => desired.push(t));
      localMicRef.current?.getTracks().forEach((t) => desired.push(t));
    } else if (screenPresenterRef.current === selfId) {
      // Include screen/tab audio (when the browser provides it) so members
      // hear the shared sound as well as the presenter's voice (mic PC).
      localScreenRef.current?.getTracks().forEach((t) => desired.push(t));
    }
    const senders = entry.pc.getSenders();
    for (const sender of senders) {
      if (sender.track && !desired.includes(sender.track)) {
        try {
          entry.pc.removeTrack(sender);
        } catch {
          // ignore
        }
      }
    }
    for (const track of desired) {
      if (!senders.some((s) => s.track === track)) {
        const owner =
          entry.kind === 'screen'
            ? localScreenRef.current
            : localCamRef.current?.getTracks().includes(track)
              ? localCamRef.current
              : localMicRef.current;
        try {
          entry.pc.addTrack(track, owner ?? new MediaStream([track]));
        } catch {
          // ignore duplicate track
        }
      }
    }
  };

  const makeOffer = async (entry: PeerEntry) => {
    if (entry.makingOffer || entry.pc.signalingState !== 'stable') return;
    entry.makingOffer = true;
    try {
      await entry.pc.setLocalDescription();
      if (entry.pc.localDescription) {
        sendSignal({
          to: entry.peerId,
          kind: entry.kind,
          signalKind: 'offer',
          payload: entry.pc.localDescription.toJSON(),
        });
      }
    } catch {
      // negotiation will retry on next track change
    } finally {
      entry.makingOffer = false;
    }
  };

  const ensurePeer = (peerId: string, kind: PeerKind): PeerEntry => {
    const key = peerKey(peerId, kind);
    const existing = peersRef.current.get(key);
    if (existing) return existing;

    const pc = new RTCPeerConnection({iceServers: ICE_SERVERS});
    const entry: PeerEntry = {
      peerId,
      kind,
      pc,
      polite: kind === 'screen' ? screenPresenterRef.current !== selfId : !isInitiator(peerId, 'media'),
      makingOffer: false,
      ignoreOffer: false,
      pendingIce: [],
      remoteStream: new MediaStream(),
    };
    peersRef.current.set(key, entry);

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal({
          to: peerId,
          kind,
          signalKind: 'ice',
          payload: event.candidate.toJSON(),
        });
      }
    };
    pc.ontrack = (event) => {
      if (!entry.remoteStream.getTracks().includes(event.track)) {
        entry.remoteStream.addTrack(event.track);
      }
      event.track.onended = () => {
        try {
          entry.remoteStream.removeTrack(event.track);
        } catch {
          // ignore
        }
        refreshRemoteState(kind);
      };
      refreshRemoteState(kind);
    };
    pc.onnegotiationneeded = () => {
      if (kind === 'screen' && screenPresenterRef.current !== selfId) return;
      syncLocalTracks(entry);
      void makeOffer(entry);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        // Allow a fresh attempt next time this peer announces ready.
        peersRef.current.delete(key);
        try {
          pc.close();
        } catch {
          // ignore
        }
        refreshRemoteState(kind);
      }
    };
    // Always create audio+video m-lines up front. Without this, the first
    // offer from a participant who joins muted has no media lines, and the
    // other side's later mic/camera tracks may never flow to them.
    try {
      if (kind === 'media') {
        pc.addTransceiver('audio', {direction: 'sendrecv'});
        pc.addTransceiver('video', {direction: 'sendrecv'});
      } else {
        pc.addTransceiver('video', {direction: 'sendrecv'});
      }
    } catch {
      // transceivers are an enhancement; addTrack still works without them
    }
    return entry;
  };

  const addReaction = (peerId: string, emoji: string, name: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setReactions((prev) => [...prev.slice(-5), {id, peerId, emoji, name}]);
    window.setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 3500);
  };

  const participantNameSafe = (peerId: string) =>
    nameOverrides[peerId] ??
    participantsRef.current.find((p) => p.id === peerId)?.name ??
    (peerId === 'teacher' ? 'Host' : 'Member');

  const handleSignal = async (msg: SignalMessage) => {
    const from = msg.from;
    if (!from || from === selfId) return;

    if (msg.kind === 'reaction' && msg.signalKind === 'reaction') {
      const payload = (msg.payload ?? {}) as {emoji?: string; name?: string};
      if (payload.emoji) {
        const sender =
          participantsRef.current.find((p) => p.id === from)?.name ?? payload.name ?? 'Member';
        addReaction(from, payload.emoji, sender);
      }
      return;
    }

    if (msg.kind === 'control') {
      if (msg.signalKind === 'allow-share') {
        const payload = (msg.payload ?? {}) as {allowed?: boolean};
        allowShareRef.current = Boolean(payload.allowed);
        setAllowStudentShare(Boolean(payload.allowed));
      } else if (msg.signalKind === 'mute-all' && micOnRef.current) {
        await toggleMicOffOnly();
      } else if (msg.signalKind === 'lock') {
        const payload = (msg.payload ?? {}) as {locked?: boolean};
        setMeetingLockedState(Boolean(payload.locked));
      } else if (msg.signalKind === 'chat-policy') {
        const payload = (msg.payload ?? {}) as {enabled?: boolean};
        setChatAllowed(Boolean(payload.enabled));
        onChatPolicyChange?.(Boolean(payload.enabled));
      }
      return;
    }

    if (msg.kind === 'caption' && msg.signalKind === 'caption') {
      const payload = (msg.payload ?? {}) as {text?: string; name?: string};
      if (payload.text) {
        setCaptionLine({
          name: payload.name ?? participantNameSafe(from),
          text: payload.text,
          id: Date.now(),
        });
        if (captionTimerRef.current !== null) window.clearTimeout(captionTimerRef.current);
        captionTimerRef.current = window.setTimeout(() => setCaptionLine(null), 6000);
      }
      return;
    }

    if (msg.kind === 'name' && msg.signalKind === 'changed') {
      const payload = (msg.payload ?? {}) as {name?: string};
      if (payload.name) {
        setNameOverrides((prev) => ({...prev, [from]: payload.name as string}));
      }
      return;
    }

    if (msg.kind === 'poll') {
      const payload = (msg.payload ?? {}) as {
        pollId?: string;
        question?: string;
        options?: string[];
        optionIndex?: number;
        counts?: number[];
        name?: string;
      };
      if (msg.signalKind === 'create' && payload.pollId && payload.question && payload.options) {
        setPoll({
          pollId: payload.pollId,
          question: payload.question,
          options: payload.options,
          myVote: null,
          counts: null,
          closed: false,
        });
        if (role === 'teacher') {
          pollHostRef.current = {pollId: payload.pollId, counts: payload.options.map(() => 0), voters: new Set()};
        }
      } else if (
        msg.signalKind === 'vote' &&
        role === 'teacher' &&
        typeof payload.optionIndex === 'number'
      ) {
        const host = pollHostRef.current;
        if (host && host.pollId === payload.pollId && !host.voters.has(from)) {
          host.voters.add(from);
          host.counts[payload.optionIndex] = (host.counts[payload.optionIndex] ?? 0) + 1;
        }
      } else if (msg.signalKind === 'results' && payload.pollId && Array.isArray(payload.counts)) {
        setPoll((prev) =>
          prev && prev.pollId === payload.pollId ? {...prev, counts: payload.counts as number[], closed: true} : prev,
        );
      } else if (msg.signalKind === 'close') {
        setPoll(null);
        if (role === 'teacher') pollHostRef.current = null;
      }
      return;
    }

    const kind: PeerKind = msg.kind === 'screen' ? 'screen' : 'media';
    // Late-joiner viewer asking the presenter for the live screen stream.
    // (Must not overwrite screenPresenterRef — the sender is the viewer.)
    if (kind === 'screen' && msg.signalKind === 'screen-request') {
      if (screenPresenterRef.current === selfId) {
        // If an earlier offer to this viewer was lost (e.g. sent while their
        // socket was reconnecting), the old PC is stuck in have-local-offer.
        // Discard it and offer afresh on a clean peer connection.
        const existing = peersRef.current.get(peerKey(from, 'screen'));
        if (
          existing &&
          existing.pc.signalingState !== 'stable' &&
          existing.pc.connectionState !== 'connected' &&
          existing.pc.connectionState !== 'connecting'
        ) {
          closePeer(from, 'screen');
        }
        const entry = ensurePeer(from, 'screen');
        syncLocalTracks(entry);
        void makeOffer(entry);
      }
      return;
    }
    if (kind === 'screen' && (msg.signalKind === 'ready' || msg.signalKind === 'offer')) {
      screenPresenterRef.current = from;
    }

    // Late-joiner viewer asking a member who already has mic/camera on for
    // their live media stream (so a new member hears the host immediately).
    if (kind === 'media' && msg.signalKind === 'media-request') {
      const existing = peersRef.current.get(peerKey(from, 'media'));
      if (
        existing &&
        existing.pc.signalingState !== 'stable' &&
        existing.pc.connectionState !== 'connected' &&
        existing.pc.connectionState !== 'connecting'
      ) {
        closePeer(from, 'media');
      }
      const entry = ensurePeer(from, 'media');
      syncLocalTracks(entry);
      void makeOffer(entry);
      return;
    }

    if (msg.signalKind === 'ready') {
      const entry = ensurePeer(from, kind);
      syncLocalTracks(entry);
      if (isInitiator(from, kind)) void makeOffer(entry);
      return;
    }

    if (msg.signalKind === 'bye') {
      closePeer(from, kind);
      if (kind === 'screen' && screenPresenterRef.current === from) {
        screenPresenterRef.current = null;
      }
      return;
    }

    if (msg.signalKind === 'ice') {
      const entry = ensurePeer(from, kind);
      const candidate = msg.payload as RTCIceCandidateInit | undefined;
      if (!candidate) return;
      if (entry.pc.remoteDescription) {
        try {
          await entry.pc.addIceCandidate(candidate);
        } catch {
          // ignore
        }
      } else {
        entry.pendingIce.push(candidate);
      }
      return;
    }

    if (msg.signalKind === 'offer') {
      const entry = ensurePeer(from, kind);
      syncLocalTracks(entry);
      const pc = entry.pc;
      const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
      entry.ignoreOffer = !entry.polite && offerCollision;
      if (entry.ignoreOffer) return;
      try {
        if (offerCollision && entry.polite) {
          try {
            await pc.setRemoteDescription({type: 'rollback'} as RTCSessionDescriptionInit);
          } catch {
            // implicit rollback may already have happened
          }
        }
        await pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
        await flushIce(entry);
        syncLocalTracks(entry);
        await pc.setLocalDescription(await pc.createAnswer());
        if (pc.localDescription) {
          sendSignal({
            to: from,
            kind,
            signalKind: 'answer',
            payload: pc.localDescription.toJSON(),
          });
        }
      } catch {
        // peer will renegotiate on next ready/track change
      }
      return;
    }

    if (msg.signalKind === 'answer') {
      const entry = ensurePeer(from, kind);
      entry.ignoreOffer = false;
      try {
        await entry.pc.setRemoteDescription(msg.payload as RTCSessionDescriptionInit);
        await flushIce(entry);
      } catch {
        // ignore
      }
    }
  };

  // Latest handler registration (refs inside make this safe on every render)
  useEffect(() => {
    registerSignalHandler((msg) => {
      void handleSignal(msg);
    });
  });

  const activeOtherIds = () =>
    participantsRef.current
      .filter((p) => p.active && p.id !== selfId)
      .map((p) => p.id);

  const announceReady = (kind: PeerKind, onlyPeerId?: string) => {
    sendSignal({
      to: onlyPeerId ?? '*',
      kind,
      signalKind: 'ready',
      payload: {name: selfName},
    });
  };

  const connectMediaToPeers = (onlyPeerId?: string) => {
    const ids = onlyPeerId ? [onlyPeerId] : activeOtherIds();
    for (const peerId of ids) {
      if (peerId === selfId) continue;
      const entry = ensurePeer(peerId, 'media');
      syncLocalTracks(entry);
      if (isInitiator(peerId, 'media')) void makeOffer(entry);
    }
    announceReady('media', onlyPeerId);
  };

  const toggleVideo = async () => {
    setNotice('');
    if (camOnRef.current) {
      localCamRef.current?.getTracks().forEach((t) => t.stop());
      localCamRef.current = null;
      camOnRef.current = false;
      setCamOn(false);
      setCamStream(null);
      onLocalCameraStream?.(null);
      emitState();
      for (const entry of peersRef.current.values()) {
        if (entry.kind === 'media') syncLocalTracks(entry);
      }
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      showNotice('Camera is not supported in this browser. Please open SkillForge in Chrome/Edge.');
      return;
    }
    try {
      const size = lowBandwidth
        ? {width: {ideal: 320}, height: {ideal: 240}}
        : {width: {ideal: 1280}, height: {ideal: 720}};
      const stream = await navigator.mediaDevices.getUserMedia({
        video: camDeviceRef.current
          ? {deviceId: {exact: camDeviceRef.current}, ...size}
          : {facingMode: 'user', ...size},
        audio: false,
      });
      localCamRef.current = stream;
      camOnRef.current = true;
      setCamOn(true);
      setCamStream(stream);
      onLocalCameraStream?.(stream);
      emitState();
      connectMediaToPeers();
    } catch {
      showNotice(
        'Camera permission denied or camera unavailable. Allow camera for this site in browser settings, then click Start Video again.',
      );
    }
  };

  const toggleMicOffOnly = async () => {
    if (!micOnRef.current) return;
    localMicRef.current?.getTracks().forEach((t) => t.stop());
    localMicRef.current = null;
    micOnRef.current = false;
    setMicOn(false);
    emitState();
    for (const entry of peersRef.current.values()) {
      if (entry.kind === 'media') syncLocalTracks(entry);
    }
  };

  const toggleMic = async () => {
    setNotice('');
    if (micOnRef.current) {
      await toggleMicOffOnly();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      showNotice('Microphone is not supported in this browser. Please open SkillForge in Chrome/Edge.');
      return;
    }
    try {
      const cfg = audioCfgRef.current;
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(micDeviceRef.current ? {deviceId: {exact: micDeviceRef.current}} : {}),
          echoCancellation: cfg.echo,
          noiseSuppression: cfg.noise,
          autoGainControl: cfg.autoGain,
        },
        video: false,
      });
      localMicRef.current = stream;
      micOnRef.current = true;
      setMicOn(true);
      emitState();
      connectMediaToPeers();
    } catch {
      showNotice(
        'Microphone permission denied or unavailable. Allow microphone for this site in browser settings, then click Unmute again.',
      );
    }
  };

  const stopScreen = async () => {
    if (!sharingRef.current && !localScreenRef.current) return;
    localScreenRef.current?.getTracks().forEach((t) => t.stop());
    localScreenRef.current = null;
    sharingRef.current = false;
    setSharing(false);
    setScreenStream(null);
    onLocalScreenStream?.(null);
    screenPresenterRef.current = null;
    emitState();
    sendSignal({to: '*', kind: 'screen', signalKind: 'bye', payload: null});
    for (const entry of Array.from(peersRef.current.values())) {
      if (entry.kind === 'screen') closePeer(entry.peerId, 'screen');
    }
    refreshRemoteState('screen');
  };

  const toggleScreen = async () => {
    setNotice('');
    if (sharingRef.current) {
      await stopScreen();
      return;
    }
    if (role === 'student' && !allowShareRef.current) {
      showNotice('The host has turned off screen sharing for members. Ask the host to allow screen sharing.');
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      showNotice(
        'Native screen sharing is not supported in this browser/webview. Open this page in a new tab in Chrome/Edge, or use Whiteboard / Slides / Notes below.',
      );
      return;
    }
    try {
      // Ask for computer/tab sound too, so every member can hear the shared
      // audio (e.g. a teaching video) — not only the presenter's microphone.
      // If the browser cannot provide screen audio, fall back to video-only.
      // A user cancel (NotAllowedError/AbortError) is not retried.
      let stream: MediaStream;
      const wantAudio = shareSoundRef.current;
      const frameRate = shareOptimizeRef.current ? {ideal: 30, max: 30} : {ideal: 10, max: 15};
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: {frameRate},
          audio: wantAudio,
        });
      } catch (primaryError) {
        const errName = (primaryError as DOMException)?.name;
        if (!wantAudio || errName === 'NotAllowedError' || errName === 'AbortError') {
          throw primaryError;
        }
        stream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
      }
      localScreenRef.current = stream;
      screenPresenterRef.current = selfId;
      sharingRef.current = true;
      setSharing(true);
      setScreenStream(stream);
      onLocalScreenStream?.(stream);
      emitState();
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        void stopScreen();
      });
      for (const peerId of activeOtherIds()) {
        const entry = ensurePeer(peerId, 'screen');
        syncLocalTracks(entry);
        void makeOffer(entry);
      }
      announceReady('screen');
    } catch {
      showNotice(
        'Screen sharing was denied or blocked. Click Share Screen again and choose your screen/window/tab — tick "Share tab audio" in the picker if members should hear that tab\'s sound. If you opened SkillForge inside an iframe/preview, open it in a new tab first.',
      );
    }
  };

  const stopAllMedia = () => {
    sendSignal({to: '*', kind: 'media', signalKind: 'bye', payload: null});
    sendSignal({to: '*', kind: 'screen', signalKind: 'bye', payload: null});
    localCamRef.current?.getTracks().forEach((t) => t.stop());
    localMicRef.current?.getTracks().forEach((t) => t.stop());
    localScreenRef.current?.getTracks().forEach((t) => t.stop());
    localCamRef.current = null;
    localMicRef.current = null;
    localScreenRef.current = null;
    camOnRef.current = false;
    micOnRef.current = false;
    sharingRef.current = false;
    screenPresenterRef.current = null;
    for (const entry of Array.from(peersRef.current.values())) {
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
    }
    peersRef.current.clear();
    setCamOn(false);
    setMicOn(false);
    setSharing(false);
    setCamStream(null);
    setScreenStream(null);
    setRemoteMedia({});
    setRemoteScreen({});
    onLocalCameraStream?.(null);
    onLocalScreenStream?.(null);
    emitState();
  };

  // Expose controls to the existing ClassroomSession Zoom-style toolbar
  useEffect(() => {
    controlsRef.current = {
      toggleMic,
      toggleVideo,
      toggleScreen,
      stopScreen: () => stopScreen(),
      stopAllMedia: () => stopAllMedia(),
    };
  });

  // New members who join while we already share: connect real media to them.
  useEffect(() => {
    const activeIds = new Set(activeOtherIds());
    const prev = prevActiveIdsRef.current;
    for (const peerId of activeIds) {
      if (prev.has(peerId)) continue;
      if (camOnRef.current || micOnRef.current) {
        const entry = ensurePeer(peerId, 'media');
        syncLocalTracks(entry);
        if (isInitiator(peerId, 'media')) void makeOffer(entry);
        announceReady('media', peerId);
      }
      if (sharingRef.current && screenPresenterRef.current === selfId) {
        const existing = peersRef.current.get(peerKey(peerId, 'screen'));
        if (
          existing &&
          existing.pc.signalingState !== 'stable' &&
          existing.pc.connectionState !== 'connected' &&
          existing.pc.connectionState !== 'connecting'
        ) {
          closePeer(peerId, 'screen');
        }
        const entry = ensurePeer(peerId, 'screen');
        if (entry.pc.connectionState !== 'connected') {
          syncLocalTracks(entry);
          void makeOffer(entry);
          announceReady('screen', peerId);
        }
      }
    }
    for (const peerId of prev) {
      if (!activeIds.has(peerId)) closePeer(peerId);
    }
    prevActiveIdsRef.current = activeIds;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participants]);

  // Re-announce after a WebSocket reconnect so peers rebuild media PCs.
  const prevWsRef = useRef<boolean | undefined>(undefined);
  useEffect(() => {
    if (wsConnected && prevWsRef.current === false) {
      if (camOnRef.current || micOnRef.current) connectMediaToPeers();
      if (sharingRef.current) announceReady('screen');
    }
    prevWsRef.current = wsConnected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wsConnected]);

  // Late joiner: if someone else is already sharing the screen (server
  // snapshot state knows the presenter), actively request their live
  // stream once our socket is open — the presenter's one-time announce
  // may have happened before we joined.
  const requestedScreenRef = useRef<string | null>(null);
  useEffect(() => {
    if (!remoteScreenPresenterId) {
      requestedScreenRef.current = null;
      return;
    }
    if (remoteScreenPresenterId === selfId) return;
    if (peersRef.current.has(peerKey(remoteScreenPresenterId, 'screen'))) return;
    const requestKey = `${remoteScreenPresenterId}|${wsConnected ? 'open' : 'closed'}`;
    if (requestedScreenRef.current === requestKey) return;
    requestedScreenRef.current = requestKey;
    sendSignal({
      to: remoteScreenPresenterId,
      kind: 'screen',
      signalKind: 'screen-request',
      payload: {name: selfName},
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remoteScreenPresenterId, wsConnected, selfId]);

  // Late joiner voice/camera: if a member already has mic/camera on (feed
  // flags), request their live media once — otherwise a member who joins
  // after the host unmuted would not hear the host until they toggle.
  const requestedMediaRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!wsConnected) return;
    for (const p of participants) {
      if (p.id === selfId) continue;
      const key = `${p.id}|open`;
      if (!p.active || (!p.micOn && !p.videoOn)) {
        requestedMediaRef.current.delete(key);
        continue;
      }
      const existing = peersRef.current.get(peerKey(p.id, 'media'));
      if (
        existing &&
        (existing.pc.connectionState === 'connected' ||
          existing.pc.connectionState === 'connecting')
      ) {
        continue;
      }
      if (requestedMediaRef.current.has(key)) continue;
      requestedMediaRef.current.add(key);
      sendSignal({to: p.id, kind: 'media', signalKind: 'media-request', payload: {name: selfName}});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [participants, wsConnected, selfId]);

  // Stop all real devices when leaving the classroom component.
  useEffect(() => {
    return () => {
      try {
        controlsRef.current?.stopAllMedia();
      } catch {
        // ignore
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const refreshDevices = async () => {
    try {
      const list = await navigator.mediaDevices?.enumerateDevices();
      if (!list) return;
      setDevices({
        mics: list.filter((d) => d.kind === 'audioinput'),
        cams: list.filter((d) => d.kind === 'videoinput'),
        speakers: list.filter((d) => d.kind === 'audiooutput'),
      });
    } catch {
      // device lists need microphone/camera permission first
    }
  };

  useEffect(() => {
    if (settingsOpen) void refreshDevices();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsOpen, settingsTab]);

  const playSpeakerTest = () => {
    try {
      const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      const ctx = new Ctx();
      const notes = [523.25, 659.25, 783.99];
      notes.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        gain.gain.value = 0.06;
        osc.connect(gain);
        gain.connect(ctx.destination);
        const t = ctx.currentTime + i * 0.22;
        osc.start(t);
        osc.stop(t + 0.18);
      });
      window.setTimeout(() => void ctx.close().catch(() => {}), 1200);
    } catch {
      showNotice('Speaker test is not available in this browser.');
    }
  };

  // Microphone input level meter (Audio settings, while mic is live)
  useEffect(() => {
    if (!settingsOpen || settingsTab !== 'audio' || !micOnRef.current || !localMicRef.current) {
      setMicLevel(0);
      return;
    }
    let raf = 0;
    let ctx: AudioContext | null = null;
    let src: MediaStreamAudioSourceNode | null = null;
    try {
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src = ctx.createMediaStreamSource(localMicRef.current);
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((a, b) => a + b, 0) / Math.max(1, data.length);
        setMicLevel(Math.min(100, Math.round((avg / 255) * 140)));
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } catch {
      // meter unavailable
    }
    return () => {
      cancelAnimationFrame(raf);
      try {
        src?.disconnect();
        void ctx?.close().catch(() => {});
      } catch {
        // ignore
      }
    };
  }, [settingsOpen, settingsTab, micOn]);

  // Live captions: transcribe MY microphone (Chrome SpeechRecognition) and
  // broadcast the text so every member who enables captions can read along.
  useEffect(() => {
    if (!captionsOn || !micOn) return;
    const SR =
      (window as unknown as {SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown})
        .SpeechRecognition ??
      (window as unknown as {webkitSpeechRecognition?: unknown}).webkitSpeechRecognition;
    if (!SR) {
      showNotice('Live captions need Chrome/Edge (speech recognition is not available in this browser).');
      setCaptionsOn(false);
      return;
    }
    type Rec = {
      continuous: boolean;
      interimResults: boolean;
      lang: string;
      onresult: ((e: unknown) => void) | null;
      onerror: (() => void) | null;
      onend: (() => void) | null;
      start: () => void;
      stop: () => void;
    };
    const rec = new (SR as new () => Rec)();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (event: unknown) => {
      const ev = event as {resultIndex: number; results: ArrayLike<unknown>};
      let interim = '';
      let finalText = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i] as unknown as {isFinal: boolean; item: (n: number) => {transcript: string}};
        const txt = r.item(0).transcript;
        if (r.isFinal) finalText += txt;
        else interim += txt;
      }
      const shown = (finalText || interim).trim();
      if (!shown) return;
      setCaptionLine({name: displayNameRef.current || selfName, text: shown, id: Date.now()});
      if (finalText.trim()) {
        sendSignal({
          to: '*',
          kind: 'caption',
          signalKind: 'caption',
          payload: {text: finalText.trim(), name: displayNameRef.current || selfName},
        });
        if (captionTimerRef.current !== null) window.clearTimeout(captionTimerRef.current);
        captionTimerRef.current = window.setTimeout(() => setCaptionLine(null), 6000);
      }
    };
    rec.onerror = () => {};
    rec.onend = () => {
      if (captionsOnRef.current && micOnRef.current) {
        try {
          rec.start();
        } catch {
          // already started
        }
      }
    };
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // may already be running
    }
    return () => {
      try {
        rec.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [captionsOn, micOn]);

  const startRecording = () => {
    const tracks: MediaStreamTrack[] = [];
    const seen = new Set<string>();
    const add = (t: MediaStreamTrack) => {
      if (!seen.has(t.id)) {
        seen.add(t.id);
        tracks.push(t);
      }
    };
    if (sharingRef.current) localScreenRef.current?.getTracks().forEach(add);
    localMicRef.current?.getAudioTracks().forEach(add);
    if (!sharingRef.current) localCamRef.current?.getVideoTracks().forEach(add);
    if (!tracks.length) {
      showNotice('Turn on your microphone, camera or screen share first, then start recording.');
      return;
    }
    if (typeof MediaRecorder === 'undefined') {
      showNotice('Recording is not supported in this browser (use Chrome/Edge).');
      return;
    }
    try {
      const mime = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'].find(
        (m) => {
          try {
            return MediaRecorder.isTypeSupported(m);
          } catch {
            return false;
          }
        },
      );
      const rec = new MediaRecorder(new MediaStream(tracks), mime ? {mimeType: mime} : undefined);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, {type: rec.mimeType || 'video/webm'});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `skillforge-recording-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
        void (async () => {
          if (!uploadRecording) return;
          const ok = await uploadRecording(blob).catch(() => false);
          showNotice(
            ok
              ? 'Recording saved and uploaded — it will be attached to the teacher report email & download link.'
              : 'Recording downloaded on this device. Server upload failed, so it cannot be attached to the report email.',
          );
          setNotice(
            ok
              ? 'Recording saved and uploaded — it will be attached to the teacher report email & download link.'
              : 'Recording downloaded on this device. Server upload failed, so it cannot be attached to the report email.',
          );
        })();
      };
      recorderRef.current = rec;
      rec.start(1000);
      setRecording(true);
      showNotice('Recording started on this device (local recording). Stop to download the video file.');
    } catch {
      showNotice('Recording could not start in this browser (use Chrome/Edge).');
    }
  };

  const stopRecording = () => {
    try {
      recorderRef.current?.stop();
    } catch {
      // ignore
    }
    recorderRef.current = null;
    setRecording(false);
  };

  const launchPoll = () => {
    const question = pollQuestion.trim();
    const options = pollOptions.map((o) => o.trim()).filter(Boolean);
    if (!question || options.length < 2) {
      showNotice('Poll needs a question and at least 2 options.');
      return;
    }
    const pollId = `poll-${Date.now()}`;
    pollHostRef.current = {pollId, counts: options.map(() => 0), voters: new Set()};
    setPoll({pollId, question, options, myVote: null, counts: null, closed: false});
    sendSignal({to: '*', kind: 'poll', signalKind: 'create', payload: {pollId, question, options}});
    setShowPollCreate(false);
    setPollQuestion('');
    setPollOptions(['', '']);
  };

  const votePoll = (index: number) => {
    if (!poll || poll.myVote !== null || poll.closed) return;
    setPoll({...poll, myVote: index});
    sendSignal({
      to: 'teacher',
      kind: 'poll',
      signalKind: 'vote',
      payload: {pollId: poll.pollId, optionIndex: index, name: displayNameRef.current || selfName},
    });
  };

  const endPollShowResults = () => {
    if (!poll) return;
    const host = pollHostRef.current;
    const counts = host && host.pollId === poll.pollId ? host.counts : poll.options.map(() => 0);
    sendSignal({to: '*', kind: 'poll', signalKind: 'results', payload: {pollId: poll.pollId, counts}});
    setPoll({...poll, counts, closed: true});
  };

  const closePoll = () => {
    if (poll) {
      sendSignal({to: '*', kind: 'poll', signalKind: 'close', payload: {pollId: poll.pollId}});
    }
    setPoll(null);
    pollHostRef.current = null;
  };

  const applyDisplayName = () => {
    const name = displayName.trim();
    if (!name) return;
    displayNameRef.current = name;
    setNameOverrides((prev) => ({...prev, [selfId]: name}));
    sendSignal({to: '*', kind: 'name', signalKind: 'changed', payload: {name}});
    showNotice(`Your display name is now “${name}”.`);
  };

  const copyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl || window.location.href);
      showNotice('Invite link copied — send it only to your specific members.');
    } catch {
      showNotice('Copy failed in this browser. Copy the class link from the Teacher Portal.');
    }
  };

  const toggleMeetingLock = async () => {
    const next = !meetingLockedState;
    if (requestMeetingLock) {
      const ok = await requestMeetingLock(next);
      if (!ok) {
        showNotice('Could not change the meeting lock. Please try again.');
        return;
      }
    }
    setMeetingLockedState(next);
    sendSignal({to: '*', kind: 'control', signalKind: 'lock', payload: {locked: next}});
  };

  const toggleFullscreen = async () => {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setStageFullscreen(false);
      } else if (stageRef.current) {
        await stageRef.current.requestFullscreen();
        setStageFullscreen(true);
      }
    } catch {
      // fullscreen can be blocked by the embed; stage still works inline
    }
  };

  const sendReaction = (emoji: string) => {
    sendSignal({to: '*', kind: 'reaction', signalKind: 'reaction', payload: {emoji, name: selfName}});
    addReaction(selfId, emoji, selfName);
  };

  const toggleAllowStudentShare = () => {
    const next = !allowStudentShare;
    allowShareRef.current = next;
    setAllowStudentShare(next);
    sendSignal({to: '*', kind: 'control', signalKind: 'allow-share', payload: {allowed: next}});
  };

  const muteAllStudents = () => {
    sendSignal({to: '*', kind: 'control', signalKind: 'mute-all', payload: null});
    showNotice('Sent mute request to all members.');
  };

  const participantName = (peerId: string) =>
    peerId === selfId
      ? displayName || selfName
      : (nameOverrides[peerId] ??
        participants.find((p) => p.id === peerId)?.name ??
        (peerId === 'teacher' ? 'Host' : 'Member'));

  const remoteScreenPeerId = Object.keys(remoteScreen)[0] ?? null;
  const screenStageStream = sharing
    ? screenStream
    : remoteScreenPeerId
      ? remoteScreen[remoteScreenPeerId]
      : null;
  const pinnedStream = pinnedId
    ? pinnedId === selfId
      ? camStream
      : (remoteMedia[pinnedId] ?? null)
    : null;
  const showPinned = Boolean(pinnedId && pinnedStream);
  const stageStream = showPinned ? pinnedStream : shareViewOpen ? screenStageStream : null;
  const stageCaption = showPinned
    ? `${participantName(pinnedId as string)} — pinned`
    : sharing
      ? 'You are sharing your screen'
      : remoteScreenPeerId
        ? `${participantName(remoteScreenPeerId)} is sharing screen`
        : '';

  const galleryParticipants = participants.filter((p) => p.active);

  return (
    <div className="border-t border-slate-200 bg-slate-950 px-4 py-3 dark:border-slate-700">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          <span>Live Media — Real Zoom-Style Camera, Mic &amp; Screen (WebRTC)</span>
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-950/70 px-2 py-0.5 text-[10px] font-bold text-emerald-200">
            <ShieldCheck className="h-3 w-3" /> Verified members only
          </span>
        </div>
        <span className="text-[11px] text-slate-400">
          {camOn ? 'Camera live' : 'Camera off'} · {micOn ? 'Mic live' : 'Mic muted'} ·{' '}
          {sharing ? 'You are sharing your screen' : 'Screen not shared'}
        </span>
      </div>

      {notice && (
        <div className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-amber-400/60 bg-amber-950/60 px-3 py-2 text-xs text-amber-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss notice" className="shrink-0">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {stageStream && (
        <div
          ref={stageRef}
          className="relative mb-2 overflow-hidden rounded-2xl border border-sky-400/60 bg-black"
        >
        <div
          title={
            stageZoom > 1
              ? 'Zoomed shared screen — scroll here with mouse wheel, scrollbar, or touch'
              : undefined
          }
          className={`sf-scroll ${
            stageZoom > 1
              ? 'max-h-[68vh] cursor-grab overflow-auto active:cursor-grabbing'
              : 'flex min-h-[220px] items-center justify-center overflow-hidden'
          }`}
        >
          <VideoTile
            stream={stageStream}
            muted={sharing && !showPinned}
            className={
              stageZoom > 1
                ? 'block h-auto max-w-none object-contain'
                : 'max-h-[68vh] w-full object-contain'
            }
            style={stageZoom > 1 ? {width: `${stageZoom * 100}%`} : undefined}
          />
        </div>
          <div className="absolute top-2.5 left-2.5 flex items-center gap-2 rounded-lg bg-slate-950/90 px-2.5 py-1 text-xs font-bold text-white">
            <MonitorUp className="h-3.5 w-3.5 text-emerald-400" />
            <span>{stageCaption}</span>
            {showPinned && (
              <button
                type="button"
                onClick={() => setPinnedId(null)}
                className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-bold hover:bg-white/30"
              >
                Unpin
              </button>
            )}
          </div>
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2 py-1 text-[11px] font-bold text-slate-900 hover:bg-white"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              <span>{stageFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}</span>
            </button>
            {sharing && !showPinned && (
              <button
                type="button"
                onClick={() => void stopScreen()}
                className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-red-500"
              >
                <X className="h-3.5 w-3.5" />
                <span>Stop Share</span>
              </button>
            )}
          </div>
          {/* Stage zoom/scroll controls: + enlarges the shared screen/PPT so
              it can be scrolled inside the stage; Fit returns to full view. */}
          <div className="absolute top-12 right-2.5 flex items-center gap-1.5 rounded-lg bg-slate-950/90 px-1.5 py-1">
            <button
              type="button"
              onClick={() => setStageZoom(1)}
              className="rounded px-1.5 py-0.5 text-[11px] font-bold text-white hover:bg-white/20"
            >
              Fit
            </button>
            <button
              type="button"
              disabled={stageZoom <= 1}
              onClick={() => setStageZoom((z) => Math.max(1, Math.round((z - 0.5) * 10) / 10))}
              aria-label="Zoom out shared screen"
              className="rounded px-1.5 py-0.5 text-[11px] font-bold text-white hover:bg-white/20 disabled:opacity-40"
            >
              −
            </button>
            <span className="min-w-9 text-center text-[11px] font-bold text-sky-300">
              {Math.round(stageZoom * 100)}%
            </span>
            <button
              type="button"
              disabled={stageZoom >= 4}
              onClick={() => setStageZoom((z) => Math.min(4, Math.round((z + 0.5) * 10) / 10))}
              aria-label="Zoom in shared screen"
              className="rounded px-1.5 py-0.5 text-[11px] font-bold text-white hover:bg-white/20 disabled:opacity-40"
            >
              +
            </button>
          </div>
          <div className="pointer-events-none absolute right-3 bottom-10 flex flex-col items-end gap-1">
            {reactions.map((r) => (
              <span key={r.id} className="animate-bounce text-2xl" title={r.name}>
                {r.emoji}
              </span>
            ))}
          </div>
        </div>
      )}

      {stageStream && (
        <p className="mb-3 text-[11px] leading-relaxed text-slate-400">
          {sharing && !showPinned
            ? 'You are sharing: scroll your PPT / PDF / document in the shared window with your mouse wheel — it moves live for everyone. '
            : 'The presenter scrolls the PPT in their shared window — it moves live here. '}
          To read small slides: click <strong className="text-slate-200">+</strong> on the stage to zoom, then scroll
          inside the stage with the mouse wheel, scrollbar, or touch. Click <strong className="text-slate-200">Fit</strong> to
          see the whole screen again.
        </p>
      )}

      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {galleryParticipants.map((p) => {
          const isSelf = p.id === selfId;
          const stream = isSelf ? camStream : (remoteMedia[p.id] ?? null);
          const hasAudio = Boolean(stream?.getAudioTracks().some((t) => t.readyState === 'live'));
          const hasLiveVideo = Boolean(
            stream?.getVideoTracks().some((t) => t.readyState === 'live'),
          );
          return (
            <div
              key={p.id}
              onClick={() => setPinnedId((prev) => (prev === p.id ? null : p.id))}
              title="Click to pin / unpin this participant on the stage"
              className={`relative flex aspect-video cursor-pointer items-center justify-center overflow-hidden rounded-xl border bg-slate-900 ${
                pinnedId === p.id
                  ? 'border-emerald-400 ring-2 ring-emerald-400/60'
                  : 'border-slate-700'
              }`}
            >
              {stream && hasLiveVideo ? (
                <VideoTile
                  stream={stream}
                  mirror={isSelf && mirrorSelf}
                  muted={isSelf}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : (
                <>
                  {/* Audio-only participant (mic on, camera off): still play
                      their sound for everyone, just show their avatar. */}
                  {stream && hasAudio ? (
                    <VideoTile stream={stream} muted={isSelf} className="hidden" />
                  ) : null}
                  <div className="flex flex-col items-center gap-1 text-slate-300">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-sky-700 font-display text-sm font-bold text-white">
                      {initials(p.name)}
                    </span>
                    <span className="px-1 text-center text-[10px] text-slate-500">
                      {hasAudio ? 'Speaking (mic on)' : 'Camera off'}
                    </span>
                  </div>
                </>
              )}
              <div className="absolute right-0 bottom-0 left-0 flex items-center justify-between gap-1 bg-slate-950/85 px-2 py-1">
                <span className="truncate text-[11px] font-semibold text-white">
                  {participantName(p.id)}
                  {isSelf ? ' (You)' : ''}
                  {p.role === 'teacher' ? ' · Host' : ''}
                  {pinnedId === p.id ? ' · Pinned' : ''}
                </span>
                <span className="flex shrink-0 items-center gap-1 text-slate-300">
                  {stream?.getVideoTracks().some((t) => t.readyState === 'live') ? (
                    <Video className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <VideoOff className="h-3.5 w-3.5 text-slate-500" />
                  )}
                  {hasAudio ? (
                    <Mic className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-slate-500" />
                  )}
                </span>
              </div>
            </div>
          );
        })}
        {galleryParticipants.length === 0 && (
          <div className="col-span-full rounded-xl border border-dashed border-slate-600 px-3 py-4 text-center text-xs text-slate-400">
            Waiting for verified members to join this class…
          </div>
        )}
      </div>

      {/* Poll card (Zoom-style polls) */}
      {poll && (
        <div className="mb-3 rounded-2xl border border-violet-400/60 bg-slate-900 p-3.5 text-slate-100 shadow-lg">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
              <BarChart3 className="h-4 w-4" /> Poll — {poll.closed ? 'Results' : 'Voting open'}
            </span>
            <button
              type="button"
              onClick={() => (role === 'teacher' ? closePoll() : setPoll(null))}
              className="rounded bg-white/10 px-2 py-0.5 text-[11px] font-bold hover:bg-white/20"
            >
              Close
            </button>
          </div>
          <p className="mb-2.5 text-sm font-semibold text-white">{poll.question}</p>
          {!poll.closed ? (
            <div className="space-y-1.5">
              {poll.options.map((opt, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={poll.myVote !== null}
                  onClick={() => votePoll(i)}
                  className={`flex w-full items-center justify-between rounded-xl border px-3 py-1.5 text-left text-xs font-semibold ${
                    poll.myVote === i
                      ? 'border-emerald-400 bg-emerald-950/70 text-emerald-100'
                      : 'border-slate-600 bg-slate-800 text-slate-100 hover:bg-slate-700 disabled:opacity-60'
                  }`}
                >
                  <span>{opt}</span>
                  {poll.myVote === i && <Check className="h-3.5 w-3.5 text-emerald-300" />}
                </button>
              ))}
              {role === 'teacher' && (
                <button
                  type="button"
                  onClick={endPollShowResults}
                  className="mt-1 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-violet-500"
                >
                  End Poll &amp; Show Results
                </button>
              )}
              {poll.myVote !== null && role !== 'teacher' && (
                <p className="text-[11px] text-slate-400">Vote recorded — waiting for the host to show results.</p>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {poll.options.map((opt, i) => {
                const count = poll.counts?.[i] ?? 0;
                const total = (poll.counts ?? []).reduce((a, b) => a + b, 0);
                const pct = total > 0 ? Math.round((count / total) * 100) : 0;
                return (
                  <div key={i}>
                    <div className="mb-0.5 flex items-center justify-between text-[11px] text-slate-200">
                      <span>{opt}</span>
                      <span className="font-mono tabular-nums">{pct}% ({count})</span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-700">
                      <div className="h-2 rounded-full bg-violet-500" style={{width: `${pct}%`}} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Live captions bar */}
      {captionsOn && captionLine && (
        <div className="pointer-events-none mb-2 flex justify-center">
          <p
            className={`max-w-3xl rounded-lg bg-black/85 px-3 py-1.5 text-center font-semibold text-white ${
              captionLarge ? 'text-lg' : 'text-sm'
            }`}
          >
            <span className="text-sky-300">{captionLine.name}: </span>
            {captionLine.text}
          </p>
        </div>
      )}

      {/* Someone is sharing but shared view was turned off in Settings */}
      {!sharing && remoteScreenPeerId && !shareViewOpen && (
        <button
          type="button"
          onClick={() => setShareViewOpen(true)}
          className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/60 bg-sky-950/70 px-3 py-2 text-xs font-bold text-sky-100 hover:bg-sky-900/70"
        >
          <MonitorUp className="h-4 w-4 text-emerald-300" />
          <span>{participantName(remoteScreenPeerId)} is sharing their screen — click to view</span>
        </button>
      )}

      {/* ============ Zoom-style bottom toolbar ============ */}
      <div className="relative mt-1">
        {menuOpen && (
          <div className="absolute inset-x-0 bottom-full z-30 flex justify-center pb-2">
            <div className="w-full max-w-md rounded-2xl border border-slate-600 bg-slate-900 p-3 text-xs text-slate-100 shadow-2xl">
              {menuOpen === 'mic' && (
                <div className="space-y-2">
                  <p className="font-bold text-white">Microphone</p>
                  {devices.mics.length === 0 ? (
                    <p className="text-slate-400">No microphones listed yet — click Unmute once to allow access, then reopen this menu.</p>
                  ) : (
                    devices.mics.map((d, i) => (
                      <button
                        key={d.deviceId || i}
                        type="button"
                        onClick={() => setMicDeviceId(d.deviceId)}
                        className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2.5 py-1.5 text-left font-semibold hover:bg-slate-700"
                      >
                        <span>{d.label || `Microphone ${i + 1}`}</span>
                        {micDeviceId === d.deviceId && <Check className="h-3.5 w-3.5 text-emerald-300" />}
                      </button>
                    ))
                  )}
                  <label className="flex items-center justify-between gap-2 pt-1">
                    <span>Echo cancellation (applies on next Unmute)</span>
                    <input type="checkbox" checked={echoOn} onChange={(e) => setEchoOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-2">
                    <span>Noise suppression (applies on next Unmute)</span>
                    <input type="checkbox" checked={noiseOn} onChange={(e) => setNoiseOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(null);
                      setSettingsTab('audio');
                      setSettingsOpen(true);
                    }}
                    className="w-full rounded-lg bg-sky-700 px-2.5 py-1.5 font-bold text-white hover:bg-sky-600"
                  >
                    Audio Settings…
                  </button>
                </div>
              )}
              {menuOpen === 'video' && (
                <div className="space-y-2">
                  <p className="font-bold text-white">Camera</p>
                  {devices.cams.length === 0 ? (
                    <p className="text-slate-400">No cameras listed yet — click Start Video once to allow access, then reopen this menu.</p>
                  ) : (
                    devices.cams.map((d, i) => (
                      <button
                        key={d.deviceId || i}
                        type="button"
                        onClick={() => setCamDeviceId(d.deviceId)}
                        className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2.5 py-1.5 text-left font-semibold hover:bg-slate-700"
                      >
                        <span>{d.label || `Camera ${i + 1}`}</span>
                        {camDeviceId === d.deviceId && <Check className="h-3.5 w-3.5 text-emerald-300" />}
                      </button>
                    ))
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(null);
                      setSettingsTab('video');
                      setSettingsOpen(true);
                    }}
                    className="w-full rounded-lg bg-sky-700 px-2.5 py-1.5 font-bold text-white hover:bg-sky-600"
                  >
                    Video Settings…
                  </button>
                </div>
              )}
              {menuOpen === 'security' && (
                <div className="space-y-2">
                  <p className="font-bold text-white">Security</p>
                  {role === 'teacher' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void toggleMeetingLock()}
                        className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                      >
                        <span className="flex items-center gap-1.5">
                          <Lock className="h-3.5 w-3.5 text-amber-300" />
                          {meetingLockedState ? 'Unlock Meeting' : 'Lock Meeting'}
                        </span>
                        <span className={meetingLockedState ? 'font-bold text-amber-300' : 'text-slate-400'}>
                          {meetingLockedState ? 'Locked' : 'Unlocked'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          muteAllStudents();
                          setMenuOpen(null);
                        }}
                        className="flex w-full items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                      >
                        <MicOff className="h-3.5 w-3.5 text-rose-300" /> Mute All Members
                      </button>
                      <button
                        type="button"
                        onClick={toggleAllowStudentShare}
                        className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                      >
                        <span className="flex items-center gap-1.5">
                          <MonitorUp className="h-3.5 w-3.5 text-emerald-300" /> Member Screen Sharing
                        </span>
                        <span className={allowStudentShare ? 'font-bold text-emerald-300' : 'text-slate-400'}>
                          {allowStudentShare ? 'Allowed' : 'Blocked'}
                        </span>
                      </button>
                      <p className="text-[11px] leading-snug text-slate-400">
                        Teacher laptop screen sharing always works — this switch only controls
                        members/students. Click it to Allow or Block members.
                      </p>
                    </>
                  ) : (
                    <p className="text-slate-300">
                      {meetingLockedState
                        ? 'This meeting is locked by the host — new members cannot join.'
                        : 'This meeting is not locked. Only verified members of this class can join.'}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void copyInviteLink();
                      setMenuOpen(null);
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                  >
                    <Copy className="h-3.5 w-3.5 text-sky-300" /> Copy Invite Link (members only)
                  </button>
                </div>
              )}
              {menuOpen === 'react' && (
                <div className="space-y-2">
                  <p className="font-bold text-white">Reactions</p>
                  <div className="flex flex-wrap gap-1.5">
                    {REACTIONS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          sendReaction(emoji);
                          setMenuOpen(null);
                        }}
                        aria-label={`Send reaction ${emoji}`}
                        className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-xl hover:bg-slate-700"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                  {role === 'student' && onToggleHand && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleHand();
                        setMenuOpen(null);
                      }}
                      className={`flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 font-bold ${
                        handRaised ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                      }`}
                    >
                      <Hand className="h-4 w-4" /> {handRaised ? 'Lower Hand' : 'Raise Hand'}
                    </button>
                  )}
                </div>
              )}
              {menuOpen === 'more' && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCaptionsOn((v) => !v);
                      setMenuOpen(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                  >
                    <span>Live Captions</span>
                    <span className={captionsOn ? 'font-bold text-emerald-300' : 'text-slate-400'}>{captionsOn ? 'On' : 'Off'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (recording) stopRecording();
                      else startRecording();
                      setMenuOpen(null);
                    }}
                    className="flex w-full items-center justify-between rounded-lg bg-slate-800 px-2.5 py-1.5 font-semibold hover:bg-slate-700"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={`h-2.5 w-2.5 rounded-full ${recording ? 'animate-pulse bg-red-500' : 'bg-slate-500'}`} />
                      {recording ? 'Stop Recording' : 'Record (this device)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(null);
                      setSettingsTab('general');
                      setSettingsOpen(true);
                    }}
                    className="w-full rounded-lg bg-slate-800 px-2.5 py-1.5 text-left font-semibold hover:bg-slate-700"
                  >
                    Rename Myself…
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(null);
                      setSettingsTab('general');
                      setSettingsOpen(true);
                    }}
                    className="flex w-full items-center gap-1.5 rounded-lg bg-sky-700 px-2.5 py-1.5 font-bold text-white hover:bg-sky-600"
                  >
                    <Settings className="h-4 w-4" /> Settings…
                  </button>
                </div>
              )}
              {menuOpen === 'end' && (
                <div className="space-y-1.5">
                  {role === 'teacher' && (
                    <button
                      type="button"
                      disabled={endMeetingDisabled}
                      onClick={() => {
                        setMenuOpen(null);
                        onEndMeetingForAll?.();
                      }}
                      className="w-full rounded-lg bg-red-600 px-2.5 py-1.5 text-left font-bold text-white hover:bg-red-500 disabled:opacity-50"
                    >
                      End Meeting for All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(null);
                      onLeaveMeeting?.();
                    }}
                    className="w-full rounded-lg bg-slate-800 px-2.5 py-1.5 text-left font-bold text-slate-100 hover:bg-slate-700"
                  >
                    Leave Meeting
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-end justify-center gap-1 sm:gap-2">
          {/* Mute */}
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void toggleMic()}
              className="flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
            >
              {micOn ? <Mic className="h-5 w-5 text-emerald-300" /> : <MicOff className="h-5 w-5 text-rose-400" />}
              <span className="text-[11px] font-semibold">{micOn ? 'Mute' : 'Unmute'}</span>
            </button>
            <button
              type="button"
              aria-label="Audio settings"
              onClick={() => setMenuOpen((v) => (v === 'mic' ? null : 'mic'))}
              className="rounded-r-xl px-1 py-1.5 text-slate-300 hover:bg-white/10"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Video */}
          <div className="flex items-end">
            <button
              type="button"
              onClick={() => void toggleVideo()}
              className="flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
            >
              {camOn ? <Video className="h-5 w-5 text-sky-300" /> : <VideoOff className="h-5 w-5 text-rose-400" />}
              <span className="text-[11px] font-semibold">{camOn ? 'Stop Video' : 'Start Video'}</span>
            </button>
            <button
              type="button"
              aria-label="Video settings"
              onClick={() => setMenuOpen((v) => (v === 'video' ? null : 'video'))}
              className="rounded-r-xl px-1 py-1.5 text-slate-300 hover:bg-white/10"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Security */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => (v === 'security' ? null : 'security'))}
            className="relative flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
          >
            <ShieldCheck className="h-5 w-5 text-amber-300" />
            <span className="text-[11px] font-semibold">Security</span>
            {meetingLockedState && <span className="absolute top-1 right-2 h-2 w-2 rounded-full bg-amber-400" />}
          </button>

          {/* Participants */}
          <button
            type="button"
            onClick={() => onOpenParticipants?.()}
            className="relative flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
          >
            <Users className="h-5 w-5" />
            <span className="text-[11px] font-semibold">Participants</span>
            <span className="absolute top-0.5 right-1.5 rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-white">
              {galleryParticipants.length}
            </span>
          </button>

          {/* Chat */}
          <button
            type="button"
            onClick={() => onOpenChat?.()}
            className="relative flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
          >
            <MessageSquare className="h-5 w-5" />
            <span className="text-[11px] font-semibold">Chat</span>
            {unreadChat != null && unreadChat > 0 && (
              <span className="absolute top-0.5 right-1.5 rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                {unreadChat}
              </span>
            )}
          </button>

          {/* Share */}
          <button
            type="button"
            onClick={() => void toggleScreen()}
            className={`flex min-w-[72px] flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 font-bold text-white ${
              sharing ? 'bg-red-600 hover:bg-red-500' : 'bg-green-600 hover:bg-green-500'
            }`}
          >
            <MonitorUp className="h-5 w-5" />
            <span className="text-[11px]">{sharing ? 'Stop Share' : 'Share'}</span>
          </button>

          {/* React */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => (v === 'react' ? null : 'react'))}
            className="flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
          >
            <Smile className="h-5 w-5 text-amber-300" />
            <span className="text-[11px] font-semibold">React</span>
          </button>

          {/* Poll */}
          <button
            type="button"
            onClick={() => {
              if (role === 'teacher') setShowPollCreate(true);
              else showNotice(poll ? 'A poll is open — vote in the poll box above.' : 'Only the host can start a poll.');
            }}
            className="flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
          >
            <BarChart3 className="h-5 w-5 text-violet-300" />
            <span className="text-[11px] font-semibold">Poll</span>
          </button>

          {/* More */}
          <button
            type="button"
            onClick={() => setMenuOpen((v) => (v === 'more' ? null : 'more'))}
            className="flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl px-2.5 py-1.5 text-white hover:bg-white/10"
          >
            <MoreHorizontal className="h-5 w-5" />
            <span className="text-[11px] font-semibold">More</span>
            {recording && <span className="absolute" />}
          </button>

          {/* End / Leave */}
          <div className="flex items-end">
            <button
              type="button"
              disabled={role === 'teacher' && endMeetingDisabled}
              onClick={() => {
                if (role === 'teacher') onEndMeetingForAll?.();
                else onLeaveMeeting?.();
              }}
              className="flex min-w-[64px] flex-col items-center gap-0.5 rounded-xl bg-red-600 px-3 py-1.5 font-bold text-white hover:bg-red-500 disabled:opacity-50"
            >
              <X className="h-5 w-5" />
              <span className="text-[11px]">{role === 'teacher' ? 'End' : 'Leave'}</span>
            </button>
            <button
              type="button"
              aria-label="End meeting options"
              onClick={() => setMenuOpen((v) => (v === 'end' ? null : 'end'))}
              className="rounded-r-xl bg-red-600 px-1 py-1.5 text-white hover:bg-red-500"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        {recording && (
          <p className="mt-1 flex items-center justify-center gap-1.5 text-center text-[11px] font-bold text-red-300">
            <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-red-500" /> Recording on this device…
          </p>
        )}
      </div>

      {/* ============ Settings window (Zoom-style) ============ */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3">
          <div className="flex max-h-[92vh] w-full max-w-3xl overflow-hidden rounded-2xl bg-white text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
            <div className="hidden w-48 shrink-0 flex-col gap-1 border-r border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950 sm:flex">
              <p className="px-2 py-1 font-display text-sm font-bold">Settings</p>
              {(
                [
                  ['general', 'General'],
                  ['audio', 'Audio'],
                  ['video', 'Video'],
                  ['share', 'Share Screen'],
                  ['chat', 'Chat'],
                  ['captions', 'Captions'],
                  ['recording', 'Recording'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSettingsTab(key)}
                  className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                    settingsTab === key
                      ? 'bg-sky-600 text-white'
                      : 'text-slate-700 hover:bg-slate-200 dark:text-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="min-w-0 flex-1 overflow-y-auto p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex flex-wrap gap-1 sm:hidden">
                  {(
                    [
                      ['general', 'General'],
                      ['audio', 'Audio'],
                      ['video', 'Video'],
                      ['share', 'Share'],
                      ['chat', 'Chat'],
                      ['captions', 'Captions'],
                      ['recording', 'Record'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSettingsTab(key)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                        settingsTab === key ? 'bg-sky-600 text-white' : 'bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <span className="hidden text-sm font-bold capitalize sm:block">{settingsTab === 'share' ? 'Share Screen' : settingsTab}</span>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  aria-label="Close settings"
                  className="rounded-lg bg-slate-200 p-1.5 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {settingsTab === 'general' && (
                <div className="space-y-3 text-sm">
                  <div>
                    <label className="mb-1 block text-xs font-bold">My display name in this meeting</label>
                    <div className="flex gap-2">
                      <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-950"
                      />
                      <button type="button" onClick={applyDisplayName} className="shrink-0 rounded-xl bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09598C]">
                        Apply Name
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold">Invite link (only your specific members can join)</label>
                    <div className="flex gap-2">
                      <input
                        readOnly
                        value={inviteUrl || ''}
                        placeholder="Class link is created by the teacher in the Teacher Portal"
                        className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-950"
                      />
                      <button type="button" onClick={() => void copyInviteLink()} className="flex shrink-0 items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500">
                        <Copy className="h-3.5 w-3.5" /> Copy
                      </button>
                    </div>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Meeting lock: <strong>{meetingLockedState ? 'Locked by host' : 'Unlocked'}</strong>. You join muted until you
                    click Unmute. Only roster members verified by the teacher can enter this meeting.
                  </p>
                </div>
              )}

              {settingsTab === 'audio' && (
                <div className="space-y-3 text-sm">
                  <div>
                    <label className="mb-1 block text-xs font-bold">Microphone</label>
                    <select
                      value={micDeviceId}
                      onChange={(e) => setMicDeviceId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-950"
                    >
                      <option value="">Default microphone</option>
                      {devices.mics.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">Device changes apply on the next Unmute.</p>
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-bold">Microphone level {micOn ? '' : '(unmute to test)'}</p>
                    <div className="h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div className="h-full bg-emerald-500 transition-[width]" style={{width: `${micLevel}%`}} />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="button" onClick={playSpeakerTest} className="rounded-xl bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09598C]">
                      Test Speaker (plays 3 notes)
                    </button>
                    <button type="button" onClick={() => void refreshDevices()} className="rounded-xl bg-slate-200 px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-100">
                      Refresh Devices
                    </button>
                    <span className="text-[11px] text-slate-500">
                      Speakers detected: {devices.speakers.length || '—'} · Mics: {devices.mics.length || '—'}
                    </span>
                  </div>
                  <label className="flex items-center justify-between gap-3">
                    <span>Echo cancellation <span className="text-slate-500">(next Unmute)</span></span>
                    <input type="checkbox" checked={echoOn} onChange={(e) => setEchoOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Noise suppression <span className="text-slate-500">(next Unmute)</span></span>
                    <input type="checkbox" checked={noiseOn} onChange={(e) => setNoiseOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Automatically adjust microphone volume <span className="text-slate-500">(next Unmute)</span></span>
                    <input type="checkbox" checked={autoGainOn} onChange={(e) => setAutoGainOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                </div>
              )}

              {settingsTab === 'video' && (
                <div className="space-y-3 text-sm">
                  <div>
                    <label className="mb-1 block text-xs font-bold">Camera</label>
                    <select
                      value={camDeviceId}
                      onChange={(e) => setCamDeviceId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-950"
                    >
                      <option value="">Default camera</option>
                      {devices.cams.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `Camera ${i + 1}`}
                        </option>
                      ))}
                    </select>
                    <p className="mt-1 text-[11px] text-slate-500">Camera changes apply on the next Start Video.</p>
                  </div>
                  <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-slate-950">
                    {camStream ? (
                      <VideoTile stream={camStream} mirror={mirrorSelf} muted className="absolute inset-0 h-full w-full object-cover" />
                    ) : (
                      <span className="text-xs text-slate-400">Camera preview — click Start Video to see yourself</span>
                    )}
                  </div>
                  <label className="flex items-center justify-between gap-3">
                    <span>Mirror my video (self-view only)</span>
                    <input type="checkbox" checked={mirrorSelf} onChange={(e) => setMirrorSelf(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Low-bandwidth video (320p, next Start Video)</span>
                    <input type="checkbox" checked={lowBandwidth} onChange={(e) => setLowBandwidth(e.target.checked)} className="h-4 w-4" />
                  </label>
                </div>
              )}

              {settingsTab === 'share' && (
                <div className="space-y-3 text-sm">
                  <label className="flex items-center justify-between gap-3">
                    <span>
                      Share computer/tab sound <span className="text-slate-500">(members hear the shared audio)</span>
                    </span>
                    <input type="checkbox" checked={shareSoundOn} onChange={(e) => setShareSoundOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Optimize for video clip (30 fps shared screen)</span>
                    <input type="checkbox" checked={shareOptimizeVideo} onChange={(e) => setShareOptimizeVideo(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>When someone shares, automatically switch to the shared screen</span>
                    <input
                      type="checkbox"
                      checked={autoShowShare}
                      onChange={(e) => {
                        setAutoShowShare(e.target.checked);
                        setShareViewOpen(e.target.checked);
                      }}
                      className="h-4 w-4"
                    />
                  </label>
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    In the screen picker, tick “Share tab audio” when sharing a tab with sound/video. Your microphone stays
                    separate — keep it unmuted so members hear your voice and the shared sound together, like Zoom.
                  </p>
                </div>
              )}

              {settingsTab === 'chat' && (
                <div className="space-y-3 text-sm">
                  {role === 'teacher' ? (
                    <label className="flex items-center justify-between gap-3">
                      <span>Allow members to chat in the Comment Box</span>
                      <input
                        type="checkbox"
                        checked={chatAllowed}
                        onChange={(e) => {
                          setChatAllowed(e.target.checked);
                          onChatPolicyChange?.(e.target.checked);
                          sendSignal({to: '*', kind: 'control', signalKind: 'chat-policy', payload: {enabled: e.target.checked}});
                        }}
                        className="h-4 w-4"
                      />
                    </label>
                  ) : (
                    <p className="text-slate-600 dark:text-slate-300">
                      Chat is currently <strong>{chatAllowed ? 'on' : 'turned off by the host'}</strong>.
                    </p>
                  )}
                  <p className="text-[11px] text-slate-500">Meeting chat stays inside this verified-members classroom only.</p>
                </div>
              )}

              {settingsTab === 'captions' && (
                <div className="space-y-3 text-sm">
                  <label className="flex items-center justify-between gap-3">
                    <span>Show live captions of speech</span>
                    <input type="checkbox" checked={captionsOn} onChange={(e) => setCaptionsOn(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <label className="flex items-center justify-between gap-3">
                    <span>Large caption text</span>
                    <input type="checkbox" checked={captionLarge} onChange={(e) => setCaptionLarge(e.target.checked)} className="h-4 w-4" />
                  </label>
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Captions are created on your device from your microphone and shared as text with members who also enable
                    captions. Best in Chrome/Edge. Unmute your mic while captions are on.
                  </p>
                </div>
              )}

              {settingsTab === 'recording' && (
                <div className="space-y-3 text-sm">
                  <p className="flex items-center gap-2 text-xs">
                    <span className={`h-2.5 w-2.5 rounded-full ${recording ? 'animate-pulse bg-red-500' : 'bg-slate-400'}`} />
                    <span>{recording ? 'Recording now on this device…' : 'Not recording'}</span>
                  </p>
                  {recording ? (
                    <button type="button" onClick={stopRecording} className="rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500">
                      Stop Recording &amp; Download
                    </button>
                  ) : (
                    <button type="button" onClick={startRecording} className="rounded-xl bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09598C]">
                      Start Recording (this device)
                    </button>
                  )}
                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Recording: your shared screen (or camera) plus your microphone sound downloads as a .webm file on
                    this device when you stop, and is also uploaded to SkillForge so it is attached to the teacher
                    report email and available from the recording link in that email.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============ Create poll modal (host) ============ */}
      {showPollCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3">
          <div className="w-full max-w-md rounded-2xl bg-white p-4 text-slate-900 shadow-2xl dark:bg-slate-900 dark:text-slate-100">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 font-display text-base font-bold">
                <BarChart3 className="h-5 w-5 text-violet-600" /> Create Poll
              </h3>
              <button type="button" onClick={() => setShowPollCreate(false)} aria-label="Close poll creator" className="rounded-lg bg-slate-200 p-1.5 hover:bg-slate-300 dark:bg-slate-800">
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="mb-1 block text-xs font-bold">Question</label>
            <input
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Type your poll question…"
              className="mb-3 w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-950"
            />
            <label className="mb-1 block text-xs font-bold">Options</label>
            <div className="mb-3 space-y-1.5">
              {pollOptions.map((opt, i) => (
                <div key={i} className="flex gap-1.5">
                  <input
                    value={opt}
                    onChange={(e) =>
                      setPollOptions((prev) => prev.map((o, j) => (j === i ? e.target.value : o)))
                    }
                    placeholder={`Option ${i + 1}`}
                    className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm dark:border-slate-600 dark:bg-slate-950"
                  />
                  <button
                    type="button"
                    disabled={pollOptions.length <= 2}
                    onClick={() => setPollOptions((prev) => prev.filter((_, j) => j !== i))}
                    className="shrink-0 rounded-xl bg-slate-200 px-2 text-xs font-bold hover:bg-slate-300 disabled:opacity-40 dark:bg-slate-800"
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>
            {pollOptions.length < 4 && (
              <button
                type="button"
                onClick={() => setPollOptions((prev) => [...prev, ''])}
                className="mb-3 rounded-lg bg-slate-200 px-2.5 py-1 text-xs font-bold hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                + Add Option
              </button>
            )}
            <div className="flex gap-2">
              <button type="button" onClick={launchPoll} className="flex-1 rounded-xl bg-violet-600 px-3 py-2 text-sm font-bold text-white hover:bg-violet-500">
                Launch Poll
              </button>
              <button type="button" onClick={() => setShowPollCreate(false)} className="rounded-xl bg-slate-200 px-3 py-2 text-sm font-bold hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
