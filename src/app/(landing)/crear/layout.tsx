import type { Metadata } from 'next';

/** Vista previa al compartir /crear en WhatsApp, Instagram, Facebook, X y LinkedIn. */
const TITLE = 'Crea gratis el asistente de IA de tu negocio en 2 minutos';
const DESCRIPTION =
  'Responde unas preguntas y BotIvA arma un agente que atiende a tus clientes 24/7 por web y WhatsApp: responde dudas, toma datos y agenda. Sin programar.';

export const metadata: Metadata = {
  metadataBase: new URL('https://botiva.space'),
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: '/crear' },
  openGraph: {
    type: 'website',
    url: '/crear',
    siteName: 'BotIvA',
    locale: 'es_LA',
    title: TITLE,
    description: DESCRIPTION,
  },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

export default function CrearLayout({ children }: { children: React.ReactNode }) {
  return children;
}
