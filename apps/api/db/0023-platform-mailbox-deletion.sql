-- Freigegeben am 23.11.2026: globale Löschung durch Superadmins aus beiden Ansichten.
-- Authentifizierter Firmenkontext, Passwort, Revision und Protokoll bleiben im Backend verpflichtend.
-- document_contents wird über den vorhandenen Fremdschlüssel mitgelöscht.
ALTER POLICY document_platform_delete ON document_transfers
  USING (company_id::text=current_setting('app.document_platform_company',true));
