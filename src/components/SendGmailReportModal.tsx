import {CheckCircle2, Film, Lock, Mail, Send, ShieldCheck, X} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import type {TeacherEmailReport} from '../types';
import {
  getGmailAccessToken,
  getGmailSignedInUser,
  googleSignInForGmail,
  initGmailAuth,
} from '../utils/gmailAuth';

interface SendGmailReportModalProps {
  open: boolean;
  classId: string;
  teacherToken: string;
  report: TeacherEmailReport | null;
  onClose: () => void;
  onSentSuccess: (updatedReport: TeacherEmailReport) => void;
}

export function SendGmailReportModal({
  open,
  classId,
  teacherToken,
  report,
  onClose,
  onSentSuccess,
}: SendGmailReportModalProps) {
  const [gmailToken, setGmailToken] = useState<string | null>(() => getGmailAccessToken());
  const [signedInEmail, setSignedInEmail] = useState<string | null>(
    () => getGmailSignedInUser()?.email ?? null,
  );
  const [isConnecting, setIsConnecting] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [errorText, setErrorText] = useState('');
  const [sentNotice, setSentNotice] = useState('');

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      (user, token) => {
        setGmailToken(token);
        setSignedInEmail(user.email);
      },
      () => {
        setGmailToken(null);
      },
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (open) {
      setErrorText('');
      setSentNotice('');
      setGmailToken(getGmailAccessToken());
      setSignedInEmail(getGmailSignedInUser()?.email ?? null);
    }
  }, [open]);

  const handleConfirmAndSend = async () => {
    if (!gmailToken) {
      setErrorText('Please sign in with Google first to send this report via Gmail.');
      return;
    }

    setErrorText('');
    setIsSending(true);
    try {
      const res = await fetch(`/api/classes/${encodeURIComponent(classId)}/send-gmail`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gmailToken}`,
          'X-Teacher-Token': teacherToken,
        },
        body: JSON.stringify({
          appOrigin: window.location.origin,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 401 && data?.needsReauth) {
          setGmailToken(null);
        }
        setErrorText(data?.error || 'Could not send email via Gmail. Please try again.');
        return;
      }

      if (data.report) {
        onSentSuccess(data.report);
      }
      setSentNotice(`Email sent to teacher address: ${report?.sentTo ?? ''}`);
    } catch {
      setErrorText('Network error while contacting Gmail. Please try again.');
    } finally {
      setIsSending(false);
    }
  };


  const autoSentRef = useRef<string | null>(null);

  // Auto-send: once the teacher has signed in with Google in this browser
  // session, the report is emailed automatically when this modal opens for
  // a new report. The manual Confirm button remains as a fallback/retry.
  useEffect(() => {
    if (!open || !report || !gmailToken || report.gmailSentAt) return;
    if (autoSentRef.current === report.id) return;
    autoSentRef.current = report.id;
    void handleConfirmAndSend();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, gmailToken, report?.id, report?.gmailSentAt]);

  if (!open || !report) return null;

  const handleGoogleConnect = async () => {
    setErrorText('');
    setIsConnecting(true);
    try {
      const result = await googleSignInForGmail();
      setGmailToken(result.accessToken);
      setSignedInEmail(result.user.email);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sign-In was cancelled or blocked.';
      setErrorText(msg);
    } finally {
      setIsConnecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="gmail-send-confirm-title"
    >
      <div className="frame sf-frame-sky w-full max-w-lg">
        <div className="screen overflow-hidden bg-white dark:bg-slate-900">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-sky-50 via-white to-indigo-50/70 px-5 py-4 dark:border-slate-700 dark:from-sky-950/40 dark:via-slate-900 dark:to-indigo-950/20">
          <div className="flex items-center gap-2">
            <Mail className="h-5 w-5 text-sky-600 dark:text-sky-400" />
            <h3
              id="gmail-send-confirm-title"
              className="font-display text-base font-bold text-sky-950 dark:text-sky-100"
            >
              Confirm Send to Teacher Email
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close confirmation modal"
            className="sf-btn-neo flex h-8 w-8 items-center justify-center bg-white text-slate-600 hover:bg-rose-100 hover:text-rose-800 dark:bg-slate-800 dark:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5 text-xs">
          <div className="sf-double-emerald bg-emerald-50/70 p-3 dark:bg-emerald-950/30">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-800 dark:text-emerald-300">
              <Lock className="h-3.5 w-3.5 shrink-0" />
              <span>Teacher-Only Delivery</span>
            </div>
            <p className="mt-1 text-slate-700 dark:text-slate-300">
              This report is sent exclusively to the teacher email{' '}
              <strong className="font-semibold text-slate-900 dark:text-white">
                {report.sentTo}
              </strong>
              . Students never receive or view this report.
            </p>
          </div>

          <div className="space-y-2 rounded-2xl border border-sky-200 bg-slate-50 p-3.5 shadow-sm dark:border-slate-700 dark:bg-slate-950">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Recipient (Locked)</span>
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {report.sentTo}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">Subject</span>
              <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                {report.subject}
              </span>
            </div>
            <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
              <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Film className="h-3.5 w-3.5 text-[#0B6BA8]" />
                <span>Included Class &amp; Video Details</span>
              </div>
              <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                <li>
                  · <strong>Attendance:</strong> Complete Present &amp; Absent list ({report.presentCount} Present /{' '}
                  {report.absentCount} Absent)
                </li>
                <li>
                  · <strong>Session Duration:</strong> {report.durationLabel ?? '—'}
                </li>
                <li>
                  · <strong>Recorded Session Video:</strong>{' '}
                  {report.recordingFileName
                    ? 'Attached to the email + download link in the report'
                    : 'No recording uploaded for this class (use Record in the meeting)'}{' '}
                  + Live Cameras &amp; Screen-Share History ({report.videoActivityCount ?? 0} broadcast
                  {(report.videoActivityCount ?? 0) === 1 ? '' : 's'})
                </li>
                <li>
                  · <strong>Comment Box &amp; Doubts:</strong> Complete Comment Box transcript &amp; sender names ({report.chatMessageCount}{' '}
                  messages, {report.doubtCount ?? 0} doubts)
                </li>
              </ul>
            </div>
          </div>

          {!gmailToken ? (
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-3.5 text-center dark:border-slate-700 dark:bg-slate-950">
              <p className="text-slate-600 dark:text-slate-300">
                Sign in with Google to authorize Gmail delivery ONLY to{' '}
                <span className="font-semibold">{report.sentTo}</span>:
              </p>
              <button
                type="button"
                onClick={handleGoogleConnect}
                disabled={isConnecting}
                className="sf-btn-neo mx-auto inline-flex min-h-[42px] items-center gap-2.5 bg-white px-4 py-2 text-sm font-bold text-[#1F1F1F] hover:bg-sky-50 disabled:opacity-60"
              >
                <svg
                  className="h-[18px] w-[18px] shrink-0"
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{isConnecting ? 'Connecting Google...' : 'Sign in with Google'}</span>
              </button>
            </div>
          ) : (
            <div className="sf-double-sky flex items-center justify-between bg-sky-50/70 px-3 py-2 text-sky-900 dark:bg-sky-950/30 dark:text-sky-200">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                <span>Gmail connected{signedInEmail ? ` (${signedInEmail})` : ''}</span>
              </span>
              <button
                type="button"
                onClick={handleGoogleConnect}
                className="font-semibold text-[#0B6BA8] underline underline-offset-2 dark:text-sky-400"
              >
                Switch Account
              </button>
            </div>
          )}

          {gmailToken && !sentNotice && (
            <p className="text-[11px] leading-snug text-slate-500 dark:text-slate-400">
              You are signed in with Google, so this report will be emailed <strong>automatically</strong> now.
              For future classes, sign in once per browser session here and every report will send automatically
              on class end.
            </p>
          )}

          {errorText && (
            <div className="rounded-xl border-2 border-red-500/70 bg-red-50 px-3 py-2 font-semibold text-red-700 dark:border-red-500 dark:bg-red-950/40 dark:text-red-300">
              {errorText}
            </div>
          )}

          {sentNotice && (
            <div className="sf-double-emerald flex items-center gap-2 bg-emerald-50 px-3 py-2.5 font-semibold text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{sentNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-3 dark:border-slate-700">
            <button
              type="button"
              onClick={onClose}
              className="sf-btn-neo min-h-[38px] bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {sentNotice ? 'Close' : 'Cancel'}
            </button>
            {!sentNotice && (
              <button
                type="button"
                onClick={handleConfirmAndSend}
                disabled={!gmailToken || isSending}
                className="sf-btn-neo inline-flex min-h-[38px] items-center gap-1.5 bg-[#0B6BA8] px-4 py-2 text-xs font-bold text-white hover:bg-[#09598C] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{isSending ? 'Sending via Gmail...' : `Confirm & Send ONLY to ${report.sentTo}`}</span>
              </button>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}

