import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  Crop,
  Monitor,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
} from 'lucide-react';
import { PROVIDER_META, SCREEN_QUICK_PROMPTS } from '../shared/constants';
import type { AppSettings, CaptureResult } from '../shared/types';
import { MarkdownText } from './MarkdownText';

interface Props {
  settings: AppSettings | null;
  hasApiKey: boolean;
  capturing: boolean;
  onGoToSettings: () => void;
}

export const ScreenAnalysisPage: React.FC<Props> = ({
  settings,
  hasApiKey,
  capturing,
  onGoToSettings,
}) => {
  const [capture, setCapture] = useState<CaptureResult | null>(null);
  const [question, setQuestion] = useState('What is happening on my screen?');
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [reqId, setReqId] = useState<string | null>(null);
  const reqIdRef = useRef<string | null>(null);

  useEffect(() => {
    void window.companionAPI.consumePendingRegionCapture().then((pending) => {
      if (pending) {
        setCapture(pending);
        setAnswer('');
        setError(null);
      }
    });
    const unsubRegion = window.companionAPI.onRegionCaptured((res) => {
      setCapture(res);
      setAnswer('');
      setError(null);
      void window.companionAPI.consumePendingRegionCapture();
    });
    const unsubStream = window.companionAPI.onStreamEvent((evt) => {
      if (evt.requestId !== reqIdRef.current) return;
      if (evt.type === 'delta' && evt.text) {
        setAnswer((prev) => prev + evt.text);
      } else if (evt.type === 'done') {
        reqIdRef.current = null;
        setReqId(null);
        setAnalyzing(false);
      } else if (evt.type === 'error') {
        reqIdRef.current = null;
        setReqId(null);
        setAnalyzing(false);
        setError(evt.error || 'Vision analysis failed.');
      }
    });
    return () => {
      unsubRegion();
      unsubStream();
    };
  }, []);

  const handleFullCapture = async () => {
    setError(null);
    setAnswer('');
    try {
      const res = await window.companionAPI.captureFullScreen();
      setCapture(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRegionCapture = async () => {
    setError(null);
    setAnswer('');
    await window.companionAPI.startRegionCapture();
  };

  const handleAnalyze = async () => {
    if (!capture || analyzing) return;
    setError(null);
    setAnswer('');

    const convs = await window.companionAPI.listConversations();
    const convId =
      convs[0]?.id ?? (await window.companionAPI.createConversation('Screen Analysis')).id;

    const newReqId = `screen-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    reqIdRef.current = newReqId;
    setReqId(newReqId);
    setAnalyzing(true);

    const res = await window.companionAPI.sendChat({
      requestId: newReqId,
      conversationId: convId,
      text: question.trim() || 'What is happening on my screen?',
      imageDataUrl: capture.dataUrl,
      isScreenAnalysis: true,
    });

    if (!res.ok) {
      reqIdRef.current = null;
      setReqId(null);
      setAnalyzing(false);
      setError(res.error || 'Failed to analyze screenshot.');
    }
  };

  const handleAbort = () => {
    if (reqId) {
      void window.companionAPI.abortChat(reqId);
      reqIdRef.current = null;
      setReqId(null);
      setAnalyzing(false);
    }
  };

  const activeModel =
    settings?.useSeparateVisionModel && settings.visionModel
      ? settings.visionModel
      : settings?.chatModel;

  return (
    <div className="page-scroll">
      <div className="page-header">
        <div>
          <h1 className="page-title">Screen Intelligence</h1>
          <p className="page-desc">
            Manual capture only. Screenshots stay in memory, require your confirmation, and are never
            saved to disk.
          </p>
        </div>
        {capturing && (
          <span className="panel-capture-badge">
            <Camera size={12} /> Capturing…
          </span>
        )}
      </div>

      {!hasApiKey && (
        <div className="banner warn">
          <div className="row">
            <AlertCircle size={15} />
            <span>
              Configure your <strong>{settings ? PROVIDER_META[settings.provider].shortName : 'AI'}</strong>{' '}
              API key in Settings to analyze screenshots.
            </span>
          </div>
          <button className="btn btn-primary btn-sm" onClick={onGoToSettings}>
            <Settings size={12} /> Settings
          </button>
        </div>
      )}

      <div className="grid-2">
        <button className="card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => void handleFullCapture()}>
          <div className="card-title">
            <Monitor size={16} /> Entire Screen
          </div>
          <p className="metric-sub">
            Captures your active display after hiding companion windows briefly.
          </p>
        </button>

        <button className="card" style={{ textAlign: 'left', cursor: 'pointer' }} onClick={() => void handleRegionCapture()}>
          <div className="card-title">
            <Crop size={16} /> Selected Screen Area
          </div>
          <p className="metric-sub">
            Drag a rectangle over code, an error dialog, or a website region. Shortcut: Ctrl+Shift+S.
          </p>
        </button>
      </div>

      {capture && (
        <div className="card">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <div className="card-title">
              <ShieldCheck size={15} />
              Preview Ready ({capture.mode === 'full' ? 'Entire Screen' : 'Selected Area'} ·{' '}
              {capture.width}×{capture.height})
            </div>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setCapture(null);
                setAnswer('');
                setError(null);
              }}
            >
              <Trash2 size={12} /> Discard
            </button>
          </div>

          <div className="screen-preview-box">
            <img src={capture.dataUrl} alt="Captured screen preview" />
          </div>

          <div className="field">
            <label className="field-label">
              What should {settings?.companionName ?? 'Mochi'} look for? (Model: {activeModel})
            </label>
            <textarea
              className="textarea"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Explain this error, summarize this screen, or ask what to do next…"
            />
          </div>

          <div className="row-wrap">
            {SCREEN_QUICK_PROMPTS.map((q) => (
              <button key={q} className="chip" onClick={() => setQuestion(q)}>
                {q}
              </button>
            ))}
          </div>

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            {analyzing ? (
              <button className="btn btn-danger" onClick={handleAbort}>
                <Square size={14} /> Stop Analysis
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => void handleAnalyze()}>
                <Send size={14} /> Confirm &amp; Analyze Screenshot
              </button>
            )}
          </div>
        </div>
      )}

      {error && <div className="banner error">{error}</div>}

      {(answer || analyzing) && (
        <div className="card" style={{ userSelect: 'text' }}>
          <div className="card-title">
            {settings?.companionName ?? 'Mochi'}&apos;s Analysis
          </div>
          {answer ? (
            <MarkdownText text={answer} />
          ) : (
            <div className="typing-dots">
              <span />
              <span />
              <span />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
