import { contextBridge, ipcRenderer } from 'electron';
import type {
  AIProviderId,
  AnimationState,
  AppSettings,
  BubbleMessage,
  CaptureResult,
  CompanionAPI,
  MemoryCategory,
  MoodSnapshot,
  PanelTab,
  RegionRect,
  StreamEvent,
  SystemStatus,
} from '../../src/shared/types';

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_evt: Electron.IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: CompanionAPI = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  resetPosition: () => ipcRenderer.invoke('settings:resetPosition'),

  getCredentialStatus: (provider?: AIProviderId) => ipcRenderer.invoke('credentials:status', provider),
  saveApiKey: (provider: AIProviderId, apiKey: string) =>
    ipcRenderer.invoke('credentials:save', provider, apiKey),
  deleteApiKey: (provider: AIProviderId) => ipcRenderer.invoke('credentials:delete', provider),

  fetchModels: (provider: AIProviderId, customBaseUrl?: string) =>
    ipcRenderer.invoke('ai:fetchModels', provider, customBaseUrl),
  testConnection: (provider: AIProviderId, model?: string) =>
    ipcRenderer.invoke('ai:testConnection', provider, model),
  sendChat: (payload) => ipcRenderer.invoke('ai:sendChat', payload),
  abortChat: (requestId: string) => ipcRenderer.invoke('ai:abort', requestId),
  onStreamEvent: (cb: (event: StreamEvent) => void) => subscribe<StreamEvent>('ai:stream', cb),

  listConversations: () => ipcRenderer.invoke('conversations:list'),
  createConversation: (title?: string) => ipcRenderer.invoke('conversations:create', title),
  deleteConversation: (id: number) => ipcRenderer.invoke('conversations:delete', id),
  clearConversation: (id: number) => ipcRenderer.invoke('conversations:clear', id),
  getMessages: (conversationId: number) => ipcRenderer.invoke('conversations:messages', conversationId),

  listMemories: (query?: string, category?: MemoryCategory | 'all') =>
    ipcRenderer.invoke('memory:list', query, category),
  saveMemory: (item) => ipcRenderer.invoke('memory:save', item),
  deleteMemory: (id: number) => ipcRenderer.invoke('memory:delete', id),
  clearAllMemories: () => ipcRenderer.invoke('memory:clearAll'),

  getSystemStatus: () => ipcRenderer.invoke('system:status'),
  getMoodSnapshot: () => ipcRenderer.invoke('mood:get'),
  triggerTempState: (state: AnimationState | null, durationMs?: number, reason?: string) =>
    ipcRenderer.invoke('mood:trigger', state, durationMs, reason),
  onSystemStatus: (cb: (status: SystemStatus) => void) => subscribe<SystemStatus>('system:status', cb),
  onMoodChanged: (cb: (mood: MoodSnapshot) => void) => subscribe<MoodSnapshot>('mood:changed', cb),
  onBubble: (cb: (bubble: BubbleMessage) => void) => subscribe<BubbleMessage>('companion:bubble', cb),
  onCaptureIndicator: (cb: (active: boolean) => void) => subscribe<boolean>('capture:indicator', cb),
  onSettingsChanged: (cb: (settings: AppSettings) => void) =>
    subscribe<AppSettings>('settings:changed', cb),

  getUsageStats: () => ipcRenderer.invoke('usage:stats'),
  getErrorLogs: () => ipcRenderer.invoke('logs:get'),
  clearErrorLogs: () => ipcRenderer.invoke('logs:clear'),

  setIgnoreMouseEvents: (ignore: boolean) => ipcRenderer.send('companion:setIgnoreMouse', ignore),
  moveCompanionBy: (dx: number, dy: number) => ipcRenderer.send('companion:moveBy', dx, dy),
  setCompanionPosition: (x: number, y: number) => ipcRenderer.send('companion:setPos', x, y),
  finishCompanionDrag: () => ipcRenderer.invoke('companion:finishDrag'),
  getCursorPosition: () => ipcRenderer.invoke('companion:cursorPos'),
  onResetInteraction: (cb: () => void) => subscribe<void>('companion:resetInteraction', () => cb()),
  requestRecovery: (reason?: string) => ipcRenderer.send('companion:requestRecovery', reason),
  openMenu: () => ipcRenderer.send('menu:open'),
  closeMenu: () => ipcRenderer.send('menu:close'),
  openPanel: (tab?: PanelTab, initialPrompt?: string) =>
    ipcRenderer.send('panel:open', tab, initialPrompt),
  closePanel: () => ipcRenderer.send('panel:close'),
  minimizePanel: () => ipcRenderer.send('panel:minimize'),
  hideCompanion: () => ipcRenderer.send('companion:hide'),
  showCompanion: () => ipcRenderer.send('companion:show'),
  emergencyHideToggle: () => ipcRenderer.send('app:emergencyHide'),
  quitApp: () => ipcRenderer.send('app:quit'),
  onPanelNavigate: (cb: (payload: { tab: PanelTab; initialPrompt?: string }) => void) =>
    subscribe<{ tab: PanelTab; initialPrompt?: string }>('panel:navigate', cb),

  captureFullScreen: () => ipcRenderer.invoke('capture:fullScreen'),
  takeQuickScreenshot: () => ipcRenderer.invoke('capture:quickShot'),
  startRegionCapture: () => ipcRenderer.invoke('capture:startRegion'),
  submitRegionSelection: (rect: RegionRect) => ipcRenderer.invoke('capture:submitRegion', rect),
  cancelRegionSelection: () => ipcRenderer.send('capture:cancelRegion'),
  onRegionCaptured: (cb: (result: CaptureResult) => void) =>
    subscribe<CaptureResult>('capture:regionResult', cb),
  consumePendingRegionCapture: () => ipcRenderer.invoke('capture:consumePendingRegion'),
  getCaptureDisplayInfo: () => ipcRenderer.invoke('capture:displayInfo'),
};

contextBridge.exposeInMainWorld('companionAPI', api);
