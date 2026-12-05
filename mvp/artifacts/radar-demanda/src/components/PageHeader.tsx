import type { ReactNode } from 'react';

export function PageHeader({ title, subtitle, right }: { title: string; subtitle?: string; right?: ReactNode }) {
  return (
    <header className="flex items-start justify-between gap-6">
      <div>
        <h1 className="text-[26px] font-semibold tracking-tight text-navy" data-testid="text-page-title">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-ink-soft">{subtitle}</p>}
      </div>
      {right}
    </header>
  );
}

export function CorteBadge() {
  return (
    <div className="flex items-center gap-2 rounded-full border border-line bg-white/70 px-3.5 py-1.5 text-[12px] text-ink-soft" data-testid="text-corte-header">
      <span>Corte</span>
      <span className="font-semibold text-navy">sep 2025</span>
      <span className="h-3 w-px bg-line" />
      <span>Campaña oct 2025</span>
    </div>
  );
}
