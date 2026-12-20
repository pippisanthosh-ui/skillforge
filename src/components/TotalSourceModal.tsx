import {useEffect, useMemo, useState} from 'react';
import {Check, Code2, Copy, Download, FileText, Search, X} from 'lucide-react';

interface SourceFileEntry {
  path: string;
  lines: number;
  sizeBytes: number;
  content: string;
}

interface ProjectSourceBundle {
  totalFiles: number;
  totalLines: number;
  files: SourceFileEntry[];
  combinedText: string;
}

interface TotalSourceModalProps {
  open: boolean;
  onClose: () => void;
  onDownloadZip: () => void;
  isDownloadingZip: boolean;
}

export function TotalSourceModal({
  open,
  onClose,
  onDownloadZip,
  isDownloadingZip,
}: TotalSourceModalProps) {
  const [bundle, setBundle] = useState<ProjectSourceBundle | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [selectedFile, setSelectedFile] = useState<string>('__ALL__');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setIsLoading(true);
    setError('');

    fetch('/api/project-source')
      .then(async (res) => {
        if (!res.ok) throw new Error('Could not load source code');
        return (await res.json()) as ProjectSourceBundle;
      })
      .then((data) => {
        if (!cancelled) {
          setBundle(data);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError('Could not load the project source code. Please try again.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open]);

  const filteredFiles = useMemo(() => {
    if (!bundle) return [];
    const q = search.trim().toLowerCase();
    if (!q) return bundle.files;
    return bundle.files.filter(
      (f) => f.path.toLowerCase().includes(q) || f.content.toLowerCase().includes(q),
    );
  }, [bundle, search]);

  const activeSourceText = useMemo(() => {
    if (!bundle) return '';
    if (selectedFile === '__ALL__') {
      if (!search.trim()) return bundle.combinedText;
      return filteredFiles
        .map(
          (f) =>
            `${'='.repeat(72)}\nFILE: ${f.path} (${f.lines} lines)\n${'='.repeat(72)}\n${f.content}`,
        )
        .join('\n\n');
    }
    const found = bundle.files.find((f) => f.path === selectedFile);
    return found ? found.content : '';
  }, [bundle, selectedFile, search, filteredFiles]);

  if (!open) return null;

  const handleCopySource = async () => {
    if (!activeSourceText) return;
    try {
      await navigator.clipboard.writeText(activeSourceText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleDownloadSingleTxt = () => {
    if (!bundle) return;
    const blob = new Blob([activeSourceText || bundle.combinedText], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download =
      selectedFile === '__ALL__'
        ? 'skillforge-total-source.txt'
        : selectedFile.split('/').pop() || 'source.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 backdrop-blur-xs sm:p-5">
      <div className="frame sf-frame-indigo w-full max-w-5xl">
        <div className="screen flex max-h-[92vh] flex-col overflow-hidden bg-white dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-indigo-50 via-white to-sky-50 px-5 py-4 dark:border-slate-700 dark:from-indigo-950/60 dark:via-slate-900 dark:to-sky-950/40">
            <div className="flex items-center gap-2.5">
              <Code2 className="h-5 w-5 text-indigo-700 dark:text-indigo-400" />
              <div>
                <h3 className="font-display text-lg font-bold text-indigo-950 dark:text-indigo-100">
                  Total App Source — Single Panel
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {bundle
                    ? `${bundle.totalFiles} source files · ${bundle.totalLines.toLocaleString()} total lines combined in one panel`
                    : 'Loading full source code bundle...'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopySource}
                disabled={!activeSourceText}
                className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09598C] disabled:opacity-50"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied!' : 'Copy All Source'}</span>
              </button>

              <button
                type="button"
                onClick={handleDownloadSingleTxt}
                disabled={!bundle}
                className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Download Single File (.txt)</span>
              </button>

              <button
                type="button"
                onClick={onDownloadZip}
                disabled={isDownloadingZip}
                className="sf-btn-neo inline-flex min-h-[36px] items-center gap-1.5 bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-950 hover:bg-teal-100 disabled:opacity-50 dark:bg-teal-950/60 dark:text-teal-200"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isDownloadingZip ? 'Packaging...' : 'Download .zip'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close total source panel"
                className="sf-btn-neo flex h-9 w-9 items-center justify-center bg-white text-slate-600 hover:bg-rose-100 hover:text-rose-800 dark:bg-slate-800 dark:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by file name or code keyword..."
                aria-label="Filter project source files"
                className="sf-input-ring min-h-[36px] w-full bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <select
              value={selectedFile}
              onChange={(e) => setSelectedFile(e.target.value)}
              aria-label="Select source view"
              className="sf-input-ring min-h-[36px] max-w-full bg-white px-3 py-1.5 font-mono text-xs font-semibold text-slate-800 focus:outline-none dark:bg-slate-900 dark:text-slate-100 sm:max-w-[320px]"
            >
              <option value="__ALL__">
                All Files Combined ({filteredFiles.length} files)
              </option>
              {filteredFiles.map((f) => (
                <option key={f.path} value={f.path}>
                  {f.path} ({f.lines} lines)
                </option>
              ))}
            </select>
          </div>

          <div className="min-h-0 flex-1 overflow-auto bg-slate-950 p-4 font-mono text-[12px] leading-relaxed text-slate-100">
            {isLoading ? (
              <div className="py-12 text-center text-xs text-slate-400">
                Loading complete app source code...
              </div>
            ) : error ? (
              <div className="py-12 text-center text-xs font-semibold text-rose-400">{error}</div>
            ) : (
              <pre className="whitespace-pre-wrap break-words">{activeSourceText}</pre>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

