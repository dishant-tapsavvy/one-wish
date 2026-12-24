import { Globe, LogIn, LogOut, Settings } from 'lucide-react';
import type { User } from 'firebase/auth';
import { LANGUAGE_OPTIONS, type NavTab, type SupportedLang } from '../types/onewish.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface HeaderProps {
  language: SupportedLang;
  enabledLanguages: string[];
  onChangeLanguage: (lang: SupportedLang) => void;
  user: User | null;
  wishCode?: string;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenSettings: () => void;
  onNavigate: (tab: NavTab) => void;
  simpleMode?: boolean;
  t: TranslationBundle;
}

export default function Header({
  language,
  enabledLanguages,
  onChangeLanguage,
  user,
  wishCode,
  onSignIn,
  onSignOut,
  onOpenSettings,
  onNavigate,
  simpleMode = false,
  t,
}: HeaderProps) {
  const availableLangs = LANGUAGE_OPTIONS.filter(
    (l) => enabledLanguages.length === 0 || enabledLanguages.includes(l.code),
  );

  return (
    <header className="sticky top-0 z-40 w-full bg-[#030712]/90 backdrop-blur-md border-b border-white/8">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 h-14 flex items-center justify-between gap-2">
        {/* Zone 1: Golden WISH TOGETHER Logo */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="font-display text-base sm:text-xl font-extrabold tracking-[0.14em] sm:tracking-[0.18em] gold-gradient-text whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-400 rounded py-1"
        >
          WISH TOGETHER
        </button>

        {/* Zone 2 & 3: Compact Language selector, Unique Wish Code badge, Auth button, Settings */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {!simpleMode && user && wishCode && (
            <button
              type="button"
              onClick={() => onNavigate('my-wish')}
              title={t.uniqueWishCodeLabel}
              className="h-8 px-2.5 rounded-lg bg-amber-400/15 border border-amber-400/45 font-mono-num text-[11px] sm:text-xs font-bold text-amber-300 hover:bg-amber-400/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {wishCode}
            </button>
          )}

          {!simpleMode && (
            <label className="relative flex items-center">
              <span className="sr-only">{t.interfaceLanguage}</span>
              <Globe className="w-3.5 h-3.5 text-amber-300/85 absolute left-2 pointer-events-none" />
              <select
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value as SupportedLang)}
                aria-label={t.interfaceLanguage}
                className="h-9 max-w-[92px] sm:max-w-[144px] truncate pl-6 pr-2 rounded-lg bg-slate-900/90 border border-white/12 text-xs font-medium text-slate-200 focus:outline-none focus:border-amber-400/60 cursor-pointer appearance-none"
              >
                {availableLangs.map((lang) => (
                  <option key={lang.code} value={lang.code} className="bg-slate-950 text-slate-100">
                    {lang.nativeName}
                  </option>
                ))}
              </select>
            </label>
          )}

          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              className="h-9 px-2.5 sm:px-3 rounded-lg bg-slate-900/90 border border-white/12 hover:border-amber-400/40 text-xs font-medium text-slate-200 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 text-slate-400" />
              <span className="hidden xs:inline">{t.signOut}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              title={t.signInWithGoogle}
              className="h-9 px-2.5 sm:px-3 rounded-lg bg-slate-900/70 border border-white/12 hover:border-amber-400/40 text-xs font-medium text-slate-300 hover:text-amber-200 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5 text-amber-300/80" />
              <span>{t.signIn}</span>
            </button>
          )}

          {!simpleMode && (
            <button
              type="button"
              onClick={onOpenSettings}
              aria-label={t.settingsTitle}
              className="h-9 w-9 rounded-lg bg-slate-900/90 border border-white/12 hover:border-white/25 text-slate-300 hover:text-white transition-colors flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
