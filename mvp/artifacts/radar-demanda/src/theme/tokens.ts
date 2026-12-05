import { Activity, CircleDot, HelpCircle, LogOut, Sparkles, type LucideIcon } from 'lucide-react';
import type { PerfilAlerta } from '@workspace/api-client-react';

export const colors = {
  cream: '#FBF7EA',
  baby: '#F6E9B2',
  navy: '#14284B',
  navy2: '#1F3A68',
  inkSoft: '#7A7F8C',
  line: '#ECE5CC',
  white: '#FFFFFF',
} as const;

export interface AlertMeta { label: string; color: string; icon: LucideIcon }

export const ALERTAS: Record<PerfilAlerta, AlertMeta> = {
  fuga: { label: 'Fuga', color: '#E0705F', icon: LogOut },
  oportunidad: { label: 'Oportunidad', color: '#2F5DA8', icon: Sparkles },
  cambio_brusco: { label: 'Cambio brusco', color: '#E2B23A', icon: Activity },
  baja_confianza: { label: 'Baja confianza', color: '#B9BCC4', icon: HelpCircle },
  ninguna: { label: 'Sin alerta', color: '#E9DDB0', icon: CircleDot },
};

export const alertMeta = (a: string): AlertMeta => ALERTAS[(a in ALERTAS ? a : 'ninguna') as PerfilAlerta];

export const FILAS = ['<25%', '25–45%', '45–65%', '≥65%'];
export const COLUMNAS = ['0–25%', '25–50%', '50–75%', '75–<100%', '100%'];
