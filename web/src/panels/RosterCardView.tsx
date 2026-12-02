import type { RosterCard } from '@agent-office/shared';

export function RosterCardView({ card, selected, onSelect }: { card: RosterCard; selected: boolean; onSelect(): void }) {
  return (
    <button
      data-testid={`roster-card-${card.slug}`}
      onClick={onSelect}
      className={`rounded bg-slate-800 p-3 text-left hover:bg-slate-700 ${selected ? 'ring-2 ring-sky-500' : ''}`}
    >
      <div className="flex items-center gap-2 font-medium">
        <span style={{ color: card.color }}>{card.emoji}</span>
        {card.name}
      </div>
      <p className="mt-1 line-clamp-2 text-xs text-slate-400">{card.description}</p>
    </button>
  );
}
