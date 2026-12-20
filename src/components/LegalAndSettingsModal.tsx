import { ShieldCheck, X } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations.ts';
import { LANGUAGE_OPTIONS, type CountryConfig, type SupportedLang } from '../types/onewish.ts';

export type ModalTab = 'settings' | 'privacy' | 'terms' | 'refund' | 'contact';

interface LegalAndSettingsModalProps {
  activeTab: ModalTab | null;
  onClose: () => void;
  onSelectTab: (tab: ModalTab) => void;
  language: SupportedLang;
  onChangeLanguage: (lang: SupportedLang) => void;
  selectedCountry: CountryConfig;
  countryCatalog: CountryConfig[];
  onChangeCountry: (c: CountryConfig) => void;
  isAdmin?: boolean;
  onOpenAdmin?: () => void;
  t: TranslationBundle;
}

export default function LegalAndSettingsModal({
  activeTab,
  onClose,
  onSelectTab,
  language,
  onChangeLanguage,
  selectedCountry,
  countryCatalog,
  onChangeCountry,
  isAdmin,
  onOpenAdmin,
  t,
}: LegalAndSettingsModalProps) {
  if (!activeTab) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
      <div className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-3xl bg-[#050b1a] border border-white/15 p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-amber-300">{t.settingsTitle}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="p-2 rounded-lg bg-slate-900 text-slate-300 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
          {(
            [
              { id: 'settings', label: t.preferencesTab },
              { id: 'privacy', label: t.privacy },
              { id: 'terms', label: t.terms },
              { id: 'refund', label: t.refundPolicy },
              { id: 'contact', label: t.contact },
            ] as const
          ).map((tabItem) => (
            <button
              key={tabItem.id}
              type="button"
              onClick={() => onSelectTab(tabItem.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                activeTab === tabItem.id
                  ? 'bg-amber-400 text-slate-950 font-semibold'
                  : 'bg-slate-900 text-slate-300 hover:text-white'
              }`}
            >
              {tabItem.label}
            </button>
          ))}
        </div>

        {activeTab === 'settings' && (
          <div className="space-y-4 text-xs text-slate-300">
            <div>
              <label className="block font-medium text-white mb-1.5">{t.interfaceLanguage}</label>
              <select
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value as SupportedLang)}
                className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-white/15 text-white"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.label})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-white mb-1.5">
                {t.countryTimezoneLabel}
              </label>
              <select
                value={selectedCountry.code}
                onChange={(e) => {
                  const found = countryCatalog.find((c) => c.code === e.target.value);
                  if (found) onChangeCountry(found);
                }}
                className="w-full h-10 px-3 rounded-xl bg-slate-900 border border-white/15 text-white"
              >
                {countryCatalog.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name} · {c.timezone}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-slate-400 leading-relaxed">{t.clockSyncNote}</p>

            {isAdmin && onOpenAdmin && (
              <div className="pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={onOpenAdmin}
                  className="w-full min-h-10 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/25 font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{t.openAdminConsole}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'privacy' && (
          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <h3 className="text-sm font-semibold text-white">{t.privacyHeading}</h3>
            <p>{t.privacyPara1}</p>
            <p>{t.privacyPara2}</p>
          </div>
        )}

        {activeTab === 'terms' && (
          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <h3 className="text-sm font-semibold text-white">{t.termsHeading}</h3>
            <p>{t.termsPara1}</p>
            <p>{t.termsPara2}</p>
          </div>
        )}

        {activeTab === 'refund' && (
          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <h3 className="text-sm font-semibold text-white">{t.refundHeading}</h3>
            <p>{t.refundPara1}</p>
            <p>{t.refundPara2}</p>
          </div>
        )}

        {activeTab === 'contact' && (
          <div className="space-y-3 text-xs text-slate-300 leading-relaxed">
            <h3 className="text-sm font-semibold text-white">{t.contactHeading}</h3>
            <p>{t.contactPara1}</p>
            <p className="font-mono-num text-amber-300">support@onewish2027.org</p>
          </div>
        )}
      </div>
    </div>
  );
}
