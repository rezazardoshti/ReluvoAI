import { createContext, useContext } from 'react';
import { translate, type Language } from '../../../packages/api-client/languages';

export const InterfaceLanguage = createContext<Language>('de');

export function InterfaceLabel({ label }: { label: string }) {
  return <>{translate(useContext(InterfaceLanguage), label)}</>;
}

export function useInterfaceText() {
  const language = useContext(InterfaceLanguage);
  const localize = (label: string) => translate(language, label);
  return { language, localize };
}
