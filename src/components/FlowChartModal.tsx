import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  Download,
  GitFork,
  Laptop,
  MailCheck,
  Share2,
  ShieldAlert,
  Smartphone,
  Users,
  Video,
  X,
} from 'lucide-react';
import type {ComponentType} from 'react';
import {useRef, useState} from 'react';

interface FlowChartModalProps {
  open: boolean;
  onClose: () => void;
}

interface FlowChartViewProps {
  isModal?: boolean;
  onClose?: () => void;
  onBack?: () => void;
}

interface FlowStepItem {
  id: string;
  stepNumber: string;
  roleLabel: string;
  title: string;
  summary: string;
  outcome: string;
  imageSrc: string;
  imageAlt: string;
  FallbackIcon: ComponentType<{className?: string}>;
}

const REAL_WORLD_STEPS: FlowStepItem[] = [
  {
    id: 'teacher-setup',
    stepNumber: '01',
    roleLabel: 'Teacher Desk',
    title: 'Create Class URL & Invited Roster',
    summary:
      'Teacher enters any email and chooses a class password, generates one login URL, and adds particular authorized members or picks from the 110-student directory.',
    outcome: 'Invite-only URL & roster ready',
    imageSrc: '/src/assets/images/flowchart_teacher_setup_1797150106361.jpg',
    imageAlt:
      'Professor at a wooden classroom desk configuring the SkillForge roster and session link on a laptop',
    FallbackIcon: Laptop,
  },
  {
    id: 'student-checkin',
    stepNumber: '02',
    roleLabel: 'Unified Login',
    title: 'Members & Teacher Sign In',
    summary:
      'Invited students and the teacher open the same class URL, select Member Login or Teacher Login, and sign in with salted scrypt credentials.',
    outcome: 'Credentials verified',
    imageSrc: '/src/assets/images/flowchart_student_checkin_1797150106630.jpg',
    imageAlt:
      'University student seated in a lecture hall signing in with campus email on a smartphone',
    FallbackIcon: Smartphone,
  },
  {
    id: 'face-verify',
    stepNumber: '03',
    roleLabel: 'Identity & Device Gate',
    title: 'Face Scan & Strict 1-Device Lock',
    summary:
      'Webcam facial verification confirms identity and binds the student session to a single device ID. Uninvited accounts or second-device logins are blocked.',
    outcome: 'One device per student enforced',
    imageSrc: '/src/assets/images/flowchart_face_verify_1797150106548.jpg',
    imageAlt:
      'University student completing a facial identity verification check on a laptop webcam in class',
    FallbackIcon: Camera,
  },
  {
    id: 'live-classroom',
    stepNumber: '04',
    roleLabel: 'Live Session',
    title: 'All-Members Video, Screen Share & Doubts',
    summary:
      'Teacher and every joined student see each other in the live video grid, click any tile to spotlight, share screen/whiteboard, raise hands, and tag chat doubts.',
    outcome: 'Interactive all-members room',
    imageSrc: '/src/assets/images/flowchart_live_classroom_1797150107301.jpg',
    imageAlt:
      'Professor presenting in a smart university classroom while students raise hands and collaborate on laptops',
    FallbackIcon: Video,
  },
  {
    id: 'attendance-sync',
    stepNumber: '05',
    roleLabel: 'Live Sync',
    title: '6-Stage Workflow & Roster Control',
    summary:
      'Teacher guides the 6-stage meeting workflow and breakout rooms, monitors Present/Absent attendance live, or resets a student device lock when needed.',
    outcome: 'Zero proxy or duplicate access',
    imageSrc: '/src/assets/images/flowchart_attendance_sync_1797150107537.jpg',
    imageAlt:
      'Full university lecture hall with students on laptops while attendance syncs on the podium monitor',
    FallbackIcon: Users,
  },
  {
    id: 'teacher-report',
    stepNumber: '06',
    roleLabel: 'End of Class',
    title: 'Send Attendance & Chat Report Mail',
    summary:
      'Clicking End Class locks the room and compiles Present/Absent lists, breakout summary, plus every chat message and doubt with sender names for the teacher email.',
    outcome: 'Sent to teacher chosen email',
    imageSrc: '/src/assets/images/flowchart_teacher_report_1797150108326.jpg',
    imageAlt:
      'Professor in a sunlit office reviewing the completed attendance spreadsheet and class chat report email',
    FallbackIcon: MailCheck,
  },
];

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function FlowChartView({isModal = false, onClose, onBack}: FlowChartViewProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [activeView, setActiveView] = useState<'workflow' | 'visual' | 'diagram'>('workflow');
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isExportingPng, setIsExportingPng] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleShareFlowChart = async () => {
    const shareUrl = `${window.location.origin}/?view=flowchart`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'SkillForge — Real-World Flow Chart',
          text: 'View the SkillForge classroom workflow with pictures and architecture diagram:',
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return;
        }
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = shareUrl;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'absolute';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      textarea.remove();
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2500);
  };

  const handleImageError = (id: string) => {
    setFailedImages((prev) => ({...prev, [id]: true}));
  };

  const handleDownloadDiagramSvg = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const blob = new Blob([source], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'skillforge-architecture-flowchart.svg';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleDownloadDiagramPng = () => {
    if (!svgRef.current) return;
    const serializer = new XMLSerializer();
    const source = serializer.serializeToString(svgRef.current);
    const svgBlob = new Blob([source], {type: 'image/svg+xml;charset=utf-8'});
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1280;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const link = document.createElement('a');
          link.href = pngUrl;
          link.download = 'skillforge-architecture-flowchart.png';
          document.body.appendChild(link);
          link.click();
          link.remove();
          URL.revokeObjectURL(pngUrl);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const handleDownloadVisualPng = async () => {
    setIsExportingPng(true);
    try {
      const loadedImages = await Promise.all(
        REAL_WORLD_STEPS.map(
          (step) =>
            new Promise<HTMLImageElement | null>((resolve) => {
              const img = new Image();
              img.crossOrigin = 'anonymous';
              img.onload = () => resolve(img);
              img.onerror = () => resolve(null);
              img.src = step.imageSrc;
            }),
        ),
      );

      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 1360;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#F8FAFC';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Title header
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 38px Outfit, Plus Jakarta Sans, sans-serif';
      ctx.fillText('SkillForge — Real-World Classroom Flow Chart', 72, 74);

      ctx.fillStyle = '#475569';
      ctx.font = '500 20px Plus Jakarta Sans, sans-serif';
      ctx.fillText(
        'Invite-only classroom flow: Teacher Setup, Face Scan & 1-Device Lock, All-Members Grid, Screen Share, and Report',
        72,
        112,
      );

      const cardW = 550;
      const cardH = 490;
      const gapX = 63;
      const startX = 72;
      const row1Y = 160;
      const row2Y = 770;

      const drawArrow = (x1: number, y1: number, x2: number, y2: number, color = '#0B6BA8') => {
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        const angle = Math.atan2(y2 - y1, x2 - x1);
        const headLen = 14;
        ctx.beginPath();
        ctx.moveTo(x2, y2);
        ctx.lineTo(
          x2 - headLen * Math.cos(angle - Math.PI / 6),
          y2 - headLen * Math.sin(angle - Math.PI / 6),
        );
        ctx.lineTo(
          x2 - headLen * Math.cos(angle + Math.PI / 6),
          y2 - headLen * Math.sin(angle + Math.PI / 6),
        );
        ctx.closePath();
        ctx.fill();
      };

      const drawCard = (
        step: FlowStepItem,
        img: HTMLImageElement | null,
        x: number,
        y: number,
      ) => {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.roundRect(x, y, cardW, cardH, 16);
        ctx.fill();
        ctx.stroke();

        // Image box (4:3 aspect inside top of card)
        const imgPad = 16;
        const imgW = cardW - imgPad * 2;
        const imgH = 260;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(x + imgPad, y + imgPad, imgW, imgH, 10);
        ctx.clip();
        if (img) {
          ctx.drawImage(img, x + imgPad, y + imgPad, imgW, imgH);
        } else {
          ctx.fillStyle = '#E2E8F0';
          ctx.fillRect(x + imgPad, y + imgPad, imgW, imgH);
        }
        ctx.restore();

        // Step metadata
        ctx.fillStyle = '#0B6BA8';
        ctx.font = '700 17px Plus Jakarta Sans, sans-serif';
        ctx.fillText(`${step.stepNumber}  ·  ${step.roleLabel}`, x + 22, y + 308);

        // Title
        ctx.fillStyle = '#0F172A';
        ctx.font = '700 24px Outfit, Plus Jakarta Sans, sans-serif';
        ctx.fillText(step.title, x + 22, y + 344);

        // Description
        ctx.fillStyle = '#475569';
        ctx.font = '400 17px Plus Jakarta Sans, sans-serif';
        const lines = wrapCanvasText(ctx, step.summary, cardW - 44, 3);
        lines.forEach((line, idx) => {
          ctx.fillText(line, x + 22, y + 380 + idx * 24);
        });

        // Outcome footer
        ctx.fillStyle = '#065F46';
        ctx.font = '600 16px Plus Jakarta Sans, sans-serif';
        ctx.fillText(`Outcome: ${step.outcome}`, x + 22, y + cardH - 22);
      };

      // Row 1 cards (01 -> 02 -> 03)
      for (let i = 0; i < 3; i += 1) {
        const cx = startX + i * (cardW + gapX);
        drawCard(REAL_WORLD_STEPS[i], loadedImages[i], cx, row1Y);
        if (i < 2) {
          drawArrow(cx + cardW + 8, row1Y + cardH / 2, cx + cardW + gapX - 8, row1Y + cardH / 2);
        }
      }

      // Decision bar between Row 1 and Row 2
      const barY = 678;
      ctx.fillStyle = '#FEF2F2';
      ctx.strokeStyle = '#FCA5A5';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(startX, barY, 820, 62, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#B91C1C';
      ctx.font = '700 18px Plus Jakarta Sans, sans-serif';
      ctx.fillText(
        'If Face Mismatch, Uninvited, or 2nd Device -> Access Blocked (403)',
        startX + 24,
        barY + 37,
      );

      ctx.fillStyle = '#ECFDF5';
      ctx.strokeStyle = '#6EE7B7';
      ctx.beginPath();
      ctx.roundRect(startX + 860, barY, 916, 62, 12);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#065F46';
      ctx.fillText(
        'If Identity & Device Verified -> Enter Live All-Members Classroom (1 Device Lock)',
        startX + 884,
        barY + 37,
      );

      // Connector down from Step 03 to Step 04
      const step3CenterX = startX + 2 * (cardW + gapX) + cardW / 2;
      const step4CenterX = startX + cardW / 2;
      drawArrow(step3CenterX, row1Y + cardH + 6, step3CenterX, barY - 6, '#059669');
      drawArrow(step4CenterX, barY + 66, step4CenterX, row2Y - 8, '#059669');

      // Row 2 cards (04 -> 05 -> 06)
      for (let i = 0; i < 3; i += 1) {
        const cx = startX + i * (cardW + gapX);
        drawCard(REAL_WORLD_STEPS[i + 3], loadedImages[i + 3], cx, row2Y);
        if (i < 2) {
          drawArrow(cx + cardW + 8, row2Y + cardH / 2, cx + cardW + gapX - 8, row2Y + cardH / 2);
        }
      }

      canvas.toBlob((pngBlob) => {
        if (!pngBlob) return;
        const pngUrl = URL.createObjectURL(pngBlob);
        const link = document.createElement('a');
        link.href = pngUrl;
        link.download = 'skillforge-real-world-flowchart.png';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(pngUrl);
      }, 'image/png');
    } finally {
      setIsExportingPng(false);
    }
  };

  const renderStepCard = (step: FlowStepItem) => {
    const FallbackIcon = step.FallbackIcon;
    const isBroken = Boolean(failedImages[step.id]);

    return (
      <article
        key={step.id}
        className="frame sf-frame-sky"
      >
        <div className="screen flex h-full flex-col overflow-hidden bg-white dark:bg-slate-900">
        <div className="aspect-[4/3] w-full overflow-hidden border-b border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
          {isBroken ? (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 px-4 text-center text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <FallbackIcon className="h-9 w-9 text-[#0B6BA8]" />
              <span className="text-xs font-semibold">{step.title}</span>
            </div>
          ) : (
            <img
              src={step.imageSrc}
              alt={step.imageAlt}
              referrerPolicy="no-referrer"
              onError={() => handleImageError(step.id)}
              className="h-full w-full object-cover"
            />
          )}
        </div>

        <div className="flex flex-1 flex-col justify-between gap-3 p-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#0B6BA8] dark:text-sky-400">
              <span className="font-mono tabular-nums">{step.stepNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{step.roleLabel}</span>
            </div>
            <h4 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {step.title}
            </h4>
            <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              {step.summary}
            </p>
          </div>

          <div className="flex items-center gap-1.5 border-t border-slate-100 pt-2.5 text-xs font-semibold text-emerald-700 dark:border-slate-800 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>{step.outcome}</span>
          </div>
        </div>
        </div>
      </article>
    );
  };

  const content = (
    <div
      className={
        isModal
          ? 'frame sf-frame-violet w-full max-w-6xl'
          : 'frame sf-frame-violet w-full'
      }
    >
      <div
        className={
          isModal
            ? 'screen flex max-h-[90vh] flex-col overflow-hidden bg-white dark:bg-slate-900'
            : 'screen flex flex-col overflow-hidden bg-white dark:bg-slate-900'
        }
      >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-violet-50 via-white to-sky-50/70 px-5 py-4 dark:border-slate-700 dark:from-violet-950/40 dark:via-slate-900 dark:to-sky-950/20 sm:px-6">
        <div className="flex items-center gap-2.5">
            <GitFork className="h-5 w-5 shrink-0 text-violet-600 dark:text-violet-400" />
            <div>
              <h3 className="font-display text-lg font-bold text-violet-950 dark:text-violet-100">
                SkillForge Real-World Flow Chart
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Visual classroom workflow with photography and downloadable system diagram
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-2xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-700 dark:bg-slate-950">
              <button
                type="button"
                onClick={() => setActiveView('workflow')}
                className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                  activeView === 'workflow'
                    ? 'bg-violet-600 text-white shadow-md shadow-violet-500/25'
                    : 'text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Meeting Workflow
              </button>
              <button
                type="button"
                onClick={() => setActiveView('visual')}
                className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                  activeView === 'visual'
                    ? 'bg-violet-600 text-white shadow-md shadow-violet-500/25'
                    : 'text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Real-World Pictures
              </button>
              <button
                type="button"
                onClick={() => setActiveView('diagram')}
                className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                  activeView === 'diagram'
                    ? 'bg-violet-600 text-white shadow-md shadow-violet-500/25'
                    : 'text-slate-700 hover:text-slate-950 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                Technical Diagram
              </button>
            </div>

            {activeView === 'workflow' ? (
              <a
                href="/assets/aistudio/ap1_287a7477.png"
                download="skillforge-online-meeting-workflow.png"
                className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09598C] whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download PNG</span>
              </a>
            ) : activeView === 'visual' ? (
              <button
                type="button"
                onClick={handleDownloadVisualPng}
                disabled={isExportingPng}
                className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09598C] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isExportingPng ? 'Saving PNG...' : 'Download PNG'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleDownloadDiagramPng}
                  className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09598C] whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download PNG</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadDiagramSvg}
                  className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-amber-50 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>SVG</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleShareFlowChart}
              className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-sky-50 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Link Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share Link</span>
                </>
              )}
            </button>

            {isModal && onClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close flow chart"
                className="sf-btn-neo flex h-9 w-9 items-center justify-center bg-white text-slate-700 hover:bg-rose-100 hover:text-rose-800 dark:bg-slate-900 dark:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-white px-3.5 py-1.5 text-xs font-bold text-slate-800 hover:bg-sky-50 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Open Portal</span>
                </button>
              )
            )}
          </div>
        </div>

        <div className="overflow-auto bg-slate-50 p-4 sm:p-6 dark:bg-slate-950">
          {activeView === 'workflow' ? (
            <div className="mx-auto max-w-5xl space-y-4">
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-md dark:border-slate-700 dark:bg-slate-900">
                {failedImages['online-meeting-workflow'] ? (
                  <div className="flex min-h-[260px] flex-col items-center justify-center gap-2 bg-slate-100 p-6 text-center text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    <GitFork className="h-9 w-9 text-[#0B6BA8]" />
                    <span className="text-sm font-semibold">
                      Student &amp; Teacher Online Meeting Workflow
                    </span>
                    <span className="text-xs">
                      1. Join &amp; A/V Check · 2. Welcome &amp; Roll Call · 3. Agenda &amp; Objectives
                      · 4. Updates &amp; Breakout Rooms · 5. Open Q&amp;A &amp; Chat Review · 6.
                      Action Items &amp; Sign-off
                    </span>
                  </div>
                ) : (
                  <img
                    src="/assets/aistudio/ap1_287a7477.png"
                    alt="Student and Teacher Online Meeting Workflow"
                    referrerPolicy="no-referrer"
                    onError={() => handleImageError('online-meeting-workflow')}
                    className="h-auto w-full object-contain"
                  />
                )}
              </div>
              <p className="text-center text-xs text-slate-500 dark:text-slate-400">
                Live inside every SkillForge classroom session: Join &amp; A/V Check · Welcome &amp;
                Roll Call · Agenda &amp; Objectives · Updates &amp; Breakout Rooms · Open Q&amp;A
                &amp; Chat Review · Action Items &amp; Sign-off.
              </p>
            </div>
          ) : activeView === 'visual' ? (
            <div className="mx-auto max-w-5xl space-y-6">
              {/* Row 1: Steps 01 -> 02 -> 03 */}
              <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:gap-3">
                {renderStepCard(REAL_WORLD_STEPS[0])}
                <div className="flex items-center justify-center text-[#0B6BA8] dark:text-sky-400">
                  <ArrowRight className="hidden h-6 w-6 lg:block" />
                  <ArrowDown className="h-6 w-6 lg:hidden" />
                </div>
                {renderStepCard(REAL_WORLD_STEPS[1])}
                <div className="flex items-center justify-center text-[#0B6BA8] dark:text-sky-400">
                  <ArrowRight className="hidden h-6 w-6 lg:block" />
                  <ArrowDown className="h-6 w-6 lg:hidden" />
                </div>
                {renderStepCard(REAL_WORLD_STEPS[2])}
              </div>

              {/* Decision Gate between Step 03 and Step 04 */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex items-start gap-3 rounded-2xl border-2 border-red-400/60 bg-red-50 px-4 py-3.5 shadow-sm dark:border-red-500 dark:bg-red-950/30">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
                  <div>
                    <p className="text-xs font-bold text-red-800 dark:text-red-300">
                      Branch A · Face Mismatch, Uninvited, or Second Device Blocked
                    </p>
                    <p className="mt-0.5 text-xs text-red-700 dark:text-red-400">
                      Anyone outside the teacher-selected roster, failing face scan, or signing in
                      from a second device is rejected immediately.
                    </p>
                  </div>
                </div>

                <div className="sf-double-emerald flex items-start gap-3 bg-emerald-50 px-4 py-3.5 dark:bg-emerald-950/30">
                  <ArrowDown className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <div>
                    <p className="text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      Branch B · Identity &amp; Device Verified (Continue to Step 04)
                    </p>
                    <p className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-400">
                      Session binds to one student device ID and opens the live all-members camera
                      grid, screen share studio, and tagged doubt chat.
                    </p>
                  </div>
                </div>
              </div>

              {/* Row 2: Steps 04 -> 05 -> 06 */}
              <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-[1fr_auto_1fr_auto_1fr] lg:gap-3">
                {renderStepCard(REAL_WORLD_STEPS[3])}
                <div className="flex items-center justify-center text-[#0B6BA8] dark:text-sky-400">
                  <ArrowRight className="hidden h-6 w-6 lg:block" />
                  <ArrowDown className="h-6 w-6 lg:hidden" />
                </div>
                {renderStepCard(REAL_WORLD_STEPS[4])}
                <div className="flex items-center justify-center text-[#0B6BA8] dark:text-sky-400">
                  <ArrowRight className="hidden h-6 w-6 lg:block" />
                  <ArrowDown className="h-6 w-6 lg:hidden" />
                </div>
                {renderStepCard(REAL_WORLD_STEPS[5])}
              </div>
            </div>
          ) : (
            <svg
              ref={svgRef}
              viewBox="0 0 960 640"
              xmlns="http://www.w3.org/2000/svg"
              className="mx-auto w-full max-w-[960px] rounded-2xl border border-slate-200 bg-white shadow-md dark:border-slate-700"
            >
              <defs>
                <marker
                  id="arrow"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
                </marker>
                <marker
                  id="arrow-red"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#DC2626" />
                </marker>
                <marker
                  id="arrow-green"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
                </marker>
              </defs>

              <rect width="960" height="640" fill="#FFFFFF" />

              <text
                x="480"
                y="38"
                textAnchor="middle"
                fontFamily="Outfit, Plus Jakarta Sans, sans-serif"
                fontSize="20"
                fontWeight="700"
                fill="#0F172A"
              >
                SkillForge — Protected Classroom &amp; Attendance Flow Chart
              </text>

              <rect
                x="310"
                y="60"
                width="340"
                height="62"
                rx="10"
                fill="#F8FAFC"
                stroke="#0B6BA8"
                strokeWidth="2"
              />
              <text
                x="480"
                y="85"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="13"
                fontWeight="700"
                fill="#0B6BA8"
              >
                1. Teacher Opens SkillForge Portal
              </text>
              <text
                x="480"
                y="105"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="11"
                fill="#475569"
              >
                Add Student Name, Own Email &amp; Password before creating Class URL
              </text>

              <rect
                x="705"
                y="60"
                width="220"
                height="62"
                rx="10"
                fill="#EFF6FF"
                stroke="#93C5FD"
                strokeWidth="1.5"
              />
              <text
                x="815"
                y="85"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="12"
                fontWeight="700"
                fill="#1E3A8A"
              >
                Server Database (.data)
              </text>
              <text
                x="815"
                y="104"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="10.5"
                fill="#334155"
              >
                Salted scrypt passwords + atomic writes
              </text>
              <line
                x1="650"
                y1="91"
                x2="700"
                y2="91"
                stroke="#475569"
                strokeWidth="1.8"
                markerEnd="url(#arrow)"
              />

              <line
                x1="480"
                y1="122"
                x2="480"
                y2="152"
                stroke="#475569"
                strokeWidth="1.8"
                markerEnd="url(#arrow)"
              />

              <rect
                x="290"
                y="156"
                width="380"
                height="64"
                rx="10"
                fill="#FFF1F2"
                stroke="#880E2D"
                strokeWidth="2"
              />
              <text
                x="480"
                y="181"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="13"
                fontWeight="700"
                fill="#880E2D"
              >
                2. Create Class URL &amp; Manage Roster
              </text>
              <text
                x="480"
                y="201"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="11"
                fill="#475569"
              >
                Any Email + Class Password · Shared Member/Teacher Login URL
              </text>

              <line
                x1="480"
                y1="220"
                x2="480"
                y2="250"
                stroke="#475569"
                strokeWidth="1.8"
                markerEnd="url(#arrow)"
              />

              <rect
                x="290"
                y="254"
                width="380"
                height="64"
                rx="10"
                fill="#F8FAFC"
                stroke="#0B6BA8"
                strokeWidth="2"
              />
              <text
                x="480"
                y="279"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="13"
                fontWeight="700"
                fill="#0B6BA8"
              >
                3. Member Scans Face &amp; Locks Device
              </text>
              <text
                x="480"
                y="299"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="11"
                fill="#475569"
              >
                Authorized Email + Password + Face Scan + Strict X-Device-Id Lock
              </text>

              <path
                d="M 290 286 L 145 286 L 145 344"
                fill="none"
                stroke="#DC2626"
                strokeWidth="1.8"
                markerEnd="url(#arrow-red)"
              />
              <text
                x="218"
                y="278"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="10.5"
                fontWeight="600"
                fill="#DC2626"
              >
                Mismatch / 2nd Device
              </text>

              <rect
                x="35"
                y="348"
                width="220"
                height="66"
                rx="10"
                fill="#FEF2F2"
                stroke="#DC2626"
                strokeWidth="1.8"
              />
              <text
                x="145"
                y="374"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="12.5"
                fontWeight="700"
                fill="#B91C1C"
              >
                Access Blocked (403)
              </text>
              <text
                x="145"
                y="394"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="10.5"
                fill="#7F1D1D"
              >
                Proxy &amp; multi-device stopped
              </text>

              <line
                x1="480"
                y1="318"
                x2="480"
                y2="348"
                stroke="#059669"
                strokeWidth="1.8"
                markerEnd="url(#arrow-green)"
              />
              <text
                x="556"
                y="337"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="10.5"
                fontWeight="600"
                fill="#059669"
              >
                Verified (1-Device Locked)
              </text>

              <rect
                x="290"
                y="352"
                width="380"
                height="68"
                rx="10"
                fill="#ECFDF5"
                stroke="#059669"
                strokeWidth="2"
              />
              <text
                x="480"
                y="378"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="13"
                fontWeight="700"
                fill="#065F46"
              >
                4. All-Members Video Grid &amp; Screen Share
              </text>
              <text
                x="480"
                y="398"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="11"
                fill="#047857"
              >
                Live Tiles · Screen/Whiteboard · 6-Stage Workflow · Doubt Chat
              </text>

              <rect
                x="705"
                y="352"
                width="220"
                height="68"
                rx="10"
                fill="#F8FAFC"
                stroke="#64748B"
                strokeWidth="1.5"
              />
              <text
                x="815"
                y="378"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="12"
                fontWeight="700"
                fill="#0F172A"
              >
                Teacher Monitor &amp; Lock
              </text>
              <text
                x="815"
                y="398"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="10.5"
                fill="#475569"
              >
                Verified / Absent · Reset Device · CSV
              </text>
              <line
                x1="670"
                y1="386"
                x2="700"
                y2="386"
                stroke="#475569"
                strokeWidth="1.8"
                markerEnd="url(#arrow)"
              />

              <line
                x1="480"
                y1="420"
                x2="480"
                y2="452"
                stroke="#475569"
                strokeWidth="1.8"
                markerEnd="url(#arrow)"
              />

              <rect
                x="290"
                y="456"
                width="380"
                height="62"
                rx="10"
                fill="#FFF1F2"
                stroke="#880E2D"
                strokeWidth="2"
              />
              <text
                x="480"
                y="481"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="13"
                fontWeight="700"
                fill="#880E2D"
              >
                5. Teacher Clicks &quot;End Class &amp; Send Report&quot;
              </text>
              <text
                x="480"
                y="501"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="11"
                fill="#475569"
              >
                Locks classroom session &amp; compiles attendance + chat transcript + sender names
              </text>

              <line
                x1="480"
                y1="518"
                x2="480"
                y2="548"
                stroke="#475569"
                strokeWidth="1.8"
                markerEnd="url(#arrow)"
              />

              <rect
                x="250"
                y="552"
                width="460"
                height="62"
                rx="10"
                fill="#0F172A"
                stroke="#0F172A"
                strokeWidth="2"
              />
              <text
                x="480"
                y="577"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="13"
                fontWeight="700"
                fill="#FFFFFF"
              >
                6. Report Sent to Teacher&apos;s Chosen Email
              </text>
              <text
                x="480"
                y="597"
                textAnchor="middle"
                fontFamily="Plus Jakarta Sans, sans-serif"
                fontSize="11"
                fill="#CBD5E1"
              >
                Present / Absent counts · Verified list · Chat box messages &amp; sender names (.txt
                / email)
              </text>
            </svg>
          )}
        </div>
        </div>
      </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4">
        {content}
      </div>
    );
  }

  return content;
}

export function FlowChartModal({open, onClose}: FlowChartModalProps) {
  if (!open) {
    return null;
  }
  return <FlowChartView isModal onClose={onClose} />;
}

