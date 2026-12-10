export function PlannedFeature({ name, description }: { name: string; description: string }) {
  return (
    <section className="panel panel-body">
      <span className="badge">In Vorbereitung</span>
      <h2 style={{ marginTop: 18 }}>{name}</h2>
      <p>{description}</p>
      <p className="subtitle">
        Diese App ist noch in Vorbereitung. Sobald sie verfügbar ist, können Sie hier damit
        arbeiten.
      </p>
      <a className="text-button" href="/app">
        Zur App-Übersicht →
      </a>
    </section>
  );
}
