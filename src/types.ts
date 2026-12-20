export interface RosterStudent {
  id: string;
  name: string;
  email: string;
  memberNumber?: string;
  addedAt: string;
  deviceBound?: boolean;
  boundDeviceLabel?: string;
  boundAt?: string;
}

export interface AttendanceEntry {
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
}

export interface ClassChatMessage {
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

export interface ChatParticipantSummary {
  senderName: string;
  senderEmail: string;
  senderRole: 'teacher' | 'student';
  messageCount: number;
}

export interface TeacherEmailReport {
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
  attendance: AttendanceEntry[];
  chatMessages: ClassChatMessage[];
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

export type MeetingWorkflowStage = 1 | 2 | 3 | 4 | 5 | 6;

export interface BreakoutRoom {
  id: string;
  name: string;
  topic: string;
  memberIds: string[];
  memberNames: string[];
}

export interface MeetingWorkflowState {
  currentStage: MeetingWorkflowStage;
  welcomeNote: string;
  groundRules: string;
  agendaSchedule: string;
  learningObjectives: string;
  expectedOutcomes: string;
  announcements: string;
  breakoutActivity: string;
  breakoutRooms: BreakoutRoom[];
  homeworkNextSteps: string;
  materialsLink: string;
  updatedAt: string;
}

export interface ClassSession {
  id: string;
  teacherName: string;
  subject: string;
  teacherEmail: string;
  hasTeacherPassword: boolean;
  createdAt: string;
  expiresAt?: string;
  retentionDays?: number;
  status: 'active' | 'ended';
  endedAt?: string;
  students: RosterStudent[];
  attendance: AttendanceEntry[];
  chatMessages: ClassChatMessage[];
  workflow?: MeetingWorkflowState;
  lastReport?: TeacherEmailReport;
}

export interface PublicClassInfo {
  id: string;
  teacherName: string;
  subject: string;
  teacherEmail: string;
  hasTeacherPassword: boolean;
  studentCount: number;
  status: 'active' | 'ended';
  expiresAt?: string;
  retentionDays?: number;
}

export interface SessionFeedParticipant {
  id: string;
  name: string;
  email: string;
  role: 'teacher' | 'student';
  joinedAt: string;
  active: boolean;
  handRaised?: boolean;
  videoOn?: boolean;
  micOn?: boolean;
  cameraFrame?: string;
  verifiedPhoto?: string;
}

export interface DirectoryCandidate {
  id: string;
  name: string;
  email: string;
}

export interface SharedScreenState {
  active: boolean;
  mode: 'screen' | 'whiteboard' | 'slide' | 'notes';
  presenterId: string;
  presenterName: string;
  title: string;
  imageDataUrl?: string;
  notesText?: string;
  updatedAt: string;
}

export interface SessionFeedData {
  status: 'active' | 'ended';
  endedAt?: string;
  totalEnrolled?: number;
  liveConnectedCount?: number;
  expiresAt?: string;
  participants: SessionFeedParticipant[];
  chatMessages: ClassChatMessage[];
  workflow?: MeetingWorkflowState;
  screenShare?: SharedScreenState | null;
  meetingLocked?: boolean;
}

export interface VerifiedSessionData {
  studentToken: string;
  student: RosterStudent;
  attendanceEntry: AttendanceEntry;
  classInfo: PublicClassInfo;
}

export interface TeacherSessionData {
  teacherToken: string;
  teacherName: string;
  teacherEmail: string;
  classInfo: PublicClassInfo;
}

