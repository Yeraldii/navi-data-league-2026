import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { ErrorBoundary } from '@/components/error-boundary';
import { Sidebar } from '@/components/Sidebar';
import { ChatRadar } from '@/components/ChatRadar';
import Perfiles from '@/pages/Perfiles';
import PerfilDetalle from '@/pages/PerfilDetalle';
import Proximamente from '@/pages/Proximamente';
import Clientes from '@/pages/Clientes';
import ClienteFicha from '@/pages/ClienteFicha';
import Alertas from '@/pages/Alertas';
import PlanAccion from '@/pages/PlanAccion';

const queryClient = new QueryClient();

function NoEncontrado() {
  return (
    <div className="grid min-h-[100dvh] place-items-center text-center">
      <div><p className="text-[22px] font-semibold text-navy">Página no encontrada</p>
        <Link to="/" className="mt-3 inline-block text-[13px] text-navy-2 underline">Ir a Perfiles</Link></div>
    </div>
  );
}

function Boundary({ children }: { children: ReactNode }) {
  const loc = useLocation();
  return <ErrorBoundary resetKey={loc.pathname}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, '')}>
        <div className="min-h-[100dvh] bg-cream">
          <Sidebar />
          <main className="min-w-0 pb-[calc(7.5rem+env(safe-area-inset-bottom))] pt-14 lg:ml-[232px] lg:pb-0 lg:pt-0 print:ml-0 print:p-0">
            <Boundary>
              <Routes>
                <Route path="/" element={<Perfiles />} />
                <Route path="/perfil/:id" element={<PerfilDetalle />} />
                <Route path="/alertas" element={<Alertas />} />
                <Route path="/clientes" element={<Clientes />} />
                <Route path="/clientes/:id" element={<ClienteFicha />} />
                <Route path="/plan" element={<PlanAccion />} />
                {/* Foco en negocio: Validación y Simulador salen del menú; sus enlaces viejos vuelven al inicio. */}
                <Route path="/validacion" element={<Navigate to="/" replace />} />
                <Route path="/simulador" element={<Navigate to="/" replace />} />
                <Route path="*" element={<NoEncontrado />} />
              </Routes>
            </Boundary>
          </main>
          <ChatRadar />
        </div>
      </BrowserRouter>
    </QueryClientProvider>
  );
}

export default App;
