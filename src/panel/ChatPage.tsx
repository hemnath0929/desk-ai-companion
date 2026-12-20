import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Send,
  Settings,
  Square,
  Trash2,
} from 'lucide-react';
import { CHAT_QUICK_PROMPTS, PROVIDER_META } from '../shared/constants';
import type { AppSettings, ChatMessage, Conversation } from '../shared/types';
import { MarkdownText } from './MarkdownText';

interface Props {
  settings: AppSettings | null;
  hasApiKey: boolean;
  initialPrompt?: string;
  onConsumedInitialPrompt: () => void;
  onGoToSettings: () => void;
}

export const ChatPage: React.FC<Props> = ({
  settings,
  hasApiKey,
  initialPrompt,
  onConsumedInitialPrompt,
  onGoToSettings,
}) => {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streamingText, setStreamingText] = useState('');
  const [streamingReqId, setStreamingReqId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const endRef = useRef<HTMLDivElement | null>(null);
  const activeReqRef = useRef<string | null>(null);

  const loadConversations = async (selectId?: number) => {
    const list = await window.companionAPI.listConversations();
    setConversations(list);
    const chosen = selectId ?? activeConvId ?? list[0]?.id ?? null;
    if (chosen) {
      setActiveConvId(chosen);
      const msgs = await window.companionAPI.getMessages(chosen);
      setMessages(msgs);
    }
  };

  useEffect(() => {
    void loadConversations();
    const unsub = window.companionAPI.onStreamEvent((evt) => {
      if (evt.requestId !== activeReqRef.current) return;
      if (evt.type === 'delta' && evt.text) {
        setStreamingText((prev) => prev + evt.text);
      } else if (evt.type === 'done') {
        activeReqRef.current = null;
        setStreamingReqId(null);
        setStreamingText('');
        void loadConversations(evt.conversationId);
      } else if (evt.type === 'error') {
        activeReqRef.current = null;
        setStreamingReqId(null);
        setStreamingText('');
        setError(evt.error || 'Request failed.');
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || streamingReqId) return;

    let convId = activeConvId;
    if (!convId) {
      const created = await window.companionAPI.createConversation('New Chat');
      convId = created.id;
      setActiveConvId(convId);
    }

    setError(null);
    setLastFailedPrompt(null);
    if (!textOverride) setInput('');

    // Optimistic user bubble
    const tempUser: ChatMessage = {
      id: Date.now(),
      conversationId: convId,
      role: 'user',
      content: text,
      hasImage: false,
      createdAt: Date.now(),
    };
    setMessages((prev) => [...prev, tempUser]);

    const requestId = `chat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    activeReqRef.current = requestId;
    setStreamingReqId(requestId);
    setStreamingText('');

    const res = await window.companionAPI.sendChat({
      requestId,
      conversationId: convId,
      text,
    });

    if (!res.ok) {
      setLastFailedPrompt(text);
      setError(res.error || 'Failed to get AI response.');
      activeReqRef.current = null;
      setStreamingReqId(null);
      setStreamingText('');
      await loadConversations(convId);
    }
  };

  useEffect(() => {
    if (initialPrompt && activeConvId !== null && !streamingReqId) {
      const p = initialPrompt;
      onConsumedInitialPrompt();
      void sendMessage(p);
    }
  }, [initialPrompt, activeConvId]);

  const handleStop = () => {
    if (streamingReqId) {
      void window.companionAPI.abortChat(streamingReqId);
      activeReqRef.current = null;
      setStreamingReqId(null);
      setStreamingText('');
    }
  };

  const handleNewChat = async () => {
    const conv = await window.companionAPI.createConversation('New Chat');
    await loadConversations(conv.id);
    setError(null);
  };

  const handleClearChat = async () => {
    if (!activeConvId) return;
    await window.companionAPI.clearConversation(activeConvId);
    setMessages([]);
    setError(null);
  };

  const handleDeleteConv = async () => {
    if (!activeConvId) return;
    await window.companionAPI.deleteConversation(activeConvId);
    setActiveConvId(null);
    const list = await window.companionAPI.listConversations();
    setConversations(list);
    if (list[0]) {
      setActiveConvId(list[0].id);
      setMessages(await window.companionAPI.getMessages(list[0].id));
    } else {
      setMessages([]);
    }
  };

  const providerLabel = settings ? PROVIDER_META[settings.provider].shortName : 'AI';

  return (
    <div className="chat-layout">
      <div className="chat-topbar">
        <div className="row" style={{ flex: 1, minWidth: 0 }}>
          <select
            className="select"
            style={{ maxWidth: 230, padding: '6px 10px', fontSize: 12 }}
            value={activeConvId ?? ''}
            onChange={async (e) => {
              const id = Number(e.target.value);
              setActiveConvId(id);
              setMessages(await window.companionAPI.getMessages(id));
              setError(null);
            }}
          >
            {conversations.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
          <button className="btn btn-secondary btn-sm" onClick={() => void handleNewChat()}>
            <Plus size={13} />
            New
          </button>
        </div>
        <div className="row">
          <button
            className="btn btn-secondary btn-sm"
            onClick={() => void handleClearChat()}
            title="Clear messages in this conversation"
          >
            <RotateCcw size={12} />
            Clear
          </button>
          <button
            className="btn btn-danger btn-sm"
            onClick={() => void handleDeleteConv()}
            title="Delete conversation"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>

      {!hasApiKey && (
        <div style={{ padding: '12px 16px 0' }}>
          <div className="banner warn">
            <div className="row">
              <AlertCircle size={15} />
              <span>
                Add your <strong>{providerLabel}</strong> API key in Settings to enable live AI chat.
                Offline animations, battery moods, and status monitoring already work!
              </span>
            </div>
            <button className="btn btn-primary btn-sm" onClick={onGoToSettings}>
              <Settings size={12} />
              Open Settings
            </button>
          </div>
        </div>
      )}

      <div className="chat-messages">
        {messages.length === 0 && !streamingReqId && (
          <div className="chat-empty">
            <div style={{ fontSize: 20, fontWeight: 600 }}>
              Hey! I&apos;m {settings?.companionName ?? 'Mochi'} 💗
            </div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>
              Ask me anything in English or Tanglish. I automatically keep track of relevant saved
              memories and react with live mood animations.
            </div>
            <div className="row-wrap" style={{ justifyContent: 'center', marginTop: 6 }}>
              {CHAT_QUICK_PROMPTS.map((q) => (
                <button key={q} className="chip" onClick={() => void sendMessage(q)}>
                  {q}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`msg-row ${m.role}`}>
            <div className="msg-bubble">
              {m.role === 'assistant' ? (
                <MarkdownText text={m.content} />
              ) : (
                <div>
                  {m.hasImage && (
                    <span
                      className="row"
                      style={{ gap: 4, fontSize: 11, opacity: 0.75, marginBottom: 4 }}
                    >
                      <ImageIcon size={11} /> Screenshot analyzed (not saved to disk)
                    </span>
                  )}
                  <div style={{ whiteSpace: 'pre-wrap' }}>{m.content}</div>
                </div>
              )}
            </div>
            <span className="msg-meta">
              {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              {m.role === 'assistant' && m.model ? ` · ${m.model}` : ''}
            </span>
          </div>
        ))}

        {streamingReqId && (
          <div className="msg-row assistant">
            <div className="msg-bubble">
              {streamingText ? (
                <MarkdownText text={streamingText} />
              ) : (
                <div className="typing-dots">
                  <span />
                  <span />
                  <span />
                </div>
              )}
            </div>
            <span className="msg-meta">Streaming…</span>
          </div>
        )}

        {error && (
          <div className="banner error">
            <span>{error}</span>
            {lastFailedPrompt && (
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => void sendMessage(lastFailedPrompt)}
              >
                <RotateCcw size={12} />
                Retry
              </button>
            )}
          </div>
        )}

        <div ref={endRef} />
      </div>

      <form
        className="chat-composer"
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage();
        }}
      >
        <textarea
          rows={1}
          placeholder={`Message ${settings?.companionName ?? 'Mochi'}… (Enter to send, Shift+Enter for new line)`}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendMessage();
            }
          }}
        />
        {streamingReqId ? (
          <button type="button" className="btn btn-danger" onClick={handleStop}>
            <Square size={14} />
            Stop
          </button>
        ) : (
          <button type="submit" className="btn btn-primary" disabled={!input.trim()}>
            <Send size={14} />
            Send
          </button>
        )}
      </form>
    </div>
  );
};
