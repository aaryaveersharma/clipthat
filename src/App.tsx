import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Download, ShieldAlert, Trash2, Upload, Link2, CheckCircle2 } from 'lucide-react';
import type { AdminHealthResponse, LiveJobStatus } from './shared/types.ts';

type ViewMode = 'generator' | 'limits';
type InputMode = 'youtube' | 'upload';

export default function App() {
  const [view, setView] = useState<ViewMode>('generator');
  const [inputMode, setInputMode] = useState<InputMode>('youtube');
  const [youtubeUrl, setYoutubeUrl] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [popupError, setPopupError] = useState<string | null>(null);
  const [job, setJob] = useState<LiveJobStatus | null>(null);
  const [adminHealth, setAdminHealth] = useState<AdminHealthResponse | null>(null);
  const [countdown, setCountdown] = useState<number>(600);
  const pollRef = useRef<number | null>(null);

  const loadHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health/admin');
      if (res.ok) {
        setAdminHealth((await res.json()) as AdminHealthResponse);
      }
    } catch {
      // Ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    if (!job || job.stage !== 'ready') return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [job]);

  const stopPolling = () => {
    if (pollRef.current !== null) {
      window.clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  useEffect(() => () => stopPolling(), []);

  const beginPolling = (jobId: string) => {
    stopPolling();
    const poll = async () => {
      try {
        const res = await fetch(`/api/jobs/${encodeURIComponent(jobId)}`);
        const data = await res.json();
        if (!res.ok) {
          stopPolling();
          setPopupError(data.detail || 'Live session expired.');
          return;
        }
        const status = data as LiveJobStatus;
        setJob(status);
        if (status.stage === 'failed') {
          stopPolling();
          setPopupError(status.error || status.message || 'Pipeline failed.');
        } else if (status.stage === 'wiped') {
          stopPolling();
        } else if (status.stage === 'ready') {
          stopPolling();
          setCountdown(status.self_destruct_remaining_sec ?? 600);
        }
      } catch {
        // Keep polling
      }
    };
    void poll();
    pollRef.current = window.setInterval(() => void poll(), 3500);
  };

  const handleYoutubeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!youtubeUrl.trim() || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/jobs/youtube', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ youtube_url: youtubeUrl.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setPopupError(data.detail || 'Failed to launch Fargate job.');
        return;
      }
      setJob({
        job_id: data.job_id,
        stage: data.stage,
        message: 'Provisioning ARM64 AWS Fargate container...',
      });
      beginPolling(data.job_id);
    } catch {
      setPopupError('Network error while starting job.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile || submitting) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('file', selectedFile);
      const res = await fetch('/api/jobs/upload', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) {
        setPopupError(data.detail || 'Direct upload requires the Python FastAPI server (api.py) on Render.');
        return;
      }
      setJob({
        job_id: data.job_id,
        stage: data.stage,
        message: 'Processing uploaded video...',
      });
      beginPolling(data.job_id);
    } catch {
      setPopupError('Direct upload failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWipeNow = async () => {
    if (!job) return;
    await fetch(`/api/jobs/${encodeURIComponent(job.job_id)}/wipe`, { method: 'POST' });
    stopPolling();
    setJob({
      job_id: job.job_id,
      stage: 'wiped',
      message: 'Session wiped and Fargate container stopped.',
      wiped: true,
    });
  };

  const mins = Math.floor(countdown / 60);
  const secs = countdown % 60;

  return (
    <div className="min-h-screen bg-[#090c12] text-slate-100 flex flex-col">
      <header className="h-16 px-7 border-b border-slate-800/90 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          ClipForge
        </span>

        <nav className="hidden sm:flex items-center gap-6 text-sm text-slate-400">
          <button
            type="button"
            onClick={() => setView('generator')}
            className={`py-1 border-b transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              view === 'generator'
                ? 'text-slate-100 border-amber-500'
                : 'border-transparent hover:text-slate-200'
            }`}
          >
            Live Generator
          </button>
          <button
            type="button"
            onClick={() => {
              setView('limits');
              void loadHealth();
            }}
            className={`py-1 border-b transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              view === 'limits'
                ? 'text-slate-100 border-amber-500'
                : 'border-transparent hover:text-slate-200'
            }`}
          >
            Credit &amp; Safety Limits
          </button>
        </nav>

        <button
          type="button"
          onClick={() => {
            setView(view === 'limits' ? 'generator' : 'limits');
            void loadHealth();
          }}
          className="px-3.5 py-2 rounded-lg border border-slate-800 bg-[#101521] hover:border-slate-700 text-xs font-semibold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {view === 'limits' ? 'Back to Generator' : 'System Limits'}
        </button>
      </header>

      <main className="flex-1 w-full max-w-[1120px] mx-auto px-6 py-8 space-y-6">
        {view === 'generator' && (
          <>
            <section className="border border-slate-800/90 bg-[#101521] rounded-xl p-7 space-y-5">
              <div>
                <h1 className="font-display text-2xl lg:text-3xl font-semibold tracking-tight text-slate-100 text-balance">
                  Live YouTube Shorts Generator
                </h1>
                <p className="mt-2 text-sm text-slate-400 max-w-2xl leading-relaxed">
                  Ephemeral ARM64 Fargate processing with pre-cached faster-whisper subtitles,
                  Amazon Bedrock Nova Lite hook selection, and 1080×1920 vertical rendering. Zero
                  cloud storage and zero history.
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-[#090c12] border border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setInputMode('youtube')}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    inputMode === 'youtube'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>YouTube Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => setInputMode('upload')}
                  className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    inputMode === 'upload'
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Direct MP4 / MOV Upload</span>
                </button>
              </div>

              {inputMode === 'youtube' ? (
                <form onSubmit={handleYoutubeSubmit} className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="url"
                    required
                    value={youtubeUrl}
                    onChange={(e) => setYoutubeUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="flex-1 min-w-0 bg-[#090c12] border border-slate-700 rounded-lg px-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !youtubeUrl.trim()}
                    className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold text-sm whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {submitting ? 'Starting...' : 'Generate Shorts'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleUploadSubmit} className="flex flex-col sm:flex-row gap-3">
                  <input
                    type="file"
                    accept=".mp4,.mov,video/mp4,video/quicktime"
                    required
                    onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                    className="flex-1 min-w-0 bg-[#090c12] border border-slate-700 rounded-lg px-4 py-2 text-sm text-slate-200"
                  />
                  <button
                    type="submit"
                    disabled={submitting || !selectedFile}
                    className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-45 text-slate-950 font-semibold text-sm whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {submitting ? 'Uploading...' : 'Upload & Generate'}
                  </button>
                </form>
              )}

              <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-400">
                <span>Max length: 30 minutes</span>
                <span aria-hidden="true">·</span>
                <span>Up to 5 vertical 9:16 Shorts (30–59s)</span>
                <span aria-hidden="true">·</span>
                <span>Auto-deleted after download or 10 min</span>
              </div>

              {adminHealth && adminHealth.missing_env_vars.length > 0 && (
                <div className="p-3.5 rounded-lg border border-amber-500/30 bg-amber-950/20 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Render environment variables required:{' '}
                    <span className="font-mono text-amber-300">
                      {adminHealth.missing_env_vars.join(', ')}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setView('limits')}
                    className="underline text-amber-400 hover:text-amber-300 font-medium cursor-pointer"
                  >
                    View Circuit Breaker &amp; Config
                  </button>
                </div>
              )}
            </section>

            {job && (
              <section className="border border-slate-800/90 bg-[#101521] rounded-xl p-7 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="font-mono text-xs text-amber-400 uppercase">{job.stage}</div>
                    <h2 className="mt-1 font-display text-xl font-semibold text-slate-100">
                      {job.message}
                    </h2>
                  </div>

                  {job.stage === 'ready' && (
                    <div className="font-mono tabular-nums text-xs text-slate-300">
                      Auto-delete in {mins}:{String(secs).padStart(2, '0')}
                    </div>
                  )}
                </div>

                {job.stage === 'ready' && (
                  <>
                    <div className="p-3.5 rounded-lg border border-amber-500/35 bg-amber-950/20 text-xs text-amber-200">
                      Live session only — past generations are not saved. Download your Shorts now
                      before leaving.
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <a
                        href={`/api/jobs/${encodeURIComponent(job.job_id)}/download/zip`}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-sm font-semibold whitespace-nowrap"
                      >
                        <Download className="w-4 h-4" />
                        <span>Download Shorts (ZIP)</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleWipeNow()}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-700 bg-[#090c12] hover:border-slate-600 text-xs font-semibold text-slate-200 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Session Now</span>
                      </button>
                      {job.cost_audit && (
                        <span className="font-mono tabular-nums text-xs text-slate-400">
                          Est. run cost: ${job.cost_audit.total_usd.toFixed(5)} (
                          {job.cost_audit.fargate_runtime_sec}s Fargate)
                        </span>
                      )}
                    </div>

                    {job.clips && job.clips.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-2">
                        {job.clips.map((clip) => (
                          <div
                            key={clip.index}
                            className="border border-slate-800 bg-[#090c12] rounded-lg p-4 flex flex-col justify-between gap-4"
                          >
                            <div>
                              <div className="font-mono tabular-nums text-[11px] text-slate-400">
                                Short {clip.index} · {Math.round(clip.duration_sec)}s
                              </div>
                              <div className="mt-1.5 text-sm font-semibold text-slate-100 leading-snug">
                                {clip.title}
                              </div>
                              <div className="mt-1.5 text-xs text-slate-400 leading-relaxed">
                                {clip.hook}
                              </div>
                            </div>

                            <a
                              href={`/api/jobs/${encodeURIComponent(job.job_id)}/download/clip/${clip.index}`}
                              download={clip.filename}
                              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-700 bg-[#101521] hover:border-slate-600 text-xs font-semibold text-slate-200 whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download Short {clip.index}</span>
                            </a>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </section>
            )}
          </>
        )}

        {view === 'limits' && (
          <section className="border border-slate-800/90 bg-[#101521] rounded-xl p-7 space-y-5">
            <div>
              <h2 className="font-display text-xl font-semibold text-slate-100">
                Credit Safety Circuit Breaker &amp; Cost Audit
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Enforced before every job via safety_guard.py. Zero S3, zero Amazon Transcribe, zero
                NAT Gateway, zero database.
              </p>
            </div>

            {adminHealth ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <tbody className="divide-y divide-slate-800">
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">AWS Region</td>
                      <td className="py-3 font-mono text-slate-200">{adminHealth.region}</td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">Monthly Jobs (UTC)</td>
                      <td className="py-3 font-mono tabular-nums text-slate-200">
                        {adminHealth.safety_guard.monthly_jobs} /{' '}
                        {adminHealth.safety_guard.max_monthly_jobs}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">Concurrent Fargate Tasks</td>
                      <td className="py-3 font-mono tabular-nums text-slate-200">
                        {adminHealth.safety_guard.active_fargate_tasks} /{' '}
                        {adminHealth.safety_guard.max_concurrent_tasks}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">Free /tmp Disk Space</td>
                      <td className="py-3 font-mono tabular-nums text-slate-200">
                        {adminHealth.safety_guard.tmp_free_gb} GB (min{' '}
                        {adminHealth.safety_guard.min_required_free_gb} GB)
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">YouTube Cookies (YT_COOKIES_B64)</td>
                      <td className="py-3 font-mono text-slate-200">
                        {adminHealth.cookies_configured ? (
                          <span className="inline-flex items-center gap-1.5 text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Configured
                          </span>
                        ) : (
                          'Not set'
                        )}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">Target Cost Cap (30-min video)</td>
                      <td className="py-3 font-mono tabular-nums text-slate-200">
                        ${adminHealth.cost_audit.target_usd_per_30m_video}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-3 pr-4 text-slate-400">Missing Env Vars</td>
                      <td className="py-3 font-mono text-amber-300">
                        {adminHealth.missing_env_vars.length > 0
                          ? adminHealth.missing_env_vars.join(', ')
                          : 'None — Ready'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-sm text-slate-400 flex items-center gap-2">
                <AlertCircle className="w-4 h-4" />
                <span>Loading safety circuit breaker metrics...</span>
              </div>
            )}
          </section>
        )}
      </main>

      {popupError && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-5"
        >
          <div className="max-w-md w-full rounded-xl border border-red-500/40 bg-[#101521] p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-red-300">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h3 className="font-display text-lg font-semibold">Pipeline Halted</h3>
            </div>
            <p className="text-sm text-slate-200 leading-relaxed">{popupError}</p>
            <button
              type="button"
              onClick={() => setPopupError(null)}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
