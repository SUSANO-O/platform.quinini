import { ImageResponse } from 'next/og';

export const alt = 'BotIvA — Crea el asistente de IA de tu negocio en 2 minutos';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default function OgImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center',
          padding: '72px 80px', color: 'white',
          background: 'radial-gradient(1000px 520px at 50% -10%, #0c1a2e 0%, #080F1C 60%)',
        }}
      >
        <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, color: '#2DD4BF' }}>BotIvA</div>
        <div style={{ display: 'flex', fontSize: 72, fontWeight: 700, lineHeight: 1.1, marginTop: 28 }}>
          Tu negocio atendiendo clientes 24/7
        </div>
        <div style={{ display: 'flex', fontSize: 34, color: 'rgba(255,255,255,0.75)', marginTop: 24 }}>
          Crea gratis tu asistente de IA en 2 minutos · web y WhatsApp · sin programar
        </div>
        <div
          style={{
            display: 'flex', alignSelf: 'flex-start', marginTop: 44, padding: '18px 36px', borderRadius: 999,
            background: '#2DD4BF', color: '#07131f', fontSize: 32, fontWeight: 700,
          }}
        >
          Crear mi agente →
        </div>
      </div>
    ),
    size,
  );
}
