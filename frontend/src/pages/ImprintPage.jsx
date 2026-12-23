import React, { useState } from 'react';
import CenteredPageLayout from '../components/layout/CenteredPageLayout';
import Card from '../components/common/Card';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import './ImprintPage.css';

/**
 * Compact split DE/EN flag toggle button.
 * @param {Object} props
 * @param {Function} props.onClick
 * @param {'de'|'en'} props.currentLang
 */
const SplitFlagButton = ({ onClick, currentLang }) => (
  <button
    onClick={onClick}
    className="lang-toggle-btn"
    aria-label="Switch to English / Deutsch"
    title={currentLang === 'de' ? 'Switch to English' : 'Zu Deutsch wechseln'}
  >
    <svg viewBox="0 0 60 40" width="45" height="30" className="split-flag">
      <defs>
        <clipPath id="split-diagonal">
          <polygon points="0,0 60,0 0,40" />
        </clipPath>
      </defs>
      <rect x="0" y="0" width="60" height="40" fill="#00247d" />
      <path d="M0,0 L60,40 M60,0 L0,40" stroke="white" strokeWidth="6" />
      <path d="M0,0 L60,40 M60,0 L0,40" stroke="#cf142b" strokeWidth="2" />
      <path d="M30,0 L30,40 M0,20 L60,20" stroke="white" strokeWidth="10" />
      <path d="M30,0 L30,40 M0,20 L60,20" stroke="#cf142b" strokeWidth="6" />
      <g clipPath="url(#split-diagonal)">
        <rect x="0" y="0" width="60" height="13.33" fill="black" />
        <rect x="0" y="13.33" width="60" height="13.33" fill="#dd0000" />
        <rect x="0" y="26.66" width="60" height="13.33" fill="#ffce00" />
      </g>
      <rect x="0" y="0" width="60" height="40" fill="none" stroke="#ccc" strokeWidth="1" />
    </svg>
  </button>
);

const GermanContent = () => (
  <>
    <section className="impressum-section">
      <h2>Angaben gemäß § 5 DDG</h2>
      <p>
        Frédéric Jung<br />
        Heerfleckenstr. 8<br />
        91056 Erlangen<br />
        Deutschland
      </p>

      <h2>Kontakt</h2>
      <p>
        E-Mail: <a href="mailto:contact@chainlines.cc">contact@chainlines.cc</a>
      </p>

      <h2>Verantwortlich für den Inhalt (§ 18 Abs. 2 MStV)</h2>
      <p>Frédéric Jung, Heerfleckenstr. 8, 91056 Erlangen</p>

      <h2>Haftung &amp; Lizenz</h2>
      <p>
        Dieses nicht-kommerzielle Projekt stellt historische Informationen zu Radsportteams zur Verfügung.
        Trotz sorgfältiger Pflege übernehmen wir keine Gewähr für Vollständigkeit oder Aktualität. Für Inhalte
        externer Links sind ausschließlich deren Betreiber verantwortlich.
      </p>
      <p>
        Die kuratierte Datenbank der Team-Historien steht unter der Lizenz{' '}
        <strong>Creative Commons Attribution-ShareAlike 4.0 International (CC-BY-SA 4.0)</strong>.
        Einzelne historische Fakten sind gemeinfrei.
      </p>
    </section>

    <div className="divider" />

    <section className="privacy-section">
      <h1>Datenschutzerklärung</h1>
      <p className="legal-status">Stand: Dezember 2026</p>

      <h2>1. Verantwortlicher</h2>
      <p>
        Frédéric Jung, Heerfleckenstr. 8, 91056 Erlangen, Deutschland<br />
        E-Mail: <a href="mailto:contact@chainlines.cc">contact@chainlines.cc</a>
      </p>

      <h2>2. Grundsatz: Datensparsamkeit</h2>
      <p>
        ChainLines kann vollständig ohne Anmeldung genutzt werden. Es werden keine Analyse- oder Werbetracker,
        keine externen CDNs und keine Marketing-Cookies eingesetzt. Schriftarten, Icons und Grafiken werden lokal
        über unseren eigenen Server ausgeliefert.
      </p>

      <h2>3. Hosting &amp; Server-Protokolle</h2>
      <p>
        Die Anwendung wird bei der <strong>Hetzner Online GmbH</strong> (Industriestr. 25, 91710 Gunzenhausen,
        Deutschland) auf Servern in Deutschland betrieben. Die Übertragung erfolgt ausschließlich verschlüsselt
        per HTTPS (TLS). Beim Aufruf werden technisch notwendige Server-Logfiles (z.&nbsp;B. IP-Adresse, Zeitstempel,
        aufgerufene URL, Browsertyp) zur Gewährleistung von Sicherheit und Stabilität verarbeitet
        (Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;f DSGVO) und nach spätestens 30 Tagen gelöscht oder anonymisiert.
      </p>

      <h2>4. Lokaler Speicher (localStorage)</h2>
      <p>
        ChainLines setzt keine Tracking-Cookies. Ausschließlich wenn Sie sich aktiv anmelden, werden technische
        Anmeldetokens (<code>accessToken</code> und <code>refreshToken</code>) im lokalen Speicher Ihres Browsers
        (<code>localStorage</code>) abgelegt, damit Ihre Sitzung erhalten bleibt (§&nbsp;25 Abs.&nbsp;2 TDDDG).
        Beim Abmelden werden diese Tokens entfernt.
      </p>

      <h2>5. Anmeldung mit Google (Single Sign-On)</h2>
      <p>
        Eine Anmeldung ist nur erforderlich, wenn Sie Daten bearbeiten oder Änderungen vorschlagen möchten.
        Dafür nutzen wir Google Single Sign-On (Google Ireland Limited, Gordon House, Barrow Street, Dublin 4,
        Irland; Datenübermittlung in die USA auf Grundlage des EU-U.S. Data Privacy Framework). Rechtsgrundlage
        ist Art.&nbsp;6 Abs.&nbsp;1 lit.&nbsp;b und f DSGVO.
      </p>
      <p>
        Die Nutzung und Übertragung von Informationen, die von Google-APIs erhalten wurden, an eine andere App
        durch ChainLines erfolgt in Übereinstimmung mit der{' '}
        <a
          href="https://developers.google.com/terms/api-services-user-data-policy"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google API Services User Data Policy
        </a>
        , einschließlich der Bestimmungen zur eingeschränkten Nutzung (Limited Use requirements). Wir erfassen
        über den Google-Login ausschließlich Ihren Namen, Ihre E-Mail-Adresse, Ihre Google-Nutzer-ID und ggf.
        Ihr Profilbild. Diese Daten dienen allein der Authentifizierung, der Anzeige Ihres Kontos und der
        Nachvollziehbarkeit von Änderungsvorschlägen (Audit-Log). Sie werden nicht verkauft, nicht für Werbung
        genutzt und nicht an Dritte weitergegeben.
      </p>

      <h2>6. Beiträge &amp; Kontolöschung</h2>
      <p>
        Wenn Sie als angemeldeter Nutzer Änderungen an Team- oder Sponsorendaten einreichen, werden diese zur
        Qualitätssicherung und Moderation in einer Änderungshistorie gespeichert. Sie können Ihr Konto jederzeit
        direkt in Ihrem Benutzermenü löschen: Ihr Nutzerkonto wird dabei endgültig entfernt und Verweise auf
        Ihren Account in der Änderungshistorie werden vollständig anonymisiert.
      </p>

      <h2>7. Ihre Rechte</h2>
      <p>
        Sie haben nach der DSGVO das Recht auf Auskunft (Art.&nbsp;15), Berichtigung (Art.&nbsp;16), Löschung
        (Art.&nbsp;17), Einschränkung der Verarbeitung (Art.&nbsp;18), Datenübertragbarkeit (Art.&nbsp;20),
        Widerspruch (Art.&nbsp;21) sowie auf Widerruf erteilter Einwilligungen (Art.&nbsp;7 Abs.&nbsp;3).
        Wenden Sie sich dafür einfach an{' '}
        <a href="mailto:contact@chainlines.cc">contact@chainlines.cc</a>. Zudem besteht ein Beschwerderecht
        bei einer Datenschutz-Aufsichtsbehörde (z.&nbsp;B. Bayerisches Landesamt für Datenschutzaufsicht, BayLDA).
      </p>
    </section>
  </>
);

const EnglishContent = () => (
  <>
    <section className="impressum-section">
      <h2>Information pursuant to § 5 DDG</h2>
      <p>
        Frédéric Jung<br />
        Heerfleckenstr. 8<br />
        91056 Erlangen<br />
        Germany
      </p>

      <h2>Contact</h2>
      <p>
        Email: <a href="mailto:contact@chainlines.cc">contact@chainlines.cc</a>
      </p>

      <h2>Editorial Responsibility (§ 18 (2) MStV)</h2>
      <p>Frédéric Jung, Heerfleckenstr. 8, 91056 Erlangen, Germany</p>

      <h2>Liability &amp; License</h2>
      <p>
        This non-commercial project provides historical information about cycling teams. While we maintain the
        data carefully, we make no warranty regarding completeness or accuracy. External websites linked from
        this site are solely the responsibility of their operators.
      </p>
      <p>
        The curated database of cycling team histories is licensed under{' '}
        <strong>Creative Commons Attribution-ShareAlike 4.0 International (CC-BY-SA 4.0)</strong>.
        Individual historical facts are public domain.
      </p>
    </section>

    <div className="divider" />

    <section className="privacy-section">
      <h1>Privacy Policy</h1>
      <p className="legal-status">Last updated: December 2026</p>

      <h2>1. Controller</h2>
      <p>
        Frédéric Jung, Heerfleckenstr. 8, 91056 Erlangen, Germany<br />
        Email: <a href="mailto:contact@chainlines.cc">contact@chainlines.cc</a>
      </p>

      <h2>2. Privacy by Design</h2>
      <p>
        ChainLines can be used completely without an account. We do not use analytics, advertising trackers,
        external CDNs, or marketing cookies. All fonts, icons, and assets are self-hosted directly from our
        own server.
      </p>

      <h2>3. Hosting &amp; Server Logs</h2>
      <p>
        This application is hosted by <strong>Hetzner Online GmbH</strong> (Industriestr. 25, 91710 Gunzenhausen,
        Germany) on servers located in Germany. All connections are encrypted via HTTPS (TLS). Technically
        necessary server access logs (e.g., IP address, timestamp, requested URL, browser type) are processed
        to ensure security and stability (Art.&nbsp;6(1)(f) GDPR) and deleted or anonymized within 30 days.
      </p>

      <h2>4. Browser Storage (localStorage)</h2>
      <p>
        ChainLines does not set tracking cookies. Only when you actively sign in are authentication tokens
        (<code>accessToken</code> and <code>refreshToken</code>) stored in your browser&apos;s{' '}
        <code>localStorage</code> to keep your session active (§&nbsp;25(2) TDDDG). Signing out removes them.
      </p>

      <h2>5. Sign-In with Google (Single Sign-On)</h2>
      <p>
        Signing in is only required if you want to edit data or submit change proposals. Authentication uses
        Google Single Sign-On (Google Ireland Limited, Gordon House, Barrow Street, Dublin 4, Ireland;
        US transfers covered under the EU-U.S. Data Privacy Framework). Legal basis: Art.&nbsp;6(1)(b) and (f) GDPR.
      </p>
      <p>
        The use and transfer to any other app of information received from Google APIs will adhere to{' '}
        <a
          href="https://developers.google.com/terms/api-services-user-data-policy"
          target="_blank"
          rel="noopener noreferrer"
        >
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements. We only collect your full name, email address, and profile
        picture (along with your Google user ID) solely for authentication, displaying your account, and
        attributing/moderating edits within the app. We never sell this data, use it for advertising, or share
        it with third parties.
      </p>

      <h2>6. Contributions &amp; Account Deletion</h2>
      <p>
        When signed-in users submit edits to team or sponsor records, those changes are recorded in an audit
        history for quality assurance and moderation. You can permanently delete your account at any time from
        your user menu: your account record is removed and references to your account across the edit history
        are anonymized.
      </p>

      <h2>7. Your Rights</h2>
      <p>
        Under the GDPR, you have the right to access (Art.&nbsp;15), rectification (Art.&nbsp;16), erasure
        (Art.&nbsp;17), restriction of processing (Art.&nbsp;18), data portability (Art.&nbsp;20), objection
        (Art.&nbsp;21), and withdrawal of consent (Art.&nbsp;7(3)). To exercise any of these rights, email{' '}
        <a href="mailto:contact@chainlines.cc">contact@chainlines.cc</a>. You also have the right to lodge a
        complaint with a data protection supervisory authority (such as the Bavarian Data Protection Authority,
        BayLDA).
      </p>
    </section>
  </>
);

/**
 * Bilingual Legal Notice (Impressum) and Privacy Policy page.
 */
function ImprintPage() {
  const [lang, setLang] = useState('de');

  useDocumentMeta({
    title: lang === 'de' ? 'Impressum & Datenschutz — ChainLines' : 'Legal Notice & Privacy — ChainLines',
    description: lang === 'de'
      ? 'Impressum (§ 5 DDG) und Datenschutzerklärung von ChainLines.'
      : 'Legal notice (§ 5 DDG) and GDPR privacy policy for ChainLines.',
    canonicalPath: '/imprint',
  });

  const toggleLanguage = () => {
    setLang((prev) => (prev === 'de' ? 'en' : 'de'));
  };

  return (
    <CenteredPageLayout>
      <Card
        title={lang === 'de' ? 'Impressum' : 'Legal Notice'}
        headerActions={<SplitFlagButton onClick={toggleLanguage} currentLang={lang} />}
      >
        {lang === 'de' ? <GermanContent /> : <EnglishContent />}
      </Card>
    </CenteredPageLayout>
  );
}

export default ImprintPage;
