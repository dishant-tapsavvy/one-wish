import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  ExternalLink,
  Heart,
  HeartHandshake,
  LocateFixed,
  Lock,
  Share2,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react';
import { fetchRandomPublicWish, wishCodeToLookupId } from '../lib/onewish-service.ts';
import {
  computeSphericalMidpoint,
  drawRealEarth2D,
  MAJOR_CITY_CLUSTERS,
} from '../lib/world-geography.ts';
import type { TranslationBundle } from '../i18n/translations.ts';
import type { DualArc, DualStarLink, EarthMarker, Wish } from '../types/onewish.ts';

interface ShareCard916Props {
  wishText: string;
  newYearWishText?: string;
  wishNumber: number;
  countryName: string;
  countryCode: string;
  city: string;
  lat: number;
  lng: number;
  markers?: EarthMarker[];
  participantCode?: string;
  shareCount?: number;
  joinedCount?: number;
  celebrationActive?: boolean;
  referralCode?: string;
  currentUid?: string;
  revealOnCard: boolean;
  onToggleReveal: (reveal: boolean) => void;
  sharedOnce: boolean;
  onRecordShare: () => void;
  invitesJoined: number;
  dualArc?: DualArc | null;
  dualLinks?: DualStarLink[];
  hasDualStarSubscription?: boolean;
  onOpenDualStar?: () => void;
  dotDisplayName?: string;
  liveLocationActive?: boolean;
  locatingLiveDot?: boolean;
  onCaptureLiveDot?: () => void;
  t: TranslationBundle;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
      if (lines.length === maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) {
    lines.push(line);
  }
  if (words.length > 0 && lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(4, last.length - 4))}…`;
    }
  }
  return lines;
}

function computePointsCenter(
  origin: { lat: number; lng: number },
  targets: { lat: number; lng: number }[],
): { lat: number; lng: number } {
  if (targets.length === 0) return origin;
  if (targets.length === 1) {
    return computeSphericalMidpoint(origin.lat, origin.lng, targets[0].lat, targets[0].lng);
  }
  const DEG2RAD = Math.PI / 180;
  let sx = Math.cos(origin.lat * DEG2RAD) * Math.cos(origin.lng * DEG2RAD) * 1.4;
  let sy = Math.cos(origin.lat * DEG2RAD) * Math.sin(origin.lng * DEG2RAD) * 1.4;
  let sz = Math.sin(origin.lat * DEG2RAD) * 1.4;
  for (const pt of targets) {
    sx += Math.cos(pt.lat * DEG2RAD) * Math.cos(pt.lng * DEG2RAD);
    sy += Math.cos(pt.lat * DEG2RAD) * Math.sin(pt.lng * DEG2RAD);
    sz += Math.sin(pt.lat * DEG2RAD);
  }
  const mag = Math.hypot(sx, sy, sz);
  if (mag < 1e-4) return origin;
  return {
    lat: Math.atan2(sz, Math.hypot(sx, sy)) / DEG2RAD,
    lng: Math.atan2(sy, sx) / DEG2RAD,
  };
}

export default function ShareCard916({
  wishText,
  newYearWishText,
  wishNumber,
  countryName,
  countryCode,
  city,
  lat,
  lng,
  markers = [],
  participantCode,
  shareCount,
  joinedCount,
  celebrationActive = false,
  referralCode,
  currentUid,
  revealOnCard,
  onToggleReveal,
  sharedOnce,
  onRecordShare,
  invitesJoined,
  dualArc,
  dualLinks = [],
  hasDualStarSubscription = false,
  onOpenDualStar,
  dotDisplayName,
  liveLocationActive = false,
  locatingLiveDot = false,
  onCaptureLiveDot,
  t,
}: ShareCard916Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedRefCode, setCopiedRefCode] = useState(false);
  const [unlockedWish, setUnlockedWish] = useState<Wish | null>(null);
  const [unlockLoading, setUnlockLoading] = useState(false);
  const [unlockEmpty, setUnlockEmpty] = useState(false);
  const [includeDualLines, setIncludeDualLines] = useState(true);
  const [selectedLineId, setSelectedLineId] = useState<string>('all');

  const displayedJoinedCount = joinedCount ?? invitesJoined;
  const myReferralDisplayCode = participantCode || referralCode;
  const goldenAuraUnlocked = displayedJoinedCount >= 2;

  // Only expose Dual Star connections this user is subscribed to view on their device
  const availableCardLines = useMemo(() => {
    const unlocked = dualLinks.filter(
      (l) =>
        Boolean(currentUid) &&
        (l.senderUid === currentUid ||
          (l.claimedByUid === currentUid && Boolean(l.recipientSubscriptionPaid))),
    );

    if (unlocked.length > 0) {
      return unlocked.map((l) => {
        const isSender = Boolean(currentUid && l.senderUid === currentUid);
        const recipientPaid = Boolean(l.recipientSubscriptionPaid);
        const visiblePartnerName = isSender
          ? recipientPaid && l.recipientNameConsent === true
            ? l.recipientLabel
            : undefined
          : l.senderLabel;
        const locked = isSender ? !recipientPaid : false;
        return {
          id: l.id,
          fromLat: liveLocationActive ? lat : isSender ? l.senderLat : l.recipientLat,
          fromLng: liveLocationActive ? lng : isSender ? l.senderLng : l.recipientLng,
          lat: isSender ? l.recipientLat : l.senderLat,
          lng: isSender ? l.recipientLng : l.senderLng,
          locked,
          ...(visiblePartnerName ? { label: visiblePartnerName } : {}),
          displayTitle: isSender
            ? recipientPaid && l.recipientNameConsent === true
              ? `${l.recipientLabel} (${l.recipientCity})`
              : `${l.recipientCity}`
            : `${l.senderLabel || l.senderCity} (${l.senderCountryCode})`,
          bothActive: recipientPaid,
        };
      });
    }

    if (dualArc) {
      const locked = Boolean(dualArc.recipientLocked);
      const visibleName = !locked && dualArc.recipientShowName ? dualArc.label : undefined;
      return [
        {
          id: 'active-dual',
          fromLat: dualArc.fromLat,
          fromLng: dualArc.fromLng,
          lat: dualArc.toLat,
          lng: dualArc.toLng,
          locked,
          ...(visibleName ? { label: visibleName } : {}),
          displayTitle: locked ? 'Dual Star (🔒)' : dualArc.label || 'Dual Star',
          bothActive: !locked,
        },
      ];
    }

    return [];
  }, [dualLinks, dualArc, currentUid, liveLocationActive, lat, lng]);

  const userHasDualSub = hasDualStarSubscription || availableCardLines.length > 0;

  const activeCardTargets = useMemo(() => {
    if (!includeDualLines || availableCardLines.length === 0) return [];
    if (selectedLineId === 'all') return availableCardLines;
    const picked = availableCardLines.find((item) => item.id === selectedLineId);
    return picked ? [picked] : availableCardLines;
  }, [includeDualLines, availableCardLines, selectedLineId]);

  const shareUrl = useMemo(() => {
    const url = new URL(window.location.origin);
    url.searchParams.set('spot', `${lat.toFixed(2)},${lng.toFixed(2)}`);
    if (city.trim()) url.searchParams.set('city', city.trim());
    url.searchParams.set('country', countryCode);
    url.searchParams.set('wish_num', String(wishNumber));
    if (myReferralDisplayCode) {
      url.searchParams.set('ref', wishCodeToLookupId(myReferralDisplayCode));
    }
    return url.toString();
  }, [lat, lng, city, countryCode, wishNumber, myReferralDisplayCode]);

  // Draw crisp 9:16 vertical (1080 x 1920) share card
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = 1080;
    const h = 1920;
    canvas.width = w;
    canvas.height = h;

    // 1. Deep space gradient background
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.34, 40, w * 0.5, h * 0.42, w * 1.1);
    bg.addColorStop(0, '#0b254d');
    bg.addColorStop(0.45, '#050c1f');
    bg.addColorStop(1, '#02050d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // 2. Cosmic stars
    for (let i = 0; i < 210; i++) {
      const sx = (i * 251 + 19) % w;
      const sy = (i * 443 + 37) % h;
      const sr = (i % 3) + 0.9;
      ctx.fillStyle =
        i % 9 === 0
          ? 'rgba(250, 204, 21, 0.8)'
          : i % 11 === 0
            ? 'rgba(52, 211, 153, 0.65)'
            : 'rgba(226, 232, 240, 0.5)';
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle editorial outer border
    ctx.strokeStyle = goldenAuraUnlocked ? 'rgba(250, 204, 21, 0.65)' : 'rgba(250, 204, 21, 0.32)';
    ctx.lineWidth = goldenAuraUnlocked ? 4 : 2;
    ctx.strokeRect(42, 42, w - 84, h - 84);

    // 3. Brand header
    const cx = w / 2;
    ctx.textAlign = 'center';
    ctx.fillStyle = '#facc15';
    ctx.font = '800 44px Outfit, sans-serif';
    ctx.fillText('WISH TOGETHER', cx, 148);

    ctx.fillStyle = '#cbd5e1';
    ctx.font = '600 22px Outfit, sans-serif';
    ctx.fillText(t.tagline, cx, 198);

    // 4. Exact matching Real Natural Earth Globe with real current dot + Dual Star line(s) + consented names
    const ey = 605;
    const er = 278;

    const dotPool: { lat: number; lng: number }[] = [
      ...MAJOR_CITY_CLUSTERS.map(([cLng, cLat]) => ({ lat: cLat, lng: cLng })),
      ...markers.slice(0, 60).map((m) => ({ lat: m.approxLat, lng: m.approxLng })),
    ];

    const pinLat = activeCardTargets[0]?.fromLat ?? lat;
    const pinLng = activeCardTargets[0]?.fromLng ?? lng;
    const center = computePointsCenter({ lat: pinLat, lng: pinLng }, activeCardTargets);

    drawRealEarth2D({
      ctx,
      cx,
      cy: ey,
      radius: er,
      centerLat: center.lat,
      centerLng: center.lng,
      goldenDots: dotPool,
      userPin: {
        lat: pinLat,
        lng: pinLng,
        goldenAura: goldenAuraUnlocked,
        label: dotDisplayName,
        isRealCurrentLocation: liveLocationActive,
      },
      dualTargets: activeCardTargets.map((item) => ({
        fromLat: item.fromLat,
        fromLng: item.fromLng,
        lat: item.lat,
        lng: item.lng,
        locked: item.locked,
        ...(item.label ? { label: item.label } : {}),
      })),
    });

    // City / Real Current Location Dot / Dual Star connection caption near Earth
    ctx.fillStyle = '#fef08a';
    ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
    const originTitle = dotDisplayName
      ? city
        ? `${dotDisplayName} (${city})`
        : dotDisplayName
      : city || countryName;
    let captionLine = `★ ${originTitle.toUpperCase()}`;
    if (activeCardTargets.length === 1) {
      const target = activeCardTargets[0];
      if (target.locked) {
        captionLine = `★ ${originTitle.toUpperCase()} ↔ 🔒`;
      } else if (target.label) {
        captionLine = `★ ${originTitle.toUpperCase()} ↔ ${target.label.toUpperCase()}`;
      } else {
        captionLine = `★ ${originTitle.toUpperCase()} ↔ ★`;
      }
    } else if (activeCardTargets.length > 1) {
      captionLine = `★ ${originTitle.toUpperCase()} ↔ ★`;
    }
    ctx.fillText(captionLine, cx, ey + er + 76);
    if (activeCardTargets.length > 1) {
      const visibleNames = activeCardTargets
        .map((target) => (target.locked ? 'Locked' : target.label?.trim()))
        .filter((name): name is string => Boolean(name));
      if (visibleNames.length > 0) {
        ctx.fillStyle = '#94a3b8';
        ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
        const nameLine = visibleNames.map((name) => name.toUpperCase()).join('  •  ');
        const nameLines = wrapText(ctx, nameLine, w - 180, 2);
        nameLines.slice(0, 2).forEach((line, idx) => {
          ctx.fillText(line, cx, ey + er + 102 + idx * 24);
        });
      }
    }

    // 5. Unique Code & Country Headline (replaces "Wish #1")
    if (myReferralDisplayCode) {
      ctx.fillStyle = '#fde047';
      ctx.font = '800 58px "JetBrains Mono", monospace';
      ctx.fillText(myReferralDisplayCode, cx, 1060);
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.font = '800 50px Outfit, sans-serif';
      ctx.fillText(t.canvasWishWord, cx, 1060);
    }
    ctx.fillStyle = '#34d399';
    ctx.font = '700 38px Outfit, sans-serif';
    ctx.fillText(`${t.canvasFromWord} ${countryName}`, cx, 1118);

    // 6. Wish Text Box OR "Sealed until Jan 1, 2027" Mystery Lock Badge
    const boxX = 110;
    const boxY = 1190;
    const boxW = w - 220;
    const boxH = 340;

    ctx.fillStyle = 'rgba(8, 17, 38, 0.92)';
    ctx.strokeStyle = revealOnCard ? 'rgba(250, 204, 21, 0.45)' : 'rgba(52, 211, 153, 0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 28);
    ctx.fill();
    ctx.stroke();

    const cleanNewYear = newYearWishText?.trim();
    if (revealOnCard) {
      ctx.fillStyle = '#94a3b8';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(t.canvasMyWishLabel, cx, boxY + 48);

      if (cleanNewYear) {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 29px "Plus Jakarta Sans", sans-serif';
        const lines = wrapText(ctx, `“${wishText}”`, boxW - 96, 3);
        const startY = boxY + 96;
        lines.forEach((line, idx) => {
          ctx.fillText(line, cx, startY + idx * 38);
        });

        const nyTop = Math.max(startY + lines.length * 38 + 14, boxY + 214);
        ctx.fillStyle = '#34d399';
        ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(t.newYearWishCardBadge.toUpperCase(), cx, nyTop);

        ctx.fillStyle = '#e2e8f0';
        ctx.font = '500 23px "Plus Jakarta Sans", sans-serif';
        const nyLines = wrapText(ctx, `“${cleanNewYear}”`, boxW - 96, 2);
        nyLines.forEach((line, idx) => {
          ctx.fillText(line, cx, nyTop + 32 + idx * 30);
        });
      } else {
        ctx.fillStyle = '#f8fafc';
        ctx.font = '600 34px "Plus Jakarta Sans", sans-serif';
        const lines = wrapText(ctx, `“${wishText}”`, boxW - 96, 4);
        const startY = boxY + 132 + Math.max(0, (4 - lines.length) * 20);
        lines.forEach((line, idx) => {
          ctx.fillText(line, cx, startY + idx * 50);
        });
      }
    } else {
      ctx.fillStyle = '#facc15';
      ctx.font = '700 30px Outfit, sans-serif';
      ctx.fillText(t.canvasSealedTitle, cx, boxY + 138);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '500 25px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(t.canvasSealedLine1, cx, boxY + 202);
      ctx.fillStyle = '#34d399';
      ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(t.canvasSealedLine2, cx, boxY + 252);
    }

    // 7. Unique Code / Joined Count / Event Date & Clean Share Link Footer
    if (myReferralDisplayCode) {
      ctx.fillStyle = '#facc15';
      ctx.font = '700 29px "JetBrains Mono", monospace';
      const joinedLabel = t.joinedWithCount.replace('{count}', String(displayedJoinedCount));
      ctx.fillText(`${myReferralDisplayCode}  ·  ${joinedLabel}`, cx, 1604);

      ctx.fillStyle = '#34d399';
      ctx.font = '600 21px Outfit, sans-serif';
      ctx.fillText(t.canvasGlobalRelease, cx, 1648);
    } else {
      ctx.fillStyle = '#fbbf24';
      ctx.font = '700 26px Outfit, sans-serif';
      ctx.fillText(t.canvasGlobalRelease, cx, 1615);
    }

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(t.canvasAddYourWish, cx, 1715);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '500 21px "JetBrains Mono", monospace';
    const refQuery = myReferralDisplayCode
      ? `${city ? '&' : '?'}ref=${encodeURIComponent(wishCodeToLookupId(myReferralDisplayCode))}`
      : '';
    const displayHost = `${window.location.host}/${city ? `?city=${encodeURIComponent(city)}` : ''}${refQuery}`;
    ctx.fillText(displayHost.slice(0, 52), cx, 1762);
  }, [
    wishText,
    newYearWishText,
    wishNumber,
    countryName,
    city,
    lat,
    lng,
    markers,
    myReferralDisplayCode,
    displayedJoinedCount,
    shareCount,
    revealOnCard,
    goldenAuraUnlocked,
    activeCardTargets,
    dotDisplayName,
    liveLocationActive,
    t,
  ]);

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    const codeSlug = myReferralDisplayCode ? wishCodeToLookupId(myReferralDisplayCode) : countryCode;
    a.download = `WISH TOGETHER-2027-${codeSlug}.png`;
    a.click();
    triggerShareReward();
  };

  const triggerShareReward = () => {
    onRecordShare();
    if (!unlockedWish && !unlockLoading) {
      setUnlockLoading(true);
      setUnlockEmpty(false);
      void fetchRandomPublicWish(currentUid)
        .then((w) => {
          if (w) setUnlockedWish(w);
          else setUnlockEmpty(true);
        })
        .catch(() => setUnlockEmpty(true))
        .finally(() => setUnlockLoading(false));
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2400);
      triggerShareReward();
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleCopyRefCode = async () => {
    if (!myReferralDisplayCode) return;
    try {
      await navigator.clipboard.writeText(myReferralDisplayCode);
      setCopiedRefCode(true);
      setTimeout(() => setCopiedRefCode(false), 2200);
    } catch {
      // Ignore
    }
  };

  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'WISH TOGETHER 2027', text: t.whatsappSharePrompt, url: shareUrl });
        triggerShareReward();
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopyLink();
  };

  const encodedWhatsAppText = encodeURIComponent(`${t.whatsappSharePrompt} ${shareUrl}`);
  const headline = myReferralDisplayCode
    ? `${myReferralDisplayCode} · ${countryName}`
    : `${t.canvasWishWord} · ${countryName}`;

  return (
    <div className="space-y-6">
      {/* 9:16 Card + Privacy Toggle + Real Current Dot + Dual Star Earth Option + Share Actions */}
      <div className="p-5 sm:p-7 rounded-3xl bg-slate-900/75 border border-amber-400/30">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="font-display text-xs font-semibold tracking-[0.2em] text-amber-300">
              {t.shareCardStepHeader}
            </p>
            <h3 className="mt-1 font-display text-xl sm:text-2xl font-bold text-white">
              {headline}
            </h3>
          </div>

          {/* Mystery vs Revealed Toggle */}
          <button
            type="button"
            onClick={() => onToggleReveal(!revealOnCard)}
            className={`min-h-11 px-4 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer ${
              revealOnCard
                ? 'bg-amber-400/15 border-amber-400/50 text-amber-200'
                : 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200'
            }`}
          >
            {revealOnCard ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            <span>{revealOnCard ? t.showingWishText : t.sealedUntil2027}</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          {/* Crisp 9:16 Vertical Preview */}
          <div className="flex justify-center">
            <canvas
              ref={canvasRef}
              className="w-full max-w-[260px] aspect-[9/16] rounded-2xl border border-amber-400/35 shadow-2xl"
              aria-label="9:16 WISH TOGETHER Share Card"
            />
          </div>

          <div className="space-y-4">
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {revealOnCard ? t.shareCardRevealedHelp : t.shareCardMysteryHelp}
            </p>

            {/* Real Current Location Dot Trigger */}
            {onCaptureLiveDot && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={locatingLiveDot}
                  onClick={onCaptureLiveDot}
                  className={`min-h-10 px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors disabled:opacity-60 ${
                    liveLocationActive
                      ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/25'
                      : 'bg-slate-950 border-amber-400/45 text-amber-200 hover:bg-slate-800'
                  }`}
                >
                  <LocateFixed className="w-3.5 h-3.5 text-emerald-300" />
                  <span>{locatingLiveDot ? t.updatingCurrentDot : t.updateCurrentDotBtn}</span>
                </button>
                {liveLocationActive && (
                  <span className="text-[11px] font-medium text-emerald-300">
                    ● {t.realDotLockedText} ({lat.toFixed(2)}, {lng.toFixed(2)})
                  </span>
                )}
              </div>
            )}

            {/* Option inside Story Card Earth to add other people's lines (requires Dual Star subscription) */}
            <div className="p-3.5 rounded-2xl bg-slate-950/85 border border-amber-400/30 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <HeartHandshake className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="text-xs font-bold text-amber-200">{t.dualCardOptionTitle}</span>
                </div>
                {availableCardLines.length > 0 && (
                  <span className="text-[11px] font-mono-num text-emerald-300">
                    {availableCardLines.length}
                  </span>
                )}
              </div>

              {userHasDualSub && availableCardLines.length > 0 ? (
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeDualLines}
                      onChange={(e) => setIncludeDualLines(e.target.checked)}
                      className="accent-amber-400 w-4 h-4"
                    />
                    <span>{t.includeDualLineOnCard}</span>
                  </label>

                  {includeDualLines && availableCardLines.length > 1 && (
                    <select
                      value={selectedLineId}
                      onChange={(e) => setSelectedLineId(e.target.value)}
                      className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                    >
                      <option value="all">
                        {t.allConnectedLines} ({availableCardLines.length})
                      </option>
                      {availableCardLines.map((line) => (
                        <option key={line.id} value={line.id}>
                          {line.displayTitle}
                        </option>
                      ))}
                    </select>
                  )}

                  {includeDualLines && (
                    <div className="space-y-1">
                      {activeCardTargets.map((line) => (
                        <div
                          key={line.id}
                          className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-white/10"
                        >
                          <span className="text-slate-200 truncate inline-flex items-center gap-1">
                            {!line.bothActive && <Lock className="w-3 h-3 text-amber-300 shrink-0" />}
                            <span className="truncate">{line.displayTitle}</span>
                          </span>
                          <span
                            className={`shrink-0 ${
                              line.bothActive ? 'text-emerald-300' : 'text-amber-300'
                            }`}
                          >
                            {line.bothActive ? t.bothDevicesActiveBadge : t.waitingForPartnerSub}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {onOpenDualStar && (
                    <button
                      type="button"
                      onClick={onOpenDualStar}
                      className="w-full min-h-9 px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/40 hover:bg-amber-400/25 text-xs font-semibold text-amber-200 cursor-pointer"
                    >
                      {t.addAnotherPersonLine}
                    </button>
                  )}
                </div>
              ) : userHasDualSub ? (
                <div className="space-y-2">
                  <p className="text-[11px] text-emerald-300 leading-relaxed">{t.dualCardOptionTitle}</p>
                  {onOpenDualStar && (
                    <button
                      type="button"
                      onClick={onOpenDualStar}
                      className="w-full min-h-9 px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/40 hover:bg-amber-400/25 text-xs font-semibold text-amber-200 cursor-pointer"
                    >
                      {t.addAnotherPersonLine}
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-2">
                  <p className="text-[11px] text-slate-300 leading-relaxed">{t.dualCardRequiresSub}</p>
                  {onOpenDualStar && (
                    <button
                      type="button"
                      onClick={onOpenDualStar}
                      className="w-full min-h-9 px-3 py-1.5 rounded-xl bg-amber-400/15 border border-amber-400/45 hover:bg-amber-400/25 text-xs font-bold text-amber-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      <span>{t.getDualStarSubBtn}</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Primary Download & Share CTAs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <a
                href={`https://wa.me/?text=${encodedWhatsAppText}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={triggerShareReward}
                className="min-h-11 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
              >
                <span>{t.shareOnWhatsApp}</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <button
                type="button"
                onClick={handleDownloadPng}
                className="min-h-11 gold-cta-btn px-4 py-3 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{t.save916StoryPng}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleCopyLink}
                className="min-h-11 px-3 py-2.5 rounded-xl bg-slate-950 border border-white/15 hover:border-amber-400/50 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5 text-amber-300" />
                <span>{copiedUrl ? t.linkCopied : t.copyCitySpotLink}</span>
              </button>

              <button
                type="button"
                onClick={handleNativeShare}
                className="min-h-11 px-3 py-2.5 rounded-xl bg-slate-950 border border-white/15 hover:border-amber-400/50 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5 text-emerald-300" />
                <span>{t.instagramMore}</span>
              </button>
            </div>

            {/* Clean Share Link Display */}
            <div className="p-3 rounded-xl bg-slate-950/90 border border-white/10 text-[11px] font-mono-num text-slate-400 break-all">
              {shareUrl}
            </div>
          </div>
        </div>
      </div>

      {/* Step 4: Give-to-Get Unlocks & Option B */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Reward 1: Share with 1 friend -> unlock a random wish across the world */}
        <div className="p-5 rounded-3xl bg-slate-900/65 border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300" />
              <h4 className="font-display text-sm font-bold text-white">{t.giveToGetTitle}</h4>
            </div>
            <span className={`text-xs font-semibold ${sharedOnce ? 'text-emerald-300' : 'text-amber-300'}`}>
              {sharedOnce ? t.unlockedBadge : t.share01Badge}
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">{t.giveToGetDesc}</p>

          {sharedOnce ? (
            unlockLoading ? (
              <p className="text-xs text-slate-400 py-2">{t.loadingMore}</p>
            ) : unlockedWish ? (
              <div className="p-4 rounded-2xl bg-slate-950/90 border border-emerald-400/35 space-y-2">
                <div className="flex items-center justify-between text-[11px] text-emerald-300">
                  <span>
                    <strong className="font-mono-num text-amber-300 mr-1.5">
                      {unlockedWish.participantCode}
                    </strong>
                    {unlockedWish.countryConsent && unlockedWish.countryName
                      ? unlockedWish.countryName
                      : t.anonymousLabel}{' '}
                    · {t.catLabels[unlockedWish.category]}
                  </span>
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Heart className="w-3 h-3" /> {unlockedWish.heartsCount}
                  </span>
                </div>
                {celebrationActive ? (
                  <p className="text-sm text-white leading-relaxed">“{unlockedWish.text}”</p>
                ) : (
                  <div className="flex items-center gap-2 py-1 text-xs text-amber-200">
                    <Lock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span>{t.sealedUntilTimerEndsShort}</span>
                  </div>
                )}
              </div>
            ) : unlockEmpty ? (
              <p className="text-xs text-slate-400">{t.noPublicWishesSub}</p>
            ) : (
              <button
                type="button"
                onClick={triggerShareReward}
                className="text-xs font-semibold text-amber-300 hover:underline cursor-pointer"
              >
                {t.randomWishBtn} →
              </button>
            )
          ) : (
            <button
              type="button"
              onClick={handleNativeShare}
              className="min-h-11 w-full px-4 py-2.5 rounded-xl bg-amber-400/15 border border-amber-400/40 text-xs font-semibold text-amber-200 hover:bg-amber-400/25 cursor-pointer"
            >
              {t.shareUnlockBtn}
            </button>
          )}
        </div>

        {/* Invite Friends Leaderboard Rank & My Referral Code */}
        <div className="p-5 rounded-3xl bg-slate-900/65 border border-amber-400/25 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-300 shrink-0" />
              <h4 className="font-display text-sm font-bold text-white">{t.goldenWishFreeTitle}</h4>
            </div>
            <span className="inline-flex items-center gap-1 font-mono-num text-xs font-semibold text-emerald-300 shrink-0">
              <Users className="w-3.5 h-3.5" />
              <span>{t.joinedWithCount.replace('{count}', String(displayedJoinedCount))}</span>
            </span>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">{t.goldenWishFreeDesc}</p>

          {myReferralDisplayCode ? (
            <div className="p-3 rounded-2xl bg-slate-950/90 border border-amber-400/35 space-y-2.5">
              <p className="text-[11px] font-medium text-slate-400">{t.myReferralCode}</p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-num text-base font-extrabold text-amber-300 tracking-wide">
                  {myReferralDisplayCode}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyRefCode}
                    className="h-9 px-3 rounded-lg bg-amber-400/15 border border-amber-400/40 hover:bg-amber-400/25 text-xs font-semibold text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedRefCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedRefCode ? t.linkCopied : t.copyReferralCodeBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-300" />
                    <span>{t.copyWishInviteLink}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="text-xs text-amber-200/90">{t.signInForWishCode}</p>
          )}
        </div>
      </div>
    </div>
  );
}
