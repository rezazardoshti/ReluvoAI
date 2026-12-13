export function cancellationDocument(end: string, confirmed: boolean, trial: boolean) {
  const subject = trial ? 'Ihre Anfrage zum Gratisabo' : 'Ihre Kündigung';
  return {
    title: subject + (confirmed ? ' wurde bestätigt' : ' ist eingegangen'),
    lines: [
      '## Status und Termin',
      confirmed
        ? 'Der Zahlungsanbieter hat das Enddatum bestätigt.'
        : 'Ihre Erklärung ist bei ReluvoAI eingegangen. Die Bestätigung durch den Zahlungsanbieter steht für diesen Schritt noch aus.',
      (confirmed ? 'Bestätigtes Vertragsende: ' : 'Vorgesehenes Vertragsende: ') + end,
      '## Abrechnung und Zugang',
      trial
        ? 'Endet das Gratisabo wie angegeben zum Testende, beginnt dafür keine kostenpflichtige Monatsperiode.'
        : 'Die vereinbarte Abrechnung läuft bis zum Vertragsende weiter. Ab dem Vertragsende beginnt für dieses Abo keine neue Abrechnungsperiode. Bereits fällige Beträge bleiben offen, bis sie ausgeglichen sind.',
      'Den aktuellen Status sehen Sie im Firmenkonto unter Abo & Apps.',
      'Sichern Sie benötigte Unterlagen vor dem Zugangsende. Fragen zur Datenrückgabe oder zu dieser Erklärung richten Sie an info@reluvoai.com.',
    ],
  };
}
