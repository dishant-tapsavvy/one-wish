import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Check, Copy, Heart, Link2, LocateFixed, MapPin, Send } from 'lucide-react';
import {
  acceptWishInvite,
  createWishInvite,
  fetchSimpleWish,
  fetchWishInvite,
  blurCoordinates,
  geocodeCity,
  reverseGeocodeLocation,
  saveSimpleWish,
  subscribeToMyWishInvites,
  type CityLocation,
} from '../lib/onewish-service.ts';
import { computeSphericalMidpoint } from '../lib/world-geography.ts';
import type {
  DualArc,
  WishInvite,
} from '../types/onewish.ts';
import EarthGlobe from './EarthGlobe.tsx';

const LOCAL_WISH_KEY = 'onewish_simple_draft';

interface LocationDetailsFormProps {
  name: string;
  onNameChange: (name: string) => void;
  location: CityLocation | null;
  onLocationChange: (location: CityLocation | null) => void;
}

function LocationDetailsForm({
  name,
  onNameChange,
  location,
  onLocationChange,
}: LocationDetailsFormProps) {
  const [method, setMethod] = useState<'gps' | 'city'>('gps');
  const [cityQuery, setCityQuery] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const chooseMethod = (nextMethod: 'gps' | 'city') => {
    setMethod(nextMethod);
    setLocationError(null);
    onLocationChange(null);
  };

  const useCurrentLocation = () => {
    setLocationError(null);
    if (!navigator.geolocation) {
      setLocationError('Location is not available in this browser. Type your city instead.');
      return;
    }

    setLookingUp(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        void reverseGeocodeLocation(position.coords.latitude, position.coords.longitude)
          .then((resolved) => {
            onLocationChange(resolved);
            setCityQuery(resolved.city);
          })
          .catch(() => {
            setLocationError('Could not identify your city. Type it in instead.');
          })
          .finally(() => setLookingUp(false));
      },
      (geoError) => {
        setLookingUp(false);
        setLocationError(
          geoError.code === geoError.PERMISSION_DENIED
            ? 'Location permission was denied. Allow it in your browser or type your city.'
            : 'Could not get your location. Try typing your city instead.',
        );
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
    );
  };

  const findCity = async () => {
    setLocationError(null);
    setLookingUp(true);
    try {
      const resolved = await geocodeCity(cityQuery);
      onLocationChange(resolved);
      setCityQuery(resolved.city);
    } catch (error) {
      setLocationError(error instanceof Error ? error.message : 'Could not find that city.');
    } finally {
      setLookingUp(false);
    }
  };

  return (
    <div className="space-y-3">
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-slate-300">Your name</span>
        <input
          value={name}
          maxLength={60}
          onChange={(event) => onNameChange(event.target.value)}
          placeholder="Name to show with your connection"
          className="w-full h-10 px-3 rounded-lg bg-slate-950 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300/70"
        />
      </label>

      <div>
        <p className="mb-1.5 text-xs font-medium text-slate-300">Share your location</p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            aria-pressed={method === 'gps'}
            onClick={() => chooseMethod('gps')}
            className={`min-h-10 rounded-lg border px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
              method === 'gps'
                ? 'border-amber-300/60 bg-amber-300/10 text-amber-100'
                : 'border-white/10 bg-slate-950/60 text-slate-300'
            }`}
          >
            <LocateFixed className="w-3.5 h-3.5" /> Use my location
          </button>
          <button
            type="button"
            aria-pressed={method === 'city'}
            onClick={() => chooseMethod('city')}
            className={`min-h-10 rounded-lg border px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 ${
              method === 'city'
                ? 'border-amber-300/60 bg-amber-300/10 text-amber-100'
                : 'border-white/10 bg-slate-950/60 text-slate-300'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" /> Type my city
          </button>
        </div>
      </div>

      {method === 'gps' ? (
        <button
          type="button"
          disabled={lookingUp}
          onClick={useCurrentLocation}
          className="min-h-10 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white disabled:opacity-60"
        >
          {lookingUp ? 'Finding your city…' : location ? 'Use a different location' : 'Allow location and find my city'}
        </button>
      ) : (
        <div className="flex gap-2">
          <input
            value={cityQuery}
            maxLength={100}
            onChange={(event) => {
              setCityQuery(event.target.value);
              onLocationChange(null);
              setLocationError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void findCity();
              }
            }}
            placeholder="City, country"
            aria-label="City and country"
            className="min-w-0 flex-1 h-10 px-3 rounded-lg bg-slate-950 border border-white/10 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300/70"
          />
          <button
            type="button"
            disabled={lookingUp || cityQuery.trim().length < 2}
            onClick={() => void findCity()}
            className="min-h-10 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-semibold text-white disabled:opacity-50"
          >
            {lookingUp ? 'Finding…' : 'Find city'}
          </button>
        </div>
      )}

      {location && (
        <p className="text-xs text-emerald-300" role="status">
          Location selected: {location.city}, {location.countryCode}
        </p>
      )}
      <p className="text-[11px] leading-relaxed text-slate-500">
        City lookup uses OpenStreetMap. Your city is shared with your invitee; the globe uses a blurred point, not your exact GPS coordinates.
      </p>
      {locationError && <p role="alert" className="text-xs text-rose-300">{locationError}</p>}
    </div>
  );
}

interface WishConnectionViewProps {
  user: User | null;
  onSignIn: () => void;
}

export default function WishConnectionView({
  user,
  onSignIn,
}: WishConnectionViewProps) {
  const uid = user?.uid;
  const [wishText, setWishText] = useState(() => {
    try {
      return localStorage.getItem(LOCAL_WISH_KEY) || '';
    } catch {
      return '';
    }
  });
  const [savedText, setSavedText] = useState('');
  const [invites, setInvites] = useState<WishInvite[]>([]);
  const [incomingInvite, setIncomingInvite] = useState<WishInvite | null>(null);
  const [showSharedWish, setShowSharedWish] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copiedInviteId, setCopiedInviteId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteId] = useState(() => new URLSearchParams(window.location.search).get('invite') || '');
  const [senderName, setSenderName] = useState(user?.displayName || '');
  const [senderLocation, setSenderLocation] = useState<CityLocation | null>(null);
  const [recipientName, setRecipientName] = useState(user?.displayName || '');
  const [recipientLocation, setRecipientLocation] = useState<CityLocation | null>(null);

  useEffect(() => {
    const defaultName = user?.displayName || '';
    setSenderName(defaultName);
    setRecipientName(defaultName);
  }, [uid, user?.displayName]);

  useEffect(() => {
    if (!uid) {
      setInvites([]);
      return undefined;
    }
    return subscribeToMyWishInvites(
      uid,
      setInvites,
      (subscribeError) => setError(subscribeError.message),
    );
  }, [uid]);

  useEffect(() => {
    let active = true;
    setWishText('');
    setSavedText('');
    setError(null);
    if (!uid) {
      try {
        const localDraft = localStorage.getItem(LOCAL_WISH_KEY) || '';
        setWishText(localDraft);
        setSavedText(localDraft);
      } catch {
        setWishText('');
      }
      return () => {
        active = false;
      };
    }
    void fetchSimpleWish(uid)
      .then((savedWish) => {
        if (!active) return;
        if (savedWish) {
          setWishText(savedWish.text);
          setSavedText(savedWish.text);
        } else {
          const localDraft = localStorage.getItem(LOCAL_WISH_KEY) || '';
          setWishText(localDraft);
          setSavedText(localDraft);
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Your wish could not be loaded.');
        }
      });
    return () => {
      active = false;
    };
  }, [uid]);

  useEffect(() => {
    let active = true;
    setIncomingInvite(null);
    setShowSharedWish(false);
    setInviteError(null);
    if (!uid || !inviteId) {
      return () => {
        active = false;
      };
    }
    void fetchWishInvite(inviteId)
      .then((invite) => {
        if (!active) return;
        if (invite) {
          setIncomingInvite(invite);
        } else {
          setInviteError('This invite could not be found.');
        }
      })
      .catch((fetchError: unknown) => {
        if (active) {
          setInviteError(fetchError instanceof Error ? fetchError.message : 'Could not load this invite.');
        }
      });
    return () => {
      active = false;
    };
  }, [uid, inviteId]);

  useEffect(() => {
    const updatedInvite = invites.find((invite) => invite.id === inviteId);
    if (updatedInvite) setIncomingInvite(updatedInvite);
  }, [invites, inviteId]);

  const acceptedInvites = useMemo(
    () => invites.filter((invite) => invite.status === 'accepted' && invite.acceptedByUid),
    [invites],
  );
  const arcs = useMemo<DualArc[]>(
    () =>
      acceptedInvites.flatMap((invite) =>
        invite.recipientLat === undefined || invite.recipientLng === undefined
          ? []
          : [{
              fromLat: invite.senderLat,
              fromLng: invite.senderLng,
              toLat: invite.recipientLat,
              toLng: invite.recipientLng,
          senderLabel: invite.senderName || invite.senderCity,
          label: invite.recipientName || invite.recipientCity,
          recipientShowName: Boolean(invite.recipientName),
            }],
      ),
    [acceptedInvites],
  );
  const focusSpot = arcs.length > 0
    ? computeSphericalMidpoint(arcs[0].fromLat, arcs[0].fromLng, arcs[0].toLat, arcs[0].toLng)
    : null;
  const pendingInvites = invites.filter(
    (invite) => invite.status === 'pending' && invite.senderUid === uid,
  );
  const isWishSaved = Boolean(wishText.trim()) && savedText === wishText.trim();

  const handleSaveWish = async () => {
    const cleanText = wishText.trim();
    if (cleanText.length < 3) {
      setError('Write at least 3 characters for your wish.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      if (!user) {
        localStorage.setItem(LOCAL_WISH_KEY, cleanText);
        setSavedText(cleanText);
      } else {
        const savedWish = await saveSimpleWish(user.uid, cleanText);
        localStorage.removeItem(LOCAL_WISH_KEY);
        setSavedText(savedWish.text);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Your wish could not be saved.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async () => {
    if (!user) {
      onSignIn();
      return;
    }
    const cleanText = wishText.trim();
    if (cleanText.length < 3) {
      setError('Write at least 3 characters for your wish.');
      return;
    }
    if (!senderName.trim() || !senderLocation) {
      setError('Add your name and choose your city before creating an invite.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const savedWish = await saveSimpleWish(user.uid, cleanText);
      localStorage.removeItem(LOCAL_WISH_KEY);
      setSavedText(savedWish.text);
      const approximate = blurCoordinates(senderLocation.lat, senderLocation.lng);
      await createWishInvite({
        senderUid: user.uid,
        senderName: senderName.trim(),
        senderCity: senderLocation.city,
        senderCountryCode: senderLocation.countryCode,
        senderLat: approximate.approxLat,
        senderLng: approximate.approxLng,
        wishText: cleanText,
      });
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'The invite could not be created.');
    } finally {
      setBusy(false);
    }
  };

  const handleAcceptInvite = async () => {
    if (!user || !incomingInvite) return;
    if (!recipientName.trim() || !recipientLocation) {
      setInviteError('Add your name and choose your city before connecting.');
      return;
    }
    setInviteError(null);
    setBusy(true);
    try {
      const approximate = blurCoordinates(recipientLocation.lat, recipientLocation.lng);
      const accepted = await acceptWishInvite({
        inviteId: incomingInvite.id,
        uid: user.uid,
        recipientName: recipientName.trim(),
        recipientCity: recipientLocation.city,
        recipientCountryCode: recipientLocation.countryCode,
        recipientLat: approximate.approxLat,
        recipientLng: approximate.approxLng,
      });
      setIncomingInvite(accepted);
    } catch (acceptError) {
      setInviteError(acceptError instanceof Error ? acceptError.message : 'This invite could not be accepted.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async (invite: WishInvite) => {
    const url = `${window.location.origin}/?invite=${encodeURIComponent(invite.id)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInviteId(invite.id);
      window.setTimeout(() => setCopiedInviteId(null), 2000);
    } catch (copyError) {
      setError(copyError instanceof Error ? copyError.message : 'The invite link could not be copied.');
    }
  };

  const incomingAccepted = Boolean(
    incomingInvite?.status === 'accepted' &&
      (incomingInvite.senderUid === uid || incomingInvite.acceptedByUid === uid),
  );

  return (
    <main className="w-full max-w-3xl mx-auto px-4 py-8 pb-12 space-y-7">
      <section className="text-center space-y-2 pt-10 pb-4">
        <Heart className="w-7 h-7 mx-auto text-amber-300" />
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-white">A wish brings us closer.</h1>
        <p className="text-sm text-slate-400">Write a wish. Share it. Connect when they accept.</p>
      </section>

      <section className="space-y-3">
        {arcs.length > 0 && (
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">Your connections</h2>
            <span className="text-xs text-slate-400">{arcs.length}</span>
          </div>
        )}
        <div className="h-[320px] sm:h-[390px] overflow-hidden rounded-2xl border border-white/10 bg-slate-950/50">
          <EarthGlobe compact markers={[]} dualArcs={arcs} focusSpot={focusSpot} />
        </div>
        {arcs.length > 0 && (
          <p className="text-xs text-slate-500">
            Only you and the person who accepted can see each connection.
          </p>
        )}
      </section>

      {inviteId && (
        <section className="p-5 sm:p-6 rounded-2xl bg-slate-900/70 border border-white/10 space-y-4">
          {!user ? (
            <>
              <h2 className="font-display text-lg font-semibold text-white">You have a wish invite</h2>
              <p className="text-sm text-slate-300">Sign in to read the wish and accept the connection.</p>
              <button
                type="button"
                onClick={onSignIn}
                className="min-h-11 px-5 rounded-xl bg-amber-300 text-slate-950 text-sm font-bold cursor-pointer"
              >
                Sign in to accept
              </button>
            </>
          ) : inviteError ? (
            <p role="alert" className="text-sm text-rose-300">{inviteError}</p>
          ) : incomingInvite ? (
            <>
              <div>
                <p className="text-xs text-amber-200">
                  {incomingInvite.senderName ? `${incomingInvite.senderName} shared a wish` : 'A friend shared a wish'}
                </p>
                <p className="mt-1 text-xs text-slate-400">From {incomingInvite.senderCity}</p>
                {showSharedWish || incomingInvite.senderUid === uid ? (
                  <p className="mt-2 text-base text-white leading-relaxed">{incomingInvite.wishText}</p>
                ) : (
                  <div className="mt-3 p-3 rounded-xl bg-slate-950/75 border border-amber-400/25 space-y-2">
                    <p className="text-xs text-slate-300">This invite contains a wish. Choose whether to reveal it.</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => setShowSharedWish(true)}
                        className="min-h-9 px-3 rounded-lg bg-amber-300 text-slate-950 text-xs font-bold"
                      >
                        Show the wish
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowSharedWish(false)}
                        className="min-h-9 px-3 rounded-lg bg-slate-800 text-slate-200 text-xs font-semibold"
                      >
                        Keep it hidden
                      </button>
                    </div>
                  </div>
                )}
              </div>
              {incomingAccepted ? (
                <div className="space-y-1">
                  <p className="flex items-center gap-2 text-sm text-emerald-300">
                    <Check className="w-4 h-4" /> You are connected. Your line is on the globe below.
                  </p>
                  <p className="text-xs text-slate-400">
                    {incomingInvite.senderName || 'Your friend'} ({incomingInvite.senderCity}) ↔{' '}
                    {incomingInvite.recipientName || 'You'} ({incomingInvite.recipientCity})
                  </p>
                </div>
              ) : incomingInvite.senderUid === user.uid ? (
                <p className="text-sm text-slate-300">
                  This is your invite from {incomingInvite.senderCity}. Share the link with someone to connect.
                </p>
              ) : (
                <>
                  <LocationDetailsForm
                    name={recipientName}
                    onNameChange={setRecipientName}
                    location={recipientLocation}
                    onLocationChange={setRecipientLocation}
                  />
                  <button
                    type="button"
                    disabled={busy || !recipientName.trim() || !recipientLocation}
                    onClick={() => void handleAcceptInvite()}
                    className="min-h-11 px-5 rounded-xl bg-amber-300 text-slate-950 text-sm font-bold cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'Connecting…' : 'Accept and connect'}
                  </button>
                </>
              )}
            </>
          ) : (
            <p className="text-sm text-slate-300">This invite could not be found.</p>
          )}
        </section>
      )}

      <section className="p-5 sm:p-6 rounded-2xl bg-slate-900/70 border border-white/10 space-y-4">
        <label htmlFor="wish-text" className="block font-display text-base font-semibold text-white">
          Your wish
        </label>
        <textarea
          id="wish-text"
          value={wishText}
          maxLength={1000}
          rows={4}
          onChange={(event) => {
            setWishText(event.target.value);
            setError(null);
            if (!user) {
              try {
                localStorage.setItem(LOCAL_WISH_KEY, event.target.value);
              } catch {
                setError('Your browser could not save this draft locally.');
              }
            }
          }}
          placeholder="What are you wishing for?"
          className="w-full resize-y rounded-xl bg-slate-950/80 border border-white/15 p-4 text-sm leading-relaxed text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-300/70"
        />
        <p className="text-xs text-slate-500">
          Your name and city are shared with your invitee. The globe shows an approximate location.
        </p>
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-slate-500">{wishText.length}/1000</span>
          <button
            type="button"
            disabled={busy || isWishSaved || wishText.trim().length < 3}
            onClick={() => void handleSaveWish()}
            className="min-h-10 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-semibold text-white cursor-pointer disabled:opacity-50"
          >
            {busy ? 'Saving…' : isWishSaved ? 'Wish saved' : 'Save wish'}
          </button>
        </div>

        {isWishSaved && user && (
          <div className="space-y-3 border-t border-white/10 pt-4">
            {pendingInvites.length > 0 && (
              <>
                <p className="flex items-center gap-2 text-sm text-emerald-300">
                  <Link2 className="w-4 h-4" /> Share an invite. Each person gets their own connection.
                </p>
                {pendingInvites.map((invite) => (
                  <div key={invite.id} className="flex gap-2">
                    <input
                      readOnly
                      value={`${window.location.origin}/?invite=${encodeURIComponent(invite.id)}`}
                      aria-label="Wish invite link"
                      className="min-w-0 flex-1 h-10 px-3 rounded-lg bg-slate-950 border border-white/10 text-xs text-slate-300"
                    />
                    <button
                      type="button"
                      onClick={() => void handleCopyInvite(invite)}
                      className="h-10 px-3 rounded-lg bg-amber-300 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {copiedInviteId === invite.id
                        ? <Check className="w-3.5 h-3.5" />
                        : <Copy className="w-3.5 h-3.5" />}
                      {copiedInviteId === invite.id ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                ))}
              </>
            )}
            <LocationDetailsForm
              name={senderName}
              onNameChange={setSenderName}
              location={senderLocation}
              onLocationChange={setSenderLocation}
            />
            <button
              type="button"
              disabled={busy || !senderName.trim() || !senderLocation}
              onClick={() => void handleCreateInvite()}
              className="w-full min-h-11 rounded-xl bg-amber-300 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              {busy ? 'Creating invite…' : pendingInvites.length > 0 ? 'Create another invite' : 'Create invite link'}
            </button>
          </div>
        )}
        {isWishSaved && !user && (
          <button
            type="button"
            onClick={onSignIn}
            className="w-full min-h-11 rounded-xl bg-amber-300 text-slate-950 text-sm font-bold cursor-pointer"
          >
            Sign in to create an invite
          </button>
        )}
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      </section>

    </main>
  );
}
