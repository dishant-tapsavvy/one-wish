import { useEffect, useRef, useState } from 'react';

interface AnimatedCounterProps {
  value: number;
  label: string;
}

export default function AnimatedCounter({ value, label }: AnimatedCounterProps) {
  const [display, setDisplay] = useState(value);
  const currentRef = useRef(value);

  useEffect(() => {
    const startVal = currentRef.current;
    const endVal = value;
    if (startVal === endVal) return;

    const duration = 650;
    const startTime = performance.now();
    let raf = 0;

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(startVal + (endVal - startVal) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(step);
      }
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    <div className="flex flex-col items-center text-center px-3 py-3.5 rounded-2xl bg-slate-900/55 border border-white/8">
      <span className="font-mono-num text-2xl sm:text-3xl font-bold text-amber-300 tracking-tight">
        {display.toLocaleString()}
      </span>
      <span className="mt-1 text-[11px] font-medium tracking-[0.14em] text-slate-400">
        {label}
      </span>
    </div>
  );
}
