import React from 'react';

interface DemosIntroProps {
  eyebrow: string;
  title: string;
  description: string;
  note: string;
}

export const DemosIntro: React.FC<DemosIntroProps> = ({ eyebrow, title, description, note }) => (
  <section className="relative overflow-hidden border-b border-line">
    <div className="pointer-events-none absolute inset-0 bg-grid opacity-[0.35]" aria-hidden="true" />
    <div
      className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[42rem] -translate-x-1/2 rounded-full bg-rhodo-500/10 blur-3xl"
      aria-hidden="true"
    />
    <div className="relative mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-24 lg:px-8">
      <p className="font-mono text-xs font-medium uppercase tracking-[0.18em] text-rhodo-400">
        {eyebrow}
      </p>
      <h1 className="mt-3 max-w-3xl text-balance font-display text-4xl font-semibold tracking-[-0.02em] text-fg sm:text-5xl">
        {title}
      </h1>
      <p className="mt-5 max-w-2xl text-pretty text-base leading-relaxed text-muted sm:text-lg">
        {description}
      </p>
      <p className="mt-6 max-w-2xl font-mono text-xs leading-relaxed text-subtle">{note}</p>
    </div>
  </section>
);
