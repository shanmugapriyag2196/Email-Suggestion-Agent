type Props = { stats: { newCount: number; needsReply: number; high: number } };

export function StatsRow({ stats }: Props) {
  const cards = [
    { label: 'New (unread)', value: stats.newCount },
    { label: 'Needs reply', value: stats.needsReply },
    { label: 'High priority', value: stats.high },
  ];
  return (
    <section className="stats" aria-label="Summary">
      {cards.map((c) => (
        <div className="stat" key={c.label}>
          <div className="stat-value">{c.value}</div>
          <div className="stat-label">{c.label}</div>
        </div>
      ))}
    </section>
  );
}
