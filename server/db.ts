import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';

export const RETENTION_DAYS = 30;
export const RETENTION_MS = RETENTION_DAYS * 24 * 60 * 60 * 1000;

export interface DbStudent {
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

export interface DbAttendance {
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

export interface DbChatMessage {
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

export interface DbClassSession {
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
  students: DbStudent[];
  attendance: DbAttendance[];
  chatMessages: DbChatMessage[];
  mediaHistory?: unknown[];
  lastScreenCapture?: unknown;
  videoParticipants?: string[];
  workflow?: unknown;
  lastReport?: unknown;
}

export function computeExpiresAt(createdAtIso: string): string {
  const baseMs = Date.parse(createdAtIso);
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(safeBase + RETENTION_MS).toISOString();
}

export class SkillForgeDatabase {
  private db: DatabaseSync;
  public lastPurgeAt: string | null = null;
  public lastPurgedCount = 0;

  constructor(dataDir: string) {
    fs.mkdirSync(dataDir, {recursive: true});
    const dbPath = path.join(dataDir, 'skillforge.db');
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      PRAGMA cache_size = -16000;

      CREATE TABLE IF NOT EXISTS classes (
        id TEXT PRIMARY KEY,
        teacher_token TEXT NOT NULL,
        teacher_name TEXT NOT NULL,
        subject TEXT NOT NULL,
        teacher_email TEXT NOT NULL,
        teacher_password_salt TEXT,
        teacher_password_hash TEXT,
        teacher_in_class INTEGER NOT NULL DEFAULT 0,
        teacher_bound_device_id TEXT,
        teacher_bound_device_label TEXT,
        recording_file_name TEXT,
        recording_uploaded_at TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        ended_at TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        directory_seeded INTEGER NOT NULL DEFAULT 1,
        media_history_json TEXT,
        last_screen_capture_json TEXT,
        video_participants_json TEXT,
        workflow_json TEXT,
        last_report_json TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_classes_expires ON classes(expires_at);

      CREATE TABLE IF NOT EXISTS students (
        id TEXT NOT NULL,
        class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        member_number TEXT,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        added_at TEXT NOT NULL,
        bound_device_id TEXT,
        bound_device_label TEXT,
        bound_at TEXT,
        PRIMARY KEY (class_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_students_class_email ON students(class_id, email);

      CREATE TABLE IF NOT EXISTS attendance (
        id TEXT NOT NULL,
        class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        student_id TEXT NOT NULL,
        student_name TEXT NOT NULL,
        student_email TEXT NOT NULL,
        face_status TEXT NOT NULL,
        verified_at TEXT NOT NULL,
        last_seen_at TEXT,
        left_at TEXT,
        join_count INTEGER NOT NULL DEFAULT 1,
        hand_raised INTEGER NOT NULL DEFAULT 0,
        session_token TEXT,
        PRIMARY KEY (class_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_attendance_class_token ON attendance(class_id, session_token);
      CREATE INDEX IF NOT EXISTS idx_attendance_verified_at ON attendance(verified_at);

      CREATE TABLE IF NOT EXISTS directory_students (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        added_at TEXT
      );

      CREATE TABLE IF NOT EXISTS chat_messages (
        id TEXT NOT NULL,
        class_id TEXT NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
        sender_id TEXT NOT NULL,
        sender_name TEXT NOT NULL,
        sender_email TEXT NOT NULL,
        sender_role TEXT NOT NULL,
        message_type TEXT,
        resolved INTEGER,
        text TEXT NOT NULL,
        sent_at TEXT NOT NULL,
        PRIMARY KEY (class_id, id)
      );

      CREATE INDEX IF NOT EXISTS idx_chat_class_sent ON chat_messages(class_id, sent_at);
      CREATE INDEX IF NOT EXISTS idx_chat_sent_at ON chat_messages(sent_at);
    `);

    // Safe migration if database file existed prior to member_number column
    try {
      this.db.exec('ALTER TABLE students ADD COLUMN member_number TEXT');
    } catch {
      // Column already exists
    }
    // Safe migrations for teacher device-lock + session recording columns
    for (const col of [
      'teacher_bound_device_id TEXT',
      'teacher_bound_device_label TEXT',
      'recording_file_name TEXT',
      'recording_uploaded_at TEXT',
    ]) {
      try {
        this.db.exec(`ALTER TABLE classes ADD COLUMN ${col}`);
      } catch {
        // Column already exists
      }
    }
  }

  public saveClassSession(session: DbClassSession): void {
    const expiresAt = session.expiresAt || computeExpiresAt(session.createdAt);
    session.expiresAt = expiresAt;

    const upsertClass = this.db.prepare(`
      INSERT INTO classes (
        id, teacher_token, teacher_name, subject, teacher_email,
        teacher_password_salt, teacher_password_hash, teacher_in_class,
        teacher_bound_device_id, teacher_bound_device_label,
        recording_file_name, recording_uploaded_at,
        created_at, expires_at, ended_at, status, directory_seeded,
        media_history_json, last_screen_capture_json, video_participants_json,
        workflow_json, last_report_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        teacher_token = excluded.teacher_token,
        teacher_name = excluded.teacher_name,
        subject = excluded.subject,
        teacher_email = excluded.teacher_email,
        teacher_password_salt = excluded.teacher_password_salt,
        teacher_password_hash = excluded.teacher_password_hash,
        teacher_in_class = excluded.teacher_in_class,
        teacher_bound_device_id = excluded.teacher_bound_device_id,
        teacher_bound_device_label = excluded.teacher_bound_device_label,
        recording_file_name = excluded.recording_file_name,
        recording_uploaded_at = excluded.recording_uploaded_at,
        created_at = excluded.created_at,
        expires_at = excluded.expires_at,
        ended_at = excluded.ended_at,
        status = excluded.status,
        directory_seeded = excluded.directory_seeded,
        media_history_json = excluded.media_history_json,
        last_screen_capture_json = excluded.last_screen_capture_json,
        video_participants_json = excluded.video_participants_json,
        workflow_json = excluded.workflow_json,
        last_report_json = excluded.last_report_json
    `);

    const deleteStudents = this.db.prepare('DELETE FROM students WHERE class_id = ?');
    const insertStudent = this.db.prepare(`
      INSERT INTO students (
        id, class_id, name, email, member_number, password_salt, password_hash,
        added_at, bound_device_id, bound_device_label, bound_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const deleteAttendance = this.db.prepare('DELETE FROM attendance WHERE class_id = ?');
    const insertAttendance = this.db.prepare(`
      INSERT INTO attendance (
        id, class_id, student_id, student_name, student_email,
        face_status, verified_at, last_seen_at, left_at,
        join_count, hand_raised, session_token
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const deleteChat = this.db.prepare('DELETE FROM chat_messages WHERE class_id = ?');
    const insertChat = this.db.prepare(`
      INSERT INTO chat_messages (
        id, class_id, sender_id, sender_name, sender_email,
        sender_role, message_type, resolved, text, sent_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      upsertClass.run(
        session.id,
        session.teacherToken,
        session.teacherName,
        session.subject,
        session.teacherEmail,
        session.teacherPasswordSalt ?? null,
        session.teacherPasswordHash ?? null,
        session.teacherInClass ? 1 : 0,
        session.teacherBoundDeviceId ?? null,
        session.teacherBoundDeviceLabel ?? null,
        session.recordingFileName ?? null,
        session.recordingUploadedAt ?? null,
        session.createdAt,
        expiresAt,
        session.endedAt ?? null,
        session.status,
        session.directorySeeded ? 1 : 0,
        session.mediaHistory ? JSON.stringify(session.mediaHistory) : null,
        session.lastScreenCapture ? JSON.stringify(session.lastScreenCapture) : null,
        session.videoParticipants ? JSON.stringify(session.videoParticipants) : null,
        session.workflow ? JSON.stringify(session.workflow) : null,
        session.lastReport ? JSON.stringify(session.lastReport) : null,
      );

      deleteStudents.run(session.id);
      for (const s of session.students) {
        insertStudent.run(
          s.id,
          session.id,
          s.name,
          s.email,
          s.memberNumber ?? null,
          s.passwordSalt,
          s.passwordHash,
          s.addedAt,
          s.boundDeviceId ?? null,
          s.boundDeviceLabel ?? null,
          s.boundAt ?? null,
        );
      }

      deleteAttendance.run(session.id);
      for (const a of session.attendance) {
        insertAttendance.run(
          a.id,
          session.id,
          a.studentId,
          a.studentName,
          a.studentEmail,
          a.faceStatus,
          a.verifiedAt,
          a.lastSeenAt ?? null,
          a.leftAt ?? null,
          a.joinCount ?? 1,
          a.handRaised ? 1 : 0,
          a.sessionToken ?? null,
        );
      }

      deleteChat.run(session.id);
      for (const m of session.chatMessages) {
        insertChat.run(
          m.id,
          session.id,
          m.senderId,
          m.senderName,
          m.senderEmail,
          m.senderRole,
          m.messageType ?? null,
          typeof m.resolved === 'boolean' ? (m.resolved ? 1 : 0) : null,
          m.text,
          m.sentAt,
        );
      }

      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  // O(1) single-row operations for unlimited simultaneous daily users
  public upsertStudent(classId: string, s: DbStudent): void {
    this.db
      .prepare(
        `
      INSERT OR REPLACE INTO students (
        id, class_id, name, email, member_number, password_salt, password_hash,
        added_at, bound_device_id, bound_device_label, bound_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        s.id,
        classId,
        s.name,
        s.email,
        s.memberNumber ?? null,
        s.passwordSalt,
        s.passwordHash,
        s.addedAt,
        s.boundDeviceId ?? null,
        s.boundDeviceLabel ?? null,
        s.boundAt ?? null,
      );
  }

  public deleteStudent(classId: string, studentId: string): void {
    this.db
      .prepare('DELETE FROM students WHERE class_id = ? AND id = ?')
      .run(classId, studentId);
    this.db
      .prepare('DELETE FROM attendance WHERE class_id = ? AND student_id = ?')
      .run(classId, studentId);
  }

  public upsertAttendance(classId: string, a: DbAttendance): void {
    this.db
      .prepare(
        `
      INSERT OR REPLACE INTO attendance (
        id, class_id, student_id, student_name, student_email,
        face_status, verified_at, last_seen_at, left_at,
        join_count, hand_raised, session_token
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        a.id,
        classId,
        a.studentId,
        a.studentName,
        a.studentEmail,
        a.faceStatus,
        a.verifiedAt,
        a.lastSeenAt ?? null,
        a.leftAt ?? null,
        a.joinCount ?? 1,
        a.handRaised ? 1 : 0,
        a.sessionToken ?? null,
      );
  }

  public insertChatMessage(classId: string, msg: DbChatMessage): void {
    this.db
      .prepare(
        `
      INSERT OR REPLACE INTO chat_messages (
        id, class_id, sender_id, sender_name, sender_email,
        sender_role, message_type, resolved, text, sent_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        msg.id,
        classId,
        msg.senderId,
        msg.senderName,
        msg.senderEmail,
        msg.senderRole,
        msg.messageType ?? null,
        typeof msg.resolved === 'boolean' ? (msg.resolved ? 1 : 0) : null,
        msg.text,
        msg.sentAt,
      );
  }

  public loadAllActiveClasses(): DbClassSession[] {
    const classRows = this.db
      .prepare('SELECT * FROM classes ORDER BY created_at DESC')
      .all() as Array<Record<string, unknown>>;

    const studentStmt = this.db.prepare('SELECT * FROM students WHERE class_id = ?');
    const attStmt = this.db.prepare('SELECT * FROM attendance WHERE class_id = ?');
    const chatStmt = this.db.prepare(
      'SELECT * FROM chat_messages WHERE class_id = ? ORDER BY sent_at ASC',
    );

    const safeJson = <T,>(raw: unknown): T | undefined => {
      if (typeof raw !== 'string' || !raw) return undefined;
      try {
        return JSON.parse(raw) as T;
      } catch {
        return undefined;
      }
    };

    return classRows.map((row) => {
      const classId = String(row.id);
      const studentRows = studentStmt.all(classId) as Array<Record<string, unknown>>;
      const attRows = attStmt.all(classId) as Array<Record<string, unknown>>;
      const chatRows = chatStmt.all(classId) as Array<Record<string, unknown>>;

      const createdAt = String(row.created_at);
      const expiresAt = String(row.expires_at || computeExpiresAt(createdAt));

      return {
        id: classId,
        teacherToken: String(row.teacher_token),
        teacherName: String(row.teacher_name),
        subject: String(row.subject),
        teacherEmail: String(row.teacher_email),
        ...(row.teacher_password_salt
          ? {teacherPasswordSalt: String(row.teacher_password_salt)}
          : {}),
        ...(row.teacher_password_hash
          ? {teacherPasswordHash: String(row.teacher_password_hash)}
          : {}),
        teacherInClass: Boolean(row.teacher_in_class),
        ...(row.teacher_bound_device_id
          ? {teacherBoundDeviceId: String(row.teacher_bound_device_id)}
          : {}),
        ...(row.teacher_bound_device_label
          ? {teacherBoundDeviceLabel: String(row.teacher_bound_device_label)}
          : {}),
        ...(row.recording_file_name ? {recordingFileName: String(row.recording_file_name)} : {}),
        ...(row.recording_uploaded_at
          ? {recordingUploadedAt: String(row.recording_uploaded_at)}
          : {}),
        createdAt,
        expiresAt,
        status: row.status === 'ended' ? 'ended' : 'active',
        ...(row.ended_at ? {endedAt: String(row.ended_at)} : {}),
        directorySeeded: Boolean(row.directory_seeded),
        students: studentRows.map((s) => ({
          id: String(s.id),
          name: String(s.name),
          email: String(s.email),
          ...(s.member_number ? {memberNumber: String(s.member_number)} : {}),
          passwordSalt: String(s.password_salt),
          passwordHash: String(s.password_hash),
          addedAt: String(s.added_at),
          ...(s.bound_device_id ? {boundDeviceId: String(s.bound_device_id)} : {}),
          ...(s.bound_device_label ? {boundDeviceLabel: String(s.bound_device_label)} : {}),
          ...(s.bound_at ? {boundAt: String(s.bound_at)} : {}),
        })),
        attendance: attRows.map((a) => ({
          id: String(a.id),
          studentId: String(a.student_id),
          studentName: String(a.student_name),
          studentEmail: String(a.student_email),
          faceStatus: a.face_status === 'Mismatch' ? 'Mismatch' : 'Verified',
          verifiedAt: String(a.verified_at),
          ...(a.last_seen_at ? {lastSeenAt: String(a.last_seen_at)} : {}),
          ...(a.left_at ? {leftAt: String(a.left_at)} : {}),
          joinCount: Number(a.join_count ?? 1),
          handRaised: Boolean(a.hand_raised),
          ...(a.session_token ? {sessionToken: String(a.session_token)} : {}),
        })),
        chatMessages: chatRows.map((c) => ({
          id: String(c.id),
          senderId: String(c.sender_id),
          senderName: String(c.sender_name),
          senderEmail: String(c.sender_email),
          senderRole: c.sender_role === 'teacher' ? 'teacher' : 'student',
          ...(c.message_type
            ? {messageType: c.message_type === 'doubt' ? 'doubt' : 'chat'}
            : {}),
          ...(c.resolved !== null && c.resolved !== undefined
            ? {resolved: Boolean(c.resolved)}
            : {}),
          text: String(c.text),
          sentAt: String(c.sent_at),
        })),
        mediaHistory: safeJson<unknown[]>(row.media_history_json),
        lastScreenCapture: safeJson<unknown>(row.last_screen_capture_json),
        videoParticipants: safeJson<string[]>(row.video_participants_json),
        workflow: safeJson<unknown>(row.workflow_json),
        lastReport: safeJson<unknown>(row.last_report_json),
      };
    });
  }

  /**
   * Monthly (30-Day) Log-Only Auto-Cleanup:
   * - PERMANENTLY PRESERVES all classes and all already-added member names, numbers, emails & passwords.
   * - ONLY deletes session activity logs older than 30 days (old chat messages, old attendance logs, and old media captures).
   */
  public purgeExpiredLogs(nowMs = Date.now()): {
    purgedLogCount: number;
    cutoffIso: string;
    nextCycleExpiresAt: string;
  } {
    const nowIso = new Date(nowMs).toISOString();
    const cutoffIso = new Date(nowMs - RETENTION_MS).toISOString();
    const nextCycleExpiresAt = new Date(nowMs + RETENTION_MS).toISOString();

    const chatRes = this.db
      .prepare("DELETE FROM chat_messages WHERE sent_at <= ? AND id != 'msg-welcome'")
      .run(cutoffIso);
    const attRes = this.db
      .prepare('DELETE FROM attendance WHERE verified_at <= ?')
      .run(cutoffIso);

    const mediaRes = this.db
      .prepare(
        `
      UPDATE classes
      SET media_history_json = NULL,
          last_screen_capture_json = NULL,
          video_participants_json = NULL,
          last_report_json = NULL,
          expires_at = ?
      WHERE expires_at <= ?
    `,
      )
      .run(nextCycleExpiresAt, nowIso);

    const purgedLogCount =
      Number(chatRes.changes ?? 0) +
      Number(attRes.changes ?? 0) +
      Number(mediaRes.changes ?? 0);

    this.lastPurgeAt = nowIso;
    this.lastPurgedCount = purgedLogCount;

    return {purgedLogCount, cutoffIso, nextCycleExpiresAt};
  }

  /** Persist the saved student directory (hashes only) so it lives in the DB. */
  public seedDirectoryStudents(students: DbStudent[]): void {
    if (!students.length) return;
    const stmt = this.db.prepare(`
      INSERT OR REPLACE INTO directory_students (
        id, name, email, password_salt, password_hash, added_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const s of students) {
        stmt.run(s.id, s.name, s.email, s.passwordSalt, s.passwordHash, s.addedAt ?? null);
      }
      this.db.exec('COMMIT');
    } catch (err) {
      try {
        this.db.exec('ROLLBACK');
      } catch {
        // Ignore rollback error
      }
      throw err;
    }
  }

  public getDirectoryStudents(): DbStudent[] {
    const rows = this.db
      .prepare('SELECT * FROM directory_students ORDER BY name ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      email: String(s.email),
      passwordSalt: String(s.password_salt),
      passwordHash: String(s.password_hash),
      addedAt: s.added_at ? String(s.added_at) : new Date(0).toISOString(),
    }));
  }

  public deleteClassById(classId: string): boolean {
    const res = this.db.prepare('DELETE FROM classes WHERE id = ?').run(classId);
    return Number(res.changes ?? 0) > 0;
  }

  public getStats() {
    const classCountRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM classes').get() as {
      cnt: number;
    };
    const studentCountRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM students').get() as {
      cnt: number;
    };
    const messageCountRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM chat_messages').get() as {
      cnt: number;
    };
    return {
      engine: 'sqlite-wal',
      retentionDays: RETENTION_DAYS,
      permanentRosterPreserved: true,
      totalClasses: Number(classCountRow?.cnt ?? 0),
      totalStudents: Number(studentCountRow?.cnt ?? 0),
      totalMessages: Number(messageCountRow?.cnt ?? 0),
      lastPurgeAt: this.lastPurgeAt,
      lastPurgedCount: this.lastPurgedCount,
    };
  }
}

