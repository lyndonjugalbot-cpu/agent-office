import type { RosterCard } from '@agent-office/shared';

export function RosterCardView({ card, selected, onSelect }: { card: RosterCard; selected: boolean; onSelect(): void }) {
  return (
    <button
      data-testid={`roster-card-${card.slug}`}
      onClick={onSelect}
      className={`rounded-xl border border-line bg-surface p-3 text-left backdrop-blur-md hover:border-accent outline-none focus-visible:ring-2 focus-visible:ring-accent ${selected ? 'ring-2 ring-accent' : ''}`}
    >
      <div className="flex items-center gap-2 font-medium">
        <span style={{ color: card.color }}>{card.emoji}</span>
        {card.name}
      </div>
      <p className="mt-1 line-clamp-2 text-xs text-muted">{card.description}</p>
    </button>
  );
}
