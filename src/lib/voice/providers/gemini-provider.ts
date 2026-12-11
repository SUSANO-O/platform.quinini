/**
 * Adapter de Gemini (API de Gemini, misma clave GEMINI_API_KEY) al contrato VoiceProvider.
 * - TTS: `gemini-3.8-flash-lite-tts` (devuelve WAV listo; si un modelo devuelve PCM L16 crudo,
 *   se le pone cabecera WAV aquí).
 * - STT: `gemini-transcribe-1` con idioma español y vocabulario opcional.
 * Activación: `VOICE_PROVIDER=gemini` (el default sigue siendo ElevenLabs, que queda en el
 * código desactivado por env). Modelos sobreescribibles con GEMINI_TTS_MODEL / GEMINI_STT_MODEL.
 */

import type { SynthesizeSpeechResult, TranscribeAudioResult, VoiceProvider } from '@/lib/voice/types';
import { VoiceProviderNotConfiguredError } from '@/lib/voice/types';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';
const DEFAULT_STT_MODEL = 'gemini-transcribe-1';
const DEFAULT_VOICE = 'Kore';

export const GEMINI_MAX_TTS_TEXT_LENGTH = 2000;
export const GEMINI_MAX_STT_AUDIO_BYTES = 8 * 1024 * 1024;

/**
 * Las voces guardadas en los widgets son ids de ElevenLabs: se traducen a una voz de Gemini
 * con el mismo tono para no tocar la configuración de cada widget.
 */
const ELEVENLABS_TO_GEMINI_VOICE: Record<string, string> = {
  uYlzyj2kIZo3HfBB21vF: 'Puck', // Mateo — cálido y cercano
  '8sRcNpjdEUf8drN4gtem': 'Charon', // Emiliano — cercano y natural
  xnVrS1ZkSQSq4Gm5AKKX: 'Kore', // Luciana — suave y elegante
  '7EmI9SPdwF8NyYuIn2Vh': 'Fenrir', // Sergio López — calmado
  E3gU1I86D0XjvRrEszPm: 'Orus', // Daniel — ventas y atención
};
const GEMINI_VOICE_NAMES = new Set([
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede', 'Callirrhoe', 'Autonoe',
  'Enceladus', 'Iapetus', 'Umbriel', 'Algieba', 'Despina', 'Erinome', 'Algenib', 'Rasalgethi',
  'Laomedeia', 'Achernar', 'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird',
  'Zubenelgenubi', 'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
]);

export function resolveGeminiVoice(voiceId: string | undefined, fallback = DEFAULT_VOICE): string {
  const id = (voiceId || '').trim();
  if (!id) return fallback;
  if (GEMINI_VOICE_NAMES.has(id)) return id;
  return ELEVENLABS_TO_GEMINI_VOICE[id] ?? fallback;
}

/** Cabecera WAV para PCM 16-bit mono (Gemini TTS devuelve `audio/L16;rate=24000` en algunos modelos). */
export function pcm16ToWav(pcm: Buffer, sampleRate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function audioMimeFromFileName(fileName: string): string {
  const ext = (fileName.split('.').pop() || '').toLowerCase();
  const map: Record<string, string> = {
    webm: 'audio/webm', ogg: 'audio/ogg', oga: 'audio/ogg', mp3: 'audio/mpeg', mpeg: 'audio/mpeg',
    mp4: 'audio/mp4', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac',
  };
  return map[ext] ?? 'audio/webm';
}

export class GeminiVoiceProvider implements VoiceProvider {
  readonly name = 'gemini';
  readonly maxTtsTextLength = GEMINI_MAX_TTS_TEXT_LENGTH;
  readonly maxSttAudioBytes = GEMINI_MAX_STT_AUDIO_BYTES;

  private apiKey(): string {
    return process.env.GEMINI_API_KEY?.trim() || '';
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey());
  }

  private async generate(model: string, body: unknown): Promise<Record<string, unknown>> {
    const res = await fetch(`${GEMINI_API_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': this.apiKey() },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      throw new Error(`Gemini ${model} ${res.status}: ${detail.slice(0, 300)}`);
    }
    return (await res.json()) as Record<string, unknown>;
  }

  async synthesizeSpeech(text: string, voiceId?: string): Promise<SynthesizeSpeechResult> {
    if (!this.apiKey()) throw new VoiceProviderNotConfiguredError(this.name);
    const clipped = String(text || '').trim().slice(0, this.maxTtsTextLength);
    if (!clipped) throw new Error('Texto vacío');
    const model = process.env.GEMINI_TTS_MODEL?.trim() || DEFAULT_TTS_MODEL;
    const voiceName = resolveGeminiVoice(voiceId, process.env.GEMINI_TTS_VOICE?.trim() || DEFAULT_VOICE);
    const json = await this.generate(model, {
      contents: [{ parts: [{ text: clipped }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    });
    const part = (json as { candidates?: Array<{ content?: { parts?: Array<{ inlineData?: { mimeType?: string; data?: string } }> } }> })
      .candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data)?.inlineData;
    if (!part?.data) throw new Error('Gemini TTS sin audio');
    const mime = (part.mimeType || '').toLowerCase();
    if (mime.startsWith('audio/l16') || mime.includes('pcm')) {
      const rate = Number(/rate=(\d+)/.exec(mime)?.[1] ?? 24000);
      return { audioBase64: pcm16ToWav(Buffer.from(part.data, 'base64'), rate).toString('base64'), mimeType: 'audio/wav' };
    }
    return { audioBase64: part.data, mimeType: mime || 'audio/wav' };
  }

  async transcribeAudio(audioBuffer: Buffer, fileName: string): Promise<TranscribeAudioResult> {
    if (!this.apiKey()) throw new VoiceProviderNotConfiguredError(this.name);
    if (audioBuffer.length === 0) throw new Error('Audio vacío');
    if (audioBuffer.length > this.maxSttAudioBytes) throw new Error('Audio demasiado grande');
    const model = process.env.GEMINI_STT_MODEL?.trim() || DEFAULT_STT_MODEL;
    const json = await this.generate(model, {
      contents: [{ parts: [{ inlineData: { mimeType: audioMimeFromFileName(fileName || 'audio.webm'), data: audioBuffer.toString('base64') } }] }],
      generationConfig: { audioTranscriptionConfig: { languageCodes: ['es-CO', 'es'] } },
    });
    const part = (json as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; audioTranscription?: { text?: string; languageCode?: string } }> } }> })
      .candidates?.[0]?.content?.parts?.[0];
    const text = String(part?.audioTranscription?.text ?? part?.text ?? '').trim();
    return { text, languageCode: part?.audioTranscription?.languageCode };
  }
}
