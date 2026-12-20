import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Film,
  Hand,
  HelpCircle,
  ImagePlus,
  LayoutGrid,
  LogOut,
  Mail,
  Maximize2,
  Megaphone,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PenTool,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Wifi,
  X,
} from 'lucide-react';
import type {
  AttendanceEntry,
  ClassChatMessage,
  MeetingWorkflowStage,
  MeetingWorkflowState,
  PublicClassInfo,
  RosterStudent,
  SessionFeedData,
  SessionFeedParticipant,
  SharedScreenState,
  TeacherEmailReport,
  TeacherSessionData,
} from '../types';
import {getDeviceIdentity} from '../utils/deviceLock';
import {SendGmailReportModal} from './SendGmailReportModal';
import {
  RealMediaRoom,
  type RealMediaControls,
  type RealMediaState,
  type SignalMessage,
} from './RealMediaRoom';

interface ClassroomSessionProps {
  role: 'student' | 'teacher';
  classInfo: PublicClassInfo;
  student?: RosterStudent;
  studentToken?: string;
  attendanceEntry?: AttendanceEntry;
  teacherSession?: TeacherSessionData;
  onLeave: (reason?: string) => void;
}

function getInitials(name: string, fallback = 'SF'): string {
  const parts = name
    .split(' ')
    .filter((part) => part && !part.includes('.'))
    .map((part) => part[0]);
  const joined = parts.join('').slice(0, 2).toUpperCase();
  return joined || name.slice(0, 2).toUpperCase() || fallback;
}

const WORKFLOW_STEPS: Array<{
  stage: MeetingWorkflowStage;
  shortTitle: string;
  fullTitle: string;
  bullets: [string, string, string];
}> = [
  {
    stage: 1,
    shortTitle: 'Join & A/V',
    fullTitle: 'Join & Audio/Video Check',
    bullets: [
      'Connect 2-3 mins early',
      'Check mic, camera & wifi',
      'Mute microphone upon entry',
    ],
  },
  {
    stage: 2,
    shortTitle: 'Welcome & Roll Call',
    fullTitle: 'Welcome & Roll Call',
    bullets: [
      'Host welcomes everyone',
      'Brief attendance check',
      'Set ground rules & etiquette',
    ],
  },
  {
    stage: 3,
    shortTitle: 'Agenda & Objectives',
    fullTitle: 'Agenda & Objectives',
    bullets: [
      'Review meeting schedule',
      'Share learning objectives',
      'Outline expected outcomes',
    ],
  },
  {
    stage: 4,
    shortTitle: 'Updates & Breakouts',
    fullTitle: 'Updates & Breakout Rooms',
    bullets: [
      'Key class announcements',
      'Small group breakout sessions',
      'Collaborative activities',
    ],
  },
  {
    stage: 5,
    shortTitle: 'Open Q&A & Chat',
    fullTitle: 'Open Q&A & Chat Review',
    bullets: [
      'Answer student questions',
      'Review chat queries',
      'Share insights & feedback',
    ],
  },
  {
    stage: 6,
    shortTitle: 'Action Items & Sign-off',
    fullTitle: 'Action Items & Sign-off',
    bullets: [
      'Note homework & next steps',
      'Share recording/materials',
      'Final wrap-up & goodbye',
    ],
  },
];

function createInitialWorkflowState(
  classInfo: PublicClassInfo,
  timestamp: string,
): MeetingWorkflowState {
  return {
    currentStage: 1,
    welcomeNote: `Welcome to ${classInfo.subject} with ${classInfo.teacherName}. Connect 2–3 mins early and keep your mic muted upon entry.`,
    groundRules:
      'Keep microphone muted unless speaking · Use Raise Hand or Tag as Doubt in Chat · Stay on camera when requested for roll call.',
    agendaSchedule:
      '1. Join & A/V Check · 2. Welcome & Roll Call · 3. Core Lesson · 4. Group Breakouts · 5. Open Q&A · 6. Action Items',
    learningObjectives: `Master core concepts of ${classInfo.subject} and verify practical understanding through group exercises.`,
    expectedOutcomes:
      'Complete live attendance roll call, collaborate in breakout groups, resolve open doubts, and note homework.',
    announcements:
      'Ensure your audio, camera, and Wi-Fi are checked. Post questions anytime using the Tag as Doubt button.',
    breakoutActivity:
      'Discuss the topic prompt with your breakout group and post one summary insight or doubt back in the main chat.',
    breakoutRooms: [],
    homeworkNextSteps: `Review today's ${classInfo.subject} notes and complete the follow-up practice task before the next session.`,
    materialsLink: '',
    updatedAt: timestamp,
  };
}

export function ClassroomSession({
  role,
  classInfo,
  student,
  studentToken,
  attendanceEntry,
  teacherSession,
  onLeave,
}: ClassroomSessionProps) {
  const [micOn, setMicOn] = useState(false);
  const [videoOn, setVideoOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(Boolean(attendanceEntry?.handRaised));
  const [stageLayout, setStageLayout] = useState<'gallery' | 'speaker'>('gallery');
  const [spotlightId, setSpotlightId] = useState<string | null>(null);
  const [participantFilter, setParticipantFilter] = useState('');
  const [showLeftParticipants, setShowLeftParticipants] = useState(false);

  const [activeTab, setActiveTab] = useState<'chat' | 'participants'>('chat');
  const [chatFilter, setChatFilter] = useState<'all' | 'doubts'>('all');
  const [isDoubtMode, setIsDoubtMode] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatError, setChatError] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [classEnded, setClassEnded] = useState(classInfo.status === 'ended');
  const [totalEnrolled, setTotalEnrolled] = useState(classInfo.studentCount);
  const [isEndingClass, setIsEndingClass] = useState(false);
  const [endReport, setEndReport] = useState<TeacherEmailReport | null>(null);
  const [showGmailModal, setShowGmailModal] = useState(false);

  const selfId = role === 'teacher' ? 'teacher' : (student?.id ?? 'student');
  const selfName =
    role === 'teacher'
      ? (teacherSession?.teacherName ?? classInfo.teacherName)
      : (student?.name ?? 'Verified Student');
  const selfEmail =
    role === 'teacher'
      ? (teacherSession?.teacherEmail ?? classInfo.teacherEmail)
      : (student?.email ?? '');
  const joinedTimestamp = attendanceEntry?.verifiedAt ?? new Date().toISOString();

  const [workflow, setWorkflow] = useState<MeetingWorkflowState>(() =>
    createInitialWorkflowState(classInfo, joinedTimestamp),
  );
  const [viewedStage, setViewedStage] = useState<MeetingWorkflowStage>(1);
  const [showWorkflowDetails, setShowWorkflowDetails] = useState(true);
  const [workflowDraft, setWorkflowDraft] = useState<MeetingWorkflowState>(() =>
    createInitialWorkflowState(classInfo, joinedTimestamp),
  );
  const [isEditingWorkflow, setIsEditingWorkflow] = useState(false);
  const [isSavingWorkflow, setIsSavingWorkflow] = useState(false);
  const [breakoutRoomCount, setBreakoutRoomCount] = useState(4);
  const [isAssigningBreakouts, setIsAssigningBreakouts] = useState(false);
  const [avCheckStatus, setAvCheckStatus] = useState<{
    checkedAt?: string;
    micLabel: string;
    camLabel: string;
    wifiMs: number | null;
    online: boolean;
  }>({
    micLabel: 'Muted upon entry',
    camLabel: 'Camera idle',
    wifiMs: null,
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
  });
  const lastSyncedStageRef = useRef<MeetingWorkflowStage>(1);
  const isEditingWorkflowRef = useRef(false);
  isEditingWorkflowRef.current = isEditingWorkflow;

  const [messages, setMessages] = useState<ClassChatMessage[]>(() => [
    {
      id: 'msg-welcome',
      senderId: 'teacher',
      senderName: classInfo.teacherName,
      senderEmail: classInfo.teacherEmail,
      senderRole: 'teacher',
      text: `Welcome to ${classInfo.subject}. Your attendance and identity verification are recorded.`,
      sentAt: joinedTimestamp,
    },
  ]);

  // Chat/Members panel is a floating overlay (hidden by default), opened
  // from the Zoom toolbar Chat / Participants buttons — like Zoom.
  const [showSidePanel, setShowSidePanel] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const prevMsgCountRef = useRef(messages.length);
  useEffect(() => {
    if (showSidePanel && activeTab === 'chat') setUnreadChat(0);
  }, [showSidePanel, activeTab]);
  useEffect(() => {
    const prev = prevMsgCountRef.current;
    if (messages.length > prev && !(showSidePanel && activeTab === 'chat')) {
      setUnreadChat((c) => c + (messages.length - prev));
    }
    prevMsgCountRef.current = messages.length;
  }, [messages.length, showSidePanel, activeTab]);

  const [participants, setParticipants] = useState<SessionFeedParticipant[]>(() => {
    const base: SessionFeedParticipant[] = [
      {
        id: 'teacher',
        name: classInfo.teacherName,
        email: classInfo.teacherEmail,
        role: 'teacher',
        joinedAt: joinedTimestamp,
        active: true,
      },
    ];
    if (role === 'student' && student) {
      base.push({
        id: student.id,
        name: student.name,
        email: student.email,
        role: 'student',
        joinedAt: joinedTimestamp,
        active: true,
      });
    }
    return base;
  });

  const [remoteScreenShare, setRemoteScreenShare] = useState<SharedScreenState | null>(null);
  const [shareStudioOpen, setShareStudioOpen] = useState(false);
  const [shareStudioMode, setShareStudioMode] = useState<'whiteboard' | 'slide' | 'notes'>(
    'whiteboard',
  );
  const [shareNotesTitle, setShareNotesTitle] = useState(`${classInfo.subject} — Live Board`);
  const [shareNotesText, setShareNotesText] = useState('');
  const [shareSlidePreview, setShareSlidePreview] = useState<string | null>(null);
  const [shareSlideTitle, setShareSlideTitle] = useState('Shared Slide');
  const [penColor, setPenColor] = useState('#0B6BA8');
  const [isIframeBlockedShare, setIsIframeBlockedShare] = useState(false);

  const cameraVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const attachLocalVideoEl = useCallback((el: HTMLVideoElement | null) => {
    if (el) {
      cameraVideoRef.current = el;
      if (cameraStreamRef.current && el.srcObject !== cameraStreamRef.current) {
        el.srcObject = cameraStreamRef.current;
      }
    }
  }, []);
  const cameraSamplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const screenVideoRef = useRef<HTMLVideoElement | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const attachScreenVideoEl = useCallback((el: HTMLVideoElement | null) => {
    if (el) {
      screenVideoRef.current = el;
      if (screenStreamRef.current && el.srcObject !== screenStreamRef.current) {
        el.srcObject = screenStreamRef.current;
      }
    }
  }, []);
  const screenRelayTimerRef = useRef<number | null>(null);
  const screenSamplerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const whiteboardCanvasRef = useRef<HTMLCanvasElement>(null);
  const whiteboardInitializedRef = useRef(false);
  const isDrawingRef = useRef(false);
  const lastPointRef = useRef<{x: number; y: number} | null>(null);
  const whiteboardBroadcastTimerRef = useRef<number | null>(null);
  const lastRemoteShareActiveRef = useRef(false);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  // Real WebRTC media (RealMediaRoom) signalling rides on this same
  // authenticated class WebSocket: teacher token, or roster student
  // token + device lock. Outsiders with only the link cannot signal.
  const signalHandlerRef = useRef<((msg: SignalMessage) => void) | null>(null);
  const realMediaControlsRef = useRef<RealMediaControls | null>(null);
  const registerSignalHandler = useCallback((handler: (msg: SignalMessage) => void) => {
    signalHandlerRef.current = handler;
  }, []);
  const sendSignal = useCallback(
    (msg: {to: string; kind: string; signalKind: string; payload?: unknown}) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({type: 'signal', ...msg}));
        } catch {
          // WS reconnect will re-announce media readiness
        }
      }
    },
    [],
  );
  const [wsConnected, setWsConnected] = useState(false);
  const [meetingLocked, setMeetingLocked] = useState(false);
  const [chatEnabledByHost, setChatEnabledByHost] = useState(true);
  const [liveConnectedCount, setLiveConnectedCount] = useState(1);

  const stopCamera = () => {
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    if (cameraVideoRef.current) {
      cameraVideoRef.current.srcObject = null;
    }
  };

  const stopScreenShare = () => {
    if (screenRelayTimerRef.current !== null) {
      window.clearInterval(screenRelayTimerRef.current);
      screenRelayTimerRef.current = null;
    }
    if (whiteboardBroadcastTimerRef.current !== null) {
      window.clearTimeout(whiteboardBroadcastTimerRef.current);
      whiteboardBroadcastTimerRef.current = null;
    }
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
    }
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
    }
  };

  const activeAuthToken =
    role === 'teacher' ? teacherSession?.teacherToken : studentToken;

  const buildAuthHeaders = useCallback(
    (includeJson = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJson) {
        headers['Content-Type'] = 'application/json';
      }
      if (activeAuthToken) {
        headers.Authorization = `Bearer ${activeAuthToken}`;
      }
      if (role === 'student') {
        headers['X-Device-Id'] = getDeviceIdentity().deviceId;
      }
      return headers;
    },
    [activeAuthToken, role],
  );

  const applySessionFeedData = useCallback(
    (data: SessionFeedData) => {
      if (Array.isArray(data.chatMessages)) {
        setMessages((prev) => {
          // Idempotent merge/replace keyed by message id
          if (prev.length === data.chatMessages.length && prev[prev.length - 1]?.id === data.chatMessages[data.chatMessages.length - 1]?.id) {
            return data.chatMessages;
          }
          const seen = new Set<string>();
          return data.chatMessages.filter((m) => {
            if (seen.has(m.id)) return false;
            seen.add(m.id);
            return true;
          });
        });
      }
      if (Array.isArray(data.participants)) {
        setParticipants(data.participants);
      }
      if (typeof data.totalEnrolled === 'number') {
        setTotalEnrolled(data.totalEnrolled);
      }
      if (typeof data.liveConnectedCount === 'number') {
        setLiveConnectedCount(Math.max(1, data.liveConnectedCount));
      }
      if (data.workflow) {
        setWorkflow(data.workflow);
        if (!isEditingWorkflowRef.current) {
          setWorkflowDraft(data.workflow);
        }
        if (data.workflow.currentStage !== lastSyncedStageRef.current) {
          lastSyncedStageRef.current = data.workflow.currentStage;
          setViewedStage(data.workflow.currentStage);
        }
      }
      const nextShare = data.screenShare ?? null;
      setRemoteScreenShare(nextShare);
      if (typeof data.meetingLocked === 'boolean') {
        setMeetingLocked(data.meetingLocked);
      }
      const isNowActive = Boolean(nextShare?.active);
      if (isNowActive && !lastRemoteShareActiveRef.current) {
        setStageLayout('speaker');
      }
      lastRemoteShareActiveRef.current = isNowActive;
      setClassEnded(data.status === 'ended');
    },
    [],
  );

  const fetchSessionFeed = useCallback(async () => {
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classInfo.id)}/session-feed`,
        {headers: buildAuthHeaders(false)},
      );
      if (res.status === 401 || res.status === 403) {
        let reason =
          'Your session disconnected because your access was removed, your device lock was reset, or you signed in on another tab.';
        try {
          const errBody = (await res.json()) as {error?: string};
          if (errBody?.error) {
            reason = errBody.error;
          }
        } catch {
          // Use fallback disconnect explanation
        }
        stopCamera();
        stopScreenShare();
        onLeave(reason);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as SessionFeedData;
      applySessionFeedData(data);
    } catch {
      // Ignore transient poll errors
    }
  }, [classInfo.id, buildAuthHeaders, applySessionFeedData, onLeave]);

  const isShareActive = screenSharing || Boolean(remoteScreenShare?.active);

  const pushPresenceToServer = useCallback(
    async (payload: {videoOn: boolean; micOn: boolean; cameraFrame?: string | null}) => {
      if (!activeAuthToken || classEnded) return;
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({type: 'presence', ...payload}));
          return;
        } catch {
          // Fall back to HTTP POST below
        }
      }
      try {
        await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/presence`, {
          method: 'POST',
          headers: buildAuthHeaders(true),
          body: JSON.stringify(payload),
        });
      } catch {
        // Ignore transient presence publish errors
      }
    },
    [activeAuthToken, buildAuthHeaders, classInfo.id, classEnded],
  );

  const captureAndRelayCameraFrame = useCallback(
    (currentMicOn: boolean) => {
      const videoEl = cameraVideoRef.current;
      if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
        return;
      }
      if (!cameraSamplerCanvasRef.current) {
        cameraSamplerCanvasRef.current = document.createElement('canvas');
      }
      const canvas = cameraSamplerCanvasRef.current;
      const maxW = 320;
      const scale = Math.min(1, maxW / videoEl.videoWidth);
      canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.55);
      void pushPresenceToServer({
        videoOn: true,
        micOn: currentMicOn,
        cameraFrame: dataUrl,
      });
    },
    [pushPresenceToServer],
  );

  // Real-time WebSocket room subscription for high-concurrency classrooms
  useEffect(() => {
    if (!activeAuthToken) return;
    let disposed = false;
    let retryTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
      if (disposed) return;
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        classId: classInfo.id,
        token: activeAuthToken,
      });
      // Both teacher and student sockets carry the device identity
      // (one-device rule is enforced server-side for both roles).
      params.set('deviceId', getDeviceIdentity().deviceId);

      const ws = new WebSocket(`${wsProto}//${window.location.host}/ws?${params.toString()}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) {
          ws.close();
          return;
        }
        attempt = 0;
        setWsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type?: string;
            feed?: SessionFeedData;
            message?: ClassChatMessage;
            studentId?: string;
            handRaised?: boolean;
            workflow?: MeetingWorkflowState;
            screenShare?: SharedScreenState | null;
            from?: string;
            to?: string;
            kind?: string;
            signalKind?: string;
            payload?: unknown;
            role?: string;
            locked?: boolean;
          };
          if (payload.type === 'room:feed' && payload.feed) {
            applySessionFeedData(payload.feed);
          } else if (payload.type === 'chat:new' && payload.message) {
            const incoming = payload.message;
            setMessages((prev) =>
              prev.some((m) => m.id === incoming.id) ? prev : [...prev.slice(-249), incoming],
            );
          } else if (payload.type === 'chat:resolved' && payload.message) {
            const updated = payload.message;
            setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          } else if (payload.type === 'hand:updated' && payload.studentId) {
            const raised = Boolean(payload.handRaised);
            setParticipants((prev) =>
              prev.map((p) => (p.id === payload.studentId ? {...p, handRaised: raised} : p)),
            );
            if (payload.studentId === selfId) {
              setHandRaised(raised);
            }
          } else if (payload.type === 'workflow:updated' && payload.workflow) {
            const nextWf = payload.workflow;
            setWorkflow(nextWf);
            if (!isEditingWorkflowRef.current) {
              setWorkflowDraft(nextWf);
            }
            if (nextWf.currentStage !== lastSyncedStageRef.current) {
              lastSyncedStageRef.current = nextWf.currentStage;
              setViewedStage(nextWf.currentStage);
            }
          } else if (payload.type === 'meeting:lock') {
            setMeetingLocked(Boolean(payload.locked));
          } else if (payload.type === 'signal') {
            signalHandlerRef.current?.(payload);
          } else if (payload.type === 'screen:updated') {
            const nextShare = payload.screenShare ?? null;
            setRemoteScreenShare(nextShare);
            const isNowActive = Boolean(nextShare?.active);
            if (isNowActive && !lastRemoteShareActiveRef.current) {
              setStageLayout('speaker');
            }
            lastRemoteShareActiveRef.current = isNowActive;
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = (event) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        setWsConnected(false);
        if (disposed) return;
        if (event.code === 4403 || event.code === 4410) {
          stopCamera();
          stopScreenShare();
          onLeave(
            event.code === 4410
              ? 'This class expired or was closed by the host.'
              : 'Your session disconnected because access was revoked.',
          );
          return;
        }
        const delayMs = Math.min(8000, 1000 * 2 ** Math.min(3, attempt));
        attempt += 1;
        retryTimer = window.setTimeout(connect, delayMs);
      };

      ws.onerror = () => {
        // Trigger clean close -> reconnect path
        if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
          ws.close();
        }
      };
    };

    connect();

    return () => {
      disposed = true;
      setWsConnected(false);
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [activeAuthToken, classInfo.id, role, applySessionFeedData, onLeave]);

  // Initial hydrate + slow fallback REST sync only if WebSocket is unavailable
  useEffect(() => {
    void fetchSessionFeed();
    if (wsConnected) return;
    const timer = window.setInterval(
      () => {
        void fetchSessionFeed();
      },
      isShareActive ? 3000 : 8000,
    );
    return () => {
      window.clearInterval(timer);
    };
  }, [fetchSessionFeed, wsConnected, isShareActive]);

  // Real camera/mic/screen are started by the member via RealMediaRoom
  // (Start Video / Unmute / Share Screen), exactly like Zoom — no silent
  // auto-grab on join. The stream is handed back via onLocalCameraStream
  // into cameraStreamRef so the tiles below keep showing this member.

  useEffect(() => {
    if (!videoOn || classEnded) {
      void pushPresenceToServer({videoOn: false, micOn, cameraFrame: null});
      return;
    }
    const initTimer = window.setTimeout(() => {
      captureAndRelayCameraFrame(micOn);
    }, 300);
    const intervalId = window.setInterval(() => {
      captureAndRelayCameraFrame(micOn);
    }, 1000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalId);
    };
  }, [videoOn, micOn, classEnded, captureAndRelayCameraFrame, pushPresenceToServer]);

  useEffect(() => {
    if (videoOn && cameraVideoRef.current && cameraStreamRef.current) {
      cameraVideoRef.current.srcObject = cameraStreamRef.current;
    }
  }, [videoOn, stageLayout, spotlightId]);

  useEffect(() => {
    if (screenSharing && screenVideoRef.current && screenStreamRef.current) {
      screenVideoRef.current.srcObject = screenStreamRef.current;
    }
  }, [screenSharing, stageLayout]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
  }, [messages.length]);

  const handleToggleVideo = async () => {
    setMediaNotice('');
    // Real WebRTC camera (Zoom-style) when RealMediaRoom is mounted
    if (realMediaControlsRef.current) {
      await realMediaControlsRef.current.toggleVideo();
      return;
    }
    if (videoOn) {
      stopCamera();
      setVideoOn(false);
      void pushPresenceToServer({videoOn: false, micOn, cameraFrame: null});
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNotice('Camera device is unavailable in this browser.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {facingMode: 'user', width: 320, height: 240},
      });
      cameraStreamRef.current = stream;
      if (cameraVideoRef.current) {
        cameraVideoRef.current.srcObject = stream;
      }
      setVideoOn(true);
    } catch {
      setMediaNotice('Camera permission unavailable; showing verified profile tile.');
      setVideoOn(false);
    }
  };

  const handleToggleMic = async () => {
    setMediaNotice('');
    // Real WebRTC microphone (Zoom-style) when RealMediaRoom is mounted
    if (realMediaControlsRef.current) {
      await realMediaControlsRef.current.toggleMic();
      return;
    }
    if (micOn) {
      setMicOn(false);
      void pushPresenceToServer({videoOn, micOn: false});
      return;
    }

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const audioStream = await navigator.mediaDevices.getUserMedia({audio: true});
        audioStream.getTracks().forEach((track) => track.stop());
      }
      setMicOn(true);
      void pushPresenceToServer({videoOn, micOn: true});
    } catch {
      setMicOn(true);
      void pushPresenceToServer({videoOn, micOn: true});
    }
  };

  const pushScreenShareToServer = useCallback(
    async (payload: {
      active: boolean;
      mode?: 'screen' | 'whiteboard' | 'slide' | 'notes';
      title?: string;
      imageDataUrl?: string;
      notesText?: string;
    }) => {
      try {
        const res = await fetch(
          `/api/classes/${encodeURIComponent(classInfo.id)}/screen-share`,
          {
            method: 'POST',
            headers: buildAuthHeaders(true),
            body: JSON.stringify(payload),
          },
        );
        if (res.ok) {
          const data = await res.json();
          setRemoteScreenShare(data.screenShare ?? null);
        }
      } catch {
        // Ignore transient network errors
      }
    },
    [buildAuthHeaders, classInfo.id],
  );

  const captureAndRelayVideoFrame = useCallback(() => {
    const videoEl = screenVideoRef.current;
    if (!videoEl || videoEl.readyState < 2 || !videoEl.videoWidth || !videoEl.videoHeight) {
      return;
    }
    if (!screenSamplerCanvasRef.current) {
      screenSamplerCanvasRef.current = document.createElement('canvas');
    }
    const canvas = screenSamplerCanvasRef.current;
    const maxW = 960;
    const scale = Math.min(1, maxW / videoEl.videoWidth);
    canvas.width = Math.max(1, Math.round(videoEl.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(videoEl.videoHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(videoEl, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.62);
    void pushScreenShareToServer({
      active: true,
      mode: 'screen',
      title: `${selfName}'s Live Screen`,
      imageDataUrl: dataUrl,
    });
  }, [pushScreenShareToServer, selfName]);

  const stopAllSharing = async () => {
    // Stop the real WebRTC screen stream first (if live), then the legacy
    // snapshot share state, and tell the server sharing has ended.
    try {
      await realMediaControlsRef.current?.stopScreen();
    } catch {
      // ignore - legacy stop below still runs
    }
    stopScreenShare();
    setScreenSharing(false);
    setShareStudioOpen(false);
    whiteboardInitializedRef.current = false;
    setMediaNotice('');
    await pushScreenShareToServer({active: false});
  };

  const startNativeScreenShare = async () => {
    setMediaNotice('');
    setIsIframeBlockedShare(false);

    // Real Zoom-style live screen stream (WebRTC) when RealMediaRoom is mounted.
    // Viewers see smooth live video, not periodic JPEG snapshots.
    if (realMediaControlsRef.current) {
      setShareStudioOpen(false);
      setStageLayout('speaker');
      await realMediaControlsRef.current.toggleScreen();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setIsIframeBlockedShare(true);
      setShareStudioOpen(true);
      setStageLayout('speaker');
      setMediaNotice(
        'Native OS screen capture is unavailable in this browser/webview. Use Whiteboard, Slide Share, or Live Notes below.',
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({video: true});
      screenStreamRef.current = stream;
      setShareStudioOpen(false);
      setScreenSharing(true);
      setStageLayout('speaker');
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
      }
      window.setTimeout(() => {
        captureAndRelayVideoFrame();
      }, 350);
      screenRelayTimerRef.current = window.setInterval(() => {
        captureAndRelayVideoFrame();
      }, 950);
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        void stopAllSharing();
      });
    } catch {
      setIsIframeBlockedShare(true);
      setShareStudioOpen(true);
      setStageLayout('speaker');
      setMediaNotice(
        'Browser or preview iframe blocked OS screen capture. Open this page in a new tab for desktop screen capture, or broadcast Live Whiteboard / Slide / Notes right here.',
      );
    }
  };

  const prevRealScreenSharingRef = useRef(false);
  const handleRealMediaState = useCallback(
    (state: RealMediaState) => {
      setMicOn(state.micOn);
      setVideoOn(state.videoOn);
      setScreenSharing(state.screenSharing);
      if (state.screenSharing && !prevRealScreenSharingRef.current) {
        setStageLayout('speaker');
        void pushScreenShareToServer({
          active: true,
          mode: 'screen',
          title: `${selfName}'s Live Screen`,
        });
      } else if (!state.screenSharing && prevRealScreenSharingRef.current) {
        void pushScreenShareToServer({active: false});
      }
      prevRealScreenSharingRef.current = state.screenSharing;
    },
    [pushScreenShareToServer, selfName],
  );

  const handleRequestMeetingLock = useCallback(
    async (locked: boolean) => {
      try {
        const res = await fetch(
          `/api/classes/${encodeURIComponent(classInfo.id)}/meeting-lock`,
          {
            method: 'POST',
            headers: buildAuthHeaders(true),
            body: JSON.stringify({locked}),
          },
        );
        if (res.ok) {
          setMeetingLocked(locked);
          return true;
        }
      } catch {
        // fall through
      }
      return false;
    },
    [buildAuthHeaders, classInfo.id],
  );

  const handleOpenChatPanel = () => {
    if (showSidePanel && activeTab === 'chat') {
      setShowSidePanel(false);
    } else {
      setActiveTab('chat');
      setShowSidePanel(true);
    }
  };

  const handleOpenParticipantsPanel = () => {
    if (showSidePanel && activeTab === 'participants') {
      setShowSidePanel(false);
    } else {
      setActiveTab('participants');
      setShowSidePanel(true);
    }
  };

  const handleUploadRecording = useCallback(
    async (blob: Blob) => {
      try {
        const res = await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/recording`, {
          method: 'POST',
          headers: {...buildAuthHeaders(false), 'Content-Type': blob.type || 'video/webm'},
          body: blob,
        });
        return res.ok;
      } catch {
        return false;
      }
    },
    [buildAuthHeaders, classInfo.id],
  );

  const handleToggleScreenShare = async () => {
    if (screenSharing || shareStudioOpen) {
      await stopAllSharing();
      return;
    }
    await startNativeScreenShare();
  };

  // Initialize crisp white canvas once per Whiteboard session so switching tabs preserves drawings
  useEffect(() => {
    if (!shareStudioOpen || shareStudioMode !== 'whiteboard') return;
    if (whiteboardInitializedRef.current) return;
    const canvas = whiteboardCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.strokeRect(0, 0, canvas.width, canvas.height);
    whiteboardInitializedRef.current = true;
  }, [shareStudioOpen, shareStudioMode]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = whiteboardCanvasRef.current;
    if (!canvas) return {x: 0, y: 0};
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const broadcastWhiteboardNow = () => {
    const canvas = whiteboardCanvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    void pushScreenShareToServer({
      active: true,
      mode: 'whiteboard',
      title: `${selfName}'s Live Whiteboard`,
      imageDataUrl: dataUrl,
    });
  };

  const handleWhiteboardPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    lastPointRef.current = getCanvasPoint(e);
  };

  const handleWhiteboardPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !lastPointRef.current) return;
    const canvas = whiteboardCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getCanvasPoint(e);
    ctx.strokeStyle = penColor;
    ctx.lineWidth = penColor === '#FFFFFF' ? 18 : 3.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPointRef.current = pt;
  };

  const handleWhiteboardPointerUp = () => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    lastPointRef.current = null;
    if (whiteboardBroadcastTimerRef.current !== null) {
      window.clearTimeout(whiteboardBroadcastTimerRef.current);
    }
    whiteboardBroadcastTimerRef.current = window.setTimeout(() => {
      broadcastWhiteboardNow();
    }, 350);
  };

  const handleClearWhiteboard = () => {
    const canvas = whiteboardCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    broadcastWhiteboardNow();
  };

  const handleSlideFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const title = file.name.replace(/\.[^.]+$/, '') || 'Shared Slide';
    setShareSlideTitle(title);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 1120;
        const scale = Math.min(1, maxW / img.width);
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.8);
        setShareSlidePreview(compressed);
        void pushScreenShareToServer({
          active: true,
          mode: 'slide',
          title,
          imageDataUrl: compressed,
        });
      };
      img.src = String(reader.result ?? '');
    };
    reader.readAsDataURL(file);
  };

  const handleBroadcastNotes = () => {
    void pushScreenShareToServer({
      active: true,
      mode: 'notes',
      title: shareNotesTitle.trim() || `${selfName}'s Live Notes`,
      notesText: shareNotesText,
    });
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || isSending || classEnded) return;

    setChatError('');
    setIsSending(true);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classInfo.id)}/chat`,
        {
          method: 'POST',
          headers: buildAuthHeaders(true),
          body: JSON.stringify(
            role === 'teacher'
              ? {
                  text: trimmed,
                  messageType: isDoubtMode ? 'doubt' : 'chat',
                }
              : {
                  studentId: student?.id,
                  studentEmail: student?.email,
                  text: trimmed,
                  messageType: isDoubtMode ? 'doubt' : 'chat',
                },
          ),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        setChatError(data?.error || 'Could not send message.');
      } else {
        if (Array.isArray(data.chatMessages)) {
          setMessages(data.chatMessages);
        }
        setChatInput('');
        setIsDoubtMode(false);
      }
    } catch {
      setChatError('Network error while sending message.');
    } finally {
      setIsSending(false);
    }
  };

  const handleToggleResolveDoubt = async (messageId: string, nextResolved: boolean) => {
    if (role !== 'teacher' || !teacherSession?.teacherToken) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classInfo.id)}/chat/${encodeURIComponent(
          messageId,
        )}/resolve`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherSession.teacherToken}`,
          },
          body: JSON.stringify({resolved: nextResolved}),
        },
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.chatMessages)) {
        setMessages(data.chatMessages);
      }
    } catch {
      // Ignore transient errors
    }
  };


  const handleToggleHand = async () => {
    if (classEnded || role !== 'student' || !student) return;
    const nextRaised = !handRaised;
    setHandRaised(nextRaised);
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/hand`, {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify({
          studentId: student.id,
          studentEmail: student.email,
          raised: nextRaised,
        }),
      });
      if (res.ok) {
        void fetchSessionFeed();
      }
    } catch {
      // Keep optimistic toggle; next poll will sync
    }
  };

  const handleTeacherLowerHand = async (targetStudentId: string) => {
    if (role !== 'teacher' || !teacherSession?.teacherToken) return;
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/hand`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherSession.teacherToken}`,
        },
        body: JSON.stringify({
          studentId: targetStudentId,
          raised: false,
        }),
      });
      if (res.ok) {
        void fetchSessionFeed();
      }
    } catch {
      // Ignore transient errors
    }
  };

  const handleEndClassByHost = async () => {
    if (role !== 'teacher' || !teacherSession?.teacherToken || isEndingClass) return;
    setIsEndingClass(true);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classInfo.id)}/end-class`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherSession.teacherToken}`,
          },
          body: JSON.stringify({appOrigin: window.location.origin}),
        },
      );
      const data = await res.json();
      if (res.ok && data.report) {
        setEndReport(data.report);
        setClassEnded(true);
        void fetchSessionFeed();
      }
    } finally {
      setIsEndingClass(false);
    }
  };

  const handleReopenClassByHost = async () => {
    if (role !== 'teacher' || !teacherSession?.teacherToken) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classInfo.id)}/reopen-class`,
        {
          method: 'POST',
          headers: {Authorization: `Bearer ${teacherSession.teacherToken}`},
        },
      );
      if (res.ok) {
        setClassEnded(false);
        setEndReport(null);
        void fetchSessionFeed();
      }
    } catch {
      // Ignore transient errors
    }
  };


  const handleLeave = async () => {
    stopCamera();
    stopScreenShare();
    try {
      await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/leave`, {
        method: 'POST',
        headers: buildAuthHeaders(true),
        body: JSON.stringify(role === 'teacher' ? {} : {studentId: student?.id}),
      });
    } catch {
      // Ignore network errors on leave
    }
    onLeave();
  };

  const handleSelectWorkflowStage = async (stage: MeetingWorkflowStage) => {
    setViewedStage(stage);
    setShowWorkflowDetails(true);
    if (role !== 'teacher' || !teacherSession?.teacherToken || classEnded) {
      return;
    }

    lastSyncedStageRef.current = stage;
    setWorkflow((prev) => ({...prev, currentStage: stage}));
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/workflow`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherSession.teacherToken}`,
        },
        body: JSON.stringify({currentStage: stage}),
      });
      const data = await res.json();
      if (res.ok && data.workflow) {
        setWorkflow(data.workflow);
        if (!isEditingWorkflow) {
          setWorkflowDraft(data.workflow);
        }
      }
    } catch {
      // Next poll reconciles
    }
  };

  const handleSaveWorkflowFields = async (e: FormEvent) => {
    e.preventDefault();
    if (role !== 'teacher' || !teacherSession?.teacherToken || isSavingWorkflow) return;
    setIsSavingWorkflow(true);
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classInfo.id)}/workflow`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${teacherSession.teacherToken}`,
        },
        body: JSON.stringify({
          currentStage: viewedStage,
          welcomeNote: workflowDraft.welcomeNote,
          groundRules: workflowDraft.groundRules,
          agendaSchedule: workflowDraft.agendaSchedule,
          learningObjectives: workflowDraft.learningObjectives,
          expectedOutcomes: workflowDraft.expectedOutcomes,
          announcements: workflowDraft.announcements,
          breakoutActivity: workflowDraft.breakoutActivity,
          homeworkNextSteps: workflowDraft.homeworkNextSteps,
          materialsLink: workflowDraft.materialsLink,
        }),
      });
      const data = await res.json();
      if (res.ok && data.workflow) {
        setWorkflow(data.workflow);
        setWorkflowDraft(data.workflow);
        setIsEditingWorkflow(false);
      }
    } finally {
      setIsSavingWorkflow(false);
    }
  };

  const handleAssignBreakoutRooms = async () => {
    if (role !== 'teacher' || !teacherSession?.teacherToken || isAssigningBreakouts) return;
    setIsAssigningBreakouts(true);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classInfo.id)}/workflow/breakouts`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${teacherSession.teacherToken}`,
          },
          body: JSON.stringify({
            roomCount: breakoutRoomCount,
            breakoutActivity: workflowDraft.breakoutActivity,
          }),
        },
      );
      const data = await res.json();
      if (res.ok && data.workflow) {
        setWorkflow(data.workflow);
        setWorkflowDraft(data.workflow);
        lastSyncedStageRef.current = data.workflow.currentStage;
        setViewedStage(4);
      }
    } finally {
      setIsAssigningBreakouts(false);
    }
  };

  const handleRunAvWifiCheck = async () => {
    const start = performance.now();
    let wifiMs: number | null = null;
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        wifiMs = Math.max(1, Math.round(performance.now() - start));
      }
    } catch {
      wifiMs = null;
    }

    let micLabel = micOn ? 'Mic Live' : 'Muted upon entry (Ready)';
    let camLabel = videoOn ? 'Camera Active' : 'Camera Ready';
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const mics = devices.filter((d) => d.kind === 'audioinput').length;
        const cams = devices.filter((d) => d.kind === 'videoinput').length;
        if (mics === 0) micLabel = 'No mic detected';
        else micLabel = micOn ? `Mic Live (${mics})` : `Muted on entry (${mics} mic)`;
        if (cams === 0) camLabel = 'No camera detected';
        else camLabel = videoOn ? `Camera Live (${cams})` : `Camera ready (${cams})`;
      }
    } catch {
      // Keep default ready labels
    }

    setAvCheckStatus({
      checkedAt: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
      micLabel,
      camLabel,
      wifiMs,
      online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    });
  };

  const activeParticipants = participants.filter((p) => p.active);
  const studentActiveCount = activeParticipants.filter((p) => p.role === 'student').length;
  const studentVerifiedCount = participants.filter((p) => p.role === 'student').length;

  const sortedParticipants = [...participants].sort((a, b) => {
    if (a.role === 'teacher' && b.role !== 'teacher') return -1;
    if (b.role === 'teacher' && a.role !== 'teacher') return 1;
    if (a.active !== b.active) return a.active ? -1 : 1;
    if (Boolean(a.handRaised) !== Boolean(b.handRaised)) return a.handRaised ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const normalizedFilter = participantFilter.trim().toLowerCase();
  const visibleGalleryParticipants = sortedParticipants.filter((p) => {
    if (!showLeftParticipants && !p.active) return false;
    if (!normalizedFilter) return true;
    return (
      p.name.toLowerCase().includes(normalizedFilter) ||
      p.email.toLowerCase().includes(normalizedFilter)
    );
  });

  const galleryGridCols =
    visibleGalleryParticipants.length <= 1
      ? 'grid-cols-1 max-w-md mx-auto'
      : visibleGalleryParticipants.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : visibleGalleryParticipants.length <= 4
          ? 'grid-cols-2'
          : visibleGalleryParticipants.length <= 9
            ? 'grid-cols-2 sm:grid-cols-3'
            : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4';

  const spotlightParticipant =
    (spotlightId ? participants.find((p) => p.id === spotlightId) : undefined) ??
    participants.find((p) => p.role === 'teacher') ??
    participants[0];

  const renderParticipantTile = (participant: SessionFeedParticipant, compact = false) => {
    const isSelf =
      (role === 'teacher' && participant.role === 'teacher') ||
      (role === 'student' && participant.id === selfId);
    const isHost = participant.role === 'teacher';
    const tileHasLocalVideo = isSelf && videoOn && Boolean(cameraStreamRef.current);
    const tileHasRemoteVideo =
      !isSelf && participant.active && Boolean(participant.videoOn && participant.cameraFrame);
    const tileMicActive = isSelf ? micOn : Boolean(participant.micOn);
    const tileVideoActive = isSelf ? videoOn : Boolean(participant.videoOn);
    const isPinned = spotlightParticipant?.id === participant.id && stageLayout === 'speaker';

    const colorSeed = participant.name
      .split('')
      .reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const tilePalette = [
      {
        tile: 'border-[#38bdf8]/70 bg-gradient-to-br from-slate-900 via-sky-950/60 to-slate-950 shadow-md shadow-sky-500/20',
        avatar: 'border-[#38bdf8] bg-gradient-to-br from-sky-500 to-cyan-600 text-white',
      },
      {
        tile: 'border-[#06d6a0]/70 bg-gradient-to-br from-slate-900 via-emerald-950/60 to-slate-950 shadow-md shadow-emerald-500/20',
        avatar: 'border-[#06d6a0] bg-gradient-to-br from-emerald-500 to-teal-600 text-white',
      },
      {
        tile: 'border-[#ffd166]/70 bg-gradient-to-br from-slate-900 via-amber-950/50 to-slate-950 shadow-md shadow-amber-500/20',
        avatar: 'border-[#ffd166] bg-gradient-to-br from-amber-500 to-orange-500 text-slate-950',
      },
      {
        tile: 'border-[#a855f7]/70 bg-gradient-to-br from-slate-900 via-violet-950/60 to-slate-950 shadow-md shadow-violet-500/20',
        avatar: 'border-[#a855f7] bg-gradient-to-br from-violet-500 to-fuchsia-600 text-white',
      },
    ];
    const pickedColor = tilePalette[colorSeed % tilePalette.length];

    return (
      <div
        key={participant.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          setSpotlightId(participant.id);
          setStageLayout('speaker');
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setSpotlightId(participant.id);
            setStageLayout('speaker');
          }
        }}
        title={`Click to spotlight ${participant.name}`}
        className={`relative flex cursor-pointer flex-col justify-between overflow-hidden rounded-2xl border-2 p-3 transition-colors ${
          compact ? 'min-w-[168px] h-32 shrink-0' : 'min-h-[152px]'
        } ${
          participant.handRaised
            ? 'border-amber-400 bg-amber-950/45 shadow-lg shadow-amber-500/25'
            : isPinned
              ? 'border-[#ff6b9d] bg-slate-900 shadow-lg shadow-pink-500/25'
              : isHost
                ? 'border-rose-400/80 bg-gradient-to-br from-slate-900 via-rose-950/50 to-slate-950 shadow-lg shadow-rose-500/20'
                : participant.active
                  ? `${pickedColor.tile} hover:border-white`
                  : 'border-slate-700 bg-slate-900/40 opacity-65'
        }`}
      >
        {tileHasLocalVideo ? (
          <video
            ref={attachLocalVideoEl}
            autoPlay
            playsInline
            muted
            className="absolute inset-0 h-full w-full -scale-x-100 object-cover"
          />
        ) : tileHasRemoteVideo ? (
          <img
            src={participant.cameraFrame}
            alt={`${participant.name} live video`}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover"
          />
        ) : participant.verifiedPhoto ? (
          <div className="flex flex-1 flex-col items-center justify-center py-2 text-center">
            <img
              src={participant.verifiedPhoto}
              alt={participant.name}
              referrerPolicy="no-referrer"
              className={`rounded-full border-2 object-cover ${
                compact ? 'h-11 w-11' : 'h-14 w-14'
              } ${isHost ? 'border-[#ff6b9d]' : 'border-[#06d6a0]'}`}
            />
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center py-2 text-center">
            <div
              className={`flex items-center justify-center rounded-full border-2 font-display font-bold ${
                compact ? 'h-10 w-10 text-xs' : 'h-12 w-12 text-sm'
              } ${
                isHost
                  ? 'border-[#ff6b9d] bg-gradient-to-br from-rose-500 to-pink-600 text-white'
                  : pickedColor.avatar
              }`}
            >
              {getInitials(participant.name, isHost ? 'TR' : 'ST')}
            </div>
          </div>
        )}

        {/* Top row indicators */}
        <div className="relative z-10 flex items-center justify-between gap-2">
          <span
            className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-bold backdrop-blur-xs ${
              isHost
                ? 'border-sky-400/70 bg-sky-500/25 text-sky-100'
                : participant.active
                  ? 'border-emerald-400/70 bg-emerald-500/25 text-emerald-200'
                  : 'border-slate-600 bg-slate-800 text-slate-400'
            }`}
          >
            {tileVideoActive && (
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            )}
            <span>{isHost ? 'Host' : participant.active ? 'Verified' : 'Left'}</span>
          </span>

          {participant.handRaised && (
            <div
              className="flex items-center gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-slate-950 shadow-sm">
                <Hand className="h-3 w-3" />
                <span>Hand</span>
              </span>
              {role === 'teacher' && (
                <button
                  type="button"
                  onClick={() => handleTeacherLowerHand(participant.id)}
                  className="rounded-lg border border-amber-400 bg-slate-950/90 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 hover:bg-slate-900"
                >
                  Lower
                </button>
              )}
            </div>
          )}
        </div>

        {/* Bottom nameplate */}
        <div className="relative z-10 mt-auto flex items-center justify-between gap-2 rounded-lg border border-slate-700/80 bg-slate-950/90 px-2 py-1 backdrop-blur-xs">
          <span className="truncate text-xs font-medium text-white">
            {participant.name}
            {isSelf ? ' (You)' : ''}
          </span>
          <div className="flex shrink-0 items-center gap-1.5 text-slate-300">
            {!tileVideoActive && <VideoOff className="h-3 w-3 text-slate-500" />}
            {tileMicActive ? (
              <Mic className="h-3.5 w-3.5 text-emerald-400" />
            ) : (
              <MicOff className="h-3.5 w-3.5 text-slate-400" />
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {classEnded && (
        <div className="sf-double-amber flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-amber-50 to-orange-50/70 px-5 py-3 text-sm font-semibold text-amber-950 dark:from-amber-950/40 dark:to-orange-950/20 dark:text-amber-200">
          <span>
            This class session was ended by {classInfo.teacherName}. Attendance, Class Screen Video,
            and Comment Box logs have been compiled ONLY for {classInfo.teacherEmail}.
          </span>
          {role === 'teacher' && (
            <button
              type="button"
              onClick={handleReopenClassByHost}
              className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-white px-3 py-1 text-xs font-bold text-amber-950 hover:bg-amber-100 dark:bg-slate-900 dark:text-amber-200"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Reopen Class</span>
            </button>
          )}
        </div>
      )}

      {role === 'teacher' && endReport && (
        <div className="sf-double-emerald space-y-3 bg-gradient-to-br from-emerald-50 via-white to-teal-50/70 p-4 text-xs dark:from-emerald-950/35 dark:via-slate-900 dark:to-teal-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-emerald-900 dark:text-emerald-200">
              <span className="font-bold">
                Teacher-Only Report Ready ONLY for {endReport.sentTo}
              </span>
              <span className="mx-2" aria-hidden="true">
                ·
              </span>
              <span className="font-mono tabular-nums">
                Attended {endReport.presentCount}/{endReport.totalEnrolled} · Comment Senders:{' '}
                {endReport.chatSenders.length} · Comments: {endReport.chatMessageCount} · Doubts:{' '}
                {endReport.doubtCount ?? 0} · Video Broadcasts: {endReport.videoActivityCount ?? 0}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowGmailModal(true)}
                className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09598C]"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>
                  {endReport.gmailSentAt
                    ? `Resend via Gmail`
                    : `Send via Gmail ONLY to ${endReport.sentTo}`}
                </span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 dark:border-slate-700 dark:bg-slate-900">
            <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
              <Film className="h-3.5 w-3.5 text-[#0B6BA8] shrink-0" />
              <span>
                Attendance + Recorded Session Video (if recorded in class) + Live Cameras + Comment Box included
                (Sent ONLY to Teacher)
              </span>
            </span>
            {endReport.gmailSentAt && (
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                Sent via Gmail at{' '}
                {new Date(endReport.gmailSentAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                Members Who Attended ({endReport.attendance.length})
              </div>
              {endReport.attendance.length === 0 ? (
                <p className="mt-1 text-slate-500 dark:text-slate-400">No students joined yet.</p>
              ) : (
                <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto text-slate-700 dark:text-slate-300">
                  {endReport.attendance.map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{entry.studentName}</span>
                      <span className="truncate text-[11px] text-slate-400">
                        {entry.studentEmail}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
              <div className="font-semibold text-slate-800 dark:text-slate-100">
                Comment Box &amp; Doubt Board ({endReport.chatMessages.length} comments)
              </div>
              {endReport.chatSenders.length === 0 ? (
                <p className="mt-1 text-slate-500 dark:text-slate-400">No messages posted.</p>
              ) : (
                <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto text-slate-700 dark:text-slate-300">
                  {endReport.chatSenders.map((sender) => (
                    <div key={sender.senderEmail} className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">
                        {sender.senderName} ({sender.senderRole})
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500">
                        {sender.messageCount} msg{sender.messageCount === 1 ? '' : 's'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* ONE UNIFIED LIVE CLASSROOM PANEL (Gallery + Speaker/Screen Stage) */}
        <div className="frame sf-frame-stage lg:col-span-12">
          <div className="screen flex h-full flex-col overflow-hidden bg-[#090d1a] text-slate-100">
          <RealMediaRoom
            selfId={selfId}
            selfName={selfName}
            role={role}
            participants={participants}
            wsConnected={wsConnected}
            remoteScreenPresenterId={
              remoteScreenShare?.active ? remoteScreenShare.presenterId : null
            }
            meetingLocked={meetingLocked}
            inviteUrl={`${window.location.origin}/?view=student&classId=${encodeURIComponent(classInfo.id)}&teacher=${encodeURIComponent(classInfo.teacherName)}&subject=${encodeURIComponent(classInfo.subject)}`}
            handRaised={handRaised}
            onToggleHand={() => void handleToggleHand()}
            onLeaveMeeting={() => void handleLeave()}
            onEndMeetingForAll={() => void handleEndClassByHost()}
            endMeetingDisabled={isEndingClass || classEnded}
            onOpenChat={handleOpenChatPanel}
            onOpenParticipants={handleOpenParticipantsPanel}
            unreadChat={unreadChat}
            onChatPolicyChange={(enabled) => setChatEnabledByHost(enabled)}
            requestMeetingLock={handleRequestMeetingLock}
            uploadRecording={handleUploadRecording}
            registerSignalHandler={registerSignalHandler}
            sendSignal={sendSignal}
            controlsRef={realMediaControlsRef}
            onMediaState={handleRealMediaState}
            onNotice={setMediaNotice}
            onLocalCameraStream={(stream) => {
              cameraStreamRef.current = stream;
              if (stream && cameraVideoRef.current) {
                cameraVideoRef.current.srcObject = stream;
              }
            }}
            onLocalScreenStream={(stream) => {
              screenStreamRef.current = stream;
              if (stream && screenVideoRef.current) {
                screenVideoRef.current.srcObject = stream;
              }
            }}
          />

          {mediaNotice && (
            <div className="border-t border-slate-800 bg-slate-900 px-4 py-2 text-center text-xs text-amber-300">
              {mediaNotice}
            </div>
          )}

          </div>
        </div>

        {showSidePanel && (
        <aside className="frame sf-frame-violet fixed top-[84px] right-3 z-40 w-[min(380px,calc(100vw-24px))] shadow-2xl">
          <div className="screen flex max-h-[calc(100vh-110px)] flex-col overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex shrink-0 gap-1.5 border-b border-slate-200 bg-gradient-to-r from-violet-50/80 via-white to-indigo-50/70 p-2 dark:border-slate-700 dark:from-violet-950/35 dark:via-slate-900 dark:to-indigo-950/20">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'chat'
                  ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-md shadow-violet-500/25'
                  : 'text-slate-700 hover:bg-violet-50 hover:text-violet-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Comment Box ({messages.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('participants')}
              className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'participants'
                  ? 'bg-gradient-to-r from-sky-600 to-cyan-600 text-white shadow-md shadow-sky-500/25'
                  : 'text-slate-700 hover:bg-sky-50 hover:text-sky-950 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Members ({activeParticipants.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSidePanel(false)}
              aria-label="Close chat and members panel"
              className="flex min-h-[38px] w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {activeTab === 'chat' ? (
            <>
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3 py-2 dark:border-slate-700">
                <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setChatFilter('all')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      chatFilter === 'all'
                        ? 'bg-violet-600 text-white'
                        : 'text-slate-700 hover:text-slate-950 dark:text-slate-300'
                    }`}
                  >
                    All ({messages.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setChatFilter('doubts')}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                      chatFilter === 'doubts'
                        ? 'bg-amber-600 text-white'
                        : 'text-slate-700 hover:text-slate-950 dark:text-slate-300'
                    }`}
                  >
                    Doubts ({messages.filter((m) => m.messageType === 'doubt').length})
                  </button>
                </div>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Sent only to teacher
                </span>
              </div>

              <div className="sf-scroll min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3.5">
                {messages
                  .filter((msg) => (chatFilter === 'doubts' ? msg.messageType === 'doubt' : true))
                  .map((msg) => (
                    <div
                      key={msg.id}
                      className={`rounded-2xl border p-3 ${
                        msg.messageType === 'doubt'
                          ? msg.resolved
                            ? 'border-emerald-400 bg-emerald-50/70 dark:border-emerald-500 dark:bg-emerald-950/20'
                            : 'border-amber-400 bg-amber-50/80 dark:border-amber-500 dark:bg-amber-950/25'
                          : 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-950'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-semibold text-slate-800 dark:text-slate-200">
                          {msg.senderName}
                          {msg.senderRole === 'teacher' ? ' · Host' : ''}
                          {msg.senderEmail === selfEmail ? ' (You)' : ''}
                        </span>
                        <span className="font-mono tabular-nums text-slate-400 shrink-0">
                          {new Date(msg.sentAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {msg.text}
                      </p>
                      {msg.messageType === 'doubt' && (
                        <div className="mt-2 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-1.5 text-[11px] dark:border-slate-800">
                          <span
                            className={`inline-flex items-center gap-1 font-semibold ${
                              msg.resolved
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {msg.resolved ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                <span>Doubt Resolved</span>
                              </>
                            ) : (
                              <>
                                <HelpCircle className="h-3 w-3" />
                                <span>Class Doubt</span>
                              </>
                            )}
                          </span>

                          {role === 'teacher' && (
                            <button
                              type="button"
                              onClick={() => handleToggleResolveDoubt(msg.id, !msg.resolved)}
                              className="rounded-lg border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                            >
                              {msg.resolved ? 'Reopen' : 'Mark Resolved'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  ))}
                <div ref={chatEndRef} />
              </div>

              {chatError && (
                <div className="border-t border-red-400 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 dark:border-red-500 dark:bg-red-950/40 dark:text-red-300">
                  {chatError}
                </div>
              )}

              <div className="shrink-0 border-t border-slate-200 bg-violet-50/30 p-3 dark:border-slate-700 dark:bg-slate-950/40">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={classEnded}
                    onClick={() => setIsDoubtMode((prev) => !prev)}
                    className={`sf-btn-neo inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold disabled:opacity-50 ${
                      isDoubtMode
                        ? 'bg-amber-200 text-amber-950 dark:bg-amber-950/70 dark:text-amber-300'
                        : 'bg-white text-slate-800 hover:bg-amber-50 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    <HelpCircle className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                    <span>{isDoubtMode ? 'Asking as a Doubt' : 'Tag as Doubt'}</span>
                  </button>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {isDoubtMode ? 'Highlighted for teacher' : 'Class comment box'}
                  </span>
                </div>

                {role === 'student' && !chatEnabledByHost && (
                  <p className="mb-2 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    The host has turned off member chat for this meeting.
                  </p>
                )}
                <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={chatInput}
                    disabled={classEnded || (role === 'student' && !chatEnabledByHost)}
                    onChange={(e) => setChatInput(e.target.value)}
                    placeholder={
                      classEnded
                        ? 'Class ended · comment box closed'
                        : role === 'student' && !chatEnabledByHost
                          ? 'Chat turned off by host'
                          : isDoubtMode
                          ? 'Type your doubt for the teacher...'
                          : role === 'teacher'
                            ? 'Send host message or answer doubt...'
                            : 'Type a comment or tag as Doubt...'
                    }
                    aria-label="Meeting comment box and doubt message"
                    className="sf-input-ring min-h-[40px] flex-1 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-50 dark:bg-slate-950 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={
                      !chatInput.trim() ||
                      isSending ||
                      classEnded ||
                      (role === 'student' && !chatEnabledByHost)
                    }
                    aria-label="Send message"
                    className="sf-btn-neo flex h-10 w-10 shrink-0 items-center justify-center bg-gradient-to-r from-violet-600 to-indigo-600 text-white hover:from-violet-700 hover:to-indigo-700 disabled:opacity-40"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="sf-scroll min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto p-4 dark:divide-slate-800">
              {sortedParticipants.map((participant) => (
                <div key={participant.id} className="py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {participant.name}
                      {participant.email === selfEmail ? ' (You)' : ''}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      {participant.handRaised && (
                        <>
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                            <Hand className="h-3 w-3" />
                            <span>Hand Raised</span>
                          </span>
                          {role === 'teacher' && (
                            <button
                              type="button"
                              onClick={() => handleTeacherLowerHand(participant.id)}
                              className="sf-btn-neo bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                            >
                              Lower
                            </button>
                          )}
                        </>
                      )}
                      <span
                        className={`text-xs font-medium ${
                          participant.active
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-slate-400'
                        }`}
                      >
                        {participant.active ? 'In Class' : 'Left'}
                      </span>
                    </div>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {participant.role === 'teacher' ? 'Host' : 'Verified Student'} ·{' '}
                    {participant.email}
                  </div>
                </div>
              ))}
            </div>
          )}
          </div>
        </aside>
        )}
      </div>

      {role === 'teacher' && (
        <SendGmailReportModal
          open={showGmailModal}
          classId={classInfo.id}
          teacherToken={teacherSession?.teacherToken ?? ''}
          report={endReport}
          onClose={() => setShowGmailModal(false)}
          onSentSuccess={(updatedReport) => setEndReport(updatedReport)}
        />
      )}
    </div>
  );
}

