import crypto from 'node:crypto';
import fs from 'node:fs';
import type {IncomingMessage} from 'node:http';
import path from 'node:path';
import type {Duplex} from 'node:stream';
import {promisify} from 'node:util';
import express, {type NextFunction, type Request, type Response} from 'express';
import {GoogleGenAI} from '@google/genai';
import JSZip from 'jszip';
import {createServer as createViteServer} from 'vite';
import {WebSocket, WebSocketServer} from 'ws';
import {
  computeExpiresAt,
  RETENTION_DAYS,
  SkillForgeDatabase,
} from './server/db.ts';
import {SMRU_STUDENT_DIRECTORY} from './server/smruDirectory.ts';

const scryptAsync = promisify(crypto.scrypt) as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: crypto.ScryptOptions,
) => Promise<Buffer>;

interface StoredStudent {
  id: string;
  name: string;
  email: string;
  memberNumber?: string;
  passwordSalt: string;
  passwordHash: string;
  addedAt: string;
  boundDeviceId?: string;
  boundDeviceLabel?: string;
  boundAt?: string;
}

interface StoredAttendance {
  id: string;
  studentId: string;
  studentName: string;
  studentEmail: string;
  faceStatus: 'Verified' | 'Mismatch';
  verifiedAt: string;
  lastSeenAt?: string;
  leftAt?: string;
  joinCount?: number;
  handRaised?: boolean;
  sessionToken?: string;
}

interface StoredChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderEmail: string;
  senderRole: 'teacher' | 'student';
  messageType?: 'chat' | 'doubt';
  resolved?: boolean;
  text: string;
  sentAt: string;
}

interface ChatParticipantSummary {
  senderName: string;
  senderEmail: string;
  senderRole: 'teacher' | 'student';
  messageCount: number;
}

interface StoredTeacherReport {
  id: string;
  sentTo: string;
  subject: string;
  generatedAt: string;
  totalEnrolled: number;
  presentCount: number;
  absentCount: number;
  chatMessageCount: number;
  doubtCount?: number;
  chatSenders: ChatParticipantSummary[];
  attendance: StoredAttendance[];
  chatMessages: StoredChatMessage[];
  emailBody: string;
  mailtoUrl: string;
  videoLink?: string;
  videoActivityCount?: number;
  gmailSentAt?: string;
  gmailMessageId?: string;
  durationSeconds?: number;
  durationLabel?: string;
  recordingFileName?: string;
}

interface StoredMediaActivity {
  id: string;
  presenterId: string;
  presenterName: string;
  mode: 'screen' | 'whiteboard' | 'slide' | 'notes';
  title: string;
  timestamp: string;
}

interface StoredBreakoutRoom {
  id: string;
  name: string;
  topic: string;
  memberIds: string[];
  memberNames: string[];
}

interface StoredMeetingWorkflow {
  currentStage: 1 | 2 | 3 | 4 | 5 | 6;
  welcomeNote: string;
  groundRules: string;
  agendaSchedule: string;
  learningObjectives: string;
  expectedOutcomes: string;
  announcements: string;
  breakoutActivity: string;
  breakoutRooms: StoredBreakoutRoom[];
  homeworkNextSteps: string;
  materialsLink: string;
  updatedAt: string;
}

interface StoredClassSession {
  id: string;
  teacherToken: string;
  teacherName: string;
  subject: string;
  teacherEmail: string;
  teacherPasswordSalt?: string;
  teacherPasswordHash?: string;
  teacherInClass?: boolean;
  teacherBoundDeviceId?: string;
  teacherBoundDeviceLabel?: string;
  recordingFileName?: string;
  recordingUploadedAt?: string;
  createdAt: string;
  expiresAt: string;
  status: 'active' | 'ended';
  endedAt?: string;
  directorySeeded?: boolean;
  students: StoredStudent[];
  attendance: StoredAttendance[];
  chatMessages: StoredChatMessage[];
  mediaHistory?: StoredMediaActivity[];
  lastScreenCapture?: {
    dataUrl: string;
    title: string;
    presenterName: string;
    mode: string;
    capturedAt: string;
  };
  videoParticipants?: string[];
  workflow?: StoredMeetingWorkflow;
  lastReport?: StoredTeacherReport;
}

function isValidEmail(email: string): boolean {
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  return Boolean(local && domain && domain.includes('.') && !domain.startsWith('.') && !domain.endsWith('.'));
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'classes.json');
const DIRECTORY_FILE = path.join(DATA_DIR, 'smru_directory.json');
const SCRYPT_OPTIONS: crypto.ScryptOptions = {N: 4096, r: 8, p: 1};

interface StoredSharedScreen {
  active: boolean;
  mode: 'screen' | 'whiteboard' | 'slide' | 'notes';
  presenterId: string;
  presenterName: string;
  title: string;
  imageDataUrl?: string;
  notesText?: string;
  updatedAt: string;
}

interface StoredParticipantMedia {
  videoOn: boolean;
  micOn: boolean;
  cameraFrame?: string;
  verifiedPhoto?: string;
  updatedAt: string;
}

const classes = new Map<string, StoredClassSession>();
const activeScreenShares = new Map<string, StoredSharedScreen>();
const activeParticipantMedia = new Map<string, Map<string, StoredParticipantMedia>>();
let cachedDirectory: StoredStudent[] = [];
let db: SkillForgeDatabase;

interface RoomClient {
  ws: WebSocket;
  classId: string;
  participantId: string;
  role: 'teacher' | 'student';
  isAlive: boolean;
  lastPresenceAt: number;
}

const roomSockets = new Map<string, Set<RoomClient>>();
const broadcastTimers = new Map<string, NodeJS.Timeout>();
// Zoom-style Lock Meeting: classIds currently locked by the host.
// In-memory only (a lock is a live-meeting setting, not roster data).
const lockedMeetings = new Set<string>();

function getClassMediaMap(classId: string): Map<string, StoredParticipantMedia> {
  let map = activeParticipantMedia.get(classId);
  if (!map) {
    map = new Map<string, StoredParticipantMedia>();
    activeParticipantMedia.set(classId, map);
  }
  return map;
}

// Per-class dirty tracking & batched SQLite WAL persistence (zero global JSON lock)
const dirtyClassIds = new Set<string>();
let persistTimer: NodeJS.Timeout | null = null;
let writeInFlight: Promise<void> = Promise.resolve();

async function flushPersistToDisk(targetClassId?: string): Promise<void> {
  if (persistTimer && !targetClassId) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }

  if (targetClassId) {
    dirtyClassIds.add(targetClassId);
  }

  const runWrite = async () => {
    const ids = targetClassId ? [targetClassId] : Array.from(dirtyClassIds);
    for (const id of ids) {
      dirtyClassIds.delete(id);
      const session = classes.get(id);
      if (session && db) {
        try {
          db.saveClassSession(session);
        } catch (err) {
          console.error(`SQLite persist failed for class ${id}:`, err);
        }
      }
    }
  };

  writeInFlight = writeInFlight.then(runWrite);
  return writeInFlight;
}

function schedulePersist(classId?: string): void {
  if (classId) {
    dirtyClassIds.add(classId);
  } else {
    for (const id of classes.keys()) {
      dirtyClassIds.add(id);
    }
  }
  if (persistTimer) {
    return;
  }
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void flushPersistToDisk();
  }, 120);
}

function hashPasswordSync(password: string, salt?: string): {salt: string; hash: string} {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64, SCRYPT_OPTIONS).toString('hex');
  return {salt: actualSalt, hash: derived};
}

async function hashPasswordAsync(password: string, salt?: string): Promise<{salt: string; hash: string}> {
  const actualSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, actualSalt, 64, SCRYPT_OPTIONS);
  return {salt: actualSalt, hash: derived.toString('hex')};
}

async function verifyPasswordAsync(
  password: string,
  salt: string,
  expectedHash: string,
): Promise<boolean> {
  const derived = await scryptAsync(password, salt, 64, SCRYPT_OPTIONS);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

function safeTokenCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// Teacher one-device rule (same as students): first teacher login binds the
// class to that device; other devices are denied for this class.
// Login rate limiting: max 10 attempts per email+class+IP per 5 minutes.
const loginAttempts = new Map<string, {count: number; resetAt: number}>();
function isLoginRateLimited(req: Request): boolean {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0]?.trim();
  const ip = forwarded || req.ip || 'unknown';
  const email = String((req.body as {email?: unknown} | undefined)?.email ?? '')
    .trim()
    .toLowerCase();
  const key = `${ip}|${String(req.params.classId ?? '')}|${email}`;
  const now = Date.now();
  if (loginAttempts.size > 10000) {
    for (const [k, v] of loginAttempts) {
      if (v.resetAt < now) loginAttempts.delete(k);
    }
  }
  const cur = loginAttempts.get(key);
  if (!cur || cur.resetAt < now) {
    loginAttempts.set(key, {count: 1, resetAt: now + 5 * 60 * 1000});
    return false;
  }
  cur.count += 1;
  return cur.count > 10;
}
function loginRateLimitedResponse(res: Response): void {
  res.status(429).json({error: 'Too many login attempts. Please wait a few minutes and try again.'});
}

function checkAndBindTeacherDevice(
  session: StoredClassSession,
  deviceIdRaw: unknown,
  deviceLabelRaw: unknown,
): {ok: true} | {ok: false; error: string} {
  const deviceId = String(deviceIdRaw ?? '').trim().slice(0, 128);
  const deviceLabel = String(deviceLabelRaw ?? '').trim().slice(0, 80);
  if (!deviceId || deviceId.length < 8) {
    return {
      ok: false,
      error:
        'Device verification is required for the teacher. Please refresh this page and try again.',
    };
  }
  if (session.teacherBoundDeviceId) {
    if (!safeTokenCompare(session.teacherBoundDeviceId, deviceId)) {
      return {
        ok: false,
        error: `Access denied: This class teacher account is locked to one device (${session.teacherBoundDeviceLabel || 'Teacher Device'}). Open this class on that same device, or create a new class URL from your new device.`,
      };
    }
    return {ok: true};
  }
  session.teacherBoundDeviceId = deviceId;
  session.teacherBoundDeviceLabel = deviceLabel || 'Teacher Device';
  schedulePersist(session.id);
  return {ok: true};
}

function initializeDirectory(): StoredStudent[] {
  try {
    if (fs.existsSync(DIRECTORY_FILE)) {
      const raw = fs.readFileSync(DIRECTORY_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredStudent[];
      if (Array.isArray(parsed) && parsed.length === SMRU_STUDENT_DIRECTORY.length) {
        return parsed;
      }
    }
  } catch {
    // Rebuild directory file if unreadable
  }

  const now = new Date().toISOString();
  const built: StoredStudent[] = SMRU_STUDENT_DIRECTORY.map((entry, idx) => {
    const email = entry.email.trim().toLowerCase();
    return {
      id: `smru-${String(idx + 1).padStart(3, '0')}`,
      name: entry.name.trim(),
      email,
      passwordSalt: entry.passwordSalt,
      passwordHash: entry.passwordHash,
      addedAt: now,
    };
  });

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    fs.writeFileSync(DIRECTORY_FILE, JSON.stringify(built, null, 2), 'utf8');
  } catch {
    // Non-fatal if filesystem is read-only
  }

  return built;
}

function cloneDirectoryStudents(studentIds?: string[]): StoredStudent[] {
  if (Array.isArray(studentIds) && studentIds.length > 0) {
    const wanted = new Set(studentIds.map((id) => String(id).trim()));
    return cachedDirectory.filter((s) => wanted.has(s.id)).map((student) => ({...student}));
  }
  return cachedDirectory.map((student) => ({...student}));
}

function mergeMissingDirectoryStudents(
  session: StoredClassSession,
  studentIds?: string[],
): number {
  const existingEmails = new Set(session.students.map((s) => s.email.toLowerCase()));
  const pool =
    Array.isArray(studentIds) && studentIds.length > 0
      ? cachedDirectory.filter((s) => studentIds.includes(s.id))
      : cachedDirectory;
  let added = 0;
  for (const dirStudent of pool) {
    if (!existingEmails.has(dirStudent.email.toLowerCase())) {
      session.students.push({...dirStudent});
      existingEmails.add(dirStudent.email.toLowerCase());
      added += 1;
    }
  }
  session.directorySeeded = true;
  return added;
}

function createDefaultWorkflow(session: Pick<StoredClassSession, 'subject' | 'teacherName' | 'createdAt'>): StoredMeetingWorkflow {
  return {
    currentStage: 1,
    welcomeNote: `Welcome to ${session.subject} with ${session.teacherName}. Connect 2–3 mins early and keep your mic muted upon entry.`,
    groundRules: 'Keep microphone muted unless speaking · Use Raise Hand or Tag as Doubt in Chat · Stay on camera when requested for roll call.',
    agendaSchedule: '1. Join & A/V Check · 2. Welcome & Roll Call · 3. Core Lesson · 4. Group Breakouts · 5. Open Q&A · 6. Action Items',
    learningObjectives: `Master core concepts of ${session.subject} and verify practical understanding through group exercises.`,
    expectedOutcomes: 'Complete live attendance roll call, collaborate in breakout groups, resolve open doubts, and note homework.',
    announcements: 'Ensure your audio, camera, and Wi-Fi are checked. Post questions anytime using the Tag as Doubt button.',
    breakoutActivity: 'Discuss the topic prompt with your breakout group and post one summary insight or doubt back in the main chat.',
    breakoutRooms: [],
    homeworkNextSteps: `Review today's ${session.subject} notes and complete the follow-up practice task before the next session.`,
    materialsLink: '',
    updatedAt: session.createdAt,
  };
}

function ensureWorkflowDefaults(session: StoredClassSession): StoredMeetingWorkflow {
  const base = createDefaultWorkflow(session);
  if (!session.workflow) {
    session.workflow = base;
    return session.workflow;
  }
  const stageNum = Number(session.workflow.currentStage);
  const validStage: 1 | 2 | 3 | 4 | 5 | 6 =
    stageNum >= 1 && stageNum <= 6 ? (stageNum as 1 | 2 | 3 | 4 | 5 | 6) : 1;
  session.workflow = {
    currentStage: validStage,
    welcomeNote: session.workflow.welcomeNote ?? base.welcomeNote,
    groundRules: session.workflow.groundRules ?? base.groundRules,
    agendaSchedule: session.workflow.agendaSchedule ?? base.agendaSchedule,
    learningObjectives: session.workflow.learningObjectives ?? base.learningObjectives,
    expectedOutcomes: session.workflow.expectedOutcomes ?? base.expectedOutcomes,
    announcements: session.workflow.announcements ?? base.announcements,
    breakoutActivity: session.workflow.breakoutActivity ?? base.breakoutActivity,
    breakoutRooms: Array.isArray(session.workflow.breakoutRooms)
      ? session.workflow.breakoutRooms
      : [],
    homeworkNextSteps: session.workflow.homeworkNextSteps ?? base.homeworkNextSteps,
    materialsLink: session.workflow.materialsLink ?? base.materialsLink,
    updatedAt: session.workflow.updatedAt ?? base.updatedAt,
  };
  return session.workflow;
}

function ensureSessionDefaults(session: StoredClassSession): void {
  if (!session.status) {
    session.status = 'active';
  }
  if (!session.expiresAt) {
    session.expiresAt = computeExpiresAt(session.createdAt || new Date().toISOString());
  }
  if (!Array.isArray(session.chatMessages)) {
    session.chatMessages = [
      {
        id: 'msg-welcome',
        senderId: 'teacher',
        senderName: session.teacherName,
        senderEmail: session.teacherEmail,
        senderRole: 'teacher',
        text: `Welcome to ${session.subject}. Your attendance and identity verification are recorded.`,
        sentAt: session.createdAt,
      },
    ];
  }
  if (!Array.isArray(session.attendance)) {
    session.attendance = [];
  }
  if (!Array.isArray(session.students)) {
    session.students = [];
  }
  ensureWorkflowDefaults(session);
}

function disconnectRevokedStudentSockets(classId: string, targetStudentId?: string): void {
  const clients = roomSockets.get(classId);
  if (!clients || clients.size === 0) return;
  for (const client of Array.from(clients)) {
    if (client.role !== 'student') continue;
    if (targetStudentId && client.participantId !== targetStudentId) continue;
    clients.delete(client);
    try {
      client.ws.close(4403, 'Access revoked or device session reset.');
    } catch {
      // Ignore close error
    }
  }
  if (clients.size === 0) {
    roomSockets.delete(classId);
  }
}

function evictClassFromMemory(classId: string): void {
  classes.delete(classId);
  dirtyClassIds.delete(classId);
  activeScreenShares.delete(classId);
  activeParticipantMedia.delete(classId);
  const timer = broadcastTimers.get(classId);
  if (timer) {
    clearTimeout(timer);
    broadcastTimers.delete(classId);
  }
  const clients = roomSockets.get(classId);
  if (clients) {
    for (const client of clients) {
      try {
        client.ws.close(4410, 'Class session expired or deleted.');
      } catch {
        // Ignore close error
      }
    }
    roomSockets.delete(classId);
  }
}

function runMonthlyRetentionSweep(): {
  purgedLogCount: number;
  cutoffIso: string;
  nextCycleExpiresAt: string;
} {
  if (!db) {
    const nowIso = new Date().toISOString();
    return {
      purgedLogCount: 0,
      cutoffIso: nowIso,
      nextCycleExpiresAt: computeExpiresAt(nowIso),
    };
  }
  const result = db.purgeExpiredLogs();
  const cutoffMs = Date.parse(result.cutoffIso);
  const nowIso = new Date().toISOString();

  // Only remove monthly activity logs (>30 days) in memory — NEVER delete classes or already-added member names, numbers, or emails
  for (const session of classes.values()) {
    session.chatMessages = session.chatMessages.filter(
      (m) => m.id === 'msg-welcome' || Date.parse(m.sentAt) > cutoffMs,
    );
    session.attendance = session.attendance.filter(
      (a) => Date.parse(a.verifiedAt) > cutoffMs,
    );
    if (session.expiresAt <= nowIso) {
      session.mediaHistory = undefined;
      session.lastScreenCapture = undefined;
      session.videoParticipants = undefined;
      session.lastReport = undefined;
      session.expiresAt = result.nextCycleExpiresAt;
      scheduleRoomFeedBroadcast(session.id);
    }
  }
  return result;
}

function loadPersistedClasses(): void {
  db = new SkillForgeDatabase(DATA_DIR);
  runMonthlyRetentionSweep();

  const dbSessions = db.loadAllActiveClasses() as unknown as StoredClassSession[];
  let migrated = false;

  if (dbSessions.length > 0) {
    for (const item of dbSessions) {
      if (item?.id && item?.teacherToken) {
        ensureSessionDefaults(item);
        if (!item.directorySeeded) {
          mergeMissingDirectoryStudents(item);
          db.saveClassSession(item);
        }
        classes.set(item.id, item);
      }
    }
    return;
  }

  // One-time seamless migration from legacy .data/classes.json into SQLite WAL database
  try {
    if (!fs.existsSync(DATA_FILE)) {
      return;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredClassSession[];
    const nowIso = new Date().toISOString();
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item?.id && item?.teacherToken) {
          ensureSessionDefaults(item);
          if (item.expiresAt <= nowIso) {
            item.attendance = [];
            item.chatMessages = item.chatMessages.filter((m) => m.id === 'msg-welcome');
            item.mediaHistory = undefined;
            item.lastScreenCapture = undefined;
            item.videoParticipants = undefined;
            item.lastReport = undefined;
            item.expiresAt = computeExpiresAt(nowIso);
          }
          if (!item.directorySeeded) {
            mergeMissingDirectoryStudents(item);
          }
          classes.set(item.id, item);
          db.saveClassSession(item);
          migrated = true;
        }
      }
    }
    if (migrated) {
      console.log(`Migrated ${classes.size} class(es) into SQLite database.`);
    }
  } catch {
    // Ignore unreadable legacy cache
  }
}

function sanitizeAttendance(entry: StoredAttendance) {
  return {
    id: entry.id,
    studentId: entry.studentId,
    studentName: entry.studentName,
    studentEmail: entry.studentEmail,
    faceStatus: entry.faceStatus,
    verifiedAt: entry.verifiedAt,
    lastSeenAt: entry.lastSeenAt,
    leftAt: entry.leftAt,
    joinCount: entry.joinCount,
    handRaised: entry.handRaised,
  };
}

function sanitizeClassSession(session: StoredClassSession) {
  return {
    id: session.id,
    teacherName: session.teacherName,
    subject: session.subject,
    teacherEmail: session.teacherEmail,
    hasTeacherPassword: Boolean(session.teacherPasswordHash),
    createdAt: session.createdAt,
    expiresAt: session.expiresAt || computeExpiresAt(session.createdAt),
    retentionDays: RETENTION_DAYS,
    status: session.status,
    endedAt: session.endedAt,
    students: session.students.map((s) => ({
      id: s.id,
      name: s.name,
      email: s.email,
      ...(s.memberNumber ? {memberNumber: s.memberNumber} : {}),
      addedAt: s.addedAt,
      deviceBound: Boolean(s.boundDeviceId),
      ...(s.boundDeviceLabel ? {boundDeviceLabel: s.boundDeviceLabel} : {}),
      ...(s.boundAt ? {boundAt: s.boundAt} : {}),
    })),
    attendance: session.attendance.map(sanitizeAttendance),
    chatMessages: session.chatMessages,
    workflow: ensureWorkflowDefaults(session),
    lastReport: session.lastReport,
  };
}

function sanitizePublicClassInfo(session: StoredClassSession) {
  return {
    id: session.id,
    teacherName: session.teacherName,
    subject: session.subject,
    teacherEmail: session.teacherEmail,
    hasTeacherPassword: Boolean(session.teacherPasswordHash),
    studentCount: session.students.length,
    status: session.status,
    expiresAt: session.expiresAt || computeExpiresAt(session.createdAt),
    retentionDays: RETENTION_DAYS,
  };
}

function buildSessionFeedPayload(session: StoredClassSession) {
  const classId = session.id;
  const mediaMap = activeParticipantMedia.get(classId);
  const teacherMedia = mediaMap?.get('teacher');
  const teacherActive = session.status === 'active' && (session.teacherInClass ?? true);

  const rosterIds = new Set(session.students.map((s) => s.id));
  let videoFrameBudget = 24;
  const participants = [
    {
      id: 'teacher',
      name: session.teacherName,
      email: session.teacherEmail,
      role: 'teacher' as const,
      joinedAt: session.createdAt,
      active: teacherActive,
      videoOn: teacherActive && Boolean(teacherMedia?.videoOn),
      micOn: teacherActive && Boolean(teacherMedia?.micOn),
      ...(teacherActive && teacherMedia?.videoOn && teacherMedia?.cameraFrame
        ? (() => {
            videoFrameBudget -= 1;
            return {cameraFrame: teacherMedia.cameraFrame};
          })()
        : {}),
    },
    ...session.attendance
      .filter((entry) => rosterIds.has(entry.studentId))
      .map((entry) => {
        const isActive = !entry.leftAt && session.status === 'active';
        const media = mediaMap?.get(entry.studentId);
        const canSendFrame =
          isActive && Boolean(media?.videoOn && media?.cameraFrame) && videoFrameBudget > 0;
        if (canSendFrame) {
          videoFrameBudget -= 1;
        }
        return {
          id: entry.studentId,
          name: entry.studentName,
          email: entry.studentEmail,
          role: 'student' as const,
          joinedAt: entry.verifiedAt,
          active: isActive,
          handRaised: Boolean(entry.handRaised),
          videoOn: isActive && Boolean(media?.videoOn),
          micOn: isActive && Boolean(media?.micOn),
          ...(canSendFrame ? {cameraFrame: media!.cameraFrame} : {}),
          ...(media?.verifiedPhoto && videoFrameBudget >= 0
            ? {verifiedPhoto: media.verifiedPhoto}
            : {}),
        };
      }),
  ];

  return {
    status: session.status,
    endedAt: session.endedAt,
    totalEnrolled: session.students.length,
    liveConnectedCount: roomSockets.get(classId)?.size ?? 0,
    expiresAt: session.expiresAt || computeExpiresAt(session.createdAt),
    participants,
    // Keep live WS frames lean at Google-scale daily concurrency while full history stays in SQLite/reports
    chatMessages: session.chatMessages.slice(-250),
    workflow: ensureWorkflowDefaults(session),
    screenShare: activeScreenShares.get(classId) ?? null,
    meetingLocked: lockedMeetings.has(classId),
  };
}

function broadcastDelta(classId: string, payload: Record<string, unknown>): void {
  const clients = roomSockets.get(classId);
  if (!clients || clients.size === 0) {
    return;
  }
  const encoded = JSON.stringify(payload);
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    try {
      client.ws.send(encoded);
    } catch {
      // Ignore send error on closing socket
    }
  }
}

function broadcastRoomNow(classId: string): void {
  const session = classes.get(classId);
  const clients = roomSockets.get(classId);
  if (!session || !clients || clients.size === 0) {
    return;
  }
  const feedPayload = JSON.stringify({
    type: 'room:feed',
    feed: buildSessionFeedPayload(session),
  });
  let teacherPayload: string | null = null;

  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    try {
      client.ws.send(feedPayload);
      if (client.role === 'teacher') {
        if (!teacherPayload) {
          teacherPayload = JSON.stringify({
            type: 'teacher:session',
            classSession: sanitizeClassSession(session),
          });
        }
        client.ws.send(teacherPayload);
      }
    } catch {
      // Ignore send error on closing socket
    }
  }
}

function scheduleRoomFeedBroadcast(classId: string, immediate = false): void {
  const clients = roomSockets.get(classId);
  if (!clients || clients.size === 0) {
    return;
  }
  if (immediate) {
    const existing = broadcastTimers.get(classId);
    if (existing) {
      clearTimeout(existing);
      broadcastTimers.delete(classId);
    }
    broadcastRoomNow(classId);
    return;
  }
  if (broadcastTimers.has(classId)) {
    return;
  }
  // Adaptive coalescing for unlimited concurrent room users (90ms -> 250ms -> 450ms)
  const delayMs = clients.size > 150 ? 450 : clients.size > 25 ? 250 : 90;
  const timer = setTimeout(() => {
    broadcastTimers.delete(classId);
    broadcastRoomNow(classId);
  }, delayMs);
  broadcastTimers.set(classId, timer);
}

function resolveSafeAppOrigin(rawOrigin?: unknown): string {
  if (typeof rawOrigin === 'string') {
    const trimmed = rawOrigin.trim().replace(/\/+$/, '');
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return `${parsed.protocol}//${parsed.host}`;
      }
    } catch {
      // Fall back to configured app origin
    }
  }
  const envOrigin = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envOrigin) return envOrigin;
  return 'https://ais-pre-nynocwas3vzgcd3u4ypvdu-938256572673.asia-northeast1.run.app';
}

function buildTeacherReport(
  session: StoredClassSession,
  appOrigin?: unknown,
): StoredTeacherReport {
  const generatedAt = new Date().toISOString();
  const baseOrigin = resolveSafeAppOrigin(appOrigin);
  const startMs = Date.parse(session.createdAt);
  const endMs = Date.parse(session.endedAt || generatedAt);
  const durationSeconds =
    Number.isFinite(startMs) && Number.isFinite(endMs)
      ? Math.max(0, Math.round((endMs - startMs) / 1000))
      : 0;
  const durationHours = Math.floor(durationSeconds / 3600);
  const durationMinutes = Math.floor((durationSeconds % 3600) / 60);
  const durationSecs = durationSeconds % 60;
  const durationLabel =
    durationHours > 0
      ? `${durationHours}h ${durationMinutes}m ${durationSecs}s`
      : durationMinutes > 0
        ? `${durationMinutes}m ${durationSecs}s`
        : `${durationSecs}s`;
  const recordingUrl = session.recordingFileName
    ? `${baseOrigin}/api/classes/${session.id}/recording?teacherToken=${encodeURIComponent(session.teacherToken)}`
    : '';
  const attendanceList = [...session.attendance].sort((a, b) =>
    a.studentName.localeCompare(b.studentName),
  );
  const chatMessages = [...session.chatMessages];

  const senderMap = new Map<string, ChatParticipantSummary>();
  for (const msg of chatMessages) {
    const key = msg.senderEmail.toLowerCase();
    const existing = senderMap.get(key);
    if (existing) {
      existing.messageCount += 1;
    } else {
      senderMap.set(key, {
        senderName: msg.senderName,
        senderEmail: msg.senderEmail,
        senderRole: msg.senderRole,
        messageCount: 1,
      });
    }
  }

  const chatSenders = Array.from(senderMap.values()).sort(
    (a, b) => b.messageCount - a.messageCount || a.senderName.localeCompare(b.senderName),
  );

  const totalEnrolled = session.students.length;
  const presentCount = attendanceList.length;
  const absentCount = Math.max(0, totalEnrolled - presentCount);

  const formatTime = (iso?: string) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
    } catch {
      return iso;
    }
  };

  const attendanceLines =
    attendanceList.length === 0
      ? ['No students checked in during this session.']
      : attendanceList.map(
          (entry, index) =>
            `${index + 1}. ${entry.studentName} (${entry.studentEmail}) - Face ${entry.faceStatus} - Joined ${formatTime(entry.verifiedAt)}${entry.leftAt ? ` - Left ${formatTime(entry.leftAt)}` : ''}`,
        );

  const presentIds = new Set(attendanceList.map((entry) => entry.studentId));
  const absentList = session.students
    .filter((s) => !presentIds.has(s.id))
    .sort((a, b) => a.name.localeCompare(b.name));

  const absentLines =
    absentList.length === 0
      ? ['All enrolled members attended this class.']
      : absentList.map((student, index) => `${index + 1}. ${student.name} (${student.email}) - Absent`);

  const chatSenderLines =
    chatSenders.length === 0
      ? ['No comment box participants recorded.']
      : chatSenders.map(
          (sender, index) =>
            `${index + 1}. ${sender.senderName} (${sender.senderEmail}) [${sender.senderRole}] - ${sender.messageCount} comment${sender.messageCount === 1 ? '' : 's'}`,
        );

  const doubtCount = chatMessages.filter((msg) => msg.messageType === 'doubt').length;

  const chatTranscriptLines =
    chatMessages.length === 0
      ? ['No messages were posted in the class comment box & doubt board.']
      : chatMessages.map((msg) => {
          const tag =
            msg.messageType === 'doubt'
              ? msg.resolved
                ? '[DOUBT - RESOLVED]'
                : '[DOUBT]'
              : '[COMMENT BOX]';
          return `[${formatTime(msg.sentAt)}] ${tag} ${msg.senderName} (${msg.senderEmail}): ${msg.text}`;
        });

  const mediaHistory = [...(session.mediaHistory ?? [])];
  const videoParticipants = [...(session.videoParticipants ?? [])];

  const mediaHistoryLines =
    mediaHistory.length === 0
      ? ['No screen share, whiteboard, slide, or live notes broadcasts recorded during this session.']
      : mediaHistory.map(
          (item, index) =>
            `${index + 1}. [${formatTime(item.timestamp)}] ${item.presenterName} — ${item.mode.toUpperCase()}: ${item.title}`,
        );

  const cameraParticipantsLine =
    videoParticipants.length === 0
      ? 'No live camera streams were activated during this session.'
      : videoParticipants.join(', ');

  const screenCaptureLine = session.lastScreenCapture
    ? `Captured (${session.lastScreenCapture.mode.toUpperCase()} by ${session.lastScreenCapture.presenterName}: "${session.lastScreenCapture.title}" at ${formatTime(session.lastScreenCapture.capturedAt)} — attached to email)`
    : 'No active screen-share image captured in this room.';

  const workflow = ensureWorkflowDefaults(session);
  const emailSubject = `SkillForge Teacher-Only Report (Attendance, Class Screen Video & Comment Box): ${session.subject}`;
  const emailBody = [
    `CONFIDENTIAL TEACHER-ONLY EMAIL — Sent ONLY to ${session.teacherEmail} (Never shared with anyone else)`,
    `SkillForge Complete Post-Class Report: Attendance + Class Screen Video + Comment Box`,
    `==================================================================================`,
    `Subject: ${session.subject}`,
    `Teacher: ${session.teacherName} (${session.teacherEmail})`,
    `Class ID: ${session.id}`,
    `Generated: ${new Date(generatedAt).toLocaleString()}`,
    `Class Started: ${new Date(session.createdAt).toLocaleString()}`,
    `Class Ended: ${session.endedAt ? new Date(session.endedAt).toLocaleString() : 'Still active when report generated'}`,
    `Session Duration: ${durationLabel} (${durationSeconds} seconds)`,
    ``,
    `1. ATTENDANCE REPORT (PRESENT & ABSENT)`,
    `--------------------------------------`,
    `Total Enrolled Members: ${totalEnrolled}`,
    `Present (Face & Device Verified): ${presentCount}`,
    `Absent: ${absentCount}`,
    ``,
    `MEMBERS WHO ATTENDED (${presentCount}):`,
    ...attendanceLines,
    ``,
    `MEMBERS WHO WERE ABSENT (${absentCount}):`,
    ...absentLines,
    ``,
    `2. CLASS SCREEN VIDEO & LIVE BROADCAST DETAILS`,
    `----------------------------------------------`,
    `Session Duration: ${durationLabel} (${durationSeconds} seconds)`,
    `Recorded Session Video: ${recordingUrl || 'No recording was uploaded for this session (use the Record button in the meeting toolbar during class)'}`,
    ...(session.recordingFileName
      ? [`Recording File: ${session.recordingFileName} (also attached to this email when sent via Gmail)`]
      : []),
    `Class Screen Capture Status: ${screenCaptureLine}`,
    `Class Recording / Materials Link: ${workflow.materialsLink || 'Not added by host'}`,
    `Live Camera Video Participants: ${cameraParticipantsLine}`,
    `Class Screen Share / Whiteboard / Slide Broadcasts (${mediaHistory.length}):`,
    ...mediaHistoryLines,
    ``,
    `3. COMMENT BOX & DOUBT BOARD (${chatMessages.length} messages, ${doubtCount} doubts)`,
    `----------------------------------------------------------------`,
    `COMMENT BOX PARTICIPANTS (${chatSenders.length}):`,
    ...chatSenderLines,
    ``,
    `FULL COMMENT BOX TRANSCRIPT:`,
    ...chatTranscriptLines,
    ``,
    `4. MEETING WORKFLOW SUMMARY`,
    `---------------------------`,
    `Agenda & Schedule: ${workflow.agendaSchedule}`,
    `Learning Objectives: ${workflow.learningObjectives}`,
    `Breakout Rooms Used: ${workflow.breakoutRooms.length}`,
    `Homework & Next Steps: ${workflow.homeworkNextSteps}`,
  ].join('\n');

  const mailtoUrl = `mailto:${encodeURIComponent(session.teacherEmail)}?subject=${encodeURIComponent(
    emailSubject,
  )}&body=${encodeURIComponent(emailBody.slice(0, 1800))}`;

  return {
    id: `rep-${crypto.randomBytes(4).toString('hex')}`,
    sentTo: session.teacherEmail,
    subject: emailSubject,
    generatedAt,
    totalEnrolled,
    presentCount,
    absentCount,
    chatMessageCount: chatMessages.length,
    doubtCount,
    chatSenders,
    attendance: attendanceList.map(sanitizeAttendance),
    chatMessages,
    emailBody,
    mailtoUrl,
    videoLink: recordingUrl || undefined,
    videoActivityCount: mediaHistory.length,
    durationSeconds,
    durationLabel,
    recordingFileName: session.recordingFileName,
    gmailSentAt: session.lastReport?.gmailSentAt,
    gmailMessageId: session.lastReport?.gmailMessageId,
  };
}

function extractDeviceId(req?: Request): string {
  if (!req) return '';
  const raw = req.headers['x-device-id'];
  return typeof raw === 'string' ? raw.trim().slice(0, 128) : '';
}

function findAuthorizedStudentByToken(
  session: StoredClassSession,
  token: string,
  reqDeviceId?: string,
): StoredAttendance | undefined {
  if (!token) return undefined;
  const entry = session.attendance.find(
    (a) => a.sessionToken && safeTokenCompare(token, a.sessionToken),
  );
  if (!entry) return undefined;
  // Ensure the student is STILL in the teacher's authorized roster AND matches their bound device
  const student = session.students.find(
    (s) => s.id === entry.studentId && s.email.toLowerCase() === entry.studentEmail.toLowerCase(),
  );
  if (!student) return undefined;
  if (student.boundDeviceId) {
    if (!reqDeviceId || !safeTokenCompare(student.boundDeviceId, reqDeviceId)) {
      return undefined;
    }
  }
  return entry;
}

function extractBearerToken(req: Request): string {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return '';
  }
  return auth.slice('Bearer '.length).trim();
}

function requireTeacherAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const classId = String(req.params.classId ?? '');
  const session = classes.get(classId);
  if (!session) {
    res.status(404).json({error: 'Class session not found.'});
    return;
  }
  const token = extractBearerToken(req);
  if (!token || !safeTokenCompare(token, session.teacherToken)) {
    res.status(401).json({error: 'Unauthorized teacher session.'});
    return;
  }
  res.locals.session = session;
  next();
}

async function startServer(): Promise<void> {
  cachedDirectory = initializeDirectory();
  loadPersistedClasses();
  try {
    // Persist the saved student directory in the database (hashes only),
    // alongside per-class rosters, so all students survive restarts in the DB.
    db.seedDirectoryStudents(cachedDirectory);
  } catch {
    // Directory remains available from the JSON cache if DB seeding fails
  }

  const purgeTimer = setInterval(() => {
    const sweep = runMonthlyRetentionSweep();
    if (sweep.purgedLogCount > 0) {
      console.log(
        `Monthly retention purge cleared ${sweep.purgedLogCount} expired log(s); member names & numbers preserved.`,
      );
    }
  }, 6 * 60 * 60 * 1000);
  purgeTimer.unref?.();

  const app = express();
  app.use(express.json({limit: '4mb'}));
  // Security headers on every response (camera/mic/display-capture stay
  // available to this origin; popups still work for Google sign-in).
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader(
      'Permissions-Policy',
      'camera=(self), microphone=(self), display-capture=(self), clipboard-write=(self)',
    );
    next();
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    let wsClients = 0;
    for (const set of roomSockets.values()) {
      wsClients += set.size;
    }
    res.json({
      ok: true,
      directoryCount: cachedDirectory.length,
      activeClasses: classes.size,
      wsClients,
      database: db.getStats(),
    });
  });

  // ---- AI Studio (generate everything: text/code/summary/MCQ + images) ----
  const getAiKey = () =>
    (process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY || '').trim();

  const aiNotConfigured = (res: Response) => {
    res.status(503).json({
      error:
        'AI is not configured yet. Set the GEMINI_API_KEY environment variable on the server (Railway → Variables), then redeploy. The API key is never shown in the browser.',
    });
  };

  app.post('/api/ai/chat', async (req: Request, res: Response) => {
    const prompt = String(req.body?.prompt ?? '').trim();
    const mode = String(req.body?.mode ?? 'chat');
    if (!prompt) {
      res.status(400).json({error: 'Please enter a prompt first.'});
      return;
    }
    if (prompt.length > 12000) {
      res.status(400).json({error: 'Prompt is too long (max 12000 characters).'});
      return;
    }
    const key = getAiKey();
    if (!key || key === 'MY_GEMINI_API_KEY') {
      aiNotConfigured(res);
      return;
    }
    const instructions: Record<string, string> = {
      chat: 'You are SkillForge AI, a helpful assistant. Answer clearly and concisely.',
      code: 'You are a coding assistant. Give correct, working code first, then a short explanation.',
      summary:
        'Summarize the following study material clearly with headings, key points and simple language.',
      explain: 'Explain the following concept simply like a teacher, with a small real-life example.',
      mcq: 'Create practice multiple-choice questions (4 options each) from the following material, with an answer key at the end.',
    };
    try {
      const ai = new GoogleGenAI({apiKey: key});
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const resp = await (ai.models as any).generateContent({
        model,
        contents: `${instructions[mode] ?? instructions.chat}\n\nUser request:\n${prompt}`,
      });
      const text: string =
        resp?.text ??
        (resp?.candidates?.[0]?.content?.parts ?? [])
          .map((part: any) => part?.text ?? '')
          .join('');
      if (!text.trim()) {
        res.status(502).json({error: 'The AI returned an empty response. Please try again.'});
        return;
      }
      res.json({text, mode});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      res.status(502).json({error: `AI service error: ${msg.slice(0, 300)}`});
    }
  });

  app.post('/api/ai/image', async (req: Request, res: Response) => {
    const prompt = String(req.body?.prompt ?? '').trim();
    if (!prompt) {
      res.status(400).json({error: 'Please describe the image first.'});
      return;
    }
    if (prompt.length > 1000) {
      res.status(400).json({error: 'Image prompt is too long (max 1000 characters).'});
      return;
    }
    const key = getAiKey();
    if (!key || key === 'MY_GEMINI_API_KEY') {
      aiNotConfigured(res);
      return;
    }
    try {
      const ai = new GoogleGenAI({apiKey: key});
      const model =
        process.env.GEMINI_IMAGE_MODEL || 'gemini-2.0-flash-preview-image-generation';
      const resp = await (ai.models as any).generateImages({
        model,
        prompt,
        config: {numberOfImages: 1},
      });
      const b64: string | undefined =
        resp?.generatedImages?.[0]?.image?.imageBytes ??
        resp?.generatedImages?.[0]?.image?.data;
      if (!b64) {
        res.status(502).json({error: 'The image model returned no image. Please try a different prompt.'});
        return;
      }
      res.json({image: `data:image/png;base64,${b64}`});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Image generation failed.';
      res.status(502).json({error: `Image AI error: ${msg.slice(0, 300)}`});
    }
  });

  // Compatibility endpoint for the Universal AI Tool frontend
  // (universal-ai-tool.html expects {status, response, model_used, latency_ms}).
  app.post('/api/generate', async (req: Request, res: Response) => {
    const t0 = Date.now();
    const prompt = String(req.body?.prompt ?? '').trim();
    const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
    if (!prompt) {
      res.status(400).json({status: 'error', response: 'Prompt is required.'});
      return;
    }
    const key = getAiKey();
    if (!key || key === 'MY_GEMINI_API_KEY') {
      res.json({
        status: 'engine_unavailable',
        execution_mode: 'cloud',
        model_used: model,
        latency_ms: Date.now() - t0,
        response:
          'AI is not available right now. The server owner must set GEMINI_API_KEY.',
      });
      return;
    }
    try {
      const ai = new GoogleGenAI({apiKey: key});
      const resp = await (ai.models as any).generateContent({model, contents: prompt});
      const text: string =
        resp?.text ??
        (resp?.candidates?.[0]?.content?.parts ?? [])
          .map((part: any) => part?.text ?? '')
          .join('');
      res.json({
        status: text.trim() ? 'success' : 'engine_unavailable',
        execution_mode: 'cloud',
        model_used: model,
        latency_ms: Date.now() - t0,
        response: text || 'AI returned an empty response. Please try again.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI request failed.';
      res.status(502).json({
        status: 'engine_unavailable',
        execution_mode: 'cloud',
        model_used: model,
        latency_ms: Date.now() - t0,
        response: `AI service error: ${msg.slice(0, 300)}`,
      });
    }
  });

  // Lab-report extraction for the Universal AI Tool health tab
  // (images -> JSON [{name,value,unit,min,max}] via Gemini vision).
  app.post('/api/ai/lab-report', async (req: Request, res: Response) => {
    const images = Array.isArray(req.body?.images)
      ? (req.body.images as unknown[]).filter(
          (x): x is string => typeof x === 'string' && x.startsWith('data:image/'),
        )
      : [];
    if (images.length === 0) {
      res.status(400).json({error: 'Please upload a lab report photo or PDF first.'});
      return;
    }
    const key = getAiKey();
    if (!key || key === 'MY_GEMINI_API_KEY') {
      aiNotConfigured(res);
      return;
    }
    const labPrompt =
      'These images are a medical lab report. Extract every test that has a numeric result AND a reference range printed in the report. Return ONLY a JSON array, no other text: [{"name":"","value":0,"unit":"","min":0,"max":0}]. Use the report\'s own reference range. For ranges like "<200" use min 0 and max 200; for ">40" use min 40 and a max of 100000. Skip tests with no numeric value or no range.';
    try {
      const ai = new GoogleGenAI({apiKey: key});
      const model = process.env.GEMINI_MODEL || 'gemini-2.0-flash';
      const parts: any[] = [{text: labPrompt}];
      for (const dataUrl of images.slice(0, 4)) {
        const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
        if (match) parts.push({inlineData: {mimeType: match[1], data: match[2]}});
      }
      const resp = await (ai.models as any).generateContent({model, contents: [{role: 'user', parts}]});
      const text: string =
        resp?.text ??
        (resp?.candidates?.[0]?.content?.parts ?? [])
          .map((part: any) => part?.text ?? '')
          .join('');
      const start = text.indexOf('[');
      const end = text.lastIndexOf(']');
      if (start < 0 || end <= start) {
        res.status(502).json({error: 'Could not find test values in this report. Try a clearer photo.'});
        return;
      }
      const parsed = JSON.parse(text.slice(start, end + 1)) as Array<Record<string, unknown>>;
      const items = parsed
        .map((x) => ({
          name: String(x.name ?? ''),
          value: Number(x.value),
          unit: String(x.unit ?? ''),
          min: Number(x.min),
          max: Number(x.max),
        }))
        .filter((x) => x.name && Number.isFinite(x.value) && Number.isFinite(x.min) && Number.isFinite(x.max));
      res.json({items});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lab report reading failed.';
      res.status(502).json({error: `Could not read this report: ${msg.slice(0, 300)}`});
    }
  });

  app.get('/api/project-zip', async (_req: Request, res: Response) => {
    const skipDirs = new Set([
      'node_modules',
      'dist',
      'dev-dist',
      '.git',
      '.data',
      '.aistudio',
      'build',
      'coverage',
    ]);
    const precompressedExts = new Set(['.mp4', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.woff2']);
    const rootDir = process.cwd();
    const zip = new JSZip();

    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, {withFileTypes: true});
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          walk(path.join(dir, entry.name));
          continue;
        }
        if (!entry.isFile()) continue;
        const name = entry.name;
        if (
          name === '.DS_Store' ||
          name.endsWith('.log') ||
          name.endsWith('.zip') ||
          (name.startsWith('.env') && name !== '.env.example')
        ) {
          continue;
        }
        const fullPath = path.join(dir, name);
        const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
        const ext = path.extname(name).toLowerCase();
        const data = fs.readFileSync(fullPath);
        zip.file(`skillforge-project/${relPath}`, data, {
          compression: precompressedExts.has(ext) ? 'STORE' : 'DEFLATE',
          compressionOptions: {level: 6},
        });
      }
    };

    try {
      walk(rootDir);
      const buffer = await zip.generateAsync({type: 'nodebuffer'});
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="skillforge-project.zip"');
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch (err) {
      console.error('Failed to package project ZIP:', err);
      res.status(500).json({error: 'Could not generate project ZIP archive.'});
    }
  });

  const collectProjectTextSource = () => {
    const skipDirs = new Set([
      'node_modules',
      'dist',
      'dev-dist',
      '.git',
      '.data',
      '.aistudio',
      'build',
      'coverage',
    ]);
    const textExts = new Set([
      '.ts',
      '.tsx',
      '.js',
      '.jsx',
      '.mjs',
      '.cjs',
      '.json',
      '.css',
      '.html',
      '.md',
      '.txt',
      '.svg',
      '.vtt',
      '.example',
      '.gitignore',
    ]);
    const rootDir = process.cwd();
    const files: Array<{path: string; lines: number; sizeBytes: number; content: string}> = [];

    const walk = (dir: string) => {
      const entries = fs.readdirSync(dir, {withFileTypes: true});
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (skipDirs.has(entry.name)) continue;
          walk(path.join(dir, entry.name));
          continue;
        }
        if (!entry.isFile()) continue;
        const name = entry.name;
        if (
          name === '.DS_Store' ||
          name === 'bun.lock' ||
          name === 'package-lock.json' ||
          name.endsWith('.log') ||
          name.endsWith('.zip') ||
          (name.startsWith('.env') && name !== '.env.example')
        ) {
          continue;
        }
        const ext = path.extname(name).toLowerCase();
        if (!textExts.has(ext) && name !== '.env.example' && name !== '.gitignore') {
          continue;
        }
        const fullPath = path.join(dir, name);
        const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
        const content = fs.readFileSync(fullPath, 'utf8');
        const lines = content.length === 0 ? 0 : content.split('\n').length;
        files.push({
          path: relPath,
          lines,
          sizeBytes: Buffer.byteLength(content, 'utf8'),
          content,
        });
      }
    };

    walk(rootDir);
    files.sort((a, b) => a.path.localeCompare(b.path));
    const combinedText = files
      .map(
        (f) =>
          `${'='.repeat(72)}\nFILE: ${f.path} (${f.lines} lines)\n${'='.repeat(72)}\n${f.content}`,
      )
      .join('\n\n');
    const totalLines = files.reduce((sum, f) => sum + f.lines, 0);
    return {
      totalFiles: files.length,
      totalLines,
      files,
      combinedText,
    };
  };

  app.get('/api/project-source', (_req: Request, res: Response) => {
    try {
      const bundle = collectProjectTextSource();
      res.setHeader('Cache-Control', 'no-store');
      res.json(bundle);
    } catch (err) {
      console.error('Failed to collect project source:', err);
      res.status(500).json({error: 'Could not read project source files.'});
    }
  });

  app.get('/api/project-source.txt', (_req: Request, res: Response) => {
    try {
      const bundle = collectProjectTextSource();
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="skillforge-total-source.txt"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(bundle.combinedText);
    } catch (err) {
      console.error('Failed to export project source text:', err);
      res.status(500).json({error: 'Could not export project source text.'});
    }
  });

  app.get('/.well-known/assetlinks.json', (_req: Request, res: Response) => {
    const packageName = (process.env.ANDROID_PACKAGE_NAME || 'com.smru.skillforge').trim();
    const rawFingerprints = (process.env.ANDROID_SHA256_FINGERPRINT || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (rawFingerprints.length === 0) {
      res.json([]);
      return;
    }

    res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: rawFingerprints,
        },
      },
    ]);
  });

  app.get('/robots.txt', (req: Request, res: Response) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').trim();
    const baseUrl = host ? `${proto}://${host}` : '';
    res.type('text/plain');
    res.send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        ...(baseUrl ? [`Sitemap: ${baseUrl}/sitemap.xml`] : []),
      ].join('\n'),
    );
  });

  app.get('/sitemap.xml', (req: Request, res: Response) => {
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').trim();
    const baseUrl = `${proto}://${host}`;
    const today = new Date().toISOString().slice(0, 10);
    res.type('application/xml');
    res.send(
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        `  <url>\n` +
        `    <loc>${baseUrl}/</loc>\n` +
        `    <lastmod>${today}</lastmod>\n` +
        `    <changefreq>weekly</changefreq>\n` +
        `    <priority>1.0</priority>\n` +
        `  </url>\n` +
        `</urlset>`,
    );
  });

  app.post('/api/classes', async (req: Request, res: Response) => {
    const teacherName = String(req.body?.teacherName ?? '').trim();
    const subject = String(req.body?.subject ?? '').trim();
    const teacherEmail = String(req.body?.teacherEmail ?? '').trim().toLowerCase();
    const teacherPassword = String(req.body?.teacherPassword ?? '');

    if (!teacherName || !subject || !teacherEmail) {
      res.status(400).json({error: 'Teacher name, subject, and teacher email are required.'});
      return;
    }
    if (!isValidEmail(teacherEmail)) {
      res.status(400).json({error: 'Please enter a valid teacher email address.'});
      return;
    }
    if (teacherPassword && teacherPassword.length < 4) {
      res.status(400).json({error: 'Teacher password must be at least 4 characters.'});
      return;
    }

    const id = `cls-${crypto.randomBytes(5).toString('hex')}`;
    const teacherToken = crypto.randomBytes(24).toString('hex');
    const now = new Date().toISOString();
    const pwdCreds = teacherPassword ? await hashPasswordAsync(teacherPassword) : null;

    const includeDirectory = Boolean(req.body?.includeDirectory);
    const rawPreStudents = Array.isArray(req.body?.students) ? req.body.students : [];
    const initialStudents: StoredStudent[] = includeDirectory ? cloneDirectoryStudents() : [];

    for (const item of rawPreStudents) {
      const sName = String(item?.name ?? '').trim();
      const sEmail = String(item?.email ?? '').trim().toLowerCase();
      const sNumber = String(item?.memberNumber ?? '').trim().slice(0, 40);
      const sPassword = String(item?.password ?? '');
      if (
        sName &&
        isValidEmail(sEmail) &&
        sPassword.length >= 4 &&
        !initialStudents.some((existing) => existing.email.toLowerCase() === sEmail)
      ) {
        const sCreds = await hashPasswordAsync(sPassword);
        initialStudents.push({
          id: `stu-${crypto.randomBytes(4).toString('hex')}`,
          name: sName,
          email: sEmail,
          ...(sNumber ? {memberNumber: sNumber} : {}),
          passwordSalt: sCreds.salt,
          passwordHash: sCreds.hash,
          addedAt: now,
        });
      }
    }

    const session: StoredClassSession = {
      id,
      teacherToken,
      teacherName,
      subject,
      teacherEmail,
      ...(pwdCreds
        ? {teacherPasswordSalt: pwdCreds.salt, teacherPasswordHash: pwdCreds.hash}
        : {}),
      createdAt: now,
      expiresAt: computeExpiresAt(now),
      status: 'active',
      directorySeeded: true,
      students: initialStudents,
      attendance: [],
      chatMessages: [
        {
          id: 'msg-welcome',
          senderId: 'teacher',
          senderName: teacherName,
          senderEmail: teacherEmail,
          senderRole: 'teacher',
          text: `Welcome to ${subject}. Your attendance and identity verification are recorded.`,
          sentAt: now,
        },
      ],
      workflow: createDefaultWorkflow({subject, teacherName, createdAt: now}),
    };

    classes.set(id, session);
    await flushPersistToDisk(id);

    res.status(201).json({
      teacherToken,
      classSession: sanitizeClassSession(session),
    });
  });

  app.get('/api/classes/:classId/teacher', requireTeacherAuth, (req: Request, res: Response) => {
    const session = res.locals.session as StoredClassSession;
    const reqDeviceId = String(req.query.deviceId ?? '').trim().slice(0, 128);
    if (
      session.teacherBoundDeviceId &&
      reqDeviceId &&
      !safeTokenCompare(session.teacherBoundDeviceId, reqDeviceId)
    ) {
      res.status(403).json({
        error: `This class is locked to the teacher device (${session.teacherBoundDeviceLabel || 'Teacher Device'}).`,
      });
      return;
    }
    res.json({classSession: sanitizeClassSession(session)});
  });

  app.post(
    '/api/classes/:classId/host-join',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      if (isLoginRateLimited(req)) {
        loginRateLimitedResponse(res);
        return;
      }
      const session = res.locals.session as StoredClassSession;
      if (!session.teacherPasswordHash || !session.teacherPasswordSalt) {
        res.status(400).json({
          error: 'Please set a Teacher Password first before entering the live class.',
        });
        return;
      }

      const password = String(req.body?.password ?? '');
      if (!password) {
        res.status(400).json({
          error: 'Please enter the Teacher Password to enter the live class.',
        });
        return;
      }

      const passwordMatches = await verifyPasswordAsync(
        password,
        session.teacherPasswordSalt,
        session.teacherPasswordHash,
      );
      if (!passwordMatches) {
        res.status(401).json({
          error: 'Incorrect teacher password. Access to enter this class is denied.',
        });
        return;
      }

      const deviceCheck = checkAndBindTeacherDevice(
        session,
        req.body?.deviceId,
        req.body?.deviceLabel,
      );
      if (!deviceCheck.ok) {
        res.status(403).json({error: deviceCheck.error});
        return;
      }

      session.teacherInClass = true;
      schedulePersist(session.id);
      scheduleRoomFeedBroadcast(session.id, true);
      res.json({
        teacherToken: session.teacherToken,
        teacherName: session.teacherName,
        teacherEmail: session.teacherEmail,
        classInfo: sanitizePublicClassInfo(session),
      });
    },
  );

  app.get(
    '/api/classes/:classId/directory-candidates',
    requireTeacherAuth,
    (_req: Request, res: Response) => {
      let source = cachedDirectory;
      try {
        const dbRows = db.getDirectoryStudents();
        if (dbRows.length > 0) source = dbRows as unknown as typeof cachedDirectory;
      } catch {
        // fall back to the in-memory directory cache
      }
      res.json({
        candidates: source.map((s) => ({
          id: s.id,
          name: s.name,
          email: s.email,
        })),
      });
    },
  );

  app.put('/api/classes/:classId', requireTeacherAuth, async (req: Request, res: Response) => {
    const session = res.locals.session as StoredClassSession;
    const teacherName = String(req.body?.teacherName ?? '').trim();
    const subject = String(req.body?.subject ?? '').trim();
    const teacherEmail = String(req.body?.teacherEmail ?? '').trim().toLowerCase();
    const teacherPassword = String(req.body?.teacherPassword ?? '');

    if (!teacherName || !subject || !teacherEmail) {
      res.status(400).json({error: 'Teacher name, subject, and teacher email are required.'});
      return;
    }
    if (!isValidEmail(teacherEmail)) {
      res.status(400).json({error: 'Please enter a valid teacher email address.'});
      return;
    }
    if (!session.teacherPasswordHash && !teacherPassword) {
      res.status(400).json({
        error: 'Please choose a teacher class password (at least 4 characters).',
      });
      return;
    }
    if (teacherPassword && teacherPassword.length < 4) {
      res.status(400).json({error: 'Teacher password must be at least 4 characters.'});
      return;
    }

    const prevSubject = session.subject;
    const prevTeacherName = session.teacherName;
    const prevDefaults = createDefaultWorkflow({
      subject: prevSubject,
      teacherName: prevTeacherName,
      createdAt: session.createdAt,
    });

    session.teacherName = teacherName;
    session.subject = subject;
    session.teacherEmail = teacherEmail;
    if (teacherPassword) {
      const {salt, hash} = await hashPasswordAsync(teacherPassword);
      session.teacherPasswordSalt = salt;
      session.teacherPasswordHash = hash;
    }

    const rawPreStudents = Array.isArray(req.body?.students) ? req.body.students : [];
    for (const item of rawPreStudents) {
      const sName = String(item?.name ?? '').trim();
      const sEmail = String(item?.email ?? '').trim().toLowerCase();
      const sNumber = String(item?.memberNumber ?? '').trim().slice(0, 40);
      const sPassword = String(item?.password ?? '');
      if (
        sName &&
        isValidEmail(sEmail) &&
        sPassword.length >= 4 &&
        !session.students.some((existing) => existing.email.toLowerCase() === sEmail)
      ) {
        const sCreds = await hashPasswordAsync(sPassword);
        const newStudent: StoredStudent = {
          id: `stu-${crypto.randomBytes(4).toString('hex')}`,
          name: sName,
          email: sEmail,
          ...(sNumber ? {memberNumber: sNumber} : {}),
          passwordSalt: sCreds.salt,
          passwordHash: sCreds.hash,
          addedAt: new Date().toISOString(),
        };
        session.students.unshift(newStudent);
        db.upsertStudent(session.id, newStudent);
      }
    }

    const welcomeMsg = session.chatMessages.find((m) => m.id === 'msg-welcome');
    if (welcomeMsg) {
      welcomeMsg.senderName = teacherName;
      welcomeMsg.senderEmail = teacherEmail;
      if (
        welcomeMsg.text ===
        `Welcome to ${prevSubject}. Your attendance and identity verification are recorded.`
      ) {
        welcomeMsg.text = `Welcome to ${subject}. Your attendance and identity verification are recorded.`;
      }
    }

    if (session.workflow) {
      const nextDefaults = createDefaultWorkflow({
        subject,
        teacherName,
        createdAt: session.createdAt,
      });
      if (session.workflow.welcomeNote === prevDefaults.welcomeNote) {
        session.workflow.welcomeNote = nextDefaults.welcomeNote;
      }
      if (session.workflow.learningObjectives === prevDefaults.learningObjectives) {
        session.workflow.learningObjectives = nextDefaults.learningObjectives;
      }
      if (session.workflow.homeworkNextSteps === prevDefaults.homeworkNextSteps) {
        session.workflow.homeworkNextSteps = nextDefaults.homeworkNextSteps;
      }
    }

    await flushPersistToDisk(session.id);
    scheduleRoomFeedBroadcast(session.id, true);

    res.json({classSession: sanitizeClassSession(session)});
  });

  app.post(
    '/api/classes/:classId/import-directory',
    requireTeacherAuth,
    (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const studentIds = Array.isArray(req.body?.studentIds)
        ? req.body.studentIds.map((id: unknown) => String(id))
        : undefined;
      const added = mergeMissingDirectoryStudents(session, studentIds);
      schedulePersist(session.id);
      scheduleRoomFeedBroadcast(session.id, true);
      res.json({
        added,
        classSession: sanitizeClassSession(session),
      });
    },
  );

  app.post(
    '/api/classes/:classId/students',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const name = String(req.body?.name ?? '').trim();
      const email = String(req.body?.email ?? '').trim().toLowerCase();
      const memberNumber = String(req.body?.memberNumber ?? '').trim().slice(0, 40);
      const password = String(req.body?.password ?? '');

      if (!name || !email || !password) {
        res.status(400).json({error: 'Member name, email, and login password are required.'});
        return;
      }
      if (!isValidEmail(email)) {
        res.status(400).json({error: 'Enter a valid email address.'});
        return;
      }
      if (password.length < 4) {
        res.status(400).json({error: 'Password must be at least 4 characters.'});
        return;
      }
      if (session.students.some((s) => s.email.toLowerCase() === email)) {
        res.status(409).json({error: 'A member with this email is already in the class roster.'});
        return;
      }

      const {salt, hash} = await hashPasswordAsync(password);
      const student: StoredStudent = {
        id: `stu-${crypto.randomBytes(4).toString('hex')}`,
        name,
        email,
        ...(memberNumber ? {memberNumber} : {}),
        passwordSalt: salt,
        passwordHash: hash,
        addedAt: new Date().toISOString(),
      };

      session.students.unshift(student);
      db.upsertStudent(session.id, student);
      scheduleRoomFeedBroadcast(session.id);

      res.status(201).json({classSession: sanitizeClassSession(session)});
    },
  );

  app.delete(
    '/api/classes/:classId/students',
    requireTeacherAuth,
    async (_req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      session.students = [];
      session.attendance = [];
      session.directorySeeded = true;
      activeParticipantMedia.delete(session.id);
      const wf = ensureWorkflowDefaults(session);
      wf.breakoutRooms = [];
      disconnectRevokedStudentSockets(session.id);
      await flushPersistToDisk(session.id);
      scheduleRoomFeedBroadcast(session.id, true);

      res.json({classSession: sanitizeClassSession(session)});
    },
  );

  app.delete(
    '/api/classes/:classId/students/:studentId',
    requireTeacherAuth,
    (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const studentId = String(req.params.studentId ?? '');
      const initialLength = session.students.length;
      session.students = session.students.filter((s) => s.id !== studentId);

      if (session.students.length === initialLength) {
        res.status(404).json({error: 'Member not found in roster.'});
        return;
      }

      // Immediately revoke active classroom access & remove from breakout groups
      session.attendance = session.attendance.filter((a) => a.studentId !== studentId);
      activeParticipantMedia.get(session.id)?.delete(studentId);
      const wf = ensureWorkflowDefaults(session);
      wf.breakoutRooms = wf.breakoutRooms.map((room) => {
        const keepIndices = room.memberIds
          .map((id, idx) => (id !== studentId ? idx : -1))
          .filter((idx) => idx !== -1);
        return {
          ...room,
          memberIds: keepIndices.map((idx) => room.memberIds[idx]),
          memberNames: keepIndices.map((idx) => room.memberNames[idx]),
        };
      });

      db.deleteStudent(session.id, studentId);
      disconnectRevokedStudentSockets(session.id, studentId);
      schedulePersist(session.id);
      scheduleRoomFeedBroadcast(session.id, true);
      res.json({classSession: sanitizeClassSession(session)});
    },
  );

  app.post(
    '/api/classes/:classId/students/:studentId/reset-device',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const studentId = String(req.params.studentId ?? '');
      const student = session.students.find((s) => s.id === studentId);
      if (!student) {
        res.status(404).json({error: 'Member not found in roster.'});
        return;
      }

      student.boundDeviceId = undefined;
      student.boundDeviceLabel = undefined;
      student.boundAt = undefined;
      db.upsertStudent(session.id, student);

      const now = new Date().toISOString();
      for (const att of session.attendance) {
        if (att.studentId === studentId) {
          att.sessionToken = undefined;
          att.handRaised = false;
          if (!att.leftAt) {
            att.leftAt = now;
          }
          db.upsertAttendance(session.id, att);
        }
      }
      activeParticipantMedia.get(session.id)?.delete(studentId);
      disconnectRevokedStudentSockets(session.id, studentId);
      scheduleRoomFeedBroadcast(session.id, true);

      res.json({classSession: sanitizeClassSession(session)});
    },
  );

  app.post(
    '/api/classes/:classId/purge-expired',
    requireTeacherAuth,
    (_req: Request, res: Response) => {
      const result = runMonthlyRetentionSweep();
      res.json({
        ok: true,
        purgedLogCount: result.purgedLogCount,
        permanentRosterPreserved: true,
        retentionDays: RETENTION_DAYS,
        database: db.getStats(),
      });
    },
  );

  app.delete(
    '/api/classes/:classId',
    requireTeacherAuth,
    (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      db.deleteClassById(session.id);
      evictClassFromMemory(session.id);
      res.json({
        ok: true,
        deletedClassId: session.id,
        database: db.getStats(),
      });
    },
  );

  app.get('/api/classes/:classId/public', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found or link has expired.'});
      return;
    }
    res.json({classInfo: sanitizePublicClassInfo(session)});
  });

  app.post('/api/classes/:classId/verify', async (req: Request, res: Response) => {
    if (isLoginRateLimited(req)) {
      loginRateLimitedResponse(res);
      return;
    }
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found or link has expired.'});
      return;
    }

    if (session.status === 'ended') {
      res.status(403).json({error: 'This class session has ended. Ask your teacher to reopen it.'});
      return;
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const faceVerified = Boolean(req.body?.faceVerified);
    const deviceId = String(req.body?.deviceId ?? '').trim().slice(0, 128);
    const deviceLabel = String(req.body?.deviceLabel ?? '').trim().slice(0, 80);

    if (!email || !password) {
      res.status(400).json({error: 'Please enter your email and password.'});
      return;
    }
    if (!faceVerified) {
      res.status(403).json({error: 'Facial verification is required before entering class.'});
      return;
    }
    if (!deviceId || deviceId.length < 8) {
      res.status(400).json({
        error: 'Device verification is required. Please refresh this page and try again.',
      });
      return;
    }

    const student = session.students.find((s) => s.email.toLowerCase() === email);
    if (!student) {
      res.status(403).json({
        error: 'This email is not authorized on the teacher roster for this class.',
      });
      return;
    }

    const passwordMatches = await verifyPasswordAsync(
      password,
      student.passwordSalt,
      student.passwordHash,
    );
    if (!passwordMatches) {
      res.status(401).json({error: 'Incorrect password for this student account.'});
      return;
    }

    if (student.boundDeviceId && !safeTokenCompare(student.boundDeviceId, deviceId)) {
      res.status(403).json({
        error: `Access denied: This student account is locked to one device (${student.boundDeviceLabel || 'Registered Device'}). Multiple devices are not allowed. Ask your teacher to reset your device lock if you need to switch devices.`,
      });
      return;
    }

    const now = new Date().toISOString();
    if (!student.boundDeviceId) {
      student.boundDeviceId = deviceId;
      student.boundDeviceLabel = deviceLabel || 'Registered Device';
      student.boundAt = now;
    }
    const studentToken = crypto.randomBytes(24).toString('hex');
    let attendanceEntry = session.attendance.find((a) => a.studentId === student.id);
    if (attendanceEntry) {
      attendanceEntry.lastSeenAt = now;
      attendanceEntry.leftAt = undefined;
      attendanceEntry.joinCount = (attendanceEntry.joinCount ?? 1) + 1;
      attendanceEntry.faceStatus = 'Verified';
      attendanceEntry.sessionToken = studentToken;
    } else {
      attendanceEntry = {
        id: `att-${crypto.randomBytes(4).toString('hex')}`,
        studentId: student.id,
        studentName: student.name,
        studentEmail: student.email,
        faceStatus: 'Verified',
        verifiedAt: now,
        lastSeenAt: now,
        joinCount: 1,
        sessionToken: studentToken,
      };
      session.attendance.unshift(attendanceEntry);
    }

    const rawFaceSnapshot =
      typeof req.body?.faceSnapshot === 'string' &&
      req.body.faceSnapshot.startsWith('data:image/')
        ? req.body.faceSnapshot.slice(0, 400_000)
        : undefined;
    if (rawFaceSnapshot) {
      const mediaMap = getClassMediaMap(classId);
      const prev = mediaMap.get(student.id);
      mediaMap.set(student.id, {
        videoOn: prev?.videoOn ?? false,
        micOn: prev?.micOn ?? false,
        cameraFrame: prev?.cameraFrame,
        verifiedPhoto: rawFaceSnapshot,
        updatedAt: now,
      });
    }

    db.upsertStudent(session.id, student);
    db.upsertAttendance(session.id, attendanceEntry);
    scheduleRoomFeedBroadcast(session.id);

    res.json({
      studentToken,
      student: {
        id: student.id,
        name: student.name,
        email: student.email,
        ...(student.memberNumber ? {memberNumber: student.memberNumber} : {}),
        addedAt: student.addedAt,
      },
      attendanceEntry: sanitizeAttendance(attendanceEntry),
      classInfo: sanitizePublicClassInfo(session),
    });
  });

  app.post('/api/classes/:classId/teacher-login', async (req: Request, res: Response) => {
    if (isLoginRateLimited(req)) {
      loginRateLimitedResponse(res);
      return;
    }
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found or link has expired.'});
      return;
    }

    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!email || !password) {
      res.status(400).json({error: 'Please enter your teacher email and class password.'});
      return;
    }

    if (!session.teacherPasswordHash || !session.teacherPasswordSalt) {
      res.status(400).json({
        error:
          'Teacher password has not been set yet. Create a class password in the Teacher Portal first.',
      });
      return;
    }

    if (email !== session.teacherEmail.trim().toLowerCase()) {
      res.status(401).json({error: 'Email does not match the teacher account for this class.'});
      return;
    }

    const passwordMatches = await verifyPasswordAsync(
      password,
      session.teacherPasswordSalt,
      session.teacherPasswordHash,
    );
    if (!passwordMatches) {
      res.status(401).json({
        error: 'Incorrect teacher password. Access to enter this class is denied.',
      });
      return;
    }

    const deviceCheck = checkAndBindTeacherDevice(
      session,
      req.body?.deviceId,
      req.body?.deviceLabel,
    );
    if (!deviceCheck.ok) {
      res.status(403).json({error: deviceCheck.error});
      return;
    }

    session.teacherInClass = true;
    schedulePersist(session.id);
    scheduleRoomFeedBroadcast(session.id, true);

    res.json({
      teacherToken: session.teacherToken,
      teacherName: session.teacherName,
      teacherEmail: session.teacherEmail,
      classInfo: sanitizePublicClassInfo(session),
    });
  });

  // Session recording upload (teacher or authorized student): the recorder's
  // .webm is stored server-side and attached to the teacher report email.
  app.post(
    '/api/classes/:classId/recording',
    express.raw({type: ['video/webm', 'video/mp4', 'application/octet-stream'], limit: '120mb'}),
    async (req: Request, res: Response) => {
      const classId = String(req.params.classId ?? '');
      const session = classes.get(classId);
      if (!session) {
        res.status(404).json({error: 'Class session not found.'});
        return;
      }
      const token = extractBearerToken(req);
      const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));
      const authorizedStudent = isTeacher
        ? undefined
        : findAuthorizedStudentByToken(session, token, extractDeviceId(req));
      if (!isTeacher && !authorizedStudent) {
        res.status(403).json({error: 'Only authorized class members can upload a recording.'});
        return;
      }
      const body = req.body as Buffer | undefined;
      if (!body || !Buffer.isBuffer(body) || body.length === 0) {
        res.status(400).json({error: 'Recording data is empty.'});
        return;
      }
      const contentType = String(req.headers['content-type'] ?? '');
      const ext = contentType.includes('mp4') ? 'mp4' : 'webm';
      const recordingsDir = path.join(DATA_DIR, 'recordings');
      fs.mkdirSync(recordingsDir, {recursive: true});
      const fileName = `${classId}-${Date.now()}.${ext}`;
      fs.writeFileSync(path.join(recordingsDir, fileName), body);
      session.recordingFileName = fileName;
      session.recordingUploadedAt = new Date().toISOString();
      schedulePersist(classId);
      res.json({ok: true, fileName, size: body.length});
    },
  );

  // Recording download — teacher token in the report link (teacher-only email).
  app.get('/api/classes/:classId/recording', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session || !session.recordingFileName) {
      res.status(404).json({error: 'No recording for this class.'});
      return;
    }
    const token = String(req.query.teacherToken ?? '').trim();
    if (!token || !safeTokenCompare(token, session.teacherToken)) {
      res.status(403).json({error: 'Only the class teacher can download this recording.'});
      return;
    }
    const filePath = path.join(DATA_DIR, 'recordings', path.basename(session.recordingFileName));
    if (!fs.existsSync(filePath)) {
      res.status(404).json({error: 'Recording file not found.'});
      return;
    }
    res.download(filePath, path.basename(session.recordingFileName));
  });

  // Zoom-style Lock Meeting (host only): while locked, a member who is not
  // already in the room cannot connect media; they join automatically once
  // the host unlocks. Members already inside stay connected.
  app.post('/api/classes/:classId/meeting-lock', requireTeacherAuth, (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const locked = Boolean(req.body?.locked);
    if (locked) {
      lockedMeetings.add(classId);
    } else {
      lockedMeetings.delete(classId);
    }
    scheduleRoomFeedBroadcast(classId, true);
    broadcastDelta(classId, {type: 'meeting:lock', locked});
    res.json({locked});
  });

  app.get('/api/classes/:classId/session-feed', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }

    const token = extractBearerToken(req);
    const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));
    const authorizedStudent = isTeacher ? undefined : findAuthorizedStudentByToken(session, token, extractDeviceId(req));
    if (!isTeacher && !authorizedStudent) {
      res.status(403).json({
        error: 'Access denied. Only authorized members listed for this meeting can join or view this room.',
      });
      return;
    }

    res.json(buildSessionFeedPayload(session));
  });

  app.post('/api/classes/:classId/presence', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }
    if (session.status === 'ended') {
      res.status(403).json({error: 'Class has ended.'});
      return;
    }

    const token = extractBearerToken(req);
    const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));
    const authorizedStudent = isTeacher ? undefined : findAuthorizedStudentByToken(session, token, extractDeviceId(req));
    if (!isTeacher && !authorizedStudent) {
      res.status(403).json({error: 'Only authorized class members can publish presence.'});
      return;
    }

    const participantId = isTeacher ? 'teacher' : authorizedStudent!.studentId;
    const now = new Date().toISOString();
    if (authorizedStudent) {
      authorizedStudent.lastSeenAt = now;
    }

    const mediaMap = getClassMediaMap(classId);
    const prev = mediaMap.get(participantId);
    const videoOn =
      typeof req.body?.videoOn === 'boolean' ? req.body.videoOn : (prev?.videoOn ?? false);
    const micOn =
      typeof req.body?.micOn === 'boolean' ? req.body.micOn : (prev?.micOn ?? false);

    let cameraFrame = prev?.cameraFrame;
    if (req.body?.cameraFrame === null || !videoOn) {
      cameraFrame = undefined;
    } else if (
      typeof req.body?.cameraFrame === 'string' &&
      req.body.cameraFrame.startsWith('data:image/')
    ) {
      cameraFrame = req.body.cameraFrame.slice(0, 400_000);
    }

    mediaMap.set(participantId, {
      videoOn,
      micOn,
      cameraFrame,
      verifiedPhoto: prev?.verifiedPhoto,
      updatedAt: now,
    });

    if (videoOn) {
      const displayName = isTeacher
        ? session.teacherName
        : authorizedStudent!.studentName;
      if (!Array.isArray(session.videoParticipants)) {
        session.videoParticipants = [];
      }
      if (!session.videoParticipants.includes(displayName)) {
        session.videoParticipants.push(displayName);
      }
    }

    scheduleRoomFeedBroadcast(classId);
    res.json({ok: true});
  });

  app.post('/api/classes/:classId/screen-share', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }
    if (session.status === 'ended') {
      res.status(403).json({error: 'Class has ended.'});
      return;
    }

    const token = extractBearerToken(req);
    const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));
    const authorizedStudent = isTeacher ? undefined : findAuthorizedStudentByToken(session, token, extractDeviceId(req));
    if (!isTeacher && !authorizedStudent) {
      res.status(403).json({error: 'Only authorized class members can share screen.'});
      return;
    }

    const presenterId = isTeacher ? 'teacher' : authorizedStudent!.studentId;
    const presenterName = isTeacher ? session.teacherName : authorizedStudent!.studentName;
    const active = Boolean(req.body?.active);

    if (!active) {
      const existing = activeScreenShares.get(classId);
      if (!existing || existing.presenterId === presenterId || isTeacher) {
        activeScreenShares.delete(classId);
      }
      const nextShare = activeScreenShares.get(classId) ?? null;
      broadcastDelta(classId, {type: 'screen:updated', screenShare: nextShare});
      scheduleRoomFeedBroadcast(classId);
      res.json({screenShare: nextShare});
      return;
    }

    const rawMode = String(req.body?.mode ?? 'screen');
    const mode: StoredSharedScreen['mode'] =
      rawMode === 'whiteboard' || rawMode === 'slide' || rawMode === 'notes'
        ? rawMode
        : 'screen';
    const title = String(req.body?.title ?? `${presenterName}'s Screen`).trim().slice(0, 120);
    const rawImage =
      typeof req.body?.imageDataUrl === 'string' &&
      req.body.imageDataUrl.startsWith('data:image/')
        ? req.body.imageDataUrl.slice(0, 2_500_000)
        : undefined;
    const notesText =
      typeof req.body?.notesText === 'string'
        ? req.body.notesText.slice(0, 12000)
        : undefined;

    const screenShare: StoredSharedScreen = {
      active: true,
      mode,
      presenterId,
      presenterName,
      title: title || `${presenterName}'s Screen`,
      ...(rawImage ? {imageDataUrl: rawImage} : {}),
      ...(notesText !== undefined ? {notesText} : {}),
      updatedAt: new Date().toISOString(),
    };
    activeScreenShares.set(classId, screenShare);

    if (rawImage) {
      session.lastScreenCapture = {
        dataUrl: rawImage.slice(0, 600_000),
        title: screenShare.title,
        presenterName,
        mode,
        capturedAt: screenShare.updatedAt,
      };
      schedulePersist(classId);
    }

    if (!Array.isArray(session.mediaHistory)) {
      session.mediaHistory = [];
    }
    const lastMedia = session.mediaHistory[session.mediaHistory.length - 1];
    if (
      !lastMedia ||
      lastMedia.presenterId !== presenterId ||
      lastMedia.mode !== mode ||
      lastMedia.title !== screenShare.title
    ) {
      session.mediaHistory.push({
        id: `med-${crypto.randomBytes(3).toString('hex')}`,
        presenterId,
        presenterName,
        mode,
        title: screenShare.title,
        timestamp: screenShare.updatedAt,
      });
      schedulePersist(classId);
    }

    broadcastDelta(classId, {
      type: 'screen:updated',
      screenShare,
    });
    scheduleRoomFeedBroadcast(classId);
    res.json({screenShare});
  });

  app.put(
    '/api/classes/:classId/workflow',
    requireTeacherAuth,
    (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const workflow = ensureWorkflowDefaults(session);
      const body = req.body ?? {};

      if (body.currentStage !== undefined) {
        const parsedStage = Number(body.currentStage);
        if (!Number.isInteger(parsedStage) || parsedStage < 1 || parsedStage > 6) {
          res.status(400).json({error: 'Workflow stage must be between 1 and 6.'});
          return;
        }
        workflow.currentStage = parsedStage as 1 | 2 | 3 | 4 | 5 | 6;
      }

      const clip = (val: unknown, maxLen = 600) => String(val ?? '').trim().slice(0, maxLen);
      if (body.welcomeNote !== undefined) workflow.welcomeNote = clip(body.welcomeNote);
      if (body.groundRules !== undefined) workflow.groundRules = clip(body.groundRules);
      if (body.agendaSchedule !== undefined) workflow.agendaSchedule = clip(body.agendaSchedule);
      if (body.learningObjectives !== undefined) {
        workflow.learningObjectives = clip(body.learningObjectives);
      }
      if (body.expectedOutcomes !== undefined) {
        workflow.expectedOutcomes = clip(body.expectedOutcomes);
      }
      if (body.announcements !== undefined) workflow.announcements = clip(body.announcements);
      if (body.breakoutActivity !== undefined) {
        workflow.breakoutActivity = clip(body.breakoutActivity);
      }
      if (body.homeworkNextSteps !== undefined) {
        workflow.homeworkNextSteps = clip(body.homeworkNextSteps);
      }
      if (body.materialsLink !== undefined) workflow.materialsLink = clip(body.materialsLink, 400);

      workflow.updatedAt = new Date().toISOString();
      schedulePersist(session.id);
      broadcastDelta(session.id, {type: 'workflow:updated', workflow});
      scheduleRoomFeedBroadcast(session.id);

      res.json({workflow});
    },
  );

  app.post(
    '/api/classes/:classId/workflow/breakouts',
    requireTeacherAuth,
    (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const workflow = ensureWorkflowDefaults(session);

      const requestedCount = Number(req.body?.roomCount ?? 4);
      const roomCount = Math.min(8, Math.max(2, Number.isFinite(requestedCount) ? Math.round(requestedCount) : 4));
      const activity = String(req.body?.breakoutActivity ?? workflow.breakoutActivity).trim().slice(0, 600);
      if (activity) {
        workflow.breakoutActivity = activity;
      }

      const activeAttendees = session.attendance.filter((a) => !a.leftAt);
      const pool = activeAttendees.length > 0 ? activeAttendees : session.attendance;

      const rooms: StoredBreakoutRoom[] = Array.from({length: roomCount}, (_, idx) => ({
        id: `room-${idx + 1}`,
        name: `Breakout Room ${idx + 1}`,
        topic: workflow.breakoutActivity || `Collaborative Group ${idx + 1}`,
        memberIds: [],
        memberNames: [],
      }));

      pool.forEach((entry, idx) => {
        const room = rooms[idx % roomCount];
        room.memberIds.push(entry.studentId);
        room.memberNames.push(entry.studentName);
      });

      workflow.breakoutRooms = rooms;
      workflow.currentStage = 4;
      workflow.updatedAt = new Date().toISOString();
      schedulePersist(session.id);
      broadcastDelta(session.id, {type: 'workflow:updated', workflow});
      scheduleRoomFeedBroadcast(session.id);

      res.json({workflow});
    },
  );

  app.post('/api/classes/:classId/chat', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }

    if (session.status === 'ended') {
      res.status(403).json({error: 'Class has ended; chat is now closed.'});
      return;
    }

    const text = String(req.body?.text ?? '').trim();
    if (!text) {
      res.status(400).json({error: 'Message text cannot be empty.'});
      return;
    }
    if (text.length > 1000) {
      res.status(400).json({error: 'Message is too long (max 1000 characters).'});
      return;
    }

    const token = extractBearerToken(req);
    const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));

    let senderId = 'teacher';
    let senderName = session.teacherName;
    let senderEmail = session.teacherEmail;
    let senderRole: 'teacher' | 'student' = 'teacher';

    if (!isTeacher) {
      const verifiedEntry = findAuthorizedStudentByToken(session, token, extractDeviceId(req));
      if (!verifiedEntry) {
        res.status(403).json({error: 'Only authorized class members can post in class chat.'});
        return;
      }
      senderId = verifiedEntry.studentId;
      senderName = verifiedEntry.studentName;
      senderEmail = verifiedEntry.studentEmail;
      senderRole = 'student';
      verifiedEntry.lastSeenAt = new Date().toISOString();
    }

    const messageType = req.body?.messageType === 'doubt' ? 'doubt' : 'chat';

    const message: StoredChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      senderId,
      senderName,
      senderEmail,
      senderRole,
      messageType,
      ...(messageType === 'doubt' ? {resolved: false} : {}),
      text,
      sentAt: new Date().toISOString(),
    };

    session.chatMessages.push(message);
    db.insertChatMessage(classId, message);
    broadcastDelta(classId, {type: 'chat:new', message});
    scheduleRoomFeedBroadcast(classId);

    res.status(201).json({
      message,
      chatMessages: session.chatMessages,
    });
  });

  app.post(
    '/api/classes/:classId/chat/:messageId/resolve',
    requireTeacherAuth,
    (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      const messageId = String(req.params.messageId ?? '');
      const target = session.chatMessages.find((m) => m.id === messageId);
      if (!target) {
        res.status(404).json({error: 'Chat message not found.'});
        return;
      }

      target.messageType = 'doubt';
      target.resolved = Boolean(req.body?.resolved ?? !target.resolved);
      db.insertChatMessage(session.id, target);
      broadcastDelta(session.id, {type: 'chat:resolved', message: target});
      scheduleRoomFeedBroadcast(session.id);

      res.json({
        message: target,
        chatMessages: session.chatMessages,
      });
    },
  );

  app.post('/api/classes/:classId/hand', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }
    if (session.status === 'ended') {
      res.status(403).json({error: 'Class has ended.'});
      return;
    }

    const token = extractBearerToken(req);
    const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));
    const studentId = String(req.body?.studentId ?? '').trim();
    const raised = Boolean(req.body?.raised);

    const entry = isTeacher
      ? session.attendance.find((a) => a.studentId === studentId)
      : findAuthorizedStudentByToken(session, token, extractDeviceId(req));
    if (!entry) {
      res.status(403).json({error: 'Only authorized class members can raise a hand.'});
      return;
    }

    entry.handRaised = raised;
    entry.lastSeenAt = new Date().toISOString();
    db.upsertAttendance(classId, entry);
    broadcastDelta(classId, {
      type: 'hand:updated',
      studentId: entry.studentId,
      handRaised: Boolean(entry.handRaised),
    });
    scheduleRoomFeedBroadcast(classId);

    res.json({ok: true, handRaised: entry.handRaised});
  });

  app.post('/api/classes/:classId/leave', (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }

    const token = extractBearerToken(req);
    const isTeacher = Boolean(token && safeTokenCompare(token, session.teacherToken));
    if (isTeacher) {
      session.teacherInClass = false;
      activeParticipantMedia.get(classId)?.delete('teacher');
      schedulePersist(classId);
      scheduleRoomFeedBroadcast(classId);
      res.json({ok: true});
      return;
    }

    const entry = findAuthorizedStudentByToken(session, token, extractDeviceId(req));
    if (entry) {
      entry.leftAt = new Date().toISOString();
      entry.handRaised = false;
      const prev = activeParticipantMedia.get(classId)?.get(entry.studentId);
      if (prev) {
        activeParticipantMedia.get(classId)?.set(entry.studentId, {
          ...prev,
          videoOn: false,
          micOn: false,
          cameraFrame: undefined,
          updatedAt: new Date().toISOString(),
        });
      }
      db.upsertAttendance(classId, entry);
      scheduleRoomFeedBroadcast(classId);
    }

    res.json({ok: true});
  });

  app.post(
    '/api/classes/:classId/end-class',
    requireTeacherAuth,
    async (req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      session.status = 'ended';
      session.endedAt = new Date().toISOString();
      activeScreenShares.delete(session.id);
      activeParticipantMedia.delete(session.id);
      const report = buildTeacherReport(session, req.body?.appOrigin);
      session.lastReport = report;
      await flushPersistToDisk(session.id);
      scheduleRoomFeedBroadcast(session.id, true);

      res.json({
        report,
        classSession: sanitizeClassSession(session),
      });
    },
  );

  app.post('/api/classes/:classId/send-gmail', async (req: Request, res: Response) => {
    const classId = String(req.params.classId ?? '');
    const session = classes.get(classId);
    if (!session) {
      res.status(404).json({error: 'Class session not found.'});
      return;
    }

    const teacherTokenHeader = String(req.headers['x-teacher-token'] ?? '').trim();
    if (!teacherTokenHeader || !safeTokenCompare(teacherTokenHeader, session.teacherToken)) {
      res.status(401).json({
        error: 'Only the class teacher can send this report to the teacher email.',
      });
      return;
    }

    const gmailToken = extractBearerToken(req);
    if (!gmailToken) {
      res.status(401).json({
        error: 'Please sign in with Google to authorize sending via Gmail.',
        needsReauth: true,
      });
      return;
    }

    const report = buildTeacherReport(session, req.body?.appOrigin);
    session.lastReport = report;

    // Enforce recipient STRICTLY as session.teacherEmail (never Cc/Bcc or any other person)
    const recipient = session.teacherEmail.trim();
    const encodedSubject = `=?UTF-8?B?${Buffer.from(report.subject, 'utf8').toString('base64')}?=`;
    const boundary = `skillforge_${crypto.randomBytes(8).toString('hex')}`;

    const wrapBase64 = (b64: string) => b64.match(/.{1,76}/g)?.join('\r\n') ?? b64;
    const multipartSections: string[] = [
      `To: ${recipient}`,
      `Subject: ${encodedSubject}`,
      `MIME-Version: 1.0`,
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset="UTF-8"`,
      `Content-Transfer-Encoding: base64`,
      ``,
      wrapBase64(Buffer.from(report.emailBody, 'utf8').toString('base64')),
    ];

    // Attach the REAL recorded session video (uploaded via the in-meeting
    // Record button) when present. No demo/walkthrough video is attached.
    try {
      if (session.recordingFileName) {
        const recordingPath = path.join(
          DATA_DIR,
          'recordings',
          path.basename(session.recordingFileName),
        );
        if (fs.existsSync(recordingPath)) {
          const videoBuf = fs.readFileSync(recordingPath);
          const isMp4 = recordingPath.toLowerCase().endsWith('.mp4');
          if (videoBuf.length > 0 && videoBuf.length <= 15 * 1024 * 1024) {
            const attachName = isMp4 ? 'skillforge-session-recording.mp4' : 'skillforge-session-recording.webm';
            multipartSections.push(
              `--${boundary}`,
              `Content-Type: video/${isMp4 ? 'mp4' : 'webm'}; name="${attachName}"`,
              `Content-Disposition: attachment; filename="${attachName}"`,
              `Content-Transfer-Encoding: base64`,
              ``,
              wrapBase64(videoBuf.toString('base64')),
            );
          }
        }
      }
    } catch {
      // Recording attachment is best-effort; report text still includes the download link
    }

    if (session.lastScreenCapture?.dataUrl) {
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(
        session.lastScreenCapture.dataUrl,
      );
      if (match) {
        const mimeType = match[1];
        const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
        multipartSections.push(
          `--${boundary}`,
          `Content-Type: ${mimeType}; name="class-screen-capture.${ext}"`,
          `Content-Disposition: attachment; filename="class-screen-capture.${ext}"`,
          `Content-Transfer-Encoding: base64`,
          ``,
          wrapBase64(match[2]),
        );
      }
    }

    multipartSections.push(`--${boundary}--`, ``);
    const fullMimeMessage = multipartSections.join('\r\n');

    try {
      let gmailRes = await fetch(
        'https://www.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${gmailToken}`,
            'Content-Type': 'message/rfc822',
          },
          body: fullMimeMessage,
        },
      );

      // Fallback to text-only JSON send if media upload endpoint rejects large attachment
      if (!gmailRes.ok && gmailRes.status !== 401) {
        const plainMimeLines = [
          `To: ${recipient}`,
          `Subject: ${encodedSubject}`,
          `MIME-Version: 1.0`,
          `Content-Type: text/plain; charset="UTF-8"`,
          `Content-Transfer-Encoding: base64`,
          ``,
          Buffer.from(report.emailBody, 'utf8').toString('base64'),
        ];
        const rawMime = Buffer.from(plainMimeLines.join('\r\n'), 'utf8')
          .toString('base64')
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');

        gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${gmailToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({raw: rawMime}),
        });
      }

      const gmailData = (await gmailRes.json().catch(() => ({}))) as {
        id?: string;
        error?: {message?: string; code?: number};
      };

      if (!gmailRes.ok) {
        res.status(gmailRes.status === 401 ? 401 : 502).json({
          error:
            gmailData?.error?.message ||
            'Gmail could not deliver the report. Please reconnect your Google account and try again.',
          needsReauth: gmailRes.status === 401,
        });
        return;
      }

      report.gmailSentAt = new Date().toISOString();
      report.gmailMessageId = gmailData.id;
      session.lastReport = report;
      await flushPersistToDisk(session.id);

      res.json({
        ok: true,
        report,
        classSession: sanitizeClassSession(session),
      });
    } catch {
      res.status(502).json({error: 'Network error while reaching Gmail API.'});
    }
  });

  app.post(
    '/api/classes/:classId/reopen-class',
    requireTeacherAuth,
    async (_req: Request, res: Response) => {
      const session = res.locals.session as StoredClassSession;
      session.status = 'active';
      session.endedAt = undefined;
      await flushPersistToDisk(session.id);
      scheduleRoomFeedBroadcast(session.id, true);

      res.json({
        classSession: sanitizeClassSession(session),
      });
    },
  );

  // AI Studio page (static file from public/ -> dist/)
  app.get('/ai-studio', (_req: Request, res: Response) => {
    const distFile = path.join(process.cwd(), 'dist', 'ai-studio.html');
    if (fs.existsSync(distFile)) {
      res.sendFile(distFile);
      return;
    }
    res.sendFile(path.join(process.cwd(), 'public', 'ai-studio.html'));
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {middlewareMode: true, allowedHosts: [process.env.RAILWAY_PUBLIC_DOMAIN].filter(Boolean) as string[]},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  const httpServer = app.listen(port, '0.0.0.0', () => {
    console.log(`SkillForge server listening on http://0.0.0.0:${port}`);
  });

  // High-concurrency WebSocket room broker on port 3000 (/ws)
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 3 * 1024 * 1024,
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      if (reqUrl.pathname !== '/ws') {
        return;
      }

      const classId = reqUrl.searchParams.get('classId')?.trim() || '';
      const token = reqUrl.searchParams.get('token')?.trim() || '';
      const deviceId = reqUrl.searchParams.get('deviceId')?.trim().slice(0, 128) || '';

      const session = classes.get(classId);
      if (!session || !token) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const isTeacher = safeTokenCompare(token, session.teacherToken);
      const studentEntry = isTeacher
        ? undefined
        : findAuthorizedStudentByToken(session, token, deviceId);

      if (!isTeacher && !studentEntry) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      // Teacher one-device gate on the live socket as well.
      if (
        isTeacher &&
        session.teacherBoundDeviceId &&
        deviceId &&
        !safeTokenCompare(session.teacherBoundDeviceId, deviceId)
      ) {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      // Zoom Lock Meeting gate: locked room admits only the host and
      // members already connected (reconnect after unlock works normally).
      if (lockedMeetings.has(classId) && !isTeacher && studentEntry) {
        const alreadyInRoom = Array.from(roomSockets.get(classId) ?? []).some(
          (c) => c.participantId === studentEntry.studentId,
        );
        if (!alreadyInRoom) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      }

      wss.handleUpgrade(req, socket, head, (ws: WebSocket) => {
        const client: RoomClient = {
          ws,
          classId,
          participantId: isTeacher ? 'teacher' : studentEntry!.studentId,
          role: isTeacher ? 'teacher' : 'student',
          isAlive: true,
          lastPresenceAt: 0,
        };

        let set = roomSockets.get(classId);
        if (!set) {
          set = new Set<RoomClient>();
          roomSockets.set(classId, set);
        }
        set.add(client);

        ws.on('pong', () => {
          client.isAlive = true;
        });

        try {
          ws.send(
            JSON.stringify({
              type: 'room:feed',
              feed: buildSessionFeedPayload(session),
            }),
          );
          if (client.role === 'teacher') {
            ws.send(
              JSON.stringify({
                type: 'teacher:session',
                classSession: sanitizeClassSession(session),
              }),
            );
          }
        } catch {
          // Ignore immediate send error
        }

        scheduleRoomFeedBroadcast(classId);

        ws.on('message', (raw: Buffer | string) => {
          const activeSession = classes.get(classId);
          if (!activeSession || activeSession.status === 'ended') {
            return;
          }
          try {
            const msg = JSON.parse(String(raw)) as {
              type?: string;
              videoOn?: boolean;
              micOn?: boolean;
              cameraFrame?: string | null;
              text?: string;
              messageType?: 'chat' | 'doubt';
              raised?: boolean;
              to?: string;
              kind?: string;
              signalKind?: string;
              payload?: unknown;
            };

            // Real Zoom-style WebRTC signalling relay.
            // This socket is already authenticated above (teacher token, or a
            // roster student token + device lock), so only specific verified
            // members of this class can ever exchange media signalling here.
            // Media itself (camera/mic/screen) flows browser-to-browser.
            if (msg.type === 'signal') {
              const to = typeof msg.to === 'string' ? msg.to.trim().slice(0, 128) : '';
              const kind =
                msg.kind === 'screen' ||
                msg.kind === 'control' ||
                msg.kind === 'reaction' ||
                msg.kind === 'poll' ||
                msg.kind === 'caption' ||
                msg.kind === 'name'
                  ? msg.kind
                  : 'media';
              const signalKind =
                typeof msg.signalKind === 'string' ? msg.signalKind.trim().slice(0, 32) : '';
              if (!to || !signalKind) return;
              // Host-only controls (mute-all, allow/block member sharing)
              if (kind === 'control' && client.role !== 'teacher') return;
              // Host-only poll management (create a poll, show results, close)
              if (
                kind === 'poll' &&
                (signalKind === 'create' || signalKind === 'results' || signalKind === 'close') &&
                client.role !== 'teacher'
              ) {
                return;
              }
              const payloadJson = msg.payload === undefined ? '' : JSON.stringify(msg.payload);
              if (payloadJson.length > 20000) return;
              const relay = JSON.stringify({
                type: 'signal',
                from: client.participantId,
                role: client.role,
                to,
                kind,
                signalKind,
                payload: msg.payload ?? null,
              });
              const roomSet = roomSockets.get(classId);
              if (!roomSet) return;
              for (const target of roomSet) {
                if (target.ws === ws) continue;
                if (to !== '*' && target.participantId !== to) continue;
                if (target.ws.readyState !== WebSocket.OPEN) continue;
                try {
                  target.ws.send(relay);
                } catch {
                  // Ignore send error on closing socket
                }
              }
              return;
            }

            if (msg.type === 'presence') {
              const nowMs = Date.now();
              if (nowMs - client.lastPresenceAt < 450) {
                return; // Throttle high-concurrency media frame bursts
              }
              client.lastPresenceAt = nowMs;
              const nowIso = new Date(nowMs).toISOString();
              const mediaMap = getClassMediaMap(classId);
              const prev = mediaMap.get(client.participantId);
              const videoOn =
                typeof msg.videoOn === 'boolean' ? msg.videoOn : (prev?.videoOn ?? false);
              const micOn =
                typeof msg.micOn === 'boolean' ? msg.micOn : (prev?.micOn ?? false);
              let cameraFrame = prev?.cameraFrame;
              if (msg.cameraFrame === null || !videoOn) {
                cameraFrame = undefined;
              } else if (
                typeof msg.cameraFrame === 'string' &&
                msg.cameraFrame.startsWith('data:image/')
              ) {
                cameraFrame = msg.cameraFrame.slice(0, 400_000);
              }
              mediaMap.set(client.participantId, {
                videoOn,
                micOn,
                cameraFrame,
                verifiedPhoto: prev?.verifiedPhoto,
                updatedAt: nowIso,
              });
              scheduleRoomFeedBroadcast(classId);
              return;
            }

            if (msg.type === 'hand' && client.role === 'student') {
              const entry = activeSession.attendance.find(
                (a) => a.studentId === client.participantId,
              );
              if (entry) {
                entry.handRaised = Boolean(msg.raised);
                entry.lastSeenAt = new Date().toISOString();
                db.upsertAttendance(classId, entry);
                broadcastDelta(classId, {
                  type: 'hand:updated',
                  studentId: entry.studentId,
                  handRaised: entry.handRaised,
                });
                scheduleRoomFeedBroadcast(classId);
              }
              return;
            }

            if (msg.type === 'chat') {
              const text = String(msg.text ?? '').trim();
              if (!text || text.length > 1000) return;
              const student =
                client.role === 'student'
                  ? activeSession.attendance.find((a) => a.studentId === client.participantId)
                  : undefined;
              if (client.role === 'student' && !student) return;

              const messageType = msg.messageType === 'doubt' ? 'doubt' : 'chat';
              const storedMsg: StoredChatMessage = {
                id: `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
                senderId: client.role === 'teacher' ? 'teacher' : student!.studentId,
                senderName:
                  client.role === 'teacher' ? activeSession.teacherName : student!.studentName,
                senderEmail:
                  client.role === 'teacher' ? activeSession.teacherEmail : student!.studentEmail,
                senderRole: client.role,
                messageType,
                ...(messageType === 'doubt' ? {resolved: false} : {}),
                text,
                sentAt: new Date().toISOString(),
              };
              activeSession.chatMessages.push(storedMsg);
              db.insertChatMessage(classId, storedMsg);
              broadcastDelta(classId, {type: 'chat:new', message: storedMsg});
              scheduleRoomFeedBroadcast(classId);
            }
          } catch {
            // Ignore malformed WS payloads
          }
        });

        ws.on('close', () => {
          const roomSet = roomSockets.get(classId);
          if (roomSet) {
            roomSet.delete(client);
            if (roomSet.size === 0) {
              roomSockets.delete(classId);
            }
          }
          scheduleRoomFeedBroadcast(classId);
        });
      });
    } catch {
      socket.destroy();
    }
  });

  const wsHeartbeat = setInterval(() => {
    for (const [classId, clients] of roomSockets.entries()) {
      for (const client of clients) {
        if (!client.isAlive) {
          clients.delete(client);
          try {
            client.ws.terminate();
          } catch {
            // Ignore
          }
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          clients.delete(client);
        }
      }
      if (clients.size === 0) {
        roomSockets.delete(classId);
      }
    }
  }, 30_000);
  wsHeartbeat.unref?.();
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

