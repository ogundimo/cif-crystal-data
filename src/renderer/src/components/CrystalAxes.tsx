import React, { useEffect, useState } from 'react';
import type { CrystalViewerRuntime } from '../jsmol/runtime';
import { projectCrystalAxes, type ProjectedAxis } from '../jsmol/axisProjection';

export default function CrystalAxes({ runtime }: { runtime: CrystalViewerRuntime | null }) {
  const [axes, setAxes] = useState<ProjectedAxis[] | null>(null);
  useEffect(() => {
    let previous = '';
    const update = () => {
      const view = runtime?.getAxisOrientation();
      const next = view ? projectCrystalAxes(view.orientation, view.cell) : null;
      const key = JSON.stringify(next);
      if (key !== previous) { previous = key; setAxes(next); }
    };
    update();
    const timer = window.setInterval(update, 33);
    return () => window.clearInterval(timer);
  }, [runtime]);
  if (!axes) return null;
  return <svg viewBox="0 0 120 120" width="120" height="120"
    className="pointer-events-none absolute bottom-2 left-2 z-[9999] max-h-[40%] max-w-[40%]"
    role="img" aria-label="Rotating crystal axes" data-testid="crystal-axes">
    {[...axes.keys()].sort((a, b) => axes[a].z - axes[b].z).map(i => {
      const axis = axes[i];
      const x = 60 + axis.x * 36, y = 60 + axis.y * 36;
      const angle = Math.atan2(axis.y, axis.x);
      const visibleLength = Math.hypot(axis.x, axis.y);
      const dx = Math.cos(angle), dy = Math.sin(angle);
      return <g key={i} data-axis={'abc'[i]}>
        <line x1="60" y1="60" x2={x} y2={y} stroke="white" strokeWidth="2" />
        {visibleLength > 0.12 ? <path d={`M ${x - dx * 7 - dy * 4} ${y - dy * 7 + dx * 4} L ${x} ${y} L ${x - dx * 7 + dy * 4} ${y - dy * 7 - dx * 4}`}
          stroke="white" strokeWidth="2" fill="none" strokeLinejoin="round" />
          : <circle cx={x} cy={y} r="3" stroke="white" fill={axis.z > 0 ? 'white' : '#071018'} />}
        <text x={visibleLength > 0.12 ? x + dx * 11 : x + 11} y={visibleLength > 0.12 ? y + dy * 11 : y - 11}
          fill={['#ff3030', '#4cdb68', '#00c8ed'][i]} fontSize="19" textAnchor="middle" dominantBaseline="central">{'abc'[i]}</text>
      </g>;
    })}
  </svg>;
}
