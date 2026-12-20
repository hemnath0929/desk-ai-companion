import type { AIProviderId, AppSettings, AxolotlSkinId, AnimationState } from './types';

export const DEFAULT_SETTINGS: AppSettings = {
  provider: 'gemini',
  chatModel: 'gemini-flash-latest',
  useSeparateVisionModel: false,
  visionModel: 'gemini-flash-latest',
  customBaseUrl: 'http://localhost:11434/v1',
  skin: 'lucy',
  companionName: 'Mochi',
  characterSize: 1.0,
  animationSpeed: 1.0,
  rotationAngle: 45,
  alwaysOnDisplay: true,
  companionVisible: true,
  focusMode: false,
  proactiveEnabled: true,
  proactiveIntervalMinutes: 25,
  soundEnabled: false,
  mouseMode: 'head-look',
  autoLaunch: false,
  particlesEnabled: true,
  languageMode: 'auto',
  theme: 'obsidian',
  companionX: null,
  companionY: null,
  emergencyHideShortcut: 'CommandOrControl+Shift+H',
  quickChatShortcut: 'CommandOrControl+Shift+C',
  regionCaptureShortcut: 'CommandOrControl+Shift+S',
  notificationsEnabled: true,
};

export const PROVIDER_META: Record<
  AIProviderId,
  {
    name: string;
    shortName: string;
    defaultModel: string;
    keyUrl: string;
    keyPlaceholder: string;
    helpText: string;
  }
> = {
  gemini: {
    name: 'Google Gemini',
    shortName: 'Gemini',
    defaultModel: 'gemini-flash-latest',
    keyUrl: 'https://aistudio.google.com/apikey',
    keyPlaceholder: 'AIza...',
    helpText: 'Create a free API key at Google AI Studio, then paste it here. Stored encrypted via Windows DPAPI.',
  },
  openai: {
    name: 'OpenAI',
    shortName: 'OpenAI',
    defaultModel: 'gpt-4o-mini',
    keyUrl: 'https://platform.openai.com/api-keys',
    keyPlaceholder: 'sk-...',
    helpText: 'Requires a valid OpenAI API key with billing enabled. Supports streaming chat and vision.',
  },
  anthropic: {
    name: 'Anthropic Claude',
    shortName: 'Claude',
    defaultModel: 'claude-sonnet-4-20250514',
    keyUrl: 'https://console.anthropic.com/settings/keys',
    keyPlaceholder: 'sk-ant-...',
    helpText: 'Requires an Anthropic API key. Supports streaming chat and screenshot vision analysis.',
  },
  custom: {
    name: 'OpenAI-Compatible (Local / Proxy)',
    shortName: 'Custom',
    defaultModel: 'llava',
    keyUrl: '',
    keyPlaceholder: 'Optional API key (leave blank for local Ollama)',
    helpText: 'Works with Ollama, LM Studio, Groq, OpenRouter, or any OpenAI-compatible endpoint.',
  },
};

export const SKIN_META: Record<AxolotlSkinId, { label: string; swatch: string; accent: string }> = {
  lucy: { label: 'Lucy (Pink)', swatch: '#f5b8d9', accent: '#c95e8f' },
  blue: { label: 'Blue', swatch: '#7f7ee6', accent: '#3d3ca8' },
  cyan: { label: 'Cyan', swatch: '#a6c6eb', accent: '#5a8ab8' },
  gold: { label: 'Gold', swatch: '#f0b829', accent: '#b57b10' },
  wild: { label: 'Wild', swatch: '#8b6a4f', accent: '#573d28' },
};

export const CLICK_EMOTES: AnimationState[] = [
  'CLICK_REACTION',
  'EMOTE_SPIN',
  'EMOTE_WAVE',
  'EMOTE_FLIP',
  'EMOTE_BOOP',
];

export const ANIMATION_STATES: AnimationState[] = [
  'IDLE',
  'SLEEPING',
  'HAPPY',
  'THINKING',
  'SAD',
  'MILD_SAD',
  'VERY_SAD',
  'TALKING',
  'CURIOUS',
  'CLICK_REACTION',
  'EMOTE_SPIN',
  'EMOTE_WAVE',
  'EMOTE_FLIP',
  'EMOTE_BOOP',
  'CHARGING',
  'CELEBRATION',
];

export const SCREEN_QUICK_PROMPTS = [
  'What is happening on my screen?',
  'Explain this error',
  'Explain this code',
  'What does this website do?',
  'Where is the problem?',
  'What should I do next?',
];

export const CHAT_QUICK_PROMPTS = [
  'Hey Mochi, how are you?',
  'Give me a quick focus tip',
  'Help me plan my next task',
  'Innaiku ena panalaam?',
];

export const COMPANION_BASE_WIDTH = 270;
export const COMPANION_BASE_HEIGHT = 240;
