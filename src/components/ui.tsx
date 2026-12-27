'use client';

import type { CSSProperties, ReactNode } from 'react';

interface SliderProps {
  label: ReactNode;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
  accent?: string;
  bipolar?: boolean;
  title?: string;
}

export function Slider({ label, value, min, max, step = 1, onChange, format, accent, bipolar, title }: SliderProps) {
  const pct = ((value - min) / (max - min || 1)) * 100;
  const style = { '--acc': accent ?? 'var(--gold)', '--pct': `${pct}%` } as CSSProperties;
  return (
    <label className={`slider${bipolar ? ' slider--bipolar' : ''}`} style={style} title={title}>
      <span className="slider__top">
        <span className="slider__label">{label}</span>
        <span className="slider__val">{format ? format(value) : Math.round(value)}</span>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
    </label>
  );
}

export function RangeRow({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  format,
  accent,
}: SliderProps) {
  return <Slider label={label} value={value} min={min} max={max} step={step} onChange={onChange} format={format} accent={accent} />;
}

export function Toggle({
  on,
  onClick,
  children,
  title,
  accent,
}: {
  on: boolean;
  onClick: () => void;
  children: ReactNode;
  title?: string;
  accent?: string;
}) {
  return (
    <button
      type="button"
      className={`chip${on ? ' chip--on' : ''}`}
      onClick={onClick}
      title={title}
      style={accent ? ({ '--acc': accent } as CSSProperties) : undefined}
    >
      {children}
    </button>
  );
}
