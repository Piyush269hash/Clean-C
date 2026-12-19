import React from 'react';
import { Loader2, AlertCircle, CheckCircle2, Info } from 'lucide-react';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  loading = false,
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-xl transition-all duration-150 ease-out active:scale-[0.97] focus:outline-none focus:ring-2 focus:ring-[#43A982]/40 disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer select-none';
  const variants = {
    primary:
      'bg-[#174C3C] text-white shadow-sm hover:bg-[#123d30] hover:shadow-md border border-[#174C3C]',
    secondary:
      'bg-[#43A982] text-white shadow-sm hover:bg-[#389471] hover:shadow-md border border-[#43A982]',
    outline:
      'border border-[#174C3C]/25 bg-white text-[#174C3C] shadow-2xs hover:bg-[#E7F4ED] hover:border-[#43A982]',
    danger:
      'bg-red-600 text-white shadow-sm hover:bg-red-700 hover:shadow-md border border-red-600',
    ghost: 'text-[#202923] hover:bg-[#E7F4ED]/70',
  };
  const sizes = {
    sm: 'px-3.5 py-2 text-xs',
    md: 'px-4.5 py-2.5 text-sm',
    lg: 'px-6 py-3.5 text-base',
  };

  return (
    <button
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-white rounded-2xl border border-[#202923]/8 shadow-xs p-5 ${className}`}
    >
      {children}
    </div>
  );
}

export function Input({
  label,
  error,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  error?: string;
}) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-sm font-medium text-[#202923]">{label}</label>}
      <input
        className={`w-full rounded-xl border border-[#202923]/15 bg-white px-3.5 py-2.5 text-sm text-[#202923] placeholder:text-[#849087] focus:border-[#43A982] focus:outline-none focus:ring-2 focus:ring-[#43A982]/20 transition-shadow ${className}`}
        {...props}
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'green' | 'mint' | 'amber' | 'red' | 'neutral';
}) {
  const tones = {
    green: 'bg-[#174C3C] text-white',
    mint: 'bg-[#E7F4ED] text-[#174C3C]',
    amber: 'bg-amber-100 text-amber-900',
    red: 'bg-red-100 text-red-800',
    neutral: 'bg-stone-100 text-stone-700',
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function ProgressBar({
  value,
  max,
  color = 'bg-[#43A982]',
}: {
  value: number;
  max: number;
  color?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : 0;
  return (
    <div className="w-full h-2.5 bg-[#E7F4ED] rounded-full overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-300 ${color}`}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function Spinner({ label = 'Loading...' }: { label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3 text-[#849087]">
      <Loader2 className="h-7 w-7 animate-spin text-[#43A982]" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="text-center py-12 px-6 bg-white rounded-2xl border border-dashed border-[#202923]/15">
      <h3 className="text-base font-semibold text-[#202923]">{title}</h3>
      <p className="text-sm text-[#849087] mt-1 max-w-md mx-auto">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function AlertBanner({
  tone = 'info',
  title,
  message,
}: {
  tone?: 'info' | 'success' | 'error' | 'warning';
  title?: string;
  message: string;
}) {
  const styles = {
    info: 'bg-[#E7F4ED] border-[#43A982]/30 text-[#174C3C]',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    error: 'bg-red-50 border-red-200 text-red-900',
    warning: 'bg-amber-50 border-amber-200 text-amber-900',
  };
  const Icon = tone === 'error' ? AlertCircle : tone === 'success' ? CheckCircle2 : Info;
  return (
    <div className={`rounded-xl border p-3.5 flex items-start gap-2.5 text-sm ${styles[tone]}`}>
      <Icon className="h-4 w-4 shrink-0 mt-0.5" />
      <div>
        {title && <p className="font-semibold">{title}</p>}
        <p>{message}</p>
      </div>
    </div>
  );
}
