import {useState, type FormEvent} from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Film,
  GraduationCap,
  Hand,
  HelpCircle,
  Lock,
  Mail,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  ScanFace,
  Send,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';

interface DummyMember {
  id: string;
  name: string;
  email: string;
  role: 'teacher' | 'student';
  cardClass: string;
  badgeClass: string;
  avatarBg: string;
  verifiedAt: string;
  camOn: boolean;
  micOn: boolean;
  handRaised: boolean;
}

interface DummyComment {
  id: string;
  senderName: string;
  senderEmail: string;
  type: 'chat' | 'doubt';
  resolved?: boolean;
  text: string;
  time: string;
  tintClass: string;
}

interface DummyAppShowcaseProps {
  onLoadSampleIntoPortal?: (sample: {
    teacherName: string;
    subject: string;
    teacherEmail: string;
    teacherPassword: string;
    students: Array<{name: string; email: string; password: string}>;
  }) => Promise<void>;
  onClose: () => void;
}

const INITIAL_MEMBERS: DummyMember[] = [
  {
    id: 'm-teacher',
    name: 'Teacher',
    email: 'teacher@example.com',
    role: 'teacher',
    cardClass:
      'bg-gradient-to-br from-rose-100 via-pink-50 to-amber-50 border-rose-300 shadow-lg shadow-rose-500/15 dark:from-rose-950/60 dark:via-slate-900 dark:to-amber-950/30 dark:border-rose-500/40',
    badgeClass: 'bg-[#880E2D] text-white',
    avatarBg: 'from-rose-500 to-pink-600',
    verifiedAt: '09:00 AM',
    camOn: true,
    micOn: true,
    handRaised: false,
  },
  {
    id: 'm-1',
    name: 'Ananya Sharma',
    email: 'ananya.sharma@gmail.com',
    role: 'student',
    cardClass:
      'bg-gradient-to-br from-sky-100 via-cyan-50 to-white border-cyan-300 shadow-lg shadow-cyan-500/15 dark:from-sky-950/60 dark:via-slate-900 dark:to-cyan-950/30 dark:border-cyan-500/40',
    badgeClass: 'bg-sky-700 text-white',
    avatarBg: 'from-sky-500 to-cyan-600',
    verifiedAt: '09:01 AM',
    camOn: true,
    micOn: false,
    handRaised: true,
  },
  {
    id: 'm-2',
    name: 'Rohan Verma',
    email: 'rohan.verma@outlook.com',
    role: 'student',
    cardClass:
      'bg-gradient-to-br from-emerald-100 via-teal-50 to-white border-emerald-300 shadow-lg shadow-emerald-500/15 dark:from-emerald-950/60 dark:via-slate-900 dark:to-teal-950/30 dark:border-emerald-500/40',
    badgeClass: 'bg-emerald-700 text-white',
    avatarBg: 'from-emerald-500 to-teal-600',
    verifiedAt: '09:02 AM',
    camOn: true,
    micOn: true,
    handRaised: false,
  },
  {
    id: 'm-3',
    name: 'Meera Patel',
    email: 'meera.patel@yahoo.com',
    role: 'student',
    cardClass:
      'bg-gradient-to-br from-amber-100 via-yellow-50 to-white border-amber-300 shadow-lg shadow-amber-500/15 dark:from-amber-950/60 dark:via-slate-900 dark:to-yellow-950/30 dark:border-amber-500/40',
    badgeClass: 'bg-amber-700 text-white',
    avatarBg: 'from-amber-500 to-orange-500',
    verifiedAt: '09:02 AM',
    camOn: false,
    micOn: false,
    handRaised: false,
  },
  {
    id: 'm-4',
    name: 'Karthik Rao',
    email: 'karthik.rao@icloud.com',
    role: 'student',
    cardClass:
      'bg-gradient-to-br from-violet-100 via-fuchsia-50 to-white border-violet-300 shadow-lg shadow-violet-500/15 dark:from-violet-950/60 dark:via-slate-900 dark:to-fuchsia-950/30 dark:border-violet-500/40',
    badgeClass: 'bg-violet-700 text-white',
    avatarBg: 'from-violet-500 to-fuchsia-600',
    verifiedAt: '09:03 AM',
    camOn: true,
    micOn: false,
    handRaised: false,
  },
];

const INITIAL_COMMENTS: DummyComment[] = [
  {
    id: 'dc-1',
    senderName: 'Teacher',
    senderEmail: 'teacher@example.com',
    type: 'chat',
    text: 'Welcome everyone! Use your own personal email and drop any questions in this Comment Box.',
    time: '09:01 AM',
    tintClass:
      'border-rose-300/80 bg-rose-50/90 shadow-sm shadow-rose-500/10 dark:border-rose-500/40 dark:bg-rose-950/30',
  },
  {
    id: 'dc-2',
    senderName: 'Ananya Sharma',
    senderEmail: 'ananya.sharma@gmail.com',
    type: 'doubt',
    resolved: false,
    text: 'Doubt: How does Banker’s Algorithm verify a safe sequence before granting resources?',
    time: '09:04 AM',
    tintClass:
      'border-amber-300/80 bg-amber-50/95 shadow-sm shadow-amber-500/10 dark:border-amber-500/40 dark:bg-amber-950/30',
  },
  {
    id: 'dc-3',
    senderName: 'Rohan Verma',
    senderEmail: 'rohan.verma@outlook.com',
    type: 'chat',
    text: 'Screen share and whiteboard look crystal clear on my laptop!',
    time: '09:05 AM',
    tintClass:
      'border-sky-300/80 bg-sky-50/90 shadow-sm shadow-sky-500/10 dark:border-sky-500/40 dark:bg-sky-950/30',
  },
];

const STAGE_ITEMS = [
  {stage: 1, title: '1. Join & A/V', bg: 'bg-cyan-500 text-[#1b1d2a]', shadow: 'shadow-md shadow-cyan-500/35'},
  {stage: 2, title: '2. Roll Call', bg: 'bg-emerald-400 text-[#1b1d2a]', shadow: 'shadow-md shadow-emerald-500/35'},
  {stage: 3, title: '3. Agenda', bg: 'bg-violet-500 text-white', shadow: 'shadow-md shadow-violet-500/35'},
  {stage: 4, title: '4. Live Screen', bg: 'bg-[#ff6b9d] text-[#1b1d2a]', shadow: 'shadow-md shadow-pink-500/35'},
  {stage: 5, title: '5. Doubts Q&A', bg: 'bg-amber-400 text-[#1b1d2a]', shadow: 'shadow-md shadow-amber-500/35'},
  {stage: 6, title: '6. Teacher Mail', bg: 'bg-orange-500 text-white', shadow: 'shadow-md shadow-orange-500/35'},
];

export function DummyAppShowcase({onLoadSampleIntoPortal, onClose}: DummyAppShowcaseProps) {
  const [previewRole, setPreviewRole] = useState<'teacher' | 'student'>('teacher');
  const [activeStage, setActiveStage] = useState<number>(4);
  const [stageView, setStageView] = useState<'board' | 'slides' | 'report'>('board');
  const [members, setMembers] = useState<DummyMember[]>(INITIAL_MEMBERS);
  const [comments, setComments] = useState<DummyComment[]>(INITIAL_COMMENTS);
  const [commentInput, setCommentInput] = useState('');
  const [isDoubt, setIsDoubt] = useState(false);
  const [isApplyingSample, setIsApplyingSample] = useState(false);

  const toggleMemberProp = (id: string, prop: 'camOn' | 'micOn' | 'handRaised') => {
    setMembers((prev) => prev.map((m) => (m.id === id ? {...m, [prop]: !m[prop]} : m)));
  };

  const handleToggleResolveDoubt = (commentId: string) => {
    setComments((prev) =>
      prev.map((c) => (c.id === commentId ? {...c, resolved: !c.resolved} : c)),
    );
  };

  const handlePostDummyComment = (e: FormEvent) => {
    e.preventDefault();
    const text = commentInput.trim();
    if (!text) return;
    const activeSender =
      previewRole === 'teacher' ? members[0] : members[1];
    setComments((prev) => [
      ...prev,
      {
        id: `dc-${Date.now()}`,
        senderName: activeSender.name,
        senderEmail: activeSender.email,
        type: isDoubt ? 'doubt' : 'chat',
        resolved: false,
        text,
        time: new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
        tintClass:
          previewRole === 'teacher'
            ? 'border-rose-300/80 bg-rose-50/90 shadow-sm shadow-rose-500/10 dark:border-rose-500/40 dark:bg-rose-950/30'
            : 'border-emerald-300/80 bg-emerald-50/90 shadow-sm shadow-emerald-500/10 dark:border-emerald-500/40 dark:bg-emerald-950/30',
      },
    ]);
    setCommentInput('');
    setIsDoubt(false);
  };

  const handleApplySample = async () => {
    if (!onLoadSampleIntoPortal) return;
    setIsApplyingSample(true);
    try {
      await onLoadSampleIntoPortal({
        teacherName: 'Teacher',
        subject: 'CS-304: Operating Systems',
        teacherEmail: 'teacher@example.com',
        teacherPassword: 'teach2026',
        students: [
          {name: 'Ananya Sharma', email: 'ananya.sharma@gmail.com', password: 'pass1234'},
          {name: 'Rohan Verma', email: 'rohan.verma@outlook.com', password: 'pass1234'},
          {name: 'Meera Patel', email: 'meera.patel@yahoo.com', password: 'pass1234'},
          {name: 'Karthik Rao', email: 'karthik.rao@icloud.com', password: 'pass1234'},
        ],
      });
    } finally {
      setIsApplyingSample(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Colorful Hero Banner */}
      <section className="frame sf-frame-rainbow">
        <div className="screen overflow-hidden bg-white dark:bg-slate-900">
          <div className="border-b border-slate-200/80 bg-gradient-to-r from-[#ff6b9d] via-[#ffd166] to-[#06d6a0] p-5 sm:p-6 dark:border-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="inline-flex items-center gap-2 rounded-xl border border-[#1b1d2a]/20 bg-white/95 px-3 py-1 text-xs font-bold text-[#1b1d2a] shadow-sm">
                  <Sparkles className="h-3.5 w-3.5 text-rose-600" />
                  <span>Interactive Colorful Dummy Classroom Showcase</span>
                </div>
                <h1 className="mt-2.5 font-display text-2xl font-extrabold tracking-tight text-[#1b1d2a] sm:text-3xl">
                  Vibrant Classroom Experience for Every Member
                </h1>
                <p className="mt-1 max-w-2xl text-xs font-semibold text-[#1b1d2a]/90 sm:text-sm">
                  Students join with their own personal email (Gmail, Outlook, Yahoo, iCloud), verify
                  their face, collaborate on colorful stage boards, and send all logs ONLY to the
                  teacher.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {onLoadSampleIntoPortal && (
                  <button
                    type="button"
                    onClick={handleApplySample}
                    disabled={isApplyingSample}
                    className="sf-btn-neo inline-flex min-h-[42px] items-center gap-2 bg-[#1b1d2a] px-4 py-2 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60 whitespace-nowrap"
                  >
                    <CheckCircle2 className="h-4 w-4 text-[#06d6a0]" />
                    <span>
                      {isApplyingSample ? 'Loading Sample Class...' : 'Load Sample Class in Portal'}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="sf-btn-neo inline-flex min-h-[42px] items-center gap-2 bg-white px-4 py-2 text-xs font-bold text-[#1b1d2a] hover:bg-rose-50 whitespace-nowrap"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Back to Create Class</span>
                </button>
              </div>
            </div>
          </div>

          {/* Interactive Role Switcher & 6-Stage Colorful Timeline */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-4 dark:bg-slate-900">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Preview As:
              </span>
              <div className="flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-700 dark:bg-slate-950">
                <button
                  type="button"
                  onClick={() => setPreviewRole('teacher')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    previewRole === 'teacher'
                      ? 'bg-gradient-to-r from-[#880E2D] to-rose-600 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <UserCheck className="h-3.5 w-3.5" />
                  <span>Teacher Host</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRole('student')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-colors ${
                    previewRole === 'student'
                      ? 'bg-gradient-to-r from-sky-600 to-cyan-500 text-white'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <GraduationCap className="h-3.5 w-3.5" />
                  <span>Student Member</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {STAGE_ITEMS.map((item) => (
                <button
                  key={item.stage}
                  type="button"
                  onClick={() => setActiveStage(item.stage)}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-all ${
                    activeStage === item.stage
                      ? `${item.bg} ${item.shadow} -translate-y-0.5 border-white/60`
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  {item.title}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Colorful All-Members Tiles Row */}
      <section className="frame sf-frame-sky">
        <div className="screen overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-sky-100 via-cyan-50 to-emerald-100 px-5 py-4 dark:border-slate-700 dark:from-sky-950/60 dark:via-slate-900 dark:to-emerald-950/40">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-sky-700 dark:text-sky-300" />
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Colorful Member Gallery · Personal Emails Enabled ({members.length} Active)
              </h2>
            </div>
            <span className="font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300">
              Face Verified · 1 Device Locked · Click buttons below to test
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-5">
            {members.map((member) => (
              <div
                key={member.id}
                className={`flex flex-col justify-between rounded-2xl border-2 p-3.5 transition-transform hover:-translate-y-0.5 ${member.cardClass}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl border border-white/60 bg-gradient-to-br font-display text-sm font-extrabold text-white shadow-md ${member.avatarBg}`}
                    >
                      {member.name
                        .split(' ')
                        .slice(0, 2)
                        .map((p) => p[0])
                        .join('')
                        .toUpperCase()}
                    </div>
                    <span
                      className={`rounded-lg px-2 py-0.5 text-[10px] font-bold ${member.badgeClass}`}
                    >
                      {member.role === 'teacher' ? 'HOST' : 'VERIFIED'}
                    </span>
                  </div>

                  <h3 className="mt-2.5 truncate font-display text-sm font-bold text-slate-950 dark:text-white">
                    {member.name}
                  </h3>
                  <p className="truncate text-[11px] font-medium text-slate-700 dark:text-slate-300">
                    {member.email}
                  </p>
                  <div className="mt-1.5 flex items-center gap-1.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-300">
                    <ScanFace className="h-3.5 w-3.5" />
                    <span>Joined {member.verifiedAt}</span>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-1.5 border-t border-slate-300/50 pt-2.5 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => toggleMemberProp(member.id, 'camOn')}
                    title="Toggle dummy camera"
                    className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-bold transition-colors ${
                      member.camOn
                        ? 'border-emerald-600 bg-emerald-500 text-white'
                        : 'border-slate-300 bg-white text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {member.camOn ? <Video className="h-3 w-3" /> : <VideoOff className="h-3 w-3" />}
                    <span>{member.camOn ? 'Cam' : 'Off'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMemberProp(member.id, 'micOn')}
                    title="Toggle dummy mic"
                    className={`flex flex-1 items-center justify-center gap-1 rounded-lg border py-1 text-[10px] font-bold transition-colors ${
                      member.micOn
                        ? 'border-sky-600 bg-sky-500 text-white'
                        : 'border-slate-300 bg-white text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {member.micOn ? <Mic className="h-3 w-3" /> : <MicOff className="h-3 w-3" />}
                    <span>{member.micOn ? 'Mic' : 'Mute'}</span>
                  </button>
                  {member.role === 'student' && (
                    <button
                      type="button"
                      onClick={() => toggleMemberProp(member.id, 'handRaised')}
                      title="Toggle raise hand"
                      className={`flex items-center justify-center rounded-lg border px-2 py-1 text-[10px] font-bold transition-colors ${
                        member.handRaised
                          ? 'border-amber-500 bg-[#ffd166] text-[#1b1d2a]'
                          : 'border-slate-300 bg-white text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <Hand className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Main Split: Colorful Stage Screen + Interactive Comment Box */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="frame sf-frame-coral lg:col-span-7">
          <div className="screen flex h-full flex-col overflow-hidden bg-white dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-gradient-to-r from-[#ff7b54] via-[#ff6b9d] to-[#9b5de5] px-5 py-3.5 text-white dark:border-slate-700">
              <div className="flex items-center gap-2 font-display text-sm font-bold">
                <MonitorUp className="h-4 w-4" />
                <span>Stage {activeStage}: Interactive Class Screen &amp; Live Output</span>
              </div>
              <div className="flex gap-1.5">
                {[
                  {id: 'board' as const, label: 'Color Board'},
                  {id: 'slides' as const, label: 'Class Video'},
                  {id: 'report' as const, label: 'Teacher Email Only'},
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setStageView(tab.id)}
                    className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition-all ${
                      stageView === tab.id
                        ? 'bg-[#ffd166] text-[#1b1d2a] shadow-sm'
                        : 'bg-white/90 text-[#1b1d2a] hover:bg-amber-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-5">
              {stageView === 'board' && (
                <div className="rounded-2xl border border-indigo-400/40 bg-gradient-to-br from-[#0f172a] via-[#1e1b4b] to-[#3b0764] p-5 text-white shadow-xl shadow-indigo-950/30">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/20 pb-3">
                    <span className="font-display text-base font-bold text-[#ffd166]">
                      OS Deadlock Avoidance · Live Interactive Teaching Board
                    </span>
                    <span className="rounded-lg border border-[#06d6a0] bg-emerald-950/70 px-2.5 py-0.5 font-mono text-[11px] font-bold text-[#06d6a0]">
                      BROADCASTING TO 5 MEMBERS
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="rounded-xl border border-[#38bdf8]/70 bg-sky-950/50 p-3">
                      <div className="text-[11px] font-bold text-[#38bdf8]">1. Safe State Check</div>
                      <p className="mt-1 text-xs text-slate-200">
                        Work = Available; allocate only if Need[i] &le; Work.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#ff6b9d]/70 bg-rose-950/50 p-3">
                      <div className="text-[11px] font-bold text-[#ff6b9d]">2. Personal Email Auth</div>
                      <p className="mt-1 text-xs text-slate-200">
                        Ananya, Rohan, Meera &amp; Karthik verified via own Gmail / Outlook / Yahoo.
                      </p>
                    </div>
                    <div className="rounded-xl border border-[#ffd166]/70 bg-amber-950/50 p-3">
                      <div className="text-[11px] font-bold text-[#ffd166]">3. Anti-Proxy Lock</div>
                      <p className="mt-1 text-xs text-slate-200">
                        Face snapshot + single-device lock active per student.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {stageView === 'slides' && (
                <div className="rounded-2xl border border-sky-400/50 bg-slate-950 p-4 text-white shadow-xl shadow-sky-950/30">
                  <div className="mb-2 flex items-center justify-between text-xs font-bold text-sky-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Film className="h-4 w-4 text-[#ff6b9d]" />
                      <span>Class Walkthrough &amp; Screen Capture Video Preview</span>
                    </span>
                    <span className="text-emerald-300">MP4 Attached to Teacher Mail</span>
                  </div>
                  <video
                    src="/assets/videos/skillforge-walkthrough.mp4"
                    controls
                    playsInline
                    preload="metadata"
                    className="aspect-video w-full rounded-xl border border-[#38bdf8]/60 bg-black"
                  />
                </div>
              )}

              {stageView === 'report' && (
                <div className="rounded-2xl border border-emerald-400/60 bg-gradient-to-br from-emerald-50 via-white to-amber-50 p-4 text-xs shadow-lg shadow-emerald-500/10 dark:from-emerald-950/40 dark:via-slate-900 dark:to-amber-950/30">
                  <div className="flex items-center gap-2 font-display text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    <ShieldCheck className="h-5 w-5 text-emerald-600" />
                    <span>Locked Teacher-Only Report Preview</span>
                  </div>
                  <div className="mt-2.5 space-y-2 rounded-xl border border-slate-200 bg-white p-3 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200">
                    <div className="font-bold text-[#880E2D] dark:text-rose-300">
                      TO: teacher@example.com (ONLY TEACHER — NO STUDENTS, NO CC/BCC)
                    </div>
                    <div>1. ATTENDANCE: 5/5 Present (Face Verified + Join/Leave Timestamps)</div>
                    <div>
                      2. CLASS SCREEN VIDEO: skillforge-class-video.mp4 attached + Screen Capture
                    </div>
                    <div>
                      3. COMMENT BOX: {comments.length} messages &amp; doubt senders included
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    <Lock className="h-3.5 w-3.5 text-rose-600" />
                    <span>
                      Students never receive this email — only the teacher email entered before class.
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Interactive Colorful Comment Box */}
        <section className="frame sf-frame-violet lg:col-span-5">
          <div className="screen flex h-full flex-col overflow-hidden bg-white dark:bg-slate-900">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/80 bg-gradient-to-r from-violet-600 via-fuchsia-500 to-pink-500 px-5 py-3.5 text-white dark:border-slate-700">
              <div className="flex items-center gap-2 font-display text-sm font-bold">
                <MessageSquare className="h-4 w-4" />
                <span>Interactive Comment Box ({comments.length})</span>
              </div>
              <span className="font-mono text-[11px] font-bold">Try posting live</span>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto bg-gradient-to-b from-violet-50/60 to-pink-50/40 p-4 max-h-[300px] dark:from-slate-950 dark:to-slate-900">
              {comments.map((msg) => (
                <div key={msg.id} className={`rounded-2xl border p-3 text-xs ${msg.tintClass}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {msg.senderName}{' '}
                      <span className="font-normal text-slate-600 dark:text-slate-400">
                        ({msg.senderEmail})
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-500">{msg.time}</span>
                  </div>
                  <p className="mt-1 text-slate-800 dark:text-slate-200">{msg.text}</p>
                  {msg.type === 'doubt' && (
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span
                        className={`font-bold ${
                          msg.resolved
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : 'text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {msg.resolved ? 'Doubt Resolved' : 'Open Doubt'}
                      </span>
                      {previewRole === 'teacher' && (
                        <button
                          type="button"
                          onClick={() => handleToggleResolveDoubt(msg.id)}
                          className="rounded-lg border border-slate-300 bg-white px-2.5 py-0.5 text-[10px] font-bold text-slate-800 hover:bg-emerald-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                        >
                          {msg.resolved ? 'Reopen' : 'Mark Resolved'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form
              onSubmit={handlePostDummyComment}
              className="border-t border-slate-200 bg-white p-3.5 dark:border-slate-700 dark:bg-slate-900"
            >
              <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setIsDoubt((p) => !p)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 font-bold ${
                    isDoubt
                      ? 'border-amber-400 bg-[#ffd166] text-[#1b1d2a]'
                      : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                  }`}
                >
                  <HelpCircle className="h-3 w-3" />
                  <span>{isDoubt ? 'Tagged as Doubt' : 'Tag as Doubt'}</span>
                </button>
                <span className="text-slate-500 dark:text-slate-400">
                  Posting as {previewRole === 'teacher' ? 'Teacher' : 'Ananya Sharma'}
                </span>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentInput}
                  onChange={(e) => setCommentInput(e.target.value)}
                  placeholder="Write a test comment in the colorful dummy app..."
                  className="sf-input-ring min-h-[40px] flex-1 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none dark:bg-slate-950 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!commentInput.trim()}
                  className="sf-btn-neo inline-flex min-h-[40px] items-center gap-1.5 bg-gradient-to-r from-violet-600 to-pink-600 px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Post</span>
                </button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}

