import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  GeminiVoiceProvider,
  audioMimeFromFileName,
  pcm16ToWav,
  resolveGeminiVoice,
} from '@/lib/voice/providers/gemini-provider';
import { getVoiceProvider, __resetVoiceProviderForTests } from '@/lib/voice/provider';

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  __resetVoiceProviderForTests();
  vi.unstubAllGlobals();
});

describe('GeminiVoiceProvider', () => {
  it('se activa con VOICE_PROVIDER=gemini', () => {
    process.env.VOICE_PROVIDER = 'gemini';
    expect(getVoiceProvider()).toBeInstanceOf(GeminiVoiceProvider);
  });

  it('traduce voces de ElevenLabs y acepta voces de Gemini', () => {
    expect(resolveGeminiVoice('xnVrS1ZkSQSq4Gm5AKKX')).toBe('Kore');
    expect(resolveGeminiVoice('uYlzyj2kIZo3HfBB21vF')).toBe('Puck');
    expect(resolveGeminiVoice('Charon')).toBe('Charon');
    expect(resolveGeminiVoice('id-desconocido')).toBe('Kore');
    expect(resolveGeminiVoice('')).toBe('Kore');
  });

  it('pcm16ToWav pone una cabecera RIFF válida', () => {
    const wav = pcm16ToWav(Buffer.alloc(100), 24000);
    expect(wav.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.readUInt32LE(24)).toBe(24000);
    expect(wav.length).toBe(144);
  });

  it('mime por extensión', () => {
    expect(audioMimeFromFileName('a.webm')).toBe('audio/webm');
    expect(audioMimeFromFileName('a.m4a')).toBe('audio/mp4');
    expect(audioMimeFromFileName('sin-extension')).toBe('audio/webm');
  });

  it('sin clave → no configurado', () => {
    delete process.env.GEMINI_API_KEY;
    expect(new GeminiVoiceProvider().isConfigured()).toBe(false);
  });

  it('transcribeAudio pide español y devuelve el texto', async () => {
    process.env.GEMINI_API_KEY = 'k';
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'hola', audioTranscription: { text: 'hola navi', languageCode: 'es' } }] } }] })),
    );
    vi.stubGlobal('fetch', fetchMock);
    const out = await new GeminiVoiceProvider().transcribeAudio(Buffer.from('abc'), 'clip.webm');
    expect(out).toEqual({ text: 'hola navi', languageCode: 'es' });
    const body = JSON.parse(String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(body.generationConfig.audioTranscriptionConfig.languageCodes).toContain('es-CO');
  });

  it('synthesizeSpeech envuelve PCM crudo en WAV', async () => {
    process.env.GEMINI_API_KEY = 'k';
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;codec=pcm;rate=24000', data: Buffer.alloc(10).toString('base64') } }] } }] })),
    ));
    const out = await new GeminiVoiceProvider().synthesizeSpeech('hola', 'xnVrS1ZkSQSq4Gm5AKKX');
    expect(out.mimeType).toBe('audio/wav');
    expect(Buffer.from(out.audioBase64, 'base64').subarray(0, 4).toString()).toBe('RIFF');
  });
});
