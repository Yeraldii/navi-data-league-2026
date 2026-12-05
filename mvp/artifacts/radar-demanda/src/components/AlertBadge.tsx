import { alertMeta } from '@/theme/tokens';

export function AlertBadge({ alerta, size = 'sm' }: { alerta: string; size?: 'sm' | 'md' }) {
  const m = alertMeta(alerta);
  const Icon = m.icon;
  return (
    <span className={'inline-flex items-center gap-1.5 rounded-full font-medium ' + (size === 'md' ? 'px-2.5 py-1 text-[12px]' : 'px-2 py-0.5 text-[11px]')}
      style={{ background: m.color + '24', color: alerta === 'baja_confianza' || alerta === 'ninguna' ? '#4F5563' : m.color }}>
      <Icon className="h-3 w-3" strokeWidth={2.2} />
      {m.label}
    </span>
  );
}
