import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/PageHeader';

export default function Proximamente({ title }: { title: string }) {
  return (
    <div className="flex min-h-[100dvh] flex-col px-10 pt-8">
      <PageHeader title={title} subtitle="Esta sección llegará en la siguiente entrega" />
      <div className="grid flex-1 place-items-center">
        <div className="text-center">
          <div className="relative mx-auto mb-6 h-24 w-24">
            <div className="absolute inset-0 rounded-full bg-baby/70" />
            <div className="absolute inset-[34%] rounded-full bg-navy" />
            <div className="absolute -inset-3 rounded-full border border-dashed border-navy/20" />
          </div>
          <p className="text-[18px] font-semibold text-navy" data-testid="text-proximamente">Próximamente</p>
          <p className="mt-1 text-[13px] text-ink-soft">Mientras tanto, explora la demanda por perfil.</p>
          <Link to="/" data-testid="link-volver-perfiles" className="mt-5 inline-block rounded-full bg-navy px-4 py-2 text-[12.5px] font-medium text-cream">Ir a Perfiles</Link>
        </div>
      </div>
    </div>
  );
}
