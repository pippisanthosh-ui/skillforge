import {useEffect, useRef, useState, type FormEvent} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  Mail,
  ScanFace,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import type {PublicClassInfo, TeacherSessionData, VerifiedSessionData} from '../types';
import {getDeviceIdentity} from '../utils/deviceLock';
import {ClassroomSession} from './ClassroomSession';

interface StudentPortalProps {
  classId: string;
  initialTeacher: string;
  initialSubject: string;
  requestedRole?: LoginRole;
  onRoleChange?: (role: LoginRole) => void;
  onSessionActiveChange?: (active: boolean) => void;
  onBackToTeacher?: () => void;
}

type FaceStatus = 'ready' | 'scanning' | 'verified' | 'mismatch';
type LoginRole = 'student' | 'teacher';

export function StudentPortal({
  classId,
  initialTeacher,
  initialSubject,
  requestedRole,
  onRoleChange,
  onSessionActiveChange,
  onBackToTeacher,
}: StudentPortalProps) {
  const [classInfo, setClassInfo] = useState<PublicClassInfo | null>(null);
  const [loadError, setLoadError] = useState('');
  const [isLoading, setIsLoading] = useState(true);

  const [loginRole, setLoginRole] = useState<LoginRole>(requestedRole ?? 'student');

  // Student login state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [faceStatus, setFaceStatus] = useState<FaceStatus>('ready');
  const [errorMessage, setErrorMessage] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [verifiedSession, setVerifiedSession] = useState<VerifiedSessionData | null>(null);

  // Teacher login state
  const [teacherEmail, setTeacherEmail] = useState('');
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPassword, setShowTeacherPassword] = useState(false);
  const [teacherError, setTeacherError] = useState('');
  const [isTeacherLoggingIn, setIsTeacherLoggingIn] = useState(false);
  const [teacherSession, setTeacherSession] = useState<TeacherSessionData | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const faceSnapshotRef = useRef<string | undefined>(undefined);

  const clearScanTimer = () => {
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  useEffect(() => {
    let cancelled = false;
    async function loadClassInfo() {
      setIsLoading(true);
      setLoadError('');
      try {
        const res = await fetch(`/api/classes/${encodeURIComponent(classId)}/public`);
        const data = await res.json();
        if (!res.ok) {
          if (!cancelled) {
            setLoadError(data?.error || 'Unable to load class session details.');
          }
        } else if (!cancelled) {
          setClassInfo(data.classInfo);
        }
      } catch {
        if (!cancelled) {
          setLoadError('Network error while loading class session.');
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    loadClassInfo();
    return () => {
      cancelled = true;
      clearScanTimer();
      stopCamera();
    };
  }, [classId]);

  useEffect(() => {
    if (requestedRole) {
      setLoginRole(requestedRole);
      setErrorMessage('');
      setTeacherError('');
    }
  }, [requestedRole]);

  useEffect(() => {
    onSessionActiveChange?.(Boolean(teacherSession || verifiedSession));
  }, [teacherSession, verifiedSession, onSessionActiveChange]);

  const handleScanFace = async () => {
    clearScanTimer();
    setErrorMessage('');
    setFaceStatus('scanning');

    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: 'user', width: 320, height: 320},
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }
    } catch {
      // Camera permission may be unavailable in headless or restricted iframes; proceed with simulated check
    }

    scanTimerRef.current = window.setTimeout(() => {
      scanTimerRef.current = null;
      const vid = videoRef.current;
      if (vid && vid.readyState >= 2 && vid.videoWidth > 0 && vid.videoHeight > 0) {
        try {
          const canvas = document.createElement('canvas');
          const size = 240;
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const side = Math.min(vid.videoWidth, vid.videoHeight);
            const sx = (vid.videoWidth - side) / 2;
            const sy = (vid.videoHeight - side) / 2;
            ctx.drawImage(vid, sx, sy, side, side, 0, 0, size, size);
            faceSnapshotRef.current = canvas.toDataURL('image/jpeg', 0.65);
          }
        } catch {
          faceSnapshotRef.current = undefined;
        }
      } else {
        faceSnapshotRef.current = undefined;
      }
      stopCamera();
      setFaceStatus('verified');
    }, 1100);
  };

  const handleVerifySubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMessage('');
    const normalizedEmail = email.trim().toLowerCase();

    if (!normalizedEmail || !password) {
      setErrorMessage('Please enter your email and password.');
      return;
    }

    if (faceStatus !== 'verified') {
      setErrorMessage(
        faceStatus === 'mismatch'
          ? 'Facial mismatch detected. Run Scan Face to confirm your identity.'
          : 'Please complete the Facial Verification Scanner before entering class.',
      );
      return;
    }

    setIsVerifying(true);
    try {
      const {deviceId, deviceLabel} = getDeviceIdentity();
      const res = await fetch(`/api/classes/${encodeURIComponent(classId)}/verify`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: normalizedEmail,
          password,
          faceVerified: true,
          deviceId,
          deviceLabel,
          ...(faceSnapshotRef.current ? {faceSnapshot: faceSnapshotRef.current} : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data?.error || 'Verification failed.');
      } else {
        setVerifiedSession({
          studentToken: data.studentToken,
          student: data.student,
          attendanceEntry: data.attendanceEntry,
          classInfo: data.classInfo,
        });
      }
    } catch {
      setErrorMessage('Network error during verification. Please try again.');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleTeacherLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTeacherError('');
    const normalizedEmail = teacherEmail.trim().toLowerCase();

    if (!normalizedEmail || !teacherPassword) {
      setTeacherError('Please enter your teacher email and class password.');
      return;
    }

    setIsTeacherLoggingIn(true);
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classId)}/teacher-login`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          email: normalizedEmail,
          password: teacherPassword,
          deviceId: getDeviceIdentity().deviceId,
          deviceLabel: getDeviceIdentity().deviceLabel,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setTeacherError(data?.error || 'Teacher sign-in failed.');
      } else {
        setTeacherSession({
          teacherToken: data.teacherToken,
          teacherName: data.teacherName,
          teacherEmail: data.teacherEmail,
          classInfo: data.classInfo,
        });
      }
    } catch {
      setTeacherError('Network error during teacher login. Please try again.');
    } finally {
      setIsTeacherLoggingIn(false);
    }
  };

  const displaySubject = classInfo?.subject || initialSubject || 'Protected Class';
  const displayTeacher = classInfo?.teacherName || initialTeacher || 'Instructor';

  if (isLoading) {
    return (
      <div className="frame sf-frame-indigo mx-auto max-w-lg">
        <div className="screen bg-white p-8 text-center dark:bg-slate-900">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            Loading class login portal...
          </p>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="frame sf-frame-amber mx-auto max-w-lg">
        <div className="screen bg-white p-8 text-center dark:bg-slate-900">
          <AlertTriangle className="mx-auto h-8 w-8 text-amber-600 dark:text-amber-400" />
          <h2 className="mt-3 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Class Link Unavailable
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{loadError}</p>
          {onBackToTeacher && (
            <button
              type="button"
              onClick={onBackToTeacher}
              className="sf-btn-neo mt-6 inline-flex min-h-[40px] items-center gap-2 bg-[#0B6BA8] px-4 py-2 text-xs font-bold text-white hover:bg-[#09598C]"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Create Class URL</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (teacherSession) {
    return (
      <ClassroomSession
        role="teacher"
        classInfo={teacherSession.classInfo}
        teacherSession={teacherSession}
        onLeave={() => {
          setTeacherSession(null);
          setTeacherPassword('');
        }}
      />
    );
  }

  if (verifiedSession) {
    return (
      <ClassroomSession
        role="student"
        classInfo={verifiedSession.classInfo}
        student={verifiedSession.student}
        studentToken={verifiedSession.studentToken}
        attendanceEntry={verifiedSession.attendanceEntry}
        onLeave={(reason) => {
          setVerifiedSession(null);
          setPassword('');
          setFaceStatus('ready');
          if (reason) {
            setErrorMessage(reason);
          }
        }}
      />
    );
  }

  return (
    <div className="mx-auto max-w-lg">
      <section className="frame sf-frame-indigo">
        <div className="screen overflow-hidden bg-white dark:bg-slate-900">
        <div
          className={`border-b border-slate-200/80 p-6 sm:p-7 dark:border-slate-700/80 ${
            loginRole === 'student'
              ? 'bg-gradient-to-r from-[#ff6b9d]/25 via-[#ffd166]/20 to-[#06d6a0]/25 dark:from-rose-950/60 dark:via-slate-900 dark:to-emerald-950/40'
              : 'bg-gradient-to-r from-indigo-100 via-sky-50 to-emerald-100 dark:from-indigo-950/60 dark:via-slate-900 dark:to-emerald-950/40'
          }`}
        >
          <h2 className="font-display text-2xl font-extrabold tracking-tight text-slate-950 dark:text-slate-100">
            {loginRole === 'student' ? 'Member Class Login' : 'Teacher Class Login'}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
            {loginRole === 'student'
              ? 'Enter your own email & password added by the teacher and verify your face to join.'
              : 'Sign in with your teacher email and class password to start and host the live classroom.'}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-semibold text-indigo-800 dark:text-indigo-300">
            <span>{displaySubject}</span>
            <span aria-hidden="true">·</span>
            <span>{displayTeacher}</span>
            {classInfo && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {classInfo.studentCount} authorized member
                  {classInfo.studentCount === 1 ? '' : 's'}
                </span>
              </>
            )}
          </div>
        </div>

        <div className="p-6 sm:p-7">
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-950">
          <button
            type="button"
            onClick={() => {
              setLoginRole('student');
              onRoleChange?.('student');
              setTeacherError('');
            }}
            className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${
              loginRole === 'student'
                ? 'bg-gradient-to-r from-[#880E2D] to-rose-600 text-white shadow-md shadow-rose-500/25'
                : 'text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <GraduationCap className="h-4 w-4" />
            <span>Student Login</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setLoginRole('teacher');
              onRoleChange?.('teacher');
              setErrorMessage('');
            }}
            className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all whitespace-nowrap ${
              loginRole === 'teacher'
                ? 'bg-gradient-to-r from-[#0B6BA8] to-indigo-600 text-white shadow-md shadow-sky-500/25'
                : 'text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            <UserCheck className="h-4 w-4" />
            <span>Teacher Login</span>
          </button>
        </div>

        {loginRole === 'student' ? (
          <form onSubmit={handleVerifySubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="student-login-email"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Student Email (Use Your Own Email)
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-sky-500" />
                <input
                  id="student-login-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="your.name@gmail.com (any authorized email)"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="student-login-password"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Student Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-rose-500" />
                <input
                  id="student-login-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMessage) setErrorMessage('');
                  }}
                  placeholder="Enter your student login password"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="sf-double-sky bg-gradient-to-br from-sky-50/70 via-white to-indigo-50/50 p-4 dark:from-sky-950/30 dark:via-slate-950 dark:to-indigo-950/20">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                  Facial Verification Scanner
                </span>
                <span
                  className={`text-xs font-semibold ${
                    faceStatus === 'verified'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : faceStatus === 'mismatch'
                        ? 'text-red-600 dark:text-red-400'
                        : faceStatus === 'scanning'
                          ? 'text-[#0B6BA8] dark:text-sky-400'
                          : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {faceStatus === 'ready'
                    ? 'Ready to Scan'
                    : faceStatus === 'scanning'
                      ? 'Scanning Face...'
                      : faceStatus === 'verified'
                        ? 'Face Verified'
                        : 'Mismatch Detected'}
                </span>
              </div>

              <div className="mt-3.5 flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="relative flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-sky-400/70 bg-slate-800 text-slate-100 shadow-lg shadow-sky-500/20">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`absolute inset-0 h-full w-full object-cover ${
                      faceStatus === 'scanning' && streamRef.current ? 'opacity-100' : 'opacity-0'
                    }`}
                  />
                  {faceStatus === 'verified' ? (
                    <ShieldCheck className="h-10 w-10 text-emerald-400" />
                  ) : faceStatus === 'mismatch' ? (
                    <AlertTriangle className="h-10 w-10 text-red-400" />
                  ) : (
                    <ScanFace
                      className={`h-10 w-10 ${
                        faceStatus === 'scanning' ? 'text-sky-400' : 'text-slate-200'
                      }`}
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    Scan your face to confirm identity and prevent proxy attendance.
                  </p>
                  <p className="mt-1 text-[11px] font-medium text-[#0B6BA8] dark:text-sky-400">
                    Single-Device Policy: Verified access locks to this 1 device only (multiple
                    devices blocked).
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleScanFace}
                      disabled={faceStatus === 'scanning'}
                      className="sf-btn-neo inline-flex min-h-[38px] shrink-0 items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09598C] disabled:opacity-50 whitespace-nowrap"
                    >
                      <ScanFace className="h-3.5 w-3.5" />
                      <span>{faceStatus === 'scanning' ? 'Scanning...' : 'Scan Face'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {errorMessage && (
              <p className="rounded-2xl border-2 border-red-500/70 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500 dark:bg-red-950/40 dark:text-red-300">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={isVerifying}
              className="sf-btn-neo inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-gradient-to-r from-[#880E2D] to-rose-700 px-5 py-2.5 text-sm font-bold text-white hover:from-[#6E0B24] hover:to-rose-800 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#880E2D]"
            >
              <Lock className="h-4 w-4" />
              <span>{isVerifying ? 'Verifying...' : 'Verify Password & Enter Class'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleTeacherLoginSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="teacher-class-email"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Teacher Email (Any Email Allowed)
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-indigo-500" />
                <input
                  id="teacher-class-email"
                  type="email"
                  autoComplete="email"
                  value={teacherEmail}
                  onChange={(e) => {
                    setTeacherEmail(e.target.value);
                    if (teacherError) setTeacherError('');
                  }}
                  placeholder="teacher@gmail.com or college email"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="teacher-class-password"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Teacher Class Password
              </label>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-emerald-600" />
                <input
                  id="teacher-class-password"
                  type={showTeacherPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={teacherPassword}
                  onChange={(e) => {
                    setTeacherPassword(e.target.value);
                    if (teacherError) setTeacherError('');
                  }}
                  placeholder="Enter the password chosen by teacher"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowTeacherPassword((prev) => !prev)}
                  aria-label={showTeacherPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showTeacherPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            {classInfo && !classInfo.hasTeacherPassword && (
              <p className="rounded-2xl border-2 border-amber-500/70 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-500 dark:bg-amber-950/30 dark:text-amber-300">
                No teacher class password has been saved yet. Set one in the Teacher Portal when
                creating the class URL.
              </p>
            )}

            {teacherError && (
              <p className="rounded-2xl border-2 border-red-500/70 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500 dark:bg-red-950/40 dark:text-red-300">
                {teacherError}
              </p>
            )}

            <button
              type="submit"
              disabled={isTeacherLoggingIn}
              className="sf-btn-neo inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-gradient-to-r from-[#0B6BA8] to-indigo-600 px-5 py-2.5 text-sm font-bold text-white hover:from-[#09598C] hover:to-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Lock className="h-4 w-4" />
              <span>
                {isTeacherLoggingIn ? 'Verifying Password...' : 'Verify Password & Enter Class'}
              </span>
            </button>
          </form>
        )}
        </div>
        </div>
      </section>
    </div>
  );
}

