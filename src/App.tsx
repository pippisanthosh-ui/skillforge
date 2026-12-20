import {useCallback, useEffect, useState} from 'react';
import {ArrowLeft, GraduationCap, Moon, Sun, UserCheck} from 'lucide-react';
import {ClassroomSession} from './components/ClassroomSession';
import {getDeviceIdentity} from './utils/deviceLock';
import {StudentPortal} from './components/StudentPortal';
import {TeacherPortal} from './components/TeacherPortal';
import type {
  ClassChatMessage,
  ClassSession,
  DirectoryCandidate,
  MeetingWorkflowState,
  TeacherEmailReport,
  TeacherSessionData,
} from './types';

interface RouteState {
  view: 'teacher' | 'student' | 'flowchart';
  classId: string;
  teacher: string;
  subject: string;
}

const TEACHER_STORAGE_KEY = 'classguard.teacherSession.v1';
const THEME_STORAGE_KEY = 'classguard.theme.v1';

function parseRoute(): RouteState {
  const params = new URLSearchParams(window.location.search);
  const view = params.get('view');
  const classId = params.get('classId') ?? '';
  const teacher = params.get('teacher') ?? '';
  const subject = params.get('subject') ?? '';

  if (view === 'flowchart') {
    return {view: 'flowchart', classId: '', teacher: '', subject: ''};
  }
  if (view === 'student' && classId) {
    return {view: 'student', classId, teacher, subject};
  }
  return {view: 'teacher', classId: '', teacher: '', subject: ''};
}

export default function App() {
  const [route, setRoute] = useState<RouteState>(() => parseRoute());
  const [classSession, setClassSession] = useState<ClassSession | null>(null);
  const [teacherToken, setTeacherToken] = useState<string | null>(null);
  const [urlGenerated, setUrlGenerated] = useState(false);
  const [isSavingClass, setIsSavingClass] = useState(false);
  const [isEndingClass, setIsEndingClass] = useState(false);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [serverError, setServerError] = useState('');
  const [hostClassroom, setHostClassroom] = useState<TeacherSessionData | null>(null);
  const [studentPortalRole, setStudentPortalRole] = useState<'student' | 'teacher'>('student');
  const [studentInSession, setStudentInSession] = useState(false);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });

  const handleDownloadProjectZip = async () => {
    if (isDownloadingZip) return;
    setIsDownloadingZip(true);
    try {
      const res = await fetch('/api/project-zip');
      if (!res.ok) throw new Error('Failed to generate ZIP');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'skillforge-project.zip';
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setServerError('Could not download skillforge-project.zip. Try again.');
    } finally {
      setIsDownloadingZip(false);
    }
  };

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    const handlePopState = () => {
      setRoute(parseRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const ensureTeacherSession = useCallback(async (): Promise<{
    session: ClassSession;
    token: string;
  } | null> => {
    if (classSession && teacherToken) {
      return {session: classSession, token: teacherToken};
    }

    try {
      const savedRaw = window.localStorage.getItem(TEACHER_STORAGE_KEY);
      if (savedRaw) {
        const saved = JSON.parse(savedRaw) as {
          classId?: string;
          teacherToken?: string;
          urlGenerated?: boolean;
        };
        if (saved.classId && saved.teacherToken) {
          const existingRes = await fetch(
            `/api/classes/${encodeURIComponent(saved.classId)}/teacher?deviceId=${encodeURIComponent(getDeviceIdentity().deviceId)}`,
            {headers: {Authorization: `Bearer ${saved.teacherToken}`}},
          );
          if (existingRes.ok) {
            const existingData = await existingRes.json();
            if (existingData.classSession?.teacherName === 'Prof. R. Srinivas') {
              // Remove the old fake demo teacher prefill from saved sessions.
              try {
                window.localStorage.removeItem(TEACHER_STORAGE_KEY);
              } catch {
                // Ignore storage errors
              }
            } else if (existingData.classSession) {
              setTeacherToken(saved.teacherToken);
              setClassSession(existingData.classSession);
              if (saved.urlGenerated) {
                setUrlGenerated(true);
              }
              setServerError('');
              return {session: existingData.classSession, token: saved.teacherToken};
            }
          }
        }
      }
    } catch {
      // Ignore invalid saved state and create a fresh session
    }

    try {
      const res = await fetch('/api/classes', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          teacherName: 'Teacher',
          subject: 'CS-304: Operating Systems',
          teacherEmail: 'teacher@example.com',
        }),
      });
      if (!res.ok) {
        setServerError('Could not initialize class session.');
        return null;
      }
      const data = await res.json();
      setTeacherToken(data.teacherToken);
      setClassSession(data.classSession);
      setServerError('');
      try {
        window.localStorage.setItem(
          TEACHER_STORAGE_KEY,
          JSON.stringify({
            classId: data.classSession.id,
            teacherToken: data.teacherToken,
          }),
        );
      } catch {
        // Ignore storage errors
      }
      return {session: data.classSession, token: data.teacherToken};
    } catch {
      setServerError('Network error while connecting to server.');
      return null;
    }
  }, [classSession, teacherToken]);

  useEffect(() => {
    if (route.view === 'teacher' && !classSession && !teacherToken) {
      void ensureTeacherSession();
    }
  }, [route.view, classSession, teacherToken, ensureTeacherSession]);

  // Real-time WebSocket subscription for Teacher Portal so attendance & chats update live under load
  useEffect(() => {
    if (route.view !== 'teacher' || !classSession?.id || !teacherToken || hostClassroom) {
      return;
    }
    let disposed = false;
    let ws: WebSocket | null = null;
    let retryTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const params = new URLSearchParams({
        classId: classSession.id,
        token: teacherToken,
      });
      ws = new WebSocket(`${wsProto}//${window.location.host}/ws?${params.toString()}`);

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as {
            type?: string;
            classSession?: ClassSession;
            message?: ClassChatMessage;
            studentId?: string;
            handRaised?: boolean;
            workflow?: MeetingWorkflowState;
          };
          if (msg.type === 'teacher:session' && msg.classSession) {
            setClassSession(msg.classSession);
          } else if (msg.type === 'chat:new' && msg.message) {
            const incoming = msg.message;
            setClassSession((prev) => {
              if (!prev) return prev;
              if (prev.chatMessages.some((m) => m.id === incoming.id)) return prev;
              return {...prev, chatMessages: [...prev.chatMessages, incoming]};
            });
          } else if (msg.type === 'chat:resolved' && msg.message) {
            const updated = msg.message;
            setClassSession((prev) =>
              prev
                ? {
                    ...prev,
                    chatMessages: prev.chatMessages.map((m) =>
                      m.id === updated.id ? updated : m,
                    ),
                  }
                : prev,
            );
          } else if (msg.type === 'hand:updated' && msg.studentId) {
            const raised = Boolean(msg.handRaised);
            setClassSession((prev) =>
              prev
                ? {
                    ...prev,
                    attendance: prev.attendance.map((a) =>
                      a.studentId === msg.studentId ? {...a, handRaised: raised} : a,
                    ),
                  }
                : prev,
            );
          } else if (msg.type === 'workflow:updated' && msg.workflow) {
            const nextWf = msg.workflow;
            setClassSession((prev) => (prev ? {...prev, workflow: nextWf} : prev));
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          retryTimer = window.setTimeout(connect, 4000);
        }
      };

      ws.onerror = () => {
        if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
          ws.close();
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      ws?.close();
    };
  }, [route.view, classSession?.id, teacherToken, hostClassroom]);

  const handleSaveClassUrl = async (payload: {
    teacherName: string;
    subject: string;
    teacherEmail: string;
    teacherPassword?: string;
    students?: Array<{name: string; email: string; memberNumber?: string; password: string}>;
  }): Promise<string | null> => {
    setIsSavingClass(true);
    try {
      const active = await ensureTeacherSession();
      if (!active) return 'Class session unavailable.';

      const res = await fetch(`/api/classes/${encodeURIComponent(active.session.id)}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${active.token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        return data?.error || 'Could not save class details.';
      }
      if (data.classSession) {
        setClassSession(data.classSession);
        setUrlGenerated(true);
        try {
          window.localStorage.setItem(
            TEACHER_STORAGE_KEY,
            JSON.stringify({
              classId: data.classSession.id,
              teacherToken: active.token,
              urlGenerated: true,
            }),
          );
        } catch {
          // Ignore storage errors
        }
      }
      return null;
    } catch {
      return 'Network error while saving class settings.';
    } finally {
      setIsSavingClass(false);
    }
  };

  const handleAddStudent = async (payload: {
    name: string;
    email: string;
    memberNumber?: string;
    password: string;
  }): Promise<string | null> => {
    const active = await ensureTeacherSession();
    if (!active) return 'Class session unavailable.';

    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/students`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${active.token}`,
          },
          body: JSON.stringify(payload),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        return data?.error || 'Could not add student.';
      }
      if (data.classSession) {
        setClassSession(data.classSession);
      }
      return null;
    } catch {
      return 'Network error while adding student.';
    }
  };

  const handleRemoveStudent = async (studentId: string) => {
    if (!classSession || !teacherToken) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classSession.id)}/students/${encodeURIComponent(
          studentId,
        )}`,
        {
          method: 'DELETE',
          headers: {Authorization: `Bearer ${teacherToken}`},
        },
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } catch {
      // Ignore network errors on remove
    }
  };

  const handleResetStudentDevice = async (studentId: string) => {
    if (!classSession || !teacherToken) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classSession.id)}/students/${encodeURIComponent(
          studentId,
        )}/reset-device`,
        {
          method: 'POST',
          headers: {Authorization: `Bearer ${teacherToken}`},
        },
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } catch {
      // Ignore network errors on reset device
    }
  };

  const handleClearRoster = async () => {
    if (!classSession || !teacherToken) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classSession.id)}/students`,
        {
          method: 'DELETE',
          headers: {Authorization: `Bearer ${teacherToken}`},
        },
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } catch {
      // Ignore network errors on clear
    }
  };

  const handleRefreshAttendance = useCallback(async () => {
    if (!classSession || !teacherToken) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(classSession.id)}/teacher?deviceId=${encodeURIComponent(getDeviceIdentity().deviceId)}`,
        {headers: {Authorization: `Bearer ${teacherToken}`}},
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } catch {
      // Ignore refresh errors
    }
  }, [classSession, teacherToken]);

  const handleImportDirectory = async (studentIds?: string[]) => {
    const active = await ensureTeacherSession();
    if (!active) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/import-directory`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${active.token}`,
          },
          body: JSON.stringify(studentIds ? {studentIds} : {}),
        },
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } catch {
      // Ignore import errors
    }
  };

  const handleLoadDirectoryCandidates = async (): Promise<DirectoryCandidate[]> => {
    const active = await ensureTeacherSession();
    if (!active) return [];
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/directory-candidates`,
        {headers: {Authorization: `Bearer ${active.token}`}},
      );
      const data = await res.json();
      return Array.isArray(data.candidates) ? data.candidates : [];
    } catch {
      return [];
    }
  };

  const handleStartHostClassroom = async (teacherPassword: string): Promise<string | null> => {
    const active = await ensureTeacherSession();
    if (!active) return 'Class session unavailable.';
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/host-join`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${active.token}`,
          },
          body: JSON.stringify({
            password: teacherPassword,
            deviceId: getDeviceIdentity().deviceId,
            deviceLabel: getDeviceIdentity().deviceLabel,
          }),
        },
      );
      const data = await res.json();
      if (!res.ok) {
        return data?.error || 'Incorrect teacher password. Access to enter this class is denied.';
      }
      if (data.teacherToken && data.classInfo) {
        setHostClassroom({
          teacherToken: data.teacherToken,
          teacherName: data.teacherName,
          teacherEmail: data.teacherEmail,
          classInfo: data.classInfo,
        });
        return null;
      }
      return 'Could not enter live classroom.';
    } catch {
      return 'Network error while verifying teacher password.';
    }
  };

  const handleSendTeacherChat = async (text: string) => {
    const active = await ensureTeacherSession();
    if (!active) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/chat`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${active.token}`,
          },
          body: JSON.stringify({text}),
        },
      );
      const data = await res.json();
      if (res.ok && Array.isArray(data.chatMessages)) {
        setClassSession((prev) =>
          prev ? {...prev, chatMessages: data.chatMessages} : prev,
        );
      }
    } catch {
      // Ignore transient chat errors
    }
  };

  const handleEndClassAndSendReport = async () => {
    const active = await ensureTeacherSession();
    if (!active) return;
    setIsEndingClass(true);
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/end-class`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${active.token}`,
          },
          body: JSON.stringify({appOrigin: window.location.origin}),
        },
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } finally {
      setIsEndingClass(false);
    }
  };

  const handleReopenClass = async () => {
    const active = await ensureTeacherSession();
    if (!active) return;
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/reopen-class`,
        {
          method: 'POST',
          headers: {Authorization: `Bearer ${active.token}`},
        },
      );
      const data = await res.json();
      if (res.ok && data.classSession) {
        setClassSession(data.classSession);
      }
    } catch {
      // Ignore transient errors
    }
  };

  const handlePurgeExpired = async (): Promise<string> => {
    const active = await ensureTeacherSession();
    if (!active) return 'Database ready.';
    try {
      const res = await fetch(
        `/api/classes/${encodeURIComponent(active.session.id)}/purge-expired`,
        {
          method: 'POST',
          headers: {Authorization: `Bearer ${active.token}`},
        },
      );
      const data = (await res.json()) as {
        purgedLogCount?: number;
        purgedCount?: number;
        permanentRosterPreserved?: boolean;
        database?: {totalClasses?: number; totalStudents?: number; retentionDays?: number};
        error?: string;
      };
      if (!res.ok) {
        return data?.error || 'Could not run monthly database log cleanup.';
      }
      const purged = Number(data.purgedLogCount ?? data.purgedCount ?? 0);
      const savedMembers = Number(data.database?.totalStudents ?? active.session.students.length);
      return purged > 0
        ? `Cleared ${purged} old monthly log(s) (>30 days). All ${savedMembers} added member names & numbers remain permanently saved.`
        : `0 expired logs found · All ${savedMembers} added member names & numbers remain permanently saved (only >30-day activity logs clear monthly).`;
    } catch {
      return 'Network error while checking database retention.';
    }
  };

  const handleOpenStudentPage = (url: string) => {
    const parsed = new URL(url);
    window.history.pushState({}, '', `${parsed.pathname}${parsed.search}`);
    setStudentPortalRole('student');
    setStudentInSession(false);
    setRoute(parseRoute());
  };

  const handleBackToTeacher = () => {
    window.history.pushState({}, '', '/');
    setStudentPortalRole('student');
    setStudentInSession(false);
    setRoute(parseRoute());
    void handleRefreshAttendance();
  };

  return (
    <div className="flex min-h-screen flex-col text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-20 sf-bar-bottom bg-white/95 backdrop-blur-xs dark:bg-slate-900/95">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          {route.view === 'student' && !teacherToken ? (
            <span className="font-display bg-gradient-to-r from-[#880E2D] via-[#0B6BA8] to-violet-700 bg-clip-text text-xl font-bold tracking-tight text-transparent dark:from-rose-400 dark:via-sky-400 dark:to-violet-400 whitespace-nowrap shrink-0">
              SkillForge
            </span>
          ) : (
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                handleBackToTeacher();
              }}
              className="font-display bg-gradient-to-r from-[#880E2D] via-[#0B6BA8] to-violet-700 bg-clip-text text-xl font-bold tracking-tight text-transparent dark:from-rose-400 dark:via-sky-400 dark:to-violet-400 whitespace-nowrap shrink-0"
            >
              SkillForge
            </a>
          )}

          <div className="flex shrink-0 items-center gap-3">
            {route.view === 'student' && !studentInSession && (
              <button
                type="button"
                onClick={() =>
                  setStudentPortalRole((prev) => (prev === 'teacher' ? 'student' : 'teacher'))
                }
                className="sf-btn-neo inline-flex min-h-[40px] shrink-0 items-center gap-1.5 bg-gradient-to-r from-[#0B6BA8] to-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:from-[#09598C] hover:to-indigo-700 whitespace-nowrap"
              >
                {studentPortalRole === 'teacher' ? (
                  <>
                    <GraduationCap className="h-3.5 w-3.5" />
                    <span>Student Login</span>
                  </>
                ) : (
                  <>
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Teacher Login</span>
                  </>
                )}
              </button>
            )}

            {route.view === 'student' && teacherToken && (
              <button
                type="button"
                onClick={handleBackToTeacher}
                className="sf-btn-neo inline-flex min-h-[40px] shrink-0 items-center gap-1.5 bg-indigo-50 px-3.5 py-2 text-xs font-bold text-indigo-900 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-200 dark:hover:bg-indigo-900/60 whitespace-nowrap"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>Teacher Portal</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setDarkMode((prev) => !prev)}
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              className="sf-btn-neo flex h-10 w-10 items-center justify-center bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-slate-800 dark:text-amber-400 dark:hover:bg-slate-700"
            >
              {darkMode ? (
                <Sun className="h-4 w-4 text-amber-500" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-700" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
        {route.view === 'student' ? (
          <StudentPortal
            classId={route.classId}
            initialTeacher={route.teacher}
            initialSubject={route.subject}
            requestedRole={studentPortalRole}
            onRoleChange={setStudentPortalRole}
            onSessionActiveChange={setStudentInSession}
            onBackToTeacher={teacherToken ? handleBackToTeacher : undefined}
          />
        ) : hostClassroom ? (
          <ClassroomSession
            role="teacher"
            classInfo={hostClassroom.classInfo}
            teacherSession={hostClassroom}
            onLeave={() => {
              setHostClassroom(null);
              void handleRefreshAttendance();
            }}
          />
        ) : (
          <TeacherPortal
            classSession={classSession}
            teacherToken={teacherToken}
            urlGenerated={urlGenerated}
            isSavingClass={isSavingClass}
            isEndingClass={isEndingClass}
            onSaveClassUrl={handleSaveClassUrl}
            onAddStudent={handleAddStudent}
            onRemoveStudent={handleRemoveStudent}
            onResetStudentDevice={handleResetStudentDevice}
            onClearRoster={handleClearRoster}
            onImportDirectory={handleImportDirectory}
            onLoadDirectoryCandidates={handleLoadDirectoryCandidates}
            onStartHostClassroom={handleStartHostClassroom}
            onRefreshAttendance={handleRefreshAttendance}
            onSendTeacherChat={handleSendTeacherChat}
            onEndClassAndSendReport={handleEndClassAndSendReport}
            onReportSent={(updatedReport: TeacherEmailReport) =>
              setClassSession((prev) => (prev ? {...prev, lastReport: updatedReport} : prev))
            }
            onReopenClass={handleReopenClass}
            onPurgeExpired={handlePurgeExpired}
            onOpenStudentPage={handleOpenStudentPage}
          />
        )}
      </main>

      <footer className="sf-bar-top bg-white/90 py-4 backdrop-blur-xs dark:bg-slate-900/85">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-4 text-xs text-slate-600 dark:text-slate-400 sm:px-6 lg:px-8">
          <span className="font-semibold text-indigo-800 dark:text-indigo-300">
            SkillForge · Protected Classroom Portal
          </span>
        </div>
      </footer>

    </div>
  );
}

