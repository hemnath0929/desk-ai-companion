export type AIProviderId = 'gemini' | 'openai' | 'anthropic' | 'custom';

export type AxolotlSkinId = 'lucy' | 'blue' | 'cyan' | 'gold' | 'wild';

export type AnimationState =
  | 'IDLE'
  | 'SLEEPING'
  | 'HAPPY'
  | 'THINKING'
  | 'SAD'
  | 'MILD_SAD'
  | 'VERY_SAD'
  | 'TALKING'
  | 'CURIOUS'
  | 'CLICK_REACTION'
  | 'EMOTE_SPIN'
  | 'EMOTE_WAVE'
  | 'EMOTE_FLIP'
  | 'EMOTE_BOOP'
  | 'CHARGING'
  | 'CELEBRATION';

export type BatteryMoodLabel =
  | 'HAPPY'
  | 'NEUTRAL'
  | 'MILD_SAD'
  | 'SAD'
  | 'VERY_SAD';

export type MouseMode = 'head-look' | 'follow' | 'stationary';

export type LanguageMode = 'auto' | 'en' | 'tanglish';

export type ThemePreset = 'obsidian' | 'slate' | 'oled';

export type PanelTab = 'chat' | 'screen' | 'status' | 'memory' | 'settings';

export type MemoryCategory = 'preference' | 'project' | 'fact' | 'context';

export interface AppSettings {
  provider: AIProviderId;
  chatModel: string;
  useSeparateVisionModel: boolean;
  visionModel: string;
  customBaseUrl: string;
  skin: AxolotlSkinId;
  companionName: string;
  characterSize: number; // 0.6 to 1.6
  animationSpeed: number; // 0.4 to 2.0
  rotationAngle: number; // -180 to 180 degrees (default 45)
  alwaysOnDisplay: boolean;
  companionVisible: boolean;
  focusMode: boolean;
  proactiveEnabled: boolean;
  proactiveIntervalMinutes: number; // e.g., 20
  soundEnabled: boolean;
  mouseMode: MouseMode;
  autoLaunch: boolean;
  particlesEnabled: boolean;
  languageMode: LanguageMode;
  theme: ThemePreset;
  companionX: number | null;
  companionY: number | null;
  emergencyHideShortcut: string;
  quickChatShortcut: string;
  regionCaptureShortcut: string;
  notificationsEnabled: boolean;
}

export interface CredentialStatus {
  provider: AIProviderId;
  hasKey: boolean;
  maskedHint: string;
  encryptionAvailable: boolean;
}

export interface ModelOption {
  id: string;
  displayName: string;
  supportsVision: boolean;
  description?: string;
}

export interface SystemStatus {
  timestamp: number;
  localTime: string;
  localDate: string;
  hasBattery: boolean;
  batteryPercent: number; // 0..100
  isCharging: boolean;
  batteryStatusText: string;
  cpuPercent: number;
  cpuTempC: number | null;
  cpuCores: number;
  cpuModel: string;
  ramUsedBytes: number;
  ramTotalBytes: number;
  ramFreeBytes: number;
  ramPercent: number;
  uptimeSeconds: number;
  hostname: string;
  platform: string;
  osRelease: string;
  batteryMood: BatteryMoodLabel;
  effectiveState: AnimationState;
}

export interface MoodSnapshot {
  baseMood: BatteryMoodLabel;
  baseState: AnimationState;
  activeState: AnimationState;
  temporaryState: AnimationState | null;
  temporaryReason: string | null;
  batteryPercent: number;
  isCharging: boolean;
  hasBattery: boolean;
  warningLevel: 'none' | 'low' | 'critical';
}

export interface Conversation {
  id: number;
  title: string;
  createdAt: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant' | 'system';
  content: string;
  hasImage: boolean;
  provider?: string | null;
  model?: string | null;
  createdAt: number;
}

export interface MemoryItem {
  id: number;
  category: MemoryCategory;
  title: string;
  content: string;
  importance: number; // 1..5
  createdAt: number;
  updatedAt: number;
}

export interface UsageStats {
  totalRequests: number;
  totalErrors: number;
  totalInputTokens: number;
  totalOutputTokens: number;
  lastRequestAt: number | null;
  lastModel: string | null;
}

export interface ErrorLogEntry {
  id: number;
  level: 'info' | 'warn' | 'error';
  source: string;
  message: string;
  createdAt: number;
}

export interface CaptureResult {
  dataUrl: string;
  width: number;
  height: number;
  mode: 'full' | 'region';
  capturedAt: number;
}

export interface BubbleMessage {
  id: string;
  text: string;
  tone: 'info' | 'happy' | 'warn' | 'critical' | 'chat';
  durationMs: number;
}

export interface StreamEvent {
  requestId: string;
  conversationId: number;
  type: 'delta' | 'done' | 'error';
  text?: string;
  fullText?: string;
  error?: string;
  message?: ChatMessage;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface RegionRect {
  x: number;
  y: number;
  width: number;
  height: number;
  displayWidth: number;
  displayHeight: number;
  scaleFactor: number;
  displayId: number;
}

export interface CompanionAPI {
  // Settings
  getSettings: () => Promise<AppSettings>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<AppSettings>;
  resetPosition: () => Promise<AppSettings>;

  // Credentials (never returns plaintext key!)
  getCredentialStatus: (provider?: AIProviderId) => Promise<CredentialStatus[]>;
  saveApiKey: (provider: AIProviderId, apiKey: string) => Promise<CredentialStatus>;
  deleteApiKey: (provider: AIProviderId) => Promise<CredentialStatus>;

  // AI & Models
  fetchModels: (provider: AIProviderId, customBaseUrl?: string) => Promise<ModelOption[]>;
  testConnection: (provider: AIProviderId, model?: string) => Promise<{ ok: boolean; message: string; model?: string }>;
  sendChat: (payload: {
    requestId: string;
    conversationId: number;
    text: string;
    imageDataUrl?: string;
    isScreenAnalysis?: boolean;
  }) => Promise<{ ok: boolean; message?: ChatMessage; error?: string }>;
  abortChat: (requestId: string) => Promise<void>;
  onStreamEvent: (cb: (event: StreamEvent) => void) => () => void;

  // Conversations
  listConversations: () => Promise<Conversation[]>;
  createConversation: (title?: string) => Promise<Conversation>;
  deleteConversation: (id: number) => Promise<void>;
  clearConversation: (id: number) => Promise<void>;
  getMessages: (conversationId: number) => Promise<ChatMessage[]>;

  // Memory
  listMemories: (query?: string, category?: MemoryCategory | 'all') => Promise<MemoryItem[]>;
  saveMemory: (item: { id?: number; category: MemoryCategory; title: string; content: string; importance: number }) => Promise<MemoryItem>;
  deleteMemory: (id: number) => Promise<void>;
  clearAllMemories: () => Promise<void>;

  // System & Mood
  getSystemStatus: () => Promise<SystemStatus>;
  getMoodSnapshot: () => Promise<MoodSnapshot>;
  triggerTempState: (state: AnimationState | null, durationMs?: number, reason?: string) => Promise<MoodSnapshot>;
  onSystemStatus: (cb: (status: SystemStatus) => void) => () => void;
  onMoodChanged: (cb: (mood: MoodSnapshot) => void) => () => void;
  onBubble: (cb: (bubble: BubbleMessage) => void) => () => void;
  onCaptureIndicator: (cb: (active: boolean) => void) => () => void;
  onSettingsChanged: (cb: (settings: AppSettings) => void) => () => void;

  // Usage & Logs
  getUsageStats: () => Promise<UsageStats>;
  getErrorLogs: () => Promise<ErrorLogEntry[]>;
  clearErrorLogs: () => Promise<void>;

  // Companion Window Controls
  setIgnoreMouseEvents: (ignore: boolean) => void;
  moveCompanionBy: (dx: number, dy: number) => void;
  setCompanionPosition: (x: number, y: number) => void;
  finishCompanionDrag: () => Promise<{ x: number; y: number }>;
  getCursorPosition: () => Promise<{ x: number; y: number; bounds: { x: number; y: number; width: number; height: number } }>;
  onResetInteraction: (cb: () => void) => () => void;
  requestRecovery: (reason?: string) => void;
  openMenu: () => void;
  closeMenu: () => void;
  openPanel: (tab?: PanelTab, initialPrompt?: string) => void;
  closePanel: () => void;
  minimizePanel: () => void;
  hideCompanion: () => void;
  showCompanion: () => void;
  emergencyHideToggle: () => void;
  quitApp: () => void;
  onPanelNavigate: (cb: (payload: { tab: PanelTab; initialPrompt?: string }) => void) => () => void;

  // Screen Capture
  captureFullScreen: () => Promise<CaptureResult>;
  takeQuickScreenshot: () => Promise<{ ok: boolean; filePath?: string; error?: string }>;
  startRegionCapture: () => Promise<void>;
  submitRegionSelection: (rect: RegionRect) => Promise<void>;
  cancelRegionSelection: () => void;
  onRegionCaptured: (cb: (result: CaptureResult) => void) => () => void;
  consumePendingRegionCapture: () => Promise<CaptureResult | null>;
  getCaptureDisplayInfo: () => Promise<{ width: number; height: number; scaleFactor: number; displayId: number; previewDataUrl?: string }>;
}

declare global {
  interface Window {
    companionAPI: CompanionAPI;
  }
}
