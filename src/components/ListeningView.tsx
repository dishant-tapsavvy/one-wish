import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Flag,
  Globe2,
  Heart,
  Languages,
  Lock,
  MapPin,
  Shuffle,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  fetchPublicWishes,
  heartPublicWish,
  reportPublicWish,
  translateDisplayedWish,
} from '../lib/onewish-service.ts';
import {
  LANGUAGE_OPTIONS,
  WISH_CATEGORIES,
  type CountryConfig,
  type SupportedLang,
  type Wish,
  type WishCategory,
} from '../types/onewish.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface ListeningViewProps {
  user: User | null;
  wishCode?: string;
  shareCount?: number;
  joinedCount?: number;
  language: SupportedLang;
  countryCatalog: CountryConfig[];
  celebrationActive: boolean;
  onSignIn: () => void;
  t: TranslationBundle;
}

export default function ListeningView({
  user,
  wishCode,
  shareCount: _shareCount = 0,
  joinedCount = 0,
  language,
  countryCatalog,
  celebrationActive,
  onSignIn,
  t,
}: ListeningViewProps) {
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [visibleCount, setVisibleCount] = useState(18);
  const [loading, setLoading] = useState(true);

  const [selectedCategory, setSelectedCategory] = useState<WishCategory | 'All'>('All');
  const [selectedCountryCode, setSelectedCountryCode] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'rank' | 'hearts' | 'newest'>('rank');
  const [spotlightWish, setSpotlightWish] = useState<Wish | null>(null);
  const [heartedIds, setHeartedIds] = useState<Record<string, boolean>>({});
  const [translations, setTranslations] = useState<Record<string, { text: string; newYearWishText?: string }>>({});
  const [translatingId, setTranslatingId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<Wish | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setVisibleCount(18);
    try {
      const res = await fetchPublicWishes({
        category: selectedCategory,
        countryCode: selectedCountryCode,
        sortBy,
        pageSize: 120,
      });
      setWishes(res.wishes);
    } catch {
      setWishes([]);
    } finally {
      setLoading(false);
    }
  }, [selectedCategory, selectedCountryCode, sortBy]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  const visibleWishes = useMemo(() => wishes.slice(0, visibleCount), [wishes, visibleCount]);
  const hasMore = wishes.length > visibleCount;

  const handleLoadMore = () => {
    setVisibleCount((prev) => prev + 18);
  };

  const handleRandomWish = () => {
    if (wishes.length === 0) return;
    const idx = Math.floor(Math.random() * wishes.length);
    setSpotlightWish(wishes[idx]);
  };

  const similarWishes = useMemo(() => {
    if (!spotlightWish) return [];
    return wishes
      .filter((w) => w.uid !== spotlightWish.uid && w.category === spotlightWish.category)
      .slice(0, 3);
  }, [spotlightWish, wishes]);

  const handleHeart = async (wish: Wish) => {
    if (!user) {
      onSignIn();
      return;
    }
    if (heartedIds[wish.uid]) return;
    try {
      const added = await heartPublicWish(wish.uid, user.uid);
      setHeartedIds((prev) => ({ ...prev, [wish.uid]: true }));
      if (added) {
        setWishes((prev) =>
          prev.map((w) => (w.uid === wish.uid ? { ...w, heartsCount: w.heartsCount + 1 } : w)),
        );
        if (spotlightWish?.uid === wish.uid) {
          setSpotlightWish({ ...spotlightWish, heartsCount: spotlightWish.heartsCount + 1 });
        }
      }
    } catch {
      setActionNotice('Unable to send appreciation right now.');
    }
  };

  const handleTranslate = async (wish: Wish) => {
    if (!user) {
      onSignIn();
      return;
    }
    if (translations[wish.uid]) {
      setTranslations((prev) => {
        const copy = { ...prev };
        delete copy[wish.uid];
        return copy;
      });
      return;
    }
    const targetName = LANGUAGE_OPTIONS.find((l) => l.code === language)?.label || 'English';
    setTranslatingId(wish.uid);
    try {
      const [translatedMain, translatedNy] = await Promise.all([
        translateDisplayedWish(wish.text, targetName),
        wish.newYearWishText
          ? translateDisplayedWish(wish.newYearWishText, targetName)
          : Promise.resolve(undefined),
      ]);
      setTranslations((prev) => ({
        ...prev,
        [wish.uid]: {
          text: translatedMain,
          ...(translatedNy ? { newYearWishText: translatedNy } : {}),
        },
      }));
    } catch (err) {
      setActionNotice(err instanceof Error ? err.message : 'Translation is currently unavailable.');
    } finally {
      setTranslatingId(null);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !reportTarget || reportReason.trim().length < 3) return;
    try {
      await reportPublicWish(reportTarget.uid, user.uid, reportReason);
      setReportTarget(null);
      setReportReason('');
      setActionNotice('Report submitted to moderation team. Thank you for keeping WISH TOGETHER safe.');
    } catch {
      setActionNotice('Could not submit report right now.');
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 pt-6 pb-28">
      {celebrationActive && (
        <div className="mb-6 p-5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-emerald-500/15 to-amber-500/20 border border-amber-400/40 text-center">
          <div className="inline-flex items-center gap-2 font-display text-lg sm:text-xl font-extrabold text-amber-300">
            <Sparkles className="w-5 h-5" />
            <span>{t.happyNewYear2027}</span>
          </div>
          <p className="mt-1 text-xs sm:text-sm text-slate-200">{t.celebrationBody}</p>
        </div>
      )}

      <div className="text-center">
        <p className="font-display text-xs font-semibold tracking-[0.22em] text-amber-300">
          {t.listeningTitle}
        </p>
        <h1 className="mt-2 font-display text-2xl sm:text-4xl font-bold text-white max-w-2xl mx-auto">
          “{t.listeningSubtitle}”
        </h1>

        {wishCode ? (
          <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-2xl bg-slate-900/80 border border-amber-400/35 text-xs">
            <span className="text-slate-300">
              {t.uniqueWishCodeLabel}:{' '}
              <strong className="font-mono-num text-amber-300">{wishCode}</strong>
            </span>
            <span className="text-slate-500">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
              <Users className="w-3.5 h-3.5" />
              <span>{t.joinedWithCount.replace('{count}', String(joinedCount))}</span>
            </span>
          </div>
        ) : !user ? (
          <p className="mt-3 text-xs text-slate-400">
            <button
              type="button"
              onClick={onSignIn}
              className="text-amber-300 hover:underline font-medium cursor-pointer"
            >
              {t.signInForWishCode}
            </button>
          </p>
        ) : null}
      </div>

      {!celebrationActive && (
        <div className="mt-5 p-4 rounded-2xl bg-slate-900/75 border border-amber-400/35 flex items-start gap-3 text-xs sm:text-sm text-amber-100">
          <Lock className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
          <p className="leading-relaxed">{t.sealedRankOnlyNotice}</p>
        </div>
      )}

      {/* Discovery Controls */}
      <div className="mt-6 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.sortBySharesRank}
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'rank' | 'hearts' | 'newest')}
              className="h-9 px-3 rounded-lg bg-slate-900 border border-amber-400/30 text-xs font-medium text-amber-200 focus:outline-none focus:border-amber-400"
            >
              <option value="rank">{t.sortBySharesRank}</option>
              <option value="hearts">{t.sortByHearts}</option>
              <option value="newest">{t.sortByNewest}</option>
            </select>

            <select
              aria-label={t.allCountries}
              value={selectedCountryCode}
              onChange={(e) => setSelectedCountryCode(e.target.value)}
              className="h-9 px-3 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
            >
              <option value="ALL">{t.allCountries}</option>
              {countryCatalog.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleRandomWish}
              disabled={wishes.length === 0}
              className="h-9 px-3.5 rounded-lg bg-amber-400/15 border border-amber-400/35 text-xs font-semibold text-amber-300 hover:bg-amber-400/25 transition-colors inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Shuffle className="w-3.5 h-3.5" />
              <span>{t.randomWishBtn}</span>
            </button>
          </div>

          <span className="text-xs text-slate-400">{t.verifiedPublicOnly}</span>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {(['All', ...WISH_CATEGORIES] as const).map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-amber-400 text-slate-950 font-semibold'
                    : 'bg-slate-900/80 border border-white/10 text-slate-300 hover:text-white'
                }`}
              >
                {cat === 'All' ? t.allCountries : t.catLabels[cat]}
              </button>
            );
          })}
        </div>
      </div>

      {actionNotice && (
        <div className="mt-4 p-3 rounded-xl bg-slate-900 border border-emerald-400/30 text-xs text-emerald-200 flex items-center justify-between">
          <span>{actionNotice}</span>
          <button type="button" onClick={() => setActionNotice(null)} className="text-slate-400 hover:text-white ml-3 cursor-pointer">
            {t.close}
          </button>
        </div>
      )}

      {/* Random Wish Spotlight + Similar Wishes */}
      {spotlightWish && (
        <div className="mt-6 p-5 sm:p-6 rounded-3xl bg-gradient-to-br from-slate-900/90 to-amber-950/20 border border-amber-400/35">
          <div className="flex items-center justify-between gap-2 text-xs text-amber-300">
            <span className="font-semibold tracking-wider inline-flex items-center gap-2">
              <span>{t.randomSpotlight}</span>
              {spotlightWish.participantCode && (
                <span className="font-mono-num text-emerald-300">{spotlightWish.participantCode}</span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setSpotlightWish(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
            >
              {t.close}
            </button>
          </div>
          {celebrationActive ? (
            <>
              <p className="mt-3 text-base sm:text-lg text-white leading-relaxed">
                “{translations[spotlightWish.uid]?.text || spotlightWish.text}”
              </p>
              {spotlightWish.newYearWishText && (
                <div className="mt-2.5 p-3 rounded-xl bg-slate-950/75 border border-emerald-400/25">
                  <p className="text-[11px] font-semibold text-emerald-300">{t.newYearWishCardBadge}</p>
                  <p className="mt-0.5 text-sm text-slate-200">
                    “{translations[spotlightWish.uid]?.newYearWishText || spotlightWish.newYearWishText}”
                  </p>
                </div>
              )}
            </>
          ) : (
            <div className="mt-3 p-4 rounded-2xl bg-slate-950/85 border border-amber-400/30 flex items-center gap-2.5 text-sm text-amber-200">
              <Lock className="w-4 h-4 text-amber-300 shrink-0" />
              <span>{t.sealedUntilTimerEndsShort}</span>
            </div>
          )}

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
            <span>
              {t.catLabels[spotlightWish.category]}
              {spotlightWish.countryConsent && spotlightWish.countryName ? ` · ${spotlightWish.countryName}` : ''}
              {` · ${t.joinedWithCount.replace('{count}', String(spotlightWish.joinedCount ?? 0))}`}
              {` · ${celebrationActive || spotlightWish.status === 'released' ? t.releasedLabel : t.scheduledLabel}`}
            </span>
            <button
              type="button"
              onClick={() => handleHeart(spotlightWish)}
              className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 cursor-pointer"
            >
              <Heart className={`w-4 h-4 ${heartedIds[spotlightWish.uid] ? 'fill-amber-400 text-amber-400' : ''}`} />
              <span className="font-mono-num">{spotlightWish.heartsCount}</span>
            </button>
          </div>

          {celebrationActive && similarWishes.length > 0 && (
            <div className="mt-4 pt-4 border-t border-white/10">
              <p className="text-xs font-medium text-slate-400 mb-2">
                {t.similarWishesIn} {t.catLabels[spotlightWish.category]}:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {similarWishes.map((sw) => (
                  <div key={sw.uid} className="p-3 rounded-xl bg-slate-950/70 border border-white/8 text-xs text-slate-200">
                    <p className="line-clamp-3">“{sw.text}”</p>
                    <p className="mt-1.5 text-[11px] text-slate-400">
                      {sw.countryConsent && sw.countryName ? sw.countryName : t.anonymousLabel}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Public Wishes Grid */}
      {loading ? (
        <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-44 rounded-2xl bg-slate-900/50 border border-white/8 animate-pulse" />
          ))}
        </div>
      ) : wishes.length === 0 ? (
        <div className="mt-10 p-8 rounded-3xl bg-slate-900/50 border border-white/10 text-center">
          <Globe2 className="w-8 h-8 text-amber-300 mx-auto" />
          <h2 className="mt-3 font-display text-lg font-semibold text-white">
            {t.noPublicWishesMatch}
          </h2>
          <p className="mt-1.5 text-sm text-slate-400">{t.noPublicWishesSub}</p>
        </div>
      ) : (
        <>
          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleWishes.map((wish, index) => {
              const rankNum = index + 1;
              const isTranslated = Boolean(translations[wish.uid]);
              const shownText = translations[wish.uid]?.text || wish.text;
              const shownNyText =
                translations[wish.uid]?.newYearWishText || wish.newYearWishText;
              const joined = wish.joinedCount ?? 0;
              return (
                <article
                  key={wish.uid}
                  className="p-5 rounded-2xl bg-slate-900/60 border border-white/10 flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1 font-mono-num font-bold ${
                            rankNum <= 3 && sortBy === 'rank'
                              ? 'text-amber-300'
                              : 'text-slate-300'
                          }`}
                        >
                          {rankNum <= 3 && sortBy === 'rank' && (
                            <Trophy className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          )}
                          <span>
                            {t.rankLabel} #{rankNum}
                          </span>
                        </span>
                        {wish.participantCode && (
                          <span className="font-mono-num text-[11px] font-bold text-amber-200 bg-amber-400/10 border border-amber-400/30 px-2 py-0.5 rounded-md truncate">
                            {wish.participantCode}
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {t.catLabels[wish.category]}
                      </span>
                    </div>

                    {celebrationActive ? (
                      <>
                        <p className="mt-3 text-sm sm:text-[15px] text-slate-100 leading-relaxed">
                          “{shownText}”
                        </p>
                        {shownNyText && (
                          <div className="mt-2.5 p-2.5 rounded-xl bg-slate-950/75 border border-emerald-400/20">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                              {t.newYearWishCardBadge}
                            </p>
                            <p className="mt-0.5 text-xs sm:text-[13px] text-slate-200 leading-relaxed">
                              “{shownNyText}”
                            </p>
                          </div>
                        )}
                        {isTranslated && (
                          <p className="mt-1.5 text-[11px] text-emerald-300">
                            {t.translatedViewNote}
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="mt-3 p-3.5 rounded-xl bg-slate-950/85 border border-amber-400/25 space-y-1.5">
                        <div className="flex items-center gap-2 text-xs font-medium text-amber-200">
                          <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                          <span>{t.sealedUntilTimerEndsShort}</span>
                        </div>
                        {wish.newYearWishText && (
                          <p className="text-[11px] text-emerald-300/90 inline-flex items-center gap-1">
                            <Sparkles className="w-3 h-3 shrink-0" />
                            <span>+ {t.newYearWishCardBadge} · 🔒</span>
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-white/8 flex items-center justify-between gap-2 text-xs text-slate-400">
                    <div className="flex items-center gap-2 min-w-0 truncate">
                      {wish.locationSharingEnabled && (
                        <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                      <span className="truncate">
                        {wish.countryConsent && wish.countryName ? wish.countryName : t.anonymousLabel}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-emerald-300 font-semibold shrink-0">
                        <Users className="w-3 h-3" />
                        <span>{t.joinedWithCount.replace('{count}', String(joined))}</span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {celebrationActive && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleTranslate(wish)}
                            disabled={translatingId === wish.uid}
                            title={t.wishLanguageLabel}
                            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-amber-300 transition-colors cursor-pointer"
                          >
                            <Languages className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              if (!user) {
                                onSignIn();
                                return;
                              }
                              setReportTarget(wish);
                            }}
                            title={t.reportWishTitle}
                            className="p-1.5 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-red-300 transition-colors cursor-pointer"
                          >
                            <Flag className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => handleHeart(wish)}
                        className="px-2.5 py-1 rounded-lg bg-slate-950 border border-white/10 hover:border-amber-400/40 inline-flex items-center gap-1 text-slate-200 cursor-pointer"
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${
                            heartedIds[wish.uid] ? 'fill-amber-400 text-amber-400' : 'text-amber-300'
                          }`}
                        />
                        <span className="font-mono-num">{wish.heartsCount}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {hasMore && (
            <div className="mt-6 flex justify-center">
              <button
                type="button"
                onClick={handleLoadMore}
                className="px-6 py-2.5 rounded-xl bg-slate-900 border border-white/15 hover:border-amber-400/40 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                {t.loadMoreWishes}
              </button>
            </div>
          )}
        </>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleReportSubmit}
            className="w-full max-w-md p-6 rounded-2xl bg-slate-950 border border-white/15 space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-white">{t.reportWishTitle}</h3>
            <p className="text-xs text-slate-400">{t.reportWishDesc}</p>
            <textarea
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              rows={3}
              required
              minLength={3}
              maxLength={300}
              placeholder="..."
              className="w-full p-3 rounded-xl bg-slate-900 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="px-4 py-2 rounded-lg bg-slate-800 text-xs font-medium text-slate-200 cursor-pointer"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-red-500 text-xs font-semibold text-white cursor-pointer"
              >
                {t.submitReport}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
