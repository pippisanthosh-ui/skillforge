import {Check, Copy, ExternalLink, Globe, Search, Smartphone, X} from 'lucide-react';
import {useState} from 'react';

interface PlayStoreGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export function PlayStoreGuideModal({open, onClose}: PlayStoreGuideModalProps) {
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedSite, setCopiedSite] = useState(false);

  if (!open) {
    return null;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const manifestUrl = `${origin}/manifest.webmanifest`;
  const assetLinksUrl = `${origin}/.well-known/assetlinks.json`;
  const sitemapUrl = `${origin}/sitemap.xml`;
  const bubblewrapCmd = `npx @bubblewrap/cli init --manifest="${manifestUrl}" && npx @bubblewrap/cli build`;

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(bubblewrapCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 2000);
    } catch {
      setCopiedCmd(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(origin);
      setCopiedSite(true);
      window.setTimeout(() => setCopiedSite(false), 2000);
    } catch {
      setCopiedSite(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs">
      <div className="frame sf-frame-emerald w-full max-w-xl">
        <div className="screen max-h-[90vh] overflow-y-auto bg-white p-6 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <Globe className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            <h3 className="font-display text-lg font-bold text-emerald-950 dark:text-emerald-100">
              Publish to Google Search &amp; Google Play Store
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Google and Play Store guide"
            className="sf-btn-neo flex h-8 w-8 items-center justify-center bg-white text-slate-600 hover:bg-rose-100 hover:text-rose-800 dark:bg-slate-800 dark:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          <div className="sf-double-pink bg-rose-50/70 p-3.5 dark:bg-slate-950">
            <div className="flex items-center gap-1.5 font-bold text-rose-950 dark:text-rose-200">
              <Search className="h-4 w-4 text-rose-600" />
              <span>Part A — Appear in the Google Search Bar (Google Search Console)</span>
            </div>
            <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-slate-700 dark:text-slate-300">
              <li>
                First click <strong>Publish</strong> in AI Studio so your public{' '}
                <code className="font-mono">ais-pre-...run.app</code> HTTPS URL (or your custom
                domain) is live without login prompts.
              </li>
              <li>
                Open <strong>Google Search Console</strong>, add your published URL, and verify
                ownership (via Google Analytics/HTML tag or your custom domain DNS).
              </li>
              <li>
                Submit your built-in sitemap URL:{' '}
                <span className="font-mono break-all text-sky-800 dark:text-sky-300">
                  {sitemapUrl}
                </span>{' '}
                and click <strong>Request Indexing</strong> so Google indexes SkillForge when
                people search in the Google search bar.
              </li>
            </ol>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyUrl}
                className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-rose-100 dark:bg-slate-900 dark:text-slate-200"
              >
                {copiedSite ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedSite ? 'Copied App URL' : 'Copy Current URL'}</span>
              </button>
              <a
                href="https://search.google.com/search-console/welcome"
                target="_blank"
                rel="noreferrer"
                className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-[#880E2D] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#6E0B24]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Google Search Console</span>
              </a>
            </div>
          </div>

          <div className="sf-double-sky bg-sky-50/60 p-3.5 dark:bg-slate-950">
            <div className="flex items-center gap-1.5 font-bold text-sky-900 dark:text-sky-200">
              <Smartphone className="h-4 w-4 text-sky-600" />
              <span>Part B — Publish Android App on Google Play Store (TWA)</span>
            </div>
            <p className="mt-1">
              SkillForge includes PWA icons, Web App Manifest, and{' '}
              <code className="font-mono">assetlinks.json</code>. After publishing your web URL,
              package the <code className="font-mono">.aab</code> bundle using Bubblewrap or
              PWABuilder:
            </p>
            <div className="mt-2 rounded-xl border border-slate-300 bg-white p-2.5 font-mono text-[11px] break-all text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
              {bubblewrapCmd}
            </div>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleCopyCommand}
                className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-[#0B6BA8] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#09598C]"
              >
                {copiedCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedCmd ? 'Copied Command' : 'Copy Bubblewrap Command'}</span>
              </button>
              <a
                href="https://www.pwabuilder.com/"
                target="_blank"
                rel="noreferrer"
                className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open PWABuilder</span>
              </a>
              <a
                href="https://play.google.com/console"
                target="_blank"
                rel="noreferrer"
                className="sf-btn-neo inline-flex min-h-[34px] items-center gap-1.5 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Open Play Console</span>
              </a>
            </div>
          </div>

          <div className="sf-double-violet bg-indigo-50/50 p-3.5 dark:bg-slate-950">
            <div className="font-semibold text-indigo-900 dark:text-indigo-200">
              Verify Android App Links &amp; Upload .aab
            </div>
            <p className="mt-1">
              Set <code className="font-mono">ANDROID_PACKAGE_NAME</code> and{' '}
              <code className="font-mono">ANDROID_SHA256_FINGERPRINT</code> in your server
              environment so{' '}
              <span className="font-mono break-all text-slate-700 dark:text-slate-200">
                {assetLinksUrl}
              </span>{' '}
              verifies your Play Store signing key.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="sf-btn-neo mt-5 min-h-[40px] w-full bg-[#880E2D] px-4 py-2 text-xs font-bold text-white hover:bg-[#6E0B24]"
        >
          Done
        </button>
        </div>
      </div>
    </div>
  );
}

