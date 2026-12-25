import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  CreditCard,
  EyeOff,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  adminMarkPaymentRefunded,
  adminModerateWish,
  adminResolveReport,
  adminSaveGlobalSettings,
  adminToggleSuspendParticipant,
  fetchAdminAllData,
  parseCountryCatalog,
} from '../lib/onewish-service.ts';
import {
  LANGUAGE_OPTIONS,
  type CountryConfig,
  type CountryCounter,
  type GlobalSettings,
  type ModerationReport,
  type Participant,
  type PaymentGatewayStatus,
  type PaymentRecord,
  type ReferralRecord,
  type Wish,
} from '../types/onewish.ts';

interface AdminDashboardProps {
  settings: GlobalSettings;
  gatewayStatus: PaymentGatewayStatus;
  onSettingsUpdated: (s: GlobalSettings) => void;
  previewCelebration: boolean;
  onTogglePreviewCelebration: () => void;
}

type AdminSection = 'overview' | 'revenue' | 'participants' | 'moderation' | 'referrals' | 'controls';

export default function AdminDashboard({
  settings,
  gatewayStatus,
  onSettingsUpdated,
  previewCelebration,
  onTogglePreviewCelebration,
}: AdminDashboardProps) {
  const [section, setSection] = useState<AdminSection>('overview');
  const [loading, setLoading] = useState(true);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [wishes, setWishes] = useState<Wish[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [reports, setReports] = useState<ModerationReport[]>([]);
  const [countries, setCountries] = useState<CountryCounter[]>([]);

  const [searchTerm, setSearchTerm] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [healthData, setHealthData] = useState<{ status: string; uptimeSec?: number } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Editable Website Controls state
  const [draftSettings, setDraftSettings] = useState<GlobalSettings>(settings);
  const [pricingCatalog, setPricingCatalog] = useState<CountryConfig[]>(() =>
    parseCountryCatalog(settings),
  );
  const [savingControls, setSavingControls] = useState(false);

  useEffect(() => {
    setDraftSettings(settings);
    setPricingCatalog(parseCountryCatalog(settings));
  }, [settings]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [data, healthRes] = await Promise.all([
        fetchAdminAllData(),
        fetch('/api/health').then((r) => r.json()).catch(() => ({ status: 'unreachable' })),
      ]);
      setParticipants(data.participants);
      setWishes(data.wishes);
      setPayments(data.payments);
      setReferrals(data.referrals);
      setReports(data.reports);
      setCountries(data.countries);
      setHealthData(healthRes);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const overviewStats = useMemo(() => {
    const paidParticipants = participants.filter(
      (p) => p.paymentStatus === 'paid' && p.paymentProvider !== 'admin_grant',
    ).length;
    const publicWishes = wishes.filter((w) => w.isPublic).length;
    const privateWishes = wishes.filter((w) => !w.isPublic).length;
    const paidPayments = payments.filter((p) => p.status === 'paid').length;
    const failedPayments = payments.filter((p) => p.status === 'failed').length;
    const convertedReferrals = referrals.filter((r) => r.conversionStatus === 'converted').length;
    const activeCountries = countries.filter((c) => c.paidCount > 0).length;

    return {
      totalRegistered: participants.length,
      paidParticipants,
      totalWishes: wishes.length,
      publicWishes,
      privateWishes,
      activeCountries,
      convertedReferrals,
      paidPayments,
      failedPayments,
    };
  }, [participants, wishes, payments, referrals, countries]);

  const revenueBreakdown = useMemo(() => {
    const byCurrency: Record<string, { gross: number; fees: number; refunds: number; net: number }> = {};
    const byCountry: Record<string, { currency: string; gross: number; count: number }> = {};

    for (const pay of payments) {
      if (!byCurrency[pay.currency]) {
        byCurrency[pay.currency] = { gross: 0, fees: 0, refunds: 0, net: 0 };
      }
      if (!byCountry[pay.countryCode]) {
        byCountry[pay.countryCode] = { currency: pay.currency, gross: 0, count: 0 };
      }

      if (pay.status === 'paid') {
        const fee = pay.providerFeeEstimate || 0;
        byCurrency[pay.currency].gross += pay.amount;
        byCurrency[pay.currency].fees += fee;
        byCurrency[pay.currency].net += pay.amount - fee;
        byCountry[pay.countryCode].gross += pay.amount;
        byCountry[pay.countryCode].count += 1;
      } else if (pay.status === 'refunded') {
        byCurrency[pay.currency].refunds += pay.amount;
      }
    }

    return { byCurrency, byCountry };
  }, [payments]);

  const referralAnalytics = useMemo(() => {
    const map: Record<string, { code: string; total: number; converted: number; countries: Set<string> }> = {};
    for (const r of referrals) {
      if (!map[r.referrerCode]) {
        map[r.referrerCode] = {
          code: r.referrerCode,
          total: 0,
          converted: 0,
          countries: new Set(),
        };
      }
      map[r.referrerCode].total += 1;
      if (r.conversionStatus === 'converted') map[r.referrerCode].converted += 1;
      map[r.referrerCode].countries.add(r.countryCode);
    }
    return Object.values(map).sort((a, b) => b.converted - a.converted);
  }, [referrals]);

  const filteredParticipants = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return participants.filter((p) => {
      const matchesCountry = countryFilter === 'ALL' || p.countryCode === countryFilter;
      const matchesSearch =
        !q ||
        p.participantCode.toLowerCase().includes(q) ||
        p.countryName.toLowerCase().includes(q) ||
        p.referralCode.toLowerCase().includes(q);
      return matchesCountry && matchesSearch;
    });
  }, [participants, searchTerm, countryFilter]);

  const handleSaveControls = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingControls(true);
    try {
      const updated: GlobalSettings = {
        ...draftSettings,
        countryPricingJson: JSON.stringify(pricingCatalog),
        updatedAt: new Date().toISOString(),
      };
      await adminSaveGlobalSettings(updated);
      onSettingsUpdated(updated);
      setNotice('Website settings and localized prices saved.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingControls(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 pt-6 pb-28 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.2em] text-emerald-300">
            RESTRICTED ADMIN CONSOLE
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">
            WISH TOGETHER Control Center
          </h1>
        </div>
        <button
          type="button"
          onClick={loadData}
          className="px-4 py-2 rounded-xl bg-slate-900 border border-white/15 hover:border-amber-400/40 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Live Data</span>
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-emerald-950/50 border border-emerald-400/35 text-xs text-emerald-200 flex items-center justify-between">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-slate-300 hover:text-white cursor-pointer">
            Close
          </button>
        </div>
      )}

      {/* Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {(
          [
            { id: 'overview', label: 'Overview', icon: Activity },
            { id: 'revenue', label: 'Revenue & Ledger', icon: CreditCard },
            { id: 'participants', label: 'Participants', icon: Users },
            { id: 'moderation', label: 'Wish Moderation', icon: ShieldAlert },
            { id: 'referrals', label: 'Referrals', icon: Sparkles },
            { id: 'controls', label: 'Website Controls', icon: Settings },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                active
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-slate-900 border border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* OVERVIEW */}
      {section === 'overview' && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Registered Participants', val: overviewStats.totalRegistered },
            { label: 'Verified Paid Participants', val: overviewStats.paidParticipants },
            { label: 'Total Wishes Submitted', val: overviewStats.totalWishes },
            { label: 'Public / Private Wishes', val: `${overviewStats.publicWishes} / ${overviewStats.privateWishes}` },
            { label: 'Participating Countries', val: overviewStats.activeCountries },
            { label: 'Referral Conversions', val: overviewStats.convertedReferrals },
            { label: 'Payment Success / Failed', val: `${overviewStats.paidPayments} / ${overviewStats.failedPayments}` },
            { label: 'Server Health', val: healthData?.status || 'ok' },
          ].map((kpi) => (
            <div key={kpi.label} className="p-4 rounded-2xl bg-slate-900/65 border border-white/10">
              <p className="text-xs text-slate-400">{kpi.label}</p>
              <p className="mt-1.5 font-mono-num text-xl font-bold text-amber-300">{kpi.val}</p>
            </div>
          ))}
        </div>
      )}

      {/* REVENUE */}
      {section === 'revenue' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-3">
              <h2 className="font-display text-base font-bold text-white">Currency Revenue & Net</h2>
              {Object.keys(revenueBreakdown.byCurrency).length === 0 ? (
                <p className="text-xs text-slate-400">No verified transactions recorded yet.</p>
              ) : (
                <div className="space-y-2">
                  {Object.entries(revenueBreakdown.byCurrency).map(([cur, stats]) => (
                    <div
                      key={cur}
                      className="p-3 rounded-xl bg-slate-950/75 border border-white/8 flex items-center justify-between text-xs"
                    >
                      <span className="font-mono-num font-bold text-amber-300">{cur}</span>
                      <span className="font-mono-num text-slate-300">
                        Gross: {stats.gross.toFixed(2)} · Fees: {stats.fees.toFixed(2)} · Refunds:{' '}
                        {stats.refunds.toFixed(2)} · Net:{' '}
                        <strong className="text-emerald-300">{stats.net.toFixed(2)}</strong>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-3">
              <h2 className="font-display text-base font-bold text-white">Country-Wise Revenue</h2>
              {Object.keys(revenueBreakdown.byCountry).length === 0 ? (
                <p className="text-xs text-slate-400">No country revenue data yet.</p>
              ) : (
                <div className="space-y-2">
                  {Object.entries(revenueBreakdown.byCountry).map(([code, stats]) => (
                    <div
                      key={code}
                      className="p-3 rounded-xl bg-slate-950/75 border border-white/8 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-white">{code}</span>
                      <span className="font-mono-num text-slate-300">
                        {stats.count} paid · {stats.gross.toFixed(2)} {stats.currency}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 overflow-x-auto">
            <h2 className="font-display text-base font-bold text-white mb-3">Transaction History</h2>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3">Tx ID</th>
                  <th className="py-2 pr-3">Participant</th>
                  <th className="py-2 pr-3">Country</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Provider</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {payments.map((pay) => (
                  <tr key={pay.id}>
                    <td className="py-2.5 pr-3 font-mono-num text-slate-300">{pay.transactionId}</td>
                    <td className="py-2.5 pr-3 font-mono-num text-amber-300">{pay.participantCode || '-'}</td>
                    <td className="py-2.5 pr-3">{pay.countryCode}</td>
                    <td className="py-2.5 pr-3 font-mono-num">
                      {pay.amount} {pay.currency}
                    </td>
                    <td className="py-2.5 pr-3 uppercase">{pay.provider}</td>
                    <td className="py-2.5 pr-3 capitalize">{pay.status}</td>
                    <td className="py-2.5">
                      {pay.status === 'paid' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminMarkPaymentRefunded(pay.id, pay.uid, 'Admin processed refund');
                            setNotice(`Marked ${pay.transactionId} as refunded.`);
                            void loadData();
                          }}
                          className="text-red-300 hover:underline cursor-pointer"
                        >
                          Mark Refunded
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PARTICIPANTS */}
      {section === 'participants' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search by unique ID (e.g. #ind1) or referral code..."
                className="w-full h-10 pl-9 pr-3 rounded-xl bg-slate-900 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
              />
            </div>
            <select
              value={countryFilter}
              onChange={(e) => setCountryFilter(e.target.value)}
              className="h-10 px-3 rounded-xl bg-slate-900 border border-white/15 text-xs text-white"
            >
              <option value="ALL">All Countries</option>
              {countries.map((c) => (
                <option key={c.countryCode} value={c.countryCode}>
                  {c.countryName} ({c.paidCount})
                </option>
              ))}
            </select>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/65 border border-white/10 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3">Participant ID</th>
                  <th className="py-2 pr-3">Country</th>
                  <th className="py-2 pr-3">Payment</th>
                  <th className="py-2 pr-3">Referral Code</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {filteredParticipants.map((p) => (
                  <tr key={p.uid}>
                    <td className="py-2.5 pr-3 font-mono-num text-amber-300 font-semibold">
                      {p.participantCode}
                    </td>
                    <td className="py-2.5 pr-3">{p.countryName}</td>
                    <td className="py-2.5 pr-3 capitalize">
                      {p.paymentProvider === 'admin_grant'
                        ? 'Free access'
                        : `${p.paymentStatus} (${p.amountPaid} ${p.currency})`}
                    </td>
                    <td className="py-2.5 pr-3 font-mono-num">{p.referralCode}</td>
                    <td className="py-2.5 pr-3">
                      {p.suspended ? (
                        <span className="text-red-300">Suspended</span>
                      ) : (
                        <span className="text-emerald-300">Active</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminToggleSuspendParticipant(p.uid, !p.suspended);
                          setNotice(`${p.participantCode} ${!p.suspended ? 'suspended' : 'restored'}.`);
                          void loadData();
                        }}
                        className="inline-flex items-center gap-1 text-slate-200 hover:text-amber-300 cursor-pointer"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        <span>{p.suspended ? 'Restore' : 'Suspend'}</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* WISH MODERATION */}
      {section === 'moderation' && (
        <div className="space-y-6">
          <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Reported Public Wishes ({reports.filter((r) => r.status === 'open').length} open)
            </h2>
            {reports.length === 0 ? (
              <p className="text-xs text-slate-400">No user reports in queue.</p>
            ) : (
              <div className="space-y-2.5">
                {reports.map((rep) => {
                  const targetWish = wishes.find((w) => w.uid === rep.wishUid);
                  return (
                    <div key={rep.id} className="p-4 rounded-xl bg-slate-950/80 border border-white/10 space-y-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-amber-300">
                          Reason: {rep.reason}
                        </span>
                        <span className="capitalize text-slate-400">Status: {rep.status}</span>
                      </div>
                      {targetWish && (
                        <p className="text-slate-200 italic">“{targetWish.text}”</p>
                      )}
                      {rep.status === 'open' && (
                        <div className="flex flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={async () => {
                              await adminModerateWish(rep.wishUid, 'hidden');
                              await adminResolveReport(rep.id, 'resolved');
                              setNotice('Wish hidden and report resolved.');
                              void loadData();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-amber-500/20 text-amber-200 hover:bg-amber-500/30 cursor-pointer"
                          >
                            Hide Wish
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminModerateWish(rep.wishUid, 'removed');
                              await adminResolveReport(rep.id, 'resolved');
                              setNotice('Wish removed and report resolved.');
                              void loadData();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-200 hover:bg-red-500/30 cursor-pointer"
                          >
                            Remove Wish
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await adminResolveReport(rep.id, 'dismissed');
                              setNotice('Report dismissed.');
                              void loadData();
                            }}
                            className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 hover:bg-slate-700 cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Public Wish Feed Moderation (Private wishes remain encrypted/isolated)
            </h2>
            <div className="space-y-2.5">
              {wishes
                .filter((w) => w.isPublic)
                .map((w) => (
                  <div key={w.uid} className="p-3.5 rounded-xl bg-slate-950/75 border border-white/8 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="text-slate-100">“{w.text}”</p>
                      <p className="mt-1 text-slate-400">
                        {w.participantCode} · {w.category} · Status: <strong>{w.status}</strong> · Reports: {w.reportCount}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={async () => {
                          await adminModerateWish(w.uid, 'scheduled');
                          void loadData();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminModerateWish(w.uid, 'hidden');
                          void loadData();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 text-amber-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <EyeOff className="w-3.5 h-3.5" /> Hide
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await adminModerateWish(w.uid, 'removed');
                          void loadData();
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-red-500/20 text-red-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* REFERRALS */}
      {section === 'referrals' && (
        <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-4">
          <h2 className="font-display text-base font-bold text-white">Referral Code Analytics</h2>
          {referralAnalytics.length === 0 ? (
            <p className="text-xs text-slate-400">No referral conversions recorded yet.</p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 text-slate-400">
                  <th className="py-2 pr-3">Referral Code</th>
                  <th className="py-2 pr-3">Total Signups</th>
                  <th className="py-2 pr-3">Paid Conversions</th>
                  <th className="py-2">Countries</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8">
                {referralAnalytics.map((ra) => (
                  <tr key={ra.code}>
                    <td className="py-2.5 pr-3 font-mono-num text-amber-300 font-semibold">{ra.code}</td>
                    <td className="py-2.5 pr-3 font-mono-num">{ra.total}</td>
                    <td className="py-2.5 pr-3 font-mono-num text-emerald-300">{ra.converted}</td>
                    <td className="py-2.5">{Array.from(ra.countries).join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* WEBSITE CONTROLS */}
      {section === 'controls' && (
        <form onSubmit={handleSaveControls} className="space-y-6">
          {/* Gateway Secrets Diagnostic */}
          <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-3">
            <h2 className="font-display text-base font-bold text-white">
              Server Integration & Gateway Status
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <p className="text-slate-400">Stripe (`STRIPE_SECRET_KEY`)</p>
                <p className={`mt-1 font-semibold ${gatewayStatus.stripeConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {gatewayStatus.stripeConfigured ? 'Configured' : 'Not Configured in Secrets'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <p className="text-slate-400">Razorpay (`RAZORPAY_KEY_*`)</p>
                <p className={`mt-1 font-semibold ${gatewayStatus.razorpayConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {gatewayStatus.razorpayConfigured ? 'Configured' : 'Not Configured in Secrets'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-white/10">
                <p className="text-slate-400">Gemini Translation (`GEMINI_API_KEY`)</p>
                <p className={`mt-1 font-semibold ${gatewayStatus.geminiConfigured ? 'text-emerald-300' : 'text-amber-300'}`}>
                  {gatewayStatus.geminiConfigured ? 'Configured' : 'Not Configured in Secrets'}
                </p>
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/10">
              <div className="text-xs text-slate-300">
                <strong className="text-amber-300">2027 Celebration Preview (Admin Testing Only):</strong>{' '}
                Preview how the globe & listening feed transform at local midnight on 1 Jan 2027.
              </div>
              <button
                type="button"
                onClick={onTogglePreviewCelebration}
                className={`px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${
                  previewCelebration
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {previewCelebration ? 'Exit Celebration Preview' : 'Preview 2027 Celebration'}
              </button>
            </div>
          </div>

          {/* Messaging & Rules */}
          <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-4">
            <h2 className="font-display text-base font-bold text-white">Event & Feature Settings</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block text-slate-300 mb-1">Max Wish Characters</label>
                <input
                  type="number"
                  min={50}
                  max={1000}
                  value={draftSettings.maxWishChars}
                  onChange={(e) =>
                    setDraftSettings({ ...draftSettings, maxWishChars: Number(e.target.value) || 280 })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-white/15 text-white font-mono-num"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1">Event Headline</label>
                <input
                  type="text"
                  maxLength={200}
                  value={draftSettings.eventHeadline}
                  onChange={(e) =>
                    setDraftSettings({ ...draftSettings, eventHeadline: e.target.value })
                  }
                  className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-white/15 text-white"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block text-slate-300 mb-1">Event Subtext</label>
              <textarea
                rows={2}
                maxLength={500}
                value={draftSettings.eventSubtext}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, eventSubtext: e.target.value })
                }
                className="w-full p-3 rounded-xl bg-slate-950 border border-white/15 text-white"
              />
            </div>

            <div className="text-xs">
              <label className="block text-slate-300 mb-1">2027 Celebration Message</label>
              <textarea
                rows={2}
                maxLength={500}
                value={draftSettings.celebrationMessage}
                onChange={(e) =>
                  setDraftSettings({ ...draftSettings, celebrationMessage: e.target.value })
                }
                className="w-full p-3 rounded-xl bg-slate-950 border border-white/15 text-white"
              />
            </div>

            <div className="flex flex-wrap gap-5 text-xs text-slate-200">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftSettings.allowWishEditBeforeEvent}
                  onChange={(e) =>
                    setDraftSettings({ ...draftSettings, allowWishEditBeforeEvent: e.target.checked })
                  }
                  className="accent-amber-400"
                />
                <span>Allow wish edits before 1 Jan 2027</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftSettings.locationSharingEnabled}
                  onChange={(e) =>
                    setDraftSettings({ ...draftSettings, locationSharingEnabled: e.target.checked })
                  }
                  className="accent-emerald-400"
                />
                <span>Enable voluntary Earth beacon sharing</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftSettings.stripeEnabled}
                  onChange={(e) =>
                    setDraftSettings({ ...draftSettings, stripeEnabled: e.target.checked })
                  }
                  className="accent-amber-400"
                />
                <span>Stripe Enabled</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draftSettings.razorpayEnabled}
                  onChange={(e) =>
                    setDraftSettings({ ...draftSettings, razorpayEnabled: e.target.checked })
                  }
                  className="accent-amber-400"
                />
                <span>Razorpay Enabled</span>
              </label>
            </div>

            {/* Enabled Languages */}
            <div className="pt-2 border-t border-white/10">
              <p className="text-xs font-semibold text-slate-300 mb-2">Supported Languages</p>
              <div className="flex flex-wrap gap-2">
                {LANGUAGE_OPTIONS.map((lang) => {
                  const checked = draftSettings.enabledLanguages.includes(lang.code);
                  return (
                    <label
                      key={lang.code}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/10 text-xs flex items-center gap-1.5 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...draftSettings.enabledLanguages, lang.code]
                            : draftSettings.enabledLanguages.filter((x) => x !== lang.code);
                          if (next.length > 0) {
                            setDraftSettings({ ...draftSettings, enabledLanguages: next });
                          }
                        }}
                        className="accent-amber-400"
                      />
                      <span>{lang.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Country Pricing Table */}
          <div className="p-5 rounded-2xl bg-slate-900/65 border border-white/10 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-300" />
              <h2 className="font-display text-base font-bold text-white">Localized Country Pricing</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1">
              {pricingCatalog.map((c, idx) => (
                <div key={c.code} className="p-3 rounded-xl bg-slate-950 border border-white/10 space-y-2 text-xs">
                  <div className="truncate font-medium text-slate-200">
                    {c.name} ({c.currency})
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-amber-300">Unified Plan ($2.99 eq.)</span>
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={c.price}
                      onChange={(e) => {
                        const val = Math.max(0, Number(e.target.value));
                        setPricingCatalog((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, price: val, dualStarPrice: val } : item,
                          ),
                        );
                      }}
                      className="w-24 h-8 px-2 rounded-lg bg-slate-900 border border-white/15 text-right font-mono-num text-amber-300"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={savingControls}
            className="gold-cta-btn px-7 py-3.5 rounded-xl font-display font-bold text-sm cursor-pointer disabled:opacity-60"
          >
            {savingControls ? 'Saving Configuration...' : 'Save Website Controls'}
          </button>
        </form>
      )}
    </div>
  );
}
