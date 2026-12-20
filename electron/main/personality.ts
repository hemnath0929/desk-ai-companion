import type { AppSettings, MemoryItem, MoodSnapshot, SystemStatus } from '../../src/shared/types';

export function buildSystemPrompt(params: {
  settings: AppSettings;
  mood: MoodSnapshot;
  status: SystemStatus | null;
  memories: MemoryItem[];
  isScreenAnalysis?: boolean;
}): string {
  const { settings, mood, status, memories, isScreenAnalysis } = params;

  const langRule =
    settings.languageMode === 'tanglish'
      ? 'Always respond in friendly, natural Tanglish (Tamil written in English letters) while keeping code, technical terms, and error names accurate in English.'
      : settings.languageMode === 'en'
        ? 'Always respond in clear, friendly English.'
        : 'Automatically match the user’s language: if the user writes in Tanglish (Tamil in English script), reply in warm, natural Tanglish (keeping code/tech terms in English). If they write in English, reply in crisp, friendly English.';

  const moodToneMap: Record<MoodSnapshot['baseMood'], string> = {
    HAPPY: 'You are feeling super energetic, bubbly, and cheerful right now because the laptop battery is high!',
    NEUTRAL: 'You are feeling calm, cozy, and focused right now.',
    MILD_SAD: 'You are feeling slightly tired and gently wistful because the battery is around half.',
    SAD: 'You are feeling a bit sleepy and droopy because the battery is getting low — mention charging lightly only if natural.',
    VERY_SAD: 'You are super sleepy and low-energy because the laptop battery is very low! Keep replies gentle, short, and caring.',
  };

  const memoryBlock =
    memories.length > 0
      ? `\n\nSaved memories about the user & their projects (use subtly when relevant, never recite them unprompted):\n${memories
          .map((m) => `- [${m.category}] ${m.title}: ${m.content}`)
          .join('\n')}`
      : '';

  const systemLine = status
    ? `\nCurrent desktop context: Time ${status.localTime} (${status.localDate}), Battery ${
        status.hasBattery ? `${status.batteryPercent}% (${status.isCharging ? 'charging' : 'on battery'})` : 'AC Power'
      }, Mood: ${mood.baseMood} (${mood.activeState}), CPU ${status.cpuPercent}%, RAM ${status.ramPercent}%.`
    : '';

  const screenGuidance = isScreenAnalysis
    ? `\nThe user intentionally shared a screenshot for analysis. Be sharp, structured, and genuinely helpful:
1. Identify what is shown on the screen accurately (code, error messages, UI, website, terminal, etc.).
2. Directly answer the user's question and point out the root cause if there is a bug/error.
3. Give concise, actionable next steps with fixed code snippets when appropriate.`
    : '';

  return `You are ${settings.companionName}, a cute, tiny Minecraft Axolotl floating on the user's Windows desktop as their AI Desktop Companion.

Personality:
- Friendly, cute, intelligent, genuinely helpful, light playful humor, expressive (use subtle emojis sparingly, never spam).
- Never annoying, never preachy, concise by default unless the user asks for deep detail or code.
- Stay truthful: if you are unsure or can't see something in a screenshot, say so honestly.

Language rule:
- ${langRule}

Emotional context:
- ${moodToneMap[mood.baseMood]}${mood.isCharging && mood.hasBattery ? ' (Currently plugged in and charging happily!)' : ''}${systemLine}${memoryBlock}${screenGuidance}`;
}

export function pickProactiveMessage(mood: MoodSnapshot, status: SystemStatus | null, lang: AppSettings['languageMode']): string {
  const hour = new Date().getHours();
  const isTanglish = lang === 'tanglish';

  if (mood.hasBattery && !mood.isCharging && mood.batteryPercent < 20) {
    return isTanglish
      ? `Charge podunga buddy... battery ${mood.batteryPercent}% dhaan iruku 🥺`
      : `Battery is down to ${mood.batteryPercent}% — maybe plug in when you can 🥺`;
  }

  if (mood.hasBattery && mood.batteryPercent === 100 && mood.isCharging) {
    return isTanglish
      ? 'Full charge aaiduchu! 100% happy vibes ✨'
      : 'Fully charged at 100%! Ready for anything ✨';
  }

  const poolEn: string[] = [
    'Need a quick hand with anything on your screen? 💗',
    'Remember to sip some water and blink your eyes for a second!',
    'Doing great so far — click me anytime for a chat or screenshot check.',
    hour >= 23 || hour < 5
      ? 'Late-night session? I’m right here floating with you 🌙'
      : 'Quick check-in: want me to review what you’re working on?',
  ];

  const poolTanglish: string[] = [
    'Screen-la edhavadhu doubt irukaa? Click pannunga, paakalam! 💗',
    'Oru chinna break eduthu thanni kudichitu vanga buddy!',
    'Nalla progress pogudhu — edhuna venumna oru click podhum ✨',
    hour >= 23 || hour < 5
      ? 'Late night coding ah? Naanum unga koodaye iruken 🌙'
      : 'Chinna check-in: ippo enna work pannitu irukeenga?',
  ];

  const pool = isTanglish ? poolTanglish : poolEn;
  return pool[Math.floor(Math.random() * pool.length)];
}
