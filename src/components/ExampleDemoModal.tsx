import {
  Captions,
  Download,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useRef, useState} from 'react';

interface ExampleDemoModalProps {
  open: boolean;
  onClose: () => void;
}

interface VideoChapter {
  id: string;
  index: number;
  shortLabel: string;
  title: string;
  startSec: number;
  endSec: number;
  caption: string;
}

const VIDEO_SRC = '/assets/videos/skillforge-walkthrough.mp4';
const CAPTIONS_SRC = '/assets/videos/skillforge-walkthrough.vtt';
const DEFAULT_TOTAL_DURATION = 87.1;

const VIDEO_CHAPTERS: VideoChapter[] = [
  {
    id: 'step1',
    index: 1,
    shortLabel: '1. Invite Setup',
    title: 'Teacher Setup & Invited Roster',
    startSec: 0,
    endSec: 13.2,
    caption:
      'Step 1: Teacher enters any email (Gmail or college), chooses a class password, creates one login URL, and invites particular members only.',
  },
  {
    id: 'step2',
    index: 2,
    shortLabel: '2. 1-Device Lock',
    title: 'Unified Login, Face Scan & 1-Device Lock',
    startSec: 13.2,
    endSec: 26.93,
    caption:
      'Step 2: Invited members sign in with webcam face scan, locking login to 1 device ID so uninvited users or a 2nd device are blocked.',
  },
  {
    id: 'step3',
    index: 3,
    shortLabel: '3. All-Members Grid',
    title: 'Live Class Section · All Members Grid',
    startSec: 26.93,
    endSec: 39.15,
    caption:
      'Step 3: Teacher and every joined student see each other on live video tiles simultaneously, spotlight speakers, and check roll call.',
  },
  {
    id: 'step4',
    index: 4,
    shortLabel: '4. Live Class Lesson',
    title: 'Live Class Teaching & Screen Share',
    startSec: 39.15,
    endSec: 52.08,
    caption:
      'Step 4: Live Class Section — Teacher shares desktop screen and whiteboard explaining Deadlock Avoidance while students watch live.',
  },
  {
    id: 'step5',
    index: 5,
    shortLabel: '5. Doubts & Breakouts',
    title: 'Doubts, Chat Box & Breakout Rooms',
    startSec: 52.08,
    endSec: 65.05,
    caption:
      'Step 5: Students raise hands and tag doubts in chat while the teacher splits the class into breakout rooms and resolves doubts live.',
  },
  {
    id: 'step6',
    index: 6,
    shortLabel: '6. 6-Stage Workflow',
    title: '6-Stage Meeting Workflow Timeline',
    startSec: 65.05,
    endSec: 75.28,
    caption:
      'Step 6: Everyone follows the 6-stage meeting workflow from A/V Check and Agenda to Q&A and Action Items.',
  },
  {
    id: 'step7',
    index: 7,
    shortLabel: '7. Final Report',
    title: 'End Class & Email Summary Report',
    startSec: 75.28,
    endSec: 87.1,
    caption:
      'Step 7: Clicking End Class locks the room and sends Present/Absent members, doubts, and chat transcript to the teacher email.',
  },
];

function formatClock(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function ExampleDemoModal({open, onClose}: ExampleDemoModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scrubberTrackRef = useRef<HTMLDivElement | null>(null);

  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(DEFAULT_TOTAL_DURATION);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [speed, setSpeed] = useState<1 | 1.25 | 1.5>(1);
  const [showCaptions, setShowCaptions] = useState(true);
  const [videoError, setVideoError] = useState(false);

  useEffect(() => {
    const vid = videoRef.current;
    if (!open) {
      if (vid) {
        vid.pause();
      }
      setIsPlaying(false);
      return;
    }

    setVideoError(false);
    setCurrentTime(0);
    if (vid) {
      vid.currentTime = 0;
      vid.playbackRate = speed;
      vid.muted = isMuted;
      const playPromise = vid.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // If autoplay with audio is blocked by browser policy, let user press Play
          setIsPlaying(false);
        });
      }
    }
  }, [open]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.playbackRate = speed;
    }
  }, [speed]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
    }
  }, [isMuted]);

  const handleTogglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused || vid.ended) {
      if (vid.ended) {
        vid.currentTime = 0;
      }
      void vid.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      vid.pause();
    }
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const {chapter, chapterIdx} = useMemo(() => {
    for (let i = 0; i < VIDEO_CHAPTERS.length; i += 1) {
      const ch = VIDEO_CHAPTERS[i];
      if (currentTime < ch.endSec || i === VIDEO_CHAPTERS.length - 1) {
        return {chapter: ch, chapterIdx: i};
      }
    }
    return {chapter: VIDEO_CHAPTERS[0], chapterIdx: 0};
  }, [currentTime]);

  if (!open) return null;

  const jumpToChapter = (index: number) => {
    const clampedIdx = Math.max(0, Math.min(VIDEO_CHAPTERS.length - 1, index));
    const targetSec = VIDEO_CHAPTERS[clampedIdx].startSec;
    setCurrentTime(targetSec);
    if (videoRef.current) {
      videoRef.current.currentTime = targetSec;
      void videoRef.current.play().catch(() => {});
    }
  };

  const handleRestart = () => {
    setCurrentTime(0);
    if (videoRef.current) {
      videoRef.current.currentTime = 0;
      void videoRef.current.play().catch(() => {});
    }
  };

  const handleScrubClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const track = scrubberTrackRef.current;
    if (!track || !duration) return;
    const rect = track.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const nextSec = ratio * duration;
    setCurrentTime(nextSec);
    if (videoRef.current) {
      videoRef.current.currentTime = nextSec;
    }
  };

  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-3 backdrop-blur-xs sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="example-demo-title"
    >
      <div className="frame sf-frame-indigo w-full max-w-5xl">
        <div className="screen flex max-h-[92vh] flex-col overflow-hidden bg-slate-950">
        {/* Top Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-gradient-to-r from-indigo-50 via-white to-rose-50/70 px-4 py-3 dark:border-slate-800 dark:from-indigo-950/40 dark:via-slate-900 dark:to-rose-950/20 sm:px-6">
          <div className="min-w-0">
            <h2
              id="example-demo-title"
              className="truncate font-display text-base font-bold text-indigo-950 dark:text-indigo-100 sm:text-lg"
            >
              SkillForge Step-by-Step Walkthrough Video (Boy Voice Narration)
            </h2>
            <p className="truncate text-xs font-semibold text-rose-700 dark:text-rose-300">
              Step {chapter.index} of {VIDEO_CHAPTERS.length} · {chapter.title}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <a
              href={VIDEO_SRC}
              download="skillforge-walkthrough.mp4"
              className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-[#0B6BA8] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#09598C] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Video (.mp4)</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close walkthrough video"
              className="sf-btn-neo flex h-9 w-9 shrink-0 items-center justify-center bg-white text-slate-700 hover:bg-rose-100 hover:text-rose-800 dark:bg-slate-800 dark:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 16:9 Video Stage & Controls */}
        <div className="overflow-y-auto bg-slate-950 p-3 sm:p-4">
          <div className="relative mx-auto aspect-video w-full max-w-4xl overflow-hidden rounded-2xl border border-sky-400/50 bg-[#0B1120] shadow-2xl shadow-indigo-500/20">
            {videoError ? (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center text-slate-200">
                <p className="text-sm font-semibold">
                  Could not stream the video inside this preview frame.
                </p>
                <a
                  href={VIDEO_SRC}
                  download="skillforge-walkthrough.mp4"
                  className="inline-flex items-center gap-2 rounded-xl border border-white/50 bg-[#0B6BA8] px-4 py-2 text-xs font-bold text-white shadow-lg hover:bg-[#09598C]"
                >
                  <Download className="h-4 w-4" />
                  <span>Download Walkthrough MP4</span>
                </a>
              </div>
            ) : (
              <>
                <video
                  ref={videoRef}
                  src={VIDEO_SRC}
                  playsInline
                  preload="metadata"
                  onClick={handleTogglePlay}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onEnded={() => setIsPlaying(false)}
                  onLoadedMetadata={(e) => {
                    const dur = e.currentTarget.duration;
                    if (Number.isFinite(dur) && dur > 0) {
                      setDuration(dur);
                    }
                  }}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  onError={() => setVideoError(true)}
                  className="h-full w-full cursor-pointer object-contain bg-[#0B1120]"
                >
                  <track
                    kind="captions"
                    src={CAPTIONS_SRC}
                    srcLang="en"
                    label="English"
                    default
                  />
                </video>

                {/* Center Play / Replay overlay when paused */}
                {!isPlaying && (
                  <div
                    onClick={handleTogglePlay}
                    className="absolute inset-0 z-10 flex cursor-pointer items-center justify-center bg-slate-950/35"
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePlay();
                      }}
                      className="inline-flex items-center gap-2 rounded-xl border border-white/50 bg-[#0B6BA8] px-5 py-2.5 text-xs font-bold text-white shadow-lg hover:bg-[#09598C]"
                    >
                      {currentTime >= duration - 0.3 ? (
                        <>
                          <RotateCcw className="h-4 w-4" />
                          <span>Replay Walkthrough Video</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4 fill-current" />
                          <span>Play Narrated Walkthrough</span>
                        </>
                      )}
                    </button>
                  </div>
                )}

                {/* Synced Voiceover Subtitle Strip */}
                {showCaptions && (
                  <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex justify-center">
                    <p className="max-w-3xl rounded-xl border border-sky-400/70 bg-slate-950/95 px-3.5 py-1.5 text-center text-[11px] leading-snug text-slate-100 shadow-lg sm:text-xs">
                      {chapter.caption}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Transport Controls */}
          <div className="mx-auto mt-3 max-w-4xl space-y-2.5">
            <div
              ref={scrubberTrackRef}
              onClick={handleScrubClick}
              role="slider"
              aria-label="Seek walkthrough video timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              className="relative h-2.5 w-full cursor-pointer overflow-hidden rounded-full bg-slate-800"
            >
              <div
                className="h-full bg-[#0B6BA8]"
                style={{width: `${progressPct}%`}}
              />
              {VIDEO_CHAPTERS.slice(1).map((ch) => (
                <span
                  key={ch.id}
                  aria-hidden="true"
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-950/85"
                  style={{left: `${(ch.startSec / duration) * 100}%`}}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-white/40 bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-[#09598C] whitespace-nowrap shrink-0"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3.5 w-3.5 fill-current" />
                      <span>Play</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleRestart}
                  aria-label="Restart video"
                  className="flex h-[34px] w-[34px] items-center justify-center rounded-xl border border-slate-600 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToChapter(chapterIdx - 1)}
                  disabled={chapterIdx === 0}
                  aria-label="Previous step"
                  className="flex h-[34px] w-[34px] items-center justify-center rounded-xl border border-slate-600 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-40"
                >
                  <SkipBack className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => jumpToChapter(chapterIdx + 1)}
                  disabled={chapterIdx === VIDEO_CHAPTERS.length - 1}
                  aria-label="Next step"
                  className="flex h-[34px] w-[34px] items-center justify-center rounded-xl border border-slate-600 bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white disabled:opacity-40"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                </button>

                <span className="ml-1 font-mono text-xs text-slate-300 tabular-nums">
                  {formatClock(currentTime)} / {formatClock(duration)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsMuted((prev) => !prev)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 ${
                    isMuted
                      ? 'border-amber-400 bg-amber-950/60 text-amber-300'
                      : 'border-slate-600 bg-slate-900 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {isMuted ? (
                    <>
                      <VolumeX className="h-3.5 w-3.5" />
                      <span>Voice Muted</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3.5 w-3.5 text-sky-400" />
                      <span>Boy Voice On</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setSpeed((prev) => (prev === 1 ? 1.25 : prev === 1.25 ? 1.5 : 1))
                  }
                  className="min-h-[34px] rounded-xl border border-slate-600 bg-slate-900 px-2.5 py-1 font-mono text-xs font-bold text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0 tabular-nums"
                >
                  {speed}x
                </button>

                <button
                  type="button"
                  onClick={() => setShowCaptions((prev) => !prev)}
                  className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold whitespace-nowrap shrink-0 ${
                    showCaptions
                      ? 'border-sky-400 bg-sky-950/70 text-sky-300 shadow-sm shadow-sky-400/20'
                      : 'border-slate-600 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <Captions className="h-3.5 w-3.5" />
                  <span>Captions</span>
                </button>
              </div>
            </div>

            {/* 7-Step Clickable Chapters */}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {VIDEO_CHAPTERS.map((ch, idx) => {
                const isCurrent = idx === chapterIdx;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => jumpToChapter(idx)}
                    className={`min-h-[32px] rounded-xl border px-2.5 py-1 text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                      isCurrent
                        ? 'border-white/70 bg-[#ff6b9d] text-[#1b1d2a] shadow-md shadow-pink-500/30'
                        : 'border-slate-600 bg-slate-900 text-slate-200 hover:border-sky-400 hover:text-white'
                    }`}
                  >
                    {ch.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}

