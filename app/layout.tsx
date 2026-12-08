import type { Metadata, Viewport } from 'next'
import { Work_Sans, Source_Serif_4 } from 'next/font/google'
import Script from 'next/script'
import './globals.css'
import { Toaster } from '@/components/ui/sonner'

const workSans = Work_Sans({ subsets: ['latin'], variable: '--font-sans', weight: ['400', '500', '600', '700'] })
const sourceSerif = Source_Serif_4({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-serif',
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'FazendaGest',
  description: 'Sistema completo de gestão de fazenda',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'FazendaGest',
  },
}

/* Piso de celular (08/12/2026; `~/.claude/skills/dev-sistemas/references/ux-ui.md` §14).
   · `viewportFit: 'cover'`: sem ele, `env(safe-area-inset-bottom)` vale ZERO, e a barra
     de botões do pé da tela (`components/layout/page-header.tsx`) ficava por baixo da
     barra de gestos do iPhone mesmo com a reserva escrita.
   · `interactiveWidget`: no Android, o teclado aberto encolhe a página, e a barra de
     baixo sobe junto em vez de ficar escondida atrás dele.
   · `themeColor` saiu de `metadata` (o Next 14 avisa que ali está obsoleto); a cor é a
     mesma de antes. Nunca travar o zoom aqui (`maximumScale`/`userScalable`). */
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
  themeColor: '#0F4A2D',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className={`${workSans.variable} ${sourceSerif.variable} font-sans`}>
        {children}
        <Toaster richColors position="top-right" />
        <Script id="sw-register" strategy="afterInteractive">{`
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', function() {
              navigator.serviceWorker.register('/sw.js')
            })
          }
        `}</Script>
      </body>
    </html>
  )
}
