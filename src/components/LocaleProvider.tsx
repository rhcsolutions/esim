'use client';
import React, { createContext, useCallback, useContext } from 'react';

// Hands the visitor's language and its dictionary (made on the server) to the
// form, so its labels and messages are translated without a second request.
type Ctx = { locale: string; t: (s: string) => string };

const LocaleContext = createContext<Ctx>({ locale: 'en', t: (s) => s });

export function useLocale(): Ctx {
  return useContext(LocaleContext);
}

export default function LocaleProvider({ locale, messages = {}, children }: { locale: string; messages?: Record<string, string>; children: React.ReactNode }) {
  const t = useCallback((s: string) => (s == null ? s : messages[String(s).trim()] ?? s), [messages]);
  return <LocaleContext.Provider value={{ locale, t }}>{children}</LocaleContext.Provider>;
}
