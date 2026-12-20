import { Compass, Globe2, Sparkles, UserCheck } from 'lucide-react';
import type { NavTab } from '../types/onewish.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface BottomNavProps {
  activeTab: NavTab;
  onSelect: (tab: NavTab) => void;
  t: TranslationBundle;
}

export default function BottomNav({ activeTab, onSelect, t }: BottomNavProps) {
  const items: { id: NavTab; label: string; icon: typeof Globe2 }[] = [
    { id: 'home', label: t.navHome, icon: Globe2 },
    { id: 'one-wish', label: t.navOneWish, icon: Sparkles },
    { id: 'listening', label: t.navListening, icon: Compass },
    { id: 'my-wish', label: t.navMyWish, icon: UserCheck },
  ];

  return (
    <nav
      aria-label="Primary Navigation"
      className="fixed bottom-0 left-0 right-0 z-40 bg-[#040916]/95 border-t border-white/10 pb-safe"
    >
      <div className="max-w-xl mx-auto grid grid-cols-4 items-center h-15">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                isActive ? 'text-amber-400' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
              <span className="text-[11px] font-medium tracking-tight whitespace-nowrap truncate max-w-[76px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
