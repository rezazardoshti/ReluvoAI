import { Fragment } from 'react';
import logo from '../../../assets/branding/ReluvoAI.jpeg';
import './public.css';
import './legal.css';

export const registrationTermsVersion = import.meta.env.VITE_REGISTRATION_TERMS_VERSION?.trim();
const preview = !registrationTermsVersion;
const provider = 'Reza Zardoshtizadeh Yazdi, Spitzgarten 9, 59494 Soest, Deutschland';
const email = 'info@reluvoai.com';
const pages = [
  ['/impressum', 'Impressum'],
  ['/datenschutz', 'Datenschutz'],
  ['/agb', 'AGB'],
  ['/auftragsverarbeitung', 'Auftragsverarbeitung'],
] as const;

export function LegalLinks() {
  return (
    <nav className="legal-links" aria-label="Rechtliche Informationen">
      {pages.map(([path, title]) => (
        <a key={path} href={path} aria-current={location.pathname === path ? 'page' : undefined}>
          {title}
        </a>
      ))}
    </nav>
  );
}

export function LegalPage({ path }: { path: string }) {
  const title = pages.find(([url]) => url === path)?.[1];
  return (
    <div className="company-public">
      <header className="company-public-header">
        <a href="/" aria-label="ReluvoAI Startseite">
          <img src={logo} alt="ReluvoAI" />
        </a>
        <a href="/registrieren">Firma registrieren</a>
      </header>
      <main className="legal-page">
        <h1>{title}</h1>
        {preview && (
          <p className="legal-note">
            Prüffassung. Die Veröffentlichung als verbindliche Fassung steht noch aus.
          </p>
        )}
        {registrationTermsVersion && <p>Fassung {registrationTermsVersion}</p>}
        {path === '/impressum' && (
          <>
            <h2>Anbieter</h2>
            <p>{provider}</p>
            <h2>Kontakt</h2>
            <p>
              E-Mail <a href={'mailto:' + email}>{email}</a>
            </p>
            <p>
              Telefon <a href="tel:+4917659992338">+49 176 59992338</a>
            </p>
          </>
        )}
        {path === '/agb' && <LegalSections sections={terms} />}
        {path === '/datenschutz' && <LegalSections sections={privacy} />}
        {path === '/auftragsverarbeitung' && <LegalSections sections={processing} />}
      </main>
      <footer className="company-public-footer">
        <LegalLinks />
      </footer>
    </div>
  );
}

type Section = readonly [heading: string, ...paragraphs: string[]];
function LegalSections({ sections }: { sections: readonly Section[] }) {
  return sections.map(([title, ...paragraphs]) => (
    <section key={title}>
      <h2>{title}</h2>
      {paragraphs.map((paragraph) => (
        <Fragment key={paragraph}>
          <p>{paragraph}</p>
        </Fragment>
      ))}
    </section>
  ));
}

const terms = [
  [
    '1. Anbieter und Vertragspartner',
    provider +
      ' betreibt ReluvoAI Team. Das Angebot richtet sich an Unternehmer im Sinne von § 14 BGB, die ReluvoAI im Rahmen ihrer gewerblichen oder selbständigen beruflichen Tätigkeit nutzen. Die registrierende Person bestätigt, dass sie für das Unternehmen handeln darf.',
    'Das Firmenkonto entsteht nach der Bestätigung der E-Mail-Adresse. Die Registrierung allein begründet weder ein kostenpflichtiges Abonnement noch eine Zahlungsverpflichtung. Ein kostenpflichtiger Vertrag setzt die gesonderte Bestätigung des konkreten Angebots voraus. Individuelle Vereinbarungen haben Vorrang.',
  ],
  [
    '2. Leistung und Mitwirkung',
    'ReluvoAI stellt die im Paket aufgeführten Anwendungen über das Internet bereit. Das Angebot bestimmt die enthaltenen Apps, Mengen, Abrechnungsgrundlagen und vereinbarten Zusatzleistungen. Die Firma verwaltet ihre Zugänge und Berechtigungen und entzieht ausgeschiedenen Beschäftigten den Zugriff.',
    'Die Firma ist für die Rechtmäßigkeit ihrer Inhalte und für die Unterrichtung ihrer Beschäftigten verantwortlich. Je nach Einsatz können insbesondere Datenschutz, Arbeitsrecht und Mitbestimmung zu berücksichtigen sein. Soweit ReluvoAI personenbezogene Daten im Auftrag verarbeitet, schließen die Parteien vor Beginn dieser Verarbeitung eine Vereinbarung nach Art. 28 DSGVO.',
    'Automatisch erkannte Belegangaben und berechnete Berichte sind vor ihrer Verwendung anhand der Originalunterlagen zu prüfen.',
  ],
  [
    '3. Testphase, Preise und Abrechnung',
    'Ein kostenloser Zeitraum gilt, wenn er in der Buchungsübersicht ausgewiesen ist. Eine Buchung mit Testphase kann bis zu deren Ende im Firmenkonto gestoppt werden. Wenn die Buchung weiterläuft, beginnt die kostenpflichtige Laufzeit mit der ersten zahlungspflichtigen Abrechnungsperiode.',
    'Maßgeblich sind der vor dem Abschluss angezeigte Preis, die vereinbarte Preisgrundlage und die ausgewiesenen Steuern. Festpreise gelten je Firma. Bei personenbezogenen Preisen gelten die im Angebot ausgewiesene Staffel, Zählweise und Regeln für Änderungen. Zusätzliche Kosten durch Paketwechsel werden vor der Bestätigung angezeigt. Monatsraten werden über die gewählte Zahlungsmethode abgewickelt.',
  ],
  [
    '4. Laufzeit, Kündigung und Vertragsende',
    'Erstlaufzeit, Kündigungsfrist und Verlängerung ergeben sich aus dem bestätigten Angebot. Bei fest vereinbarten Laufzeiten sieht die Plattform regelmäßig 14 Tage Kündigungsfrist vor. Eine ordentliche Kündigung während einer Mindestlaufzeit beendet die Abrechnung zum wirksamen Vertragsende. Sie löst keine sofortige Fälligkeit aller restlichen Monatsraten aus.',
    'Kündigungen können über Abo & Apps oder per E-Mail an reluvoai@gmail.com übermittelt werden. Die Kündigung geht mit Zugang beim Anbieter ein. Die technische Bestätigung enthält den Bearbeitungsstand oder das vorgesehene Vertragsende. Das Recht zur außerordentlichen Kündigung aus wichtigem Grund bleibt bestehen. Bereits fällige Forderungen bleiben nach Vertragsende geschuldet.',
    'Die Parteien stimmen vor Vertragsende die Herausgabe oder Löschung von Kundendaten ab. Für Auftragsdaten gelten die AVV und gesetzliche Aufbewahrungspflichten.',
  ],
  [
    '5. Support, Mängel und Haftung',
    'Die Firma kann Störungen und Mängel an info@reluvoai.com melden. Beschreiben Sie nach Möglichkeit das betroffene Modul, den Zeitpunkt und den beobachteten Fehler. Gesetzliche Ansprüche wegen Leistungsstörungen und Mängeln bleiben bestehen.',
    'Bei einer fehlgeschlagenen Zahlung kann die Firma den Status im Firmenkonto prüfen und die Zahlungsart beim Zahlungsanbieter aktualisieren. Fälligkeit, Verzug und weitere Ansprüche richten sich nach dem konkreten Vertrag und den gesetzlichen Vorschriften. Die Anwendung kann kostenpflichtige Funktionen nach Ende des bezahlten oder eingeräumten Zugangszeitraums sperren.',
    'Die Firma sollte benötigte Unterlagen vor dem Zugangsende sichern und bei Bedarf die Datenrückgabe über den Support anfragen. Die Herausgabe in einem vereinbarten Format sowie Rückgabe, Löschung und Sicherungskopien richten sich nach dem Hauptvertrag, der AVV und den gesetzlichen Pflichten.',
    'Für Schäden gelten die gesetzlichen Vorschriften. Insbesondere bleiben Ansprüche wegen Vorsatz, grober Fahrlässigkeit, Verletzung von Leben, Körper oder Gesundheit und nach zwingendem Produkthaftungsrecht unberührt.',
  ],
  [
    '6. Änderung der Bedingungen',
    'Eine neue AGB-Fassung wird unter Angabe ihres Datums bereitgestellt. Für bestehende Verträge bedürfen Änderungen einer wirksamen Vereinbarung. Das Einstellen einer neuen Fassung ändert einen laufenden Vertrag allein nicht.',
  ],
] as const satisfies readonly Section[];

const privacy = [
  [
    'Verantwortlicher und Kontakt',
    provider + '. Datenschutzanfragen richten Sie an ' + email + '.',
  ],
  [
    'Website, Anmeldung und Sicherheit',
    'Beim Aufruf verarbeitet der Server Verbindungsdaten wie IP-Adresse, Zeitpunkt, angeforderte URL und technische Angaben des Browsers. Die Verarbeitung dient der Auslieferung, Stabilität und Abwehr von Missbrauch. Rechtsgrundlage ist Art. 6 Abs. 1 Buchst. f DSGVO. Das berechtigte Interesse liegt im sicheren Betrieb des Dienstes.',
    'Für Anmeldung und Sitzungsverwaltung werden notwendige Sitzungsinformationen gespeichert. Sprache und Darstellung werden gespeichert, wenn Sie sie auswählen. Soweit dies für eine ausdrücklich gewünschte Funktion unbedingt erforderlich ist, erfolgt der Zugriff nach § 25 Abs. 2 Nr. 2 TDDDG.',
  ],
  [
    'Registrierung, Vertrag und Kundenkontakt',
    'Wir verarbeiten Firmen-, Kontakt- und Zugangsdaten, den Status der E-Mail-Bestätigung, Angaben zur Buchung, Rechnungen und Zahlungsstatus. Bei natürlichen Personen, die selbst Vertragspartner sind, stützen wir die Vertragsabwicklung auf Art. 6 Abs. 1 Buchst. b DSGVO. Bei Ansprechpartnern einer Firma ist Art. 6 Abs. 1 Buchst. f DSGVO maßgeblich. Unser Interesse ist die Abwicklung des Firmenvertrags. Abrechnungsdaten werden bei gesetzlichen Pflichten nach Art. 6 Abs. 1 Buchst. c DSGVO verarbeitet.',
    'Die als Pflichtfelder bezeichneten Registrierungsangaben sind für Einrichtung und Absicherung des Firmenkontos erforderlich. Ohne sie kann das Konto nicht eingerichtet werden. Für eine kostenpflichtige Buchung sind die im Checkout geforderten Zahlungsangaben erforderlich. Freiwillige Angaben bleiben als solche kenntlich.',
  ],
  [
    'Hosting, E-Mail, Zahlung und mobile Mitteilungen',
    'ReluvoAI nutzt einen IONOS-VPS für das Hosting und IONOS für den E-Mail-Versand. Zahlungen laufen über Stripe. Bei einer Zahlung verarbeitet Stripe je nach Zahlungsmethode unter anderem Kontaktdaten, Abrechnungsdaten und Zahlungsinformationen. ReluvoAI erhält Buchungs- und Zahlungsstatus sowie die für seine Abrechnung notwendigen Informationen.',
    'Bei aktivierten Push-Mitteilungen werden Gerätetoken und Zustellinformationen über den eingesetzten Push-Dienst und den jeweiligen Betriebssystemanbieter verarbeitet. Die Belegerkennung in der derzeitigen Anwendung verwendet lokale Textextraktion und OCR.',
  ],
  [
    'Beschäftigtendaten',
    'Setzt Ihr Arbeitgeber die Plattform für Arbeitszeiten, Schichten, Urlaub, Krankmeldungen, Abrechnungen, Dokumente, Nachrichten oder Standortangaben beim Stempeln ein, bestimmt er die Zwecke und die rechtliche Grundlage. ReluvoAI verarbeitet diese Inhalte im Auftrag. Für Auskünfte zu diesen Daten wenden Sie sich bitte an Ihren Arbeitgeber.',
  ],
  [
    'Speicherdauer',
    'Kontodaten werden für die Bereitstellung des Kontos und die Abwicklung des Vertrags gespeichert. Vertrags- und Abrechnungsunterlagen werden danach entsprechend den anwendbaren gesetzlichen Fristen aufbewahrt. Soweit Daten zur Abwehr oder Durchsetzung von Ansprüchen erforderlich sind, richtet sich die Dauer nach dem jeweiligen Anspruch und seiner Verjährung. Für Auftragsdaten gelten die Weisungen und die vereinbarten Löschregeln.',
  ],
  [
    'Ihre Rechte',
    'Sie haben nach Maßgabe der DSGVO Anspruch auf Auskunft, Berichtigung, Löschung, Einschränkung und Datenübertragbarkeit. Bei einer Verarbeitung aufgrund berechtigter Interessen können Sie aus Gründen Ihrer besonderen Situation Widerspruch einlegen. Eine erteilte Einwilligung können Sie mit Wirkung für die Zukunft widerrufen.',
    'Sie können sich bei einer Datenschutzaufsichtsbehörde beschweren, insbesondere an Ihrem gewöhnlichen Aufenthaltsort, Ihrem Arbeitsplatz oder dem Ort des vermuteten Verstoßes. Für Nordrhein-Westfalen ist die Landesbeauftragte für Datenschutz und Informationsfreiheit Nordrhein-Westfalen erreichbar.',
  ],
] as const satisfies readonly Section[];

const processing = [
  [
    '1. Geltungsbereich',
    'Auftraggeber ist die buchende Firma. Auftragnehmer ist ' +
      provider +
      '. Gegenstand ist die Bereitstellung der gebuchten Funktionen nach Weisung der Firma für die Dauer der Nutzung. Dieser Text ist die Grundlage für die individuelle Vereinbarung nach Art. 28 DSGVO.',
  ],
  [
    '2. Daten, Personen und Verarbeitung',
    'Betroffene sind insbesondere Beschäftigte, Administratoren und gegebenenfalls Geschäftskontakte. Je nach Modul umfasst der Auftrag Stamm-, Kontakt- und Berechtigungsdaten, Arbeitszeiten, Schichten, Projektzuordnungen, Nachrichten, Belege und Anhänge, Abrechnungsdaten sowie gegebenenfalls Standortdaten. Abwesenheitsmeldungen und Nachweise können Gesundheitsdaten enthalten. Die Verarbeitung dient der Erfassung, Organisation, Speicherung, Bereitstellung, Berichtigung, Auswertung und Löschung im Auftrag.',
  ],
  [
    '3. Weisungen, Vertraulichkeit und Sicherheit',
    'ReluvoAI verarbeitet Auftragsdaten nur auf dokumentierte Weisung, auch bei Übermittlungen in Drittländer. Bei einer gesetzlichen Pflicht informiert ReluvoAI die Firma vorab, soweit das Gesetz dies erlaubt. Hält ReluvoAI eine Weisung für datenschutzwidrig, informiert es die Firma unverzüglich. Zugriffsberechtigte Personen werden zur Vertraulichkeit verpflichtet. ReluvoAI setzt die vereinbarten technischen und organisatorischen Maßnahmen nach Art. 32 DSGVO um.',
  ],
  [
    '4. Weitere Auftragsverarbeiter',
    'Weitere Auftragsverarbeiter dürfen nach vorheriger schriftlicher Genehmigung eingesetzt werden. Bei allgemeiner Genehmigung informiert ReluvoAI die Firma vor einer beabsichtigten Hinzuziehung oder Ersetzung, damit sie widersprechen kann. Den weiteren Auftragsverarbeitern werden die gleichen Datenschutzpflichten auferlegt. ReluvoAI bleibt gegenüber der Firma für die Erfüllung dieser Pflichten verantwortlich.',
  ],
  [
    '5. Unterstützung und Nachweise',
    'ReluvoAI unterstützt die Firma bei Betroffenenanfragen und den Pflichten aus Art. 32 bis 36 DSGVO. Verletzungen des Schutzes personenbezogener Daten meldet ReluvoAI der Firma unverzüglich nach Bekanntwerden. ReluvoAI stellt die zum Nachweis der Pflichten erforderlichen Informationen bereit und ermöglicht Überprüfungen einschließlich Inspektionen.',
  ],
  [
    '6. Anhänge und technische Maßnahmen',
    'Anlage 1 hält pro Modul Zwecke, Datenkategorien, Personengruppen und die Dauer fest. Anlage 2 beschreibt Zugriffsschutz, Rollenvergabe, Mandantentrennung, Transportverschlüsselung, Protokollierung, Datensicherung, Wiederherstellung und das Vorgehen bei Sicherheitsvorfällen. Anlage 3 benennt genehmigte Unterauftragsverarbeiter, Verarbeitungsorte, Aufgaben und gegebenenfalls Garantien für Drittlandübermittlungen.',
    'Änderungen an Unterauftragsverarbeitern werden über den vereinbarten Kontakt vorab mitgeteilt. Die Anlagen legen Informationsfrist, Widerspruchsweg und das weitere Verfahren bei einem Widerspruch fest.',
  ],
  [
    '7. Rückgabe oder Löschung',
    'Nach Ende der Verarbeitung gibt ReluvoAI die Auftragsdaten nach Wahl der Firma zurück oder löscht sie einschließlich bestehender Kopien, soweit keine gesetzliche Aufbewahrungspflicht entgegensteht. Das Verfahren, die Fristen und der Umgang mit Sicherungskopien werden in den Anlagen vereinbart.',
  ],
] as const satisfies readonly Section[];
