import {useEffect, useRef, useState, type FormEvent} from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Hand,
  Link2,
  Lock,
  Mail,
  MessageSquare,
  PlayCircle,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Trash2,
  ClipboardPaste,
  Upload,
  User,
  UserCheck,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {ClassSession, DirectoryCandidate, TeacherEmailReport} from '../types';
import {SendGmailReportModal} from './SendGmailReportModal';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

interface TeacherPortalProps {
  classSession: ClassSession | null;
  teacherToken: string | null;
  urlGenerated: boolean;
  isSavingClass: boolean;
  isEndingClass: boolean;
  onSaveClassUrl: (payload: {
    teacherName: string;
    subject: string;
    teacherEmail: string;
    teacherPassword?: string;
    students?: Array<{name: string; email: string; memberNumber?: string; password: string}>;
  }) => Promise<string | null>;
  onAddStudent: (payload: {
    name: string;
    email: string;
    memberNumber?: string;
    password: string;
  }) => Promise<string | null>;
  onRemoveStudent: (studentId: string) => Promise<void>;
  onResetStudentDevice: (studentId: string) => Promise<void>;
  onClearRoster: () => Promise<void>;
  onImportDirectory: (studentIds?: string[]) => Promise<void>;
  onLoadDirectoryCandidates: () => Promise<DirectoryCandidate[]>;
  onStartHostClassroom: (teacherPassword: string) => Promise<string | null>;
  onRefreshAttendance: () => Promise<void>;
  onSendTeacherChat: (text: string) => Promise<void>;
  onEndClassAndSendReport: () => Promise<void>;
  onReportSent?: (updatedReport: TeacherEmailReport) => void;
  onReopenClass: () => Promise<void>;
  onPurgeExpired?: () => Promise<string>;
  onOpenStudentPage: (url: string) => void;
  onWatchDemoVideo?: () => void;
}

export function TeacherPortal({
  classSession,
  teacherToken,
  urlGenerated,
  isSavingClass,
  isEndingClass,
  onSaveClassUrl,
  onAddStudent,
  onRemoveStudent,
  onResetStudentDevice,
  onClearRoster,
  onImportDirectory,
  onLoadDirectoryCandidates,
  onStartHostClassroom,
  onRefreshAttendance,
  onSendTeacherChat,
  onEndClassAndSendReport,
  onReportSent,
  onReopenClass,
  onPurgeExpired,
  onOpenStudentPage,
  onWatchDemoVideo,
}: TeacherPortalProps) {
  const [teacherName, setTeacherName] = useState(
    classSession?.teacherName ?? '',
  );
  const [subject, setSubject] = useState(
    classSession?.subject ?? 'CS-304: Operating Systems',
  );
  const [teacherEmail, setTeacherEmail] = useState(
    classSession?.teacherEmail ?? '',
  );
  const [teacherPassword, setTeacherPassword] = useState('');
  const [showTeacherPassword, setShowTeacherPassword] = useState(false);
  const [formError, setFormError] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const urlInputRef = useRef<HTMLInputElement>(null);


  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [studentPassword, setStudentPassword] = useState('');
  const [rosterError, setRosterError] = useState('');
  const [isAddingStudent, setIsAddingStudent] = useState(false);
  const [isSyncingDirectory, setIsSyncingDirectory] = useState(false);
  const [confirmClearRoster, setConfirmClearRoster] = useState(false);
  const [isClearingRoster, setIsClearingRoster] = useState(false);
  const [showDirectoryPicker, setShowDirectoryPicker] = useState(false);
  const [directoryCandidates, setDirectoryCandidates] = useState<DirectoryCandidate[]>([]);
  const [directorySearch, setDirectorySearch] = useState('');
  const [selectedCandidateIds, setSelectedCandidateIds] = useState<string[]>([]);
  const [isLoadingCandidates, setIsLoadingCandidates] = useState(false);
  const [isStartingHostRoom, setIsStartingHostRoom] = useState(false);
  const [showHostPasswordBox, setShowHostPasswordBox] = useState(false);
  const [hostJoinPassword, setHostJoinPassword] = useState('');
  const [showHostJoinPassword, setShowHostJoinPassword] = useState(false);
  const [hostJoinError, setHostJoinError] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');
  const [highlightRoster, setHighlightRoster] = useState(false);
  const [teacherChatInput, setTeacherChatInput] = useState('');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const [showGmailModal, setShowGmailModal] = useState(false);
  // Before creating the URL, Comment Box / Roster / Attendance live in a
  // floating panel (opened from the buttons on top), like in the classroom.
  const [portalPanel, setPortalPanel] = useState<null | 'chat' | 'roster' | 'attendance'>(null);
  const [pdfRows, setPdfRows] = useState<
    Array<{name: string; email: string; password: string; memberNumber: string; selected: boolean}> | null
  >(null);
  const [pdfBusy, setPdfBusy] = useState(false);
  const studentListInputRef = useRef<HTMLInputElement>(null);
  const [pdfDragActive, setPdfDragActive] = useState(false);
  const [pdfPasteText, setPdfPasteText] = useState('');
  const [pdfApplying, setPdfApplying] = useState(false);
  const [pdfNote, setPdfNote] = useState('');
  const [pdfFoundCount, setPdfFoundCount] = useState<number | null>(null);
  const [attendanceTab, setAttendanceTab] = useState<'verified' | 'absent'>('verified');

  const studentNameInputRef = useRef<HTMLInputElement>(null);
  const rosterSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Skip the auto-created placeholder session so the form starts blank and a
    // report is never addressed to the fake teacher@example.com by accident.
    const isPlaceholder =
      classSession?.teacherName === 'Teacher' &&
      classSession?.teacherEmail === 'teacher@example.com';
    if (classSession && !isPlaceholder) {
      setTeacherName(classSession.teacherName);
      setSubject(classSession.subject);
      setTeacherEmail(classSession.teacherEmail);
    }
  }, [classSession?.id]);

  // Gentle 20s fallback refresh (primary live sync arrives instantaneously via WebSocket)
  useEffect(() => {
    if (!classSession?.id || !teacherToken) return;
    const timer = window.setInterval(() => {
      void onRefreshAttendance();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [classSession?.id, teacherToken, onRefreshAttendance]);

  const studentLoginUrl = classSession
    ? `${window.location.origin}/?view=student&classId=${encodeURIComponent(
        classSession.id,
      )}&teacher=${encodeURIComponent(teacherName.trim())}&subject=${encodeURIComponent(
        subject.trim(),
      )}`
    : '';

  const focusAddStudent = () => {
    setPortalPanel('roster');
    setHighlightRoster(true);
    window.setTimeout(() => {
      studentNameInputRef.current?.focus();
    }, 150);
    window.setTimeout(() => setHighlightRoster(false), 1200);
  };

  const extractPdfText = async (file: File): Promise<string> => {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({data: new Uint8Array(buf)}).promise;
    let text = '';
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const tc = await (await pdf.getPage(pageNum)).getTextContent();
      for (const item of tc.items) {
        if ('str' in item) {
          text += item.str + (item.hasEOL ? '\n' : ' ');
        }
      }
      text += '\n';
    }
    return text;
  };

  const parseStudentListText = (
    text: string,
  ): Array<{name: string; email: string; password: string; memberNumber: string; selected: boolean}> => {
    const rows: Array<{name: string; email: string; password: string; memberNumber: string; selected: boolean}> = [];
    const seen = new Set<string>();
    const cleanTokens = (s: string) =>
      s
        .split(/[,;\t|]+|\s{2,}|\s+/)
        .map((t) => t.trim().replace(/^[•\-–—*·]+|[•\-–—*·]+$/g, ''))
        .filter(Boolean);
    for (const line of text.split(/\r?\n/)) {
      const match = line.match(/[^\s,;|]+@[^\s,;|]+\.[^\s,;|]+/);
      if (!match || match.index === undefined) continue;
      const email = match[0].trim().toLowerCase().replace(/^[<(\[]+|[>)\]]+$/g, '');
      if (seen.has(email)) continue;
      seen.add(email);
      const before = cleanTokens(line.slice(0, match.index));
      const after = cleanTokens(line.slice(match.index + match[0].length));
      let password = after.find((t) => t.length >= 4) ?? '';
      const nameTokens = [...before];
      if (!password && nameTokens.length >= 2) {
        const last = nameTokens[nameTokens.length - 1];
        if (last.length >= 4 && /\d/.test(last)) {
          password = last;
          nameTokens.pop();
        }
      }
      let memberNumber = '';
      if (nameTokens.length >= 2 && /^\d+$/.test(nameTokens[0])) {
        memberNumber = nameTokens.shift() ?? '';
      }
      const name =
        nameTokens.join(' ').trim() || email.split('@')[0].replace(/[._-]+/g, ' ');
      rows.push({name, email, password, memberNumber, selected: true});
    }
    return rows;
  };

  const processStudentListFile = async (file: File) => {
    setPdfBusy(true);
    setPdfNote('');
    try {
      const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      const text = isPdf ? await extractPdfText(file) : await file.text();
      const rows = parseStudentListText(text);
      if (rows.length === 0) {
        setPdfNote(
          'No student emails found in this file. Use a PDF/text list with a name, email and password on each line, then try again.',
        );
        return;
      }
      setPdfFoundCount(rows.length);
      setPdfNote(`Found ${rows.length} member${rows.length === 1 ? '' : 's'} in this file — please confirm the list below.`);
      setPdfRows(rows);
    } catch {
      setPdfNote('Could not read this file. Please upload a text-based PDF (not a scanned image PDF), or use CSV/TXT.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleStudentListFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processStudentListFile(file);
  };

  // Paste a PDF/file (Ctrl+V) anywhere in the paste box: process the file.
  // Plain-text paste falls through to the textarea normally.
  const handlePasteStudentFile = (e: React.ClipboardEvent) => {
    const file = e.clipboardData?.files?.[0];
    if (!file) return;
    e.preventDefault();
    if (!teacherToken) {
      setPdfNote('Please wait a moment for the class session to load, then try again.');
      return;
    }
    void processStudentListFile(file);
  };

  // Drag & drop a PDF/file onto the upload box.
  const handleDropStudentFile = (e: React.DragEvent) => {
    e.preventDefault();
    setPdfDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!teacherToken) {
      setPdfNote('Please wait a moment for the class session to load, then try again.');
      return;
    }
    void processStudentListFile(file);
  };

  const handlePastedStudentList = () => {
    const rows = parseStudentListText(pdfPasteText);
    if (rows.length === 0) {
      setPdfNote(
        'No student emails found in pasted text. Paste one student per line: Name, Email, Password.',
      );
      return;
    }
    setPdfFoundCount(rows.length);
    setPdfNote(`Found ${rows.length} member${rows.length === 1 ? '' : 's'} in pasted text — please confirm the list below.`);
    setPdfRows(rows);
  };

  const applyPdfRows = async () => {
    if (!pdfRows) return;
    const selected = pdfRows.filter(
      (r) => r.selected && r.name.trim() && r.email.trim() && r.password.length >= 4,
    );
    if (selected.length === 0) {
      setPdfNote('Select at least one row with name, email and a password of 4+ characters.');
      return;
    }
    setPdfApplying(true);
    let added = 0;
    for (const row of selected) {
      const err = await onAddStudent({
        name: row.name.trim(),
        email: row.email.trim().toLowerCase(),
        password: row.password,
        memberNumber: row.memberNumber.trim() || undefined,
      });
      if (!err) added++;
    }
    setPdfApplying(false);
    setPdfRows(null);
    setPdfFoundCount(null);
    setPdfNote(
      added > 0
        ? `Added ${added} student${added === 1 ? '' : 's'} from the list to the roster.`
        : 'No students could be added — check the rows (valid email + password 4+ chars, not already on the roster).',
    );
  };


  const handleSaveClass = async (e: FormEvent) => {
    e.preventDefault();
    const tName = teacherName.trim();
    const subj = subject.trim();
    const tEmail = teacherEmail.trim().toLowerCase();
    const tPwd = teacherPassword;

    if (!tName || !subj || !tEmail) {
      setFormError('Teacher name, subject, and teacher email are required.');
      return;
    }
    if (!tEmail.includes('@') || !tEmail.split('@')[1]?.includes('.')) {
      setFormError('Enter a valid email address (Gmail, Outlook, Yahoo, or college email).');
      return;
    }
    if (!classSession?.hasTeacherPassword && !tPwd) {
      setFormError('Choose a class password (at least 4 characters) for Teacher Login.');
      return;
    }
    if (tPwd && tPwd.length < 4) {
      setFormError('Class password must be at least 4 characters.');
      return;
    }

    setFormError('');
    const err = await onSaveClassUrl({
      teacherName: tName,
      subject: subj,
      teacherEmail: tEmail,
      ...(tPwd ? {teacherPassword: tPwd} : {}),
    });
    if (err) {
      setFormError(err);
    } else {
      setTeacherPassword('');
    }
  };

  const handleCopyUrl = async () => {
    if (!studentLoginUrl) return;
    let copiedOk = false;
    const input = urlInputRef.current;
    // 1) Synchronous select + execCommand inside the click gesture (most reliable)
    try {
      if (input) {
        input.focus();
        input.select();
        copiedOk = document.execCommand('copy');
      }
    } catch {
      copiedOk = false;
    }
    // 2) Modern Clipboard API
    if (!copiedOk) {
      try {
        await navigator.clipboard.writeText(studentLoginUrl);
        copiedOk = true;
      } catch {
        copiedOk = false;
      }
    }
    // 3) Last resort: leave the URL selected so the user can press Ctrl+C / long-press copy
    if (!copiedOk && input) {
      input.focus();
      input.select();
    }
    setCopied(copiedOk);
    setCopyFailed(!copiedOk);
    window.setTimeout(() => {
      setCopied(false);
      setCopyFailed(false);
    }, 3000);
  };

  const handleAddStudentSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const name = studentName.trim();
    const email = studentEmail.trim().toLowerCase();
    const memberNumber = studentNumber.trim();
    const password = studentPassword;

    if (!name || !email || !password) {
      setRosterError('Enter student name, email, and login password.');
      return;
    }
    if (!email.includes('@') || !email.split('@')[1]?.includes('.')) {
      setRosterError('Enter a valid email (e.g., student@gmail.com, outlook.com, etc.).');
      return;
    }
    if (password.length < 4) {
      setRosterError('Password must be at least 4 characters.');
      return;
    }

    setRosterError('');
    setIsAddingStudent(true);
    const error = await onAddStudent({
      name,
      email,
      ...(memberNumber ? {memberNumber} : {}),
      password,
    });
    setIsAddingStudent(false);

    if (error) {
      setRosterError(error);
    } else {
      setStudentName('');
      setStudentEmail('');
      setStudentNumber('');
      setStudentPassword('');
    }
  };

  const students = classSession?.students ?? [];
  const attendance = classSession?.attendance ?? [];
  const chatMessages = classSession?.chatMessages ?? [];
  const lastReport = classSession?.lastReport;
  const isEnded = classSession?.status === 'ended';

  const normalizedQuery = rosterSearch.trim().toLowerCase();
  const filteredStudents = normalizedQuery
    ? students.filter(
        (s) =>
          s.name.toLowerCase().includes(normalizedQuery) ||
          s.email.toLowerCase().includes(normalizedQuery) ||
          (s.memberNumber ?? '').toLowerCase().includes(normalizedQuery),
      )
    : students;

  const handleOpenDirectoryPicker = async () => {
    if (showDirectoryPicker) {
      setShowDirectoryPicker(false);
      return;
    }
    setShowDirectoryPicker(true);
    if (directoryCandidates.length === 0) {
      setIsLoadingCandidates(true);
      try {
        const list = await onLoadDirectoryCandidates();
        setDirectoryCandidates(list);
      } finally {
        setIsLoadingCandidates(false);
      }
    }
  };

  const handleAddSelectedCandidates = async () => {
    if (selectedCandidateIds.length === 0) return;
    setIsSyncingDirectory(true);
    try {
      await onImportDirectory(selectedCandidateIds);
      setSelectedCandidateIds([]);
      setShowDirectoryPicker(false);
    } finally {
      setIsSyncingDirectory(false);
    }
  };

  const handleConfirmClearRoster = async () => {
    setIsClearingRoster(true);
    try {
      await onClearRoster();
      setConfirmClearRoster(false);
    } finally {
      setIsClearingRoster(false);
    }
  };

  const handleOpenHostPasswordPrompt = () => {
    setHostJoinError('');
    setHostJoinPassword('');
    setShowHostPasswordBox(true);
  };

  const handleConfirmHostJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!hostJoinPassword) {
      setHostJoinError('Please enter the teacher class password.');
      return;
    }
    setHostJoinError('');
    setIsStartingHostRoom(true);
    try {
      const err = await onStartHostClassroom(hostJoinPassword);
      if (err) {
        setHostJoinError(err);
      } else {
        setShowHostPasswordBox(false);
        setHostJoinPassword('');
      }
    } finally {
      setIsStartingHostRoom(false);
    }
  };

  const handleSendChatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const text = teacherChatInput.trim();
    if (!text || isSendingChat || isEnded) return;
    setIsSendingChat(true);
    try {
      await onSendTeacherChat(text);
      setTeacherChatInput('');
    } finally {
      setIsSendingChat(false);
    }
  };

  const attendanceByStudentId = new Map(attendance.map((entry) => [entry.studentId, entry]));
  const absentStudents = students.filter((student) => !attendanceByStudentId.has(student.id));

  const handleExportCsv = () => {
    const chatCountByEmail = new Map<string, number>();
    for (const msg of chatMessages) {
      const key = msg.senderEmail.toLowerCase();
      chatCountByEmail.set(key, (chatCountByEmail.get(key) ?? 0) + 1);
    }

    const csvEscape = (value: string | number) => {
      const str = String(value);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const header = [
      'Student Name',
      'Member Number',
      'Email',
      'Attendance Status',
      'Face Check',
      'Joined At',
      'Left At',
      'Chat Messages',
    ];

    const rows = students.map((student) => {
      const entry = attendanceByStudentId.get(student.id);
      return [
        csvEscape(student.name),
        csvEscape(student.memberNumber ?? ''),
        csvEscape(student.email),
        csvEscape(entry ? 'Present' : 'Absent'),
        csvEscape(entry ? entry.faceStatus : 'Not Verified'),
        csvEscape(entry ? new Date(entry.verifiedAt).toLocaleString() : ''),
        csvEscape(entry?.leftAt ? new Date(entry.leftAt).toLocaleString() : ''),
        csvEscape(chatCountByEmail.get(student.email.toLowerCase()) ?? 0),
      ].join(',');
    });

    const csvContent = [header.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], {type: 'text/csv;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `skillforge-attendance-${classSession?.id ?? 'session'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div>
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <section className="frame sf-frame-rose">
          <div className="screen overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 bg-gradient-to-r from-rose-100 via-pink-50 to-amber-100 p-6 dark:border-slate-700/80 dark:from-rose-950/50 dark:via-slate-900 dark:to-amber-950/30">
            <div className="min-w-0">
              <h2 className="font-display text-2xl font-bold tracking-tight text-rose-950 dark:text-rose-100">
                Create Class URL
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                Enter teacher details, add authorized student Name, Email &amp; Password below, and
                generate your protected class link.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={focusAddStudent}
                className="sf-btn-neo inline-flex min-h-[40px] shrink-0 items-center gap-1.5 bg-[#0B6BA8] px-4 py-2 text-xs font-bold text-white hover:bg-[#09598C] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0B6BA8] whitespace-nowrap"
              >
                <UserPlus className="h-4 w-4" />
                <span>Add Student</span>
              </button>
            </div>
          </div>

          <div className="p-6">
          <form onSubmit={handleSaveClass} className="space-y-4">
            <div>
              <label
                htmlFor="teacher-name-input"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Teacher Name
              </label>
              <div className="relative mt-1.5">
                <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-rose-500" />
                <input
                  id="teacher-name-input"
                  type="text"
                  value={teacherName}
                  onChange={(e) => setTeacherName(e.target.value)}
                  placeholder="Enter teacher name"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="subject-input"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Subject
              </label>
              <div className="relative mt-1.5">
                <BookOpen className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-amber-500" />
                <input
                  id="subject-input"
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="CS-304: Operating Systems"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="teacher-email-input"
                className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
              >
                Teacher Email (Only Recipient for Attendance, Video &amp; Comment Box)
              </label>
              <div className="relative mt-1.5">
                <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-sky-500" />
                <input
                  id="teacher-email-input"
                  type="email"
                  value={teacherEmail}
                  onChange={(e) => setTeacherEmail(e.target.value)}
                  placeholder="teacher@gmail.com (any personal email)"
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                When class ends, Attendance, Class Screen Video, and Comment Box logs are sent ONLY
                to this teacher email — never to anyone else.
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="teacher-password-input"
                  className="block text-sm font-semibold text-slate-800 dark:text-slate-200"
                >
                  Teacher Password (Used to Enter Class)
                </label>
                {classSession?.hasTeacherPassword ? (
                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    Password Set
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                    Required
                  </span>
                )}
              </div>
              <div className="relative mt-1.5">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-violet-500" />
                <input
                  id="teacher-password-input"
                  type={showTeacherPassword ? 'text' : 'password'}
                  value={teacherPassword}
                  onChange={(e) => setTeacherPassword(e.target.value)}
                  placeholder={
                    classSession?.hasTeacherPassword
                      ? 'Password saved (enter new one only to change)'
                      : 'Enter teacher password (min 4 characters)'
                  }
                  className="sf-input-ring min-h-[44px] w-full bg-white py-2 pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowTeacherPassword((prev) => !prev)}
                  aria-label={showTeacherPassword ? 'Hide class password' : 'Show class password'}
                  className="absolute top-1/2 right-2 flex h-8 w-8 -translate-y-1/2 items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showTeacherPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                Only a teacher who enters this exact password can enter and host the live class.
                Wrong password blocks entry.
              </p>
            </div>


            {formError && (
              <p className="rounded-2xl border-2 border-red-500/70 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500 dark:bg-red-950/40 dark:text-red-300">
                {formError}
              </p>
            )}

            <button
              type="submit"
              disabled={isSavingClass || !teacherToken}
              className="sf-btn-neo inline-flex min-h-[44px] w-full items-center justify-center gap-2 bg-gradient-to-r from-[#880E2D] via-rose-600 to-orange-600 px-5 py-2.5 text-sm font-bold text-white hover:from-[#6E0B24] hover:to-rose-700 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#880E2D]"
            >
              <Link2 className="h-4 w-4" />
              <span>{isSavingClass ? 'Generating...' : 'Create Class URL'}</span>
            </button>
          </form>

          {urlGenerated && studentLoginUrl && (
            <div className="sf-double-emerald mt-6 bg-gradient-to-br from-emerald-50/85 via-white to-teal-50/70 p-4 dark:from-emerald-950/35 dark:via-slate-950 dark:to-teal-950/20">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm font-bold text-emerald-950 dark:text-emerald-200">
                  Class Login URL (Students &amp; Teacher)
                </span>
                <span
                  className={`text-xs font-semibold ${
                    isEnded
                      ? 'text-amber-700 dark:text-amber-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {isEnded ? 'Ended' : 'Active'}
                </span>
              </div>

              <input
                ref={urlInputRef}
                readOnly
                value={studentLoginUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Class login URL"
                className="mt-2.5 w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs text-slate-700 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
              />

              <div className="mt-3 flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  Attendance, Class Screen Video &amp; Comment Box will be sent ONLY to{' '}
                  {teacherEmail}
                </span>
              </div>

              <div className="mt-4">
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="sf-btn-neo inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 bg-[#0B6BA8] px-4 py-2 text-xs font-bold text-white hover:bg-[#09598C] whitespace-nowrap"
                >
                  {copied ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>URL Copied</span>
                    </>
                  ) : copyFailed ? (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>URL Selected — Press Ctrl+C</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      <span>Copy URL</span>
                    </>
                  )}
                </button>

              </div>


              {window.location.hostname.startsWith('ais-dev-') && (
                <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">
                  You are viewing the private development preview. Publish the app first and generate
                  the link from the published URL so students can open it without a Google login
                  prompt.
                </p>
              )}
            </div>
          )}
          </div>
          </div>
        </section>
      </div>

      {portalPanel && (
        <div
          className="fixed top-[84px] right-3 z-40 w-[min(440px,calc(100vw-24px))] shadow-2xl"
          style={{animation: 'sf-pop-in 0.35s ease both'}}
        >
          <div className="mb-2 flex items-center gap-1.5 rounded-2xl bg-slate-900 p-2 text-white shadow-lg">
            <button
              type="button"
              onClick={() => setPortalPanel('chat')}
              className={`flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold ${
                portalPanel === 'chat' ? 'bg-violet-600 text-white' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" /> Comment Box
            </button>
            <button
              type="button"
              onClick={() => setPortalPanel('roster')}
              className={`flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold ${
                portalPanel === 'roster' ? 'bg-sky-600 text-white' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <Users className="h-3.5 w-3.5" /> Members
            </button>
            <button
              type="button"
              onClick={() => setPortalPanel('attendance')}
              className={`flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold ${
                portalPanel === 'attendance' ? 'bg-emerald-600 text-white' : 'text-slate-300 hover:bg-white/10'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Attendance
            </button>
            <button
              type="button"
              onClick={() => setPortalPanel(null)}
              aria-label="Close panel"
              className="flex h-[34px] w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-200 hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="max-h-[calc(100vh-160px)] overflow-y-auto rounded-2xl">
            {portalPanel === 'chat' && (
        <section className="frame sf-frame-violet">
          <div className="screen overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-violet-50 via-white to-indigo-50/70 p-6 dark:border-slate-700/80 dark:from-violet-950/40 dark:via-slate-900 dark:to-indigo-950/20">
            <div>
              <h3 className="font-display text-base font-bold text-violet-950 dark:text-violet-100">
                Live Comment Box &amp; Teacher-Only Email Report
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                Send Attendance, Class Screen Video, and Comment Box logs ONLY to{' '}
                {teacherEmail}
              </p>
            </div>
            {isEnded ? (
              <button
                type="button"
                onClick={onReopenClass}
                className="sf-btn-neo inline-flex min-h-[38px] shrink-0 items-center gap-1.5 bg-emerald-100 px-3.5 py-2 text-xs font-bold text-emerald-950 hover:bg-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:hover:bg-emerald-900/60 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Reopen Class</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onEndClassAndSendReport}
                disabled={isEndingClass || !teacherToken}
                className="sf-btn-neo inline-flex min-h-[38px] shrink-0 items-center gap-1.5 bg-gradient-to-r from-[#880E2D] to-rose-700 px-4 py-2 text-xs font-bold text-white hover:from-[#6E0B24] hover:to-rose-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Mail className="h-3.5 w-3.5" />
                <span>
                  {isEndingClass ? 'Sending Report...' : 'End Class & Send Report'}
                </span>
              </button>
            )}
          </div>

          <div className="p-6">
          <div>
            <div className="mb-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="flex items-center gap-1.5 font-semibold text-violet-900 dark:text-violet-200">
                <MessageSquare className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
                <span>Class Comment Box</span>
              </span>
              <span className="font-mono tabular-nums">{chatMessages.length} comments</span>
            </div>

            <div className="max-h-48 space-y-2 overflow-y-auto rounded-2xl border border-violet-200 bg-violet-50/30 p-3 shadow-inner dark:border-violet-800/50 dark:bg-slate-950">
              {chatMessages.map((msg) => (
                <div key={msg.id} className="text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {msg.senderName}{' '}
                      <span className="font-normal text-slate-500 dark:text-slate-400">
                        ({msg.senderEmail})
                      </span>
                      {msg.messageType === 'doubt' && (
                        <span
                          className={`ml-1.5 font-semibold ${
                            msg.resolved
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          · {msg.resolved ? 'Doubt Resolved' : 'Doubt'}
                        </span>
                      )}
                    </span>
                    <span className="font-mono tabular-nums text-slate-400 shrink-0">
                      {new Date(msg.sentAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-slate-600 dark:text-slate-300">{msg.text}</p>
                </div>
              ))}
            </div>

            <form onSubmit={handleSendChatSubmit} className="mt-3 flex items-center gap-2">
              <input
                type="text"
                value={teacherChatInput}
                disabled={isEnded}
                onChange={(e) => setTeacherChatInput(e.target.value)}
                placeholder={
                  isEnded ? 'Class ended · reopen to message' : 'Send announcement to comment box...'
                }
                aria-label="Teacher class comment box message"
                className="sf-input-ring min-h-[40px] flex-1 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-50 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                disabled={!teacherChatInput.trim() || isSendingChat || isEnded}
                className="sf-btn-neo inline-flex min-h-[40px] shrink-0 items-center gap-1.5 bg-gradient-to-r from-violet-600 to-indigo-600 px-3.5 py-2 text-xs font-bold text-white hover:from-violet-700 hover:to-indigo-700 disabled:opacity-40 whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            </form>
          </div>

          {lastReport && (
            <div className="sf-double-emerald mt-5 bg-gradient-to-br from-emerald-50 via-white to-teal-50/60 p-4 dark:from-emerald-950/35 dark:via-slate-900 dark:to-teal-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Teacher-Only Report Compiled for {lastReport.sentTo}</span>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  {new Date(lastReport.generatedAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-700 dark:text-slate-300">
                <span className="font-mono tabular-nums">
                  Attended: {lastReport.presentCount}/{lastReport.totalEnrolled}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Comment Senders: {lastReport.chatSenders.length}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Comments: {lastReport.chatMessageCount}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Doubts: {lastReport.doubtCount ?? 0}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  Video Broadcasts: {lastReport.videoActivityCount ?? 0}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900">
                <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <Film className="h-3.5 w-3.5 text-[#0B6BA8] shrink-0" />
                  <span>
                    Includes Attendance + Class Screen Video (.mp4 attached) + Comment Box (Sent ONLY to Teacher)
                  </span>
                </span>
                {lastReport.videoLink && (
                  <a
                    href={lastReport.videoLink}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-[#0B6BA8] underline underline-offset-2 dark:text-sky-400"
                  >
                    Video Link
                  </a>
                )}
              </div>

              {lastReport.gmailSentAt && (
                <div className="mt-2.5 flex items-center gap-1.5 rounded-xl border border-emerald-500/60 bg-emerald-100/80 px-3 py-2 text-xs font-semibold text-emerald-900 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    Delivered exclusively to teacher email ({lastReport.sentTo}) via Gmail at{' '}
                    {new Date(lastReport.gmailSentAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              )}

              {lastReport.attendance.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Members Who Attended This Class ({lastReport.attendance.length})
                  </div>
                  <div className="mt-1.5 max-h-28 divide-y divide-slate-200 overflow-y-auto dark:divide-slate-800">
                    {lastReport.attendance.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 py-1 text-xs"
                      >
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          {entry.studentName}{' '}
                          <span className="text-slate-400">({entry.studentEmail})</span>
                        </span>
                        <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0">
                          {new Date(entry.verifiedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {lastReport.chatSenders.length > 0 && (
                <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-700 dark:bg-slate-900">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Names Recorded in Comment Box &amp; Doubt Board
                  </div>
                  <div className="mt-1.5 divide-y divide-slate-200 dark:divide-slate-800">
                    {lastReport.chatSenders.map((sender) => (
                      <div
                        key={sender.senderEmail}
                        className="flex items-center justify-between gap-2 py-1.5 text-xs"
                      >
                        <span className="truncate text-slate-700 dark:text-slate-300">
                          {sender.senderName}{' '}
                          <span className="text-slate-400">({sender.senderEmail})</span>
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {sender.messageCount} msg{sender.messageCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowGmailModal(true)}
                  className="sf-btn-neo inline-flex min-h-[38px] shrink-0 items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#09598C] whitespace-nowrap"
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>
                    {lastReport.gmailSentAt
                      ? `Resend via Gmail (${lastReport.sentTo})`
                      : `Send via Gmail ONLY to ${lastReport.sentTo}`}
                  </span>
                </button>
              </div>
            </div>
          )}
          </div>
          </div>
        </section>
            )}
            {portalPanel === 'roster' && (
              <div ref={rosterSectionRef}>
        <section
          className={`frame sf-frame-sky sf-roster-panel transition-all ${
            highlightRoster ? 'ring-4 ring-sky-400/50' : ''
          }`}
        >
          <div className="screen overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-sky-50 via-white to-cyan-50/70 p-6 dark:border-slate-700/80 dark:from-sky-950/40 dark:via-slate-900 dark:to-cyan-950/20">
            <div>
              <h3 className="font-display text-lg font-bold text-sky-950 dark:text-sky-100">
                Authorized Members Only Roster
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                Only the particular members listed below (plus Teacher) can enter this meeting room.
                Any other person is blocked.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="flex items-center gap-1.5 rounded-xl border border-sky-300 bg-white px-2.5 py-1 text-xs font-bold text-sky-900 shadow-sm dark:border-sky-600 dark:bg-slate-950 dark:text-sky-300">
                <Users className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span className="font-mono tabular-nums">{students.length} allowed</span>
              </div>
              {students.length > 0 && !confirmClearRoster && (
                <button
                  type="button"
                  onClick={() => setConfirmClearRoster(true)}
                  disabled={!teacherToken}
                  className="sf-btn-neo bg-white px-2.5 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-50 dark:bg-slate-950 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  Clear All (Add Particular Only)
                </button>
              )}
              {confirmClearRoster && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleConfirmClearRoster}
                    disabled={isClearingRoster}
                    className="sf-btn-neo bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700 disabled:opacity-50"
                  >
                    {isClearingRoster ? 'Clearing...' : 'Confirm Clear All'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearRoster(false)}
                    className="sf-btn-neo bg-white px-2 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="p-6">
          <form onSubmit={handleAddStudentSubmit} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="roster-student-name"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Member Name
                </label>
                <input
                  ref={studentNameInputRef}
                  id="roster-student-name"
                  type="text"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  placeholder="Ananya Reddy"
                  className="sf-input-ring mt-1 min-h-[40px] w-full bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label
                  htmlFor="roster-student-email"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Member Email (Any Email Allowed)
                </label>
                <input
                  id="roster-student-email"
                  type="email"
                  value={studentEmail}
                  onChange={(e) => setStudentEmail(e.target.value)}
                  placeholder="ananya.sharma@gmail.com (any personal email)"
                  className="sf-input-ring mt-1 min-h-[40px] w-full bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="roster-student-number"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Member Number / ID (Kept Permanently)
                </label>
                <input
                  id="roster-student-number"
                  type="text"
                  value={studentNumber}
                  onChange={(e) => setStudentNumber(e.target.value)}
                  placeholder="Optional (e.g. 101 or +91-98...)"
                  className="sf-input-ring mt-1 min-h-[40px] w-full bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor="roster-student-password"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Login Password
                  </label>
                  <div className="relative mt-1">
                    <Lock className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-amber-600 dark:text-amber-400" />
                    <input
                      id="roster-student-password"
                      type="password"
                      value={studentPassword}
                      onChange={(e) => setStudentPassword(e.target.value)}
                      placeholder="Min. 4 characters"
                      className="sf-input-ring min-h-[40px] w-full bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isAddingStudent || !teacherToken}
                  className="sf-btn-neo inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 bg-gradient-to-r from-sky-600 to-cyan-600 px-4 py-2 text-xs font-bold text-white hover:from-sky-700 hover:to-cyan-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>{isAddingStudent ? 'Adding...' : 'Add to Roster'}</span>
                </button>
              </div>
            </div>

            {rosterError && (
              <p className="text-xs font-medium text-red-600 dark:text-red-400">{rosterError}</p>
            )}
          </form>

          <div
            className={`sf-upload-zone mt-4 rounded-2xl p-4 ${pdfDragActive ? 'scale-[1.01] ring-4 ring-sky-400/70' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setPdfDragActive(true);
            }}
            onDragLeave={() => setPdfDragActive(false)}
            onDrop={handleDropStudentFile}
          >
            <span className="sf-upload-icon" aria-hidden="true">
              <Upload className="h-6 w-6" />
            </span>
            <p className="text-sm font-extrabold text-sky-950 dark:text-sky-100">Upload Student List (PDF)</p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
              Drop a PDF here, paste (Ctrl+V) a PDF file or text lines, or choose a file — each line
              should have the student name, email and password. You will confirm the extracted rows
              before they are added.
            </p>
            {pdfFoundCount !== null && (
              <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-[11px] font-extrabold text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200">
                <Users className="h-3.5 w-3.5" />
                {pdfFoundCount} member{pdfFoundCount === 1 ? '' : 's'} found in your file
              </p>
            )}
            <textarea
              value={pdfPasteText}
              onChange={(e) => setPdfPasteText(e.target.value)}
              onPaste={handlePasteStudentFile}
              rows={4}
              placeholder={'Paste student list here — one per line:\nAnanya Iyer, ananya@example.com, secret99\nRahul Verma, rahul@example.com, rahul456\n\nTip: you can also press Ctrl+V to paste a PDF file here, or drag & drop it onto this box.'}
              aria-label="Paste student list (student name, email and password per line)"
              className="sf-input-ring mt-2.5 w-full resize-y bg-white p-2.5 text-left font-mono text-[11px] leading-relaxed font-medium text-slate-800 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
            />
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={pdfBusy}
                onClick={() => {
                  if (!teacherToken) {
                    setPdfNote('Please wait a moment for the class session to load, then try again.');
                    return;
                  }
                  studentListInputRef.current?.click();
                }}
                className="sf-btn-neo inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{pdfBusy ? 'Reading file…' : 'Choose PDF / CSV / TXT'}</span>
              </button>
              <button
                type="button"
                disabled={pdfBusy || !pdfPasteText.trim()}
                onClick={handlePastedStudentList}
                className="sf-btn-neo inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span>Extract from Pasted Text</span>
              </button>
            </div>
            <input
              ref={studentListInputRef}
              type="file"
              accept=".pdf,.csv,.txt,application/pdf,text/csv,text/plain"
              className="sr-only"
              disabled={pdfBusy}
              onChange={(e) => void handleStudentListFile(e)}
            />
            {pdfNote && (
              <p className="mt-2 text-xs font-semibold text-sky-900 dark:text-sky-200">{pdfNote}</p>
            )}
          </div>

          <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-700">
            <div className="sf-double-sky mb-3 flex flex-wrap items-center justify-between gap-2 bg-sky-50/70 px-3 py-2 text-xs dark:bg-slate-950">
              <span className="text-slate-700 dark:text-slate-300">
                <strong className="text-sky-900 dark:text-sky-200">Invite-Only Mode:</strong> Only{' '}
                {students.length} particular member{students.length === 1 ? '' : 's'} listed here can
                enter using their own email &amp; password.
                {pdfFoundCount !== null && (
                  <>
                    {' '}
                    <strong className="text-emerald-700 dark:text-emerald-300">
                      Your file has {pdfFoundCount} member{pdfFoundCount === 1 ? '' : 's'} — confirm the
                      list to add them.
                    </strong>
                  </>
                )}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenDirectoryPicker}
                  disabled={!teacherToken}
                  className="sf-btn-neo inline-flex items-center gap-1 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-800 hover:bg-sky-50 dark:bg-slate-900 dark:text-sky-300 dark:hover:bg-slate-800"
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>
                    {showDirectoryPicker ? 'Close Sample Directory' : 'Optional: Saved Directory (110)'}
                  </span>
                </button>
              </div>
            </div>

            {showDirectoryPicker && (
              <div className="mb-4 space-y-2.5 rounded-2xl border border-sky-200 bg-slate-50 p-3 shadow-sm dark:border-slate-700 dark:bg-slate-950">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="relative min-w-[180px] flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      value={directorySearch}
                      onChange={(e) => setDirectorySearch(e.target.value)}
                      placeholder="Search saved directory students..."
                      className="sf-input-ring min-h-[34px] w-full bg-white py-1 pr-2.5 pl-8 text-xs text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddSelectedCandidates}
                    disabled={selectedCandidateIds.length === 0 || isSyncingDirectory}
                    className="sf-btn-neo bg-[#0B6BA8] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#09598C] disabled:opacity-50"
                  >
                    Add Selected ({selectedCandidateIds.length})
                  </button>
                </div>

                {isLoadingCandidates ? (
                  <p className="py-3 text-center text-xs text-slate-500">
                    Loading SMRU directory...
                  </p>
                ) : (
                  <div className="max-h-48 divide-y divide-slate-200 overflow-y-auto rounded-xl border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-700 dark:bg-slate-900">
                    {directoryCandidates
                      .filter((c) => {
                        const q = directorySearch.trim().toLowerCase();
                        if (!q) return true;
                        return c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
                      })
                      .map((c) => {
                        const alreadyAdded = students.some(
                          (s) => s.email.toLowerCase() === c.email.toLowerCase(),
                        );
                        const isChecked = selectedCandidateIds.includes(c.id);
                        return (
                          <label
                            key={c.id}
                            className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs ${
                              alreadyAdded
                                ? 'opacity-50'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                disabled={alreadyAdded}
                                checked={alreadyAdded || isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedCandidateIds((prev) => [...prev, c.id]);
                                  } else {
                                    setSelectedCandidateIds((prev) =>
                                      prev.filter((id) => id !== c.id),
                                    );
                                  }
                                }}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-[#0B6BA8]"
                              />
                              <span className="truncate font-medium text-slate-800 dark:text-slate-100">
                                {c.name}
                              </span>
                            </div>
                            <span className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {alreadyAdded ? 'Already allowed' : c.email}
                            </span>
                          </label>
                        );
                      })}
                  </div>
                )}
              </div>
            )}

            {students.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={rosterSearch}
                    onChange={(e) => setRosterSearch(e.target.value)}
                    placeholder="Search allowed members by name, number, or email..."
                    aria-label="Search student roster"
                    className="sf-input-ring min-h-[38px] w-full bg-white py-1.5 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
                {normalizedQuery && (
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                    {filteredStudents.length} of {students.length}
                  </span>
                )}
              </div>
            )}

            {students.length === 0 ? (
              <div className="py-6 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  No particular members allowed yet
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Add specific members with any personal email above, or use the optional saved directory.
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenDirectoryPicker}
                    disabled={!teacherToken}
                    className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09598C]"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    <span>Pick from Saved Directory</span>
                  </button>
                </div>
              </div>
            ) : filteredStudents.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No enrolled students match &ldquo;{rosterSearch.trim()}&rdquo;.
              </p>
            ) : (
              <div className="max-h-[320px] divide-y divide-slate-200 overflow-y-auto pr-1 dark:divide-slate-800">
                {filteredStudents.map((student) => (
                  <div
                    key={student.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {student.name}
                        </span>
                        {student.memberNumber && (
                          <span className="inline-flex items-center rounded border border-sky-400 bg-sky-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-900 dark:border-sky-500/60 dark:bg-sky-950/50 dark:text-sky-200">
                            #{student.memberNumber}
                          </span>
                        )}
                        {student.deviceBound && (
                          <span className="inline-flex items-center gap-1 border border-emerald-700 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-300">
                            <Smartphone className="h-3 w-3" />
                            <span>Locked: {student.boundDeviceLabel || '1 Device'}</span>
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="truncate">{student.email}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Added{' '}
                          {new Date(student.addedAt).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {student.deviceBound && (
                        <button
                          type="button"
                          onClick={() => void onResetStudentDevice(student.id)}
                          title="Clear device lock so this student can sign in from a different device"
                          className="sf-btn-neo inline-flex min-h-[36px] shrink-0 items-center gap-1 bg-amber-100 px-2.5 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:hover:bg-amber-950/60 whitespace-nowrap"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>Reset Device</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveStudent(student.id)}
                        aria-label={`Remove ${student.name}`}
                        className="sf-btn-neo inline-flex min-h-[36px] shrink-0 items-center gap-1.5 bg-white px-3 py-1.5 text-xs font-bold text-red-700 hover:bg-red-50 dark:bg-slate-950 dark:text-red-400 dark:hover:bg-red-950/30 whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
          </div>
        </section>
              </div>
            )}
            {portalPanel === 'attendance' && (
        <section className="frame sf-frame-emerald">
          <div className="screen overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-emerald-50 via-white to-teal-50/70 p-6 dark:border-slate-700/80 dark:from-emerald-950/40 dark:via-slate-900 dark:to-teal-950/20">
            <div>
              <h3 className="font-display text-base font-bold text-emerald-950 dark:text-emerald-100">
                Verified Attendance Log
              </h3>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-mono font-semibold text-emerald-700 tabular-nums dark:text-emerald-400">
                  {attendance.length} / {students.length}
                </span>{' '}
                present ·{' '}
                <span className="font-mono font-semibold text-amber-700 tabular-nums dark:text-amber-400">
                  {absentStudents.length}
                </span>{' '}
                absent
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleExportCsv}
                disabled={students.length === 0}
                className="sf-btn-neo inline-flex min-h-[36px] shrink-0 items-center gap-1.5 bg-white px-3 py-1.5 text-xs font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50 dark:bg-slate-950 dark:text-emerald-300 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </button>

            </div>
          </div>

          <div className="p-6">
          <div className="flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-950">
            <button
              type="button"
              onClick={() => setAttendanceTab('verified')}
              className={`flex-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                attendanceTab === 'verified'
                  ? 'bg-emerald-600 text-white shadow-md shadow-emerald-500/25'
                  : 'text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Verified ({attendance.length})
            </button>
            <button
              type="button"
              onClick={() => setAttendanceTab('absent')}
              className={`flex-1 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                attendanceTab === 'absent'
                  ? 'bg-amber-600 text-white shadow-md shadow-amber-500/25'
                  : 'text-slate-700 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100'
              }`}
            >
              Absent ({absentStudents.length})
            </button>
          </div>

          {attendanceTab === 'verified' ? (
            attendance.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No student logins recorded yet for this link.
              </p>
            ) : (
              <div className="mt-2 max-h-[320px] divide-y divide-slate-200 overflow-y-auto pr-1 dark:divide-slate-800">
                {attendance.map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                          {entry.studentName}
                        </span>
                        {entry.handRaised && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                            <Hand className="h-3.5 w-3.5" />
                            <span>Hand Raised</span>
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="truncate">{entry.studentEmail}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-emerald-700 dark:text-emerald-400">
                          Face {entry.faceStatus}
                        </span>
                        {entry.leftAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Left{' '}
                              {new Date(entry.leftAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {new Date(entry.verifiedAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )
          ) : absentStudents.length === 0 ? (
            <p className="py-6 text-center text-xs text-emerald-700 dark:text-emerald-400">
              All {students.length} enrolled students are verified present.
            </p>
          ) : (
            <div className="mt-2 max-h-[320px] divide-y divide-slate-200 overflow-y-auto pr-1 dark:divide-slate-800">
              {absentStudents.map((student) => (
                <div
                  key={student.id}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-slate-100">
                      {student.name}
                    </div>
                    <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                      {student.email}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-400 shrink-0">Not joined</span>
                </div>
              ))}
            </div>
          )}

          {/* Database & Automatic Monthly (30-Day) Log-Only Cleanup (Names & Numbers Kept Permanently) */}
          <div className="mt-5 sf-double-sky flex flex-wrap items-center justify-between gap-3 bg-sky-50/70 px-4 py-3 dark:bg-sky-950/30">
            <div className="min-w-0 text-xs text-slate-700 dark:text-slate-300">
              <div className="font-bold text-sky-950 dark:text-sky-100">
                Built-in Unlimited-Scale Database · Names &amp; Numbers Kept Permanently
              </div>
              <div className="mt-0.5 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400">
                {classSession?.expiresAt
                  ? `Only attendance, chats & screen logs older than 30 days auto-clear monthly (next cycle: ${new Date(classSession.expiresAt).toLocaleDateString()})`
                  : 'Only attendance, chats & screen logs older than 30 days auto-clear monthly'}
              </div>
            </div>
          </div>
          </div>
          </div>
        </section>
            )}
          </div>
        </div>
      )}

      {pdfRows && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-3">
          <div className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-700">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                Confirm Students from Upload ({pdfRows.filter((r) => r.selected).length} selected)
              </h3>
              <button
                type="button"
                onClick={() => {
                  setPdfRows(null);
                  setPdfFoundCount(null);
                }}
                aria-label="Close student list confirmation"
                className="rounded-lg bg-slate-200 p-1.5 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="px-5 pt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
              Check/edit each row (name, email, password, number) before adding. Only selected rows with a
              password of 4+ characters will be added to the roster.
            </p>
            <div className="flex-1 space-y-2 overflow-y-auto px-5 py-3">
              {pdfRows.map((row, i) => (
                <div key={i} className="flex flex-wrap items-center gap-1.5 rounded-xl border border-slate-200 p-2 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={row.selected}
                    onChange={(e) =>
                      setPdfRows((prev) =>
                        prev ? prev.map((r, j) => (j === i ? {...r, selected: e.target.checked} : r)) : prev,
                      )
                    }
                    className="h-4 w-4 shrink-0"
                    aria-label={`Select row ${i + 1}`}
                  />
                  <input
                    value={row.name}
                    onChange={(e) => setPdfRows((prev) => prev ? prev.map((r, j) => (j === i ? {...r, name: e.target.value} : r)) : prev)}
                    placeholder="Name"
                    className="min-w-[120px] flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-950"
                  />
                  <input
                    value={row.email}
                    onChange={(e) => setPdfRows((prev) => prev ? prev.map((r, j) => (j === i ? {...r, email: e.target.value} : r)) : prev)}
                    placeholder="Email"
                    className="min-w-[160px] flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-950"
                  />
                  <input
                    value={row.password}
                    onChange={(e) => setPdfRows((prev) => prev ? prev.map((r, j) => (j === i ? {...r, password: e.target.value} : r)) : prev)}
                    placeholder="Password (4+)"
                    type="text"
                    className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-950"
                  />
                  <input
                    value={row.memberNumber}
                    onChange={(e) => setPdfRows((prev) => prev ? prev.map((r, j) => (j === i ? {...r, memberNumber: e.target.value} : r)) : prev)}
                    placeholder="Number"
                    className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs dark:border-slate-600 dark:bg-slate-950"
                  />
                </div>
              ))}
            </div>
            <div className="flex gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-slate-700">
              <button
                type="button"
                disabled={pdfApplying}
                onClick={() => void applyPdfRows()}
                className="flex-1 rounded-xl bg-sky-600 px-3 py-2 text-sm font-bold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                {pdfApplying ? 'Adding…' : 'Add Selected Students to Roster'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPdfRows(null);
                  setPdfFoundCount(null);
                }}
                className="rounded-xl bg-slate-200 px-3 py-2 text-sm font-bold hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      <SendGmailReportModal
        open={showGmailModal}
        classId={classSession?.id ?? ''}
        teacherToken={teacherToken ?? ''}
        report={lastReport ?? null}
        onClose={() => setShowGmailModal(false)}
        onSentSuccess={(updatedReport) => {
          onReportSent?.(updatedReport);
        }}
      />
    </div>
  );
}

