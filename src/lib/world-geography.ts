import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import landAtlas from 'world-atlas/land-110m.json';

export type LngLat = [number, number];
export type GeoRing = LngLat[];

export const EARTH_PALETTE = {
  oceanLight: '#0c3b7a',
  oceanMid: '#082f68',
  oceanDeep: '#051d46',
  landFill: '#128990',
  landStroke: '#1faeb2',
  atmosGlowInner: 'rgba(34, 211, 184, 0.56)',
  atmosGlowMid: 'rgba(20, 184, 166, 0.22)',
  goldenDotCore: '#fef08a',
  goldenDotMid: '#facc15',
  goldenDotGlow: 'rgba(250, 204, 21, 0.45)',
  networkArc: 'rgba(148, 224, 232, 0.34)',
  dualLine: '#fde047',
  dualLineGlow: 'rgba(250, 204, 21, 0.42)',
};

export const MAJOR_CITY_CLUSTERS: [number, number][] = [
  [-122.4, 37.7],
  [-74.0, 40.7],
  [-99.1, 19.4],
  [-46.6, -23.5],
  [-58.3, -34.6],
  [-0.1, 51.5],
  [2.35, 48.8],
  [13.4, 52.5],
  [37.6, 55.7],
  [31.2, 30.0],
  [3.4, 6.5],
  [28.0, -26.2],
  [55.3, 25.2],
  [72.8, 19.0],
  [77.2, 28.6],
  [103.8, 1.3],
  [116.4, 39.9],
  [139.7, 35.7],
  [151.2, -33.8],
];

let cachedRings: GeoRing[] | null = null;

/**
 * Extracts real Natural Earth 110m continental + island landmass rings.
 */
export function getWorldLandRings(): GeoRing[] {
  if (cachedRings) return cachedRings;

  const topology = landAtlas as unknown as Topology<{ land: GeometryCollection }>;
  const geo = feature(topology, topology.objects.land) as unknown as {
    type: string;
    features?: Array<{ geometry?: { type: string; coordinates: unknown } | null }>;
    geometry?: { type: string; coordinates: unknown } | null;
  };
  const rings: GeoRing[] = [];

  const pushPolygonCoords = (coords: number[][][]) => {
    for (const ring of coords) {
      if (ring && ring.length >= 3) {
        rings.push(ring.map((pt) => [Number(pt[0]), Number(pt[1])] as LngLat));
      }
    }
  };

  if (geo.type === 'FeatureCollection' && Array.isArray(geo.features)) {
    for (const feat of geo.features) {
      if (!feat.geometry) continue;
      if (feat.geometry.type === 'Polygon') {
        pushPolygonCoords(feat.geometry.coordinates as number[][][]);
      } else if (feat.geometry.type === 'MultiPolygon') {
        for (const poly of feat.geometry.coordinates as number[][][][]) {
          pushPolygonCoords(poly);
        }
      }
    }
  } else if (geo.type === 'Feature' && geo.geometry) {
    if (geo.geometry.type === 'Polygon') {
      pushPolygonCoords(geo.geometry.coordinates as number[][][]);
    } else if (geo.geometry.type === 'MultiPolygon') {
      for (const poly of geo.geometry.coordinates as number[][][][]) {
        pushPolygonCoords(poly);
      }
    }
  }

  cachedRings = rings;
  return rings;
}

/**
 * Paints an equirectangular world map matching the deep navy ocean & crisp teal continents
 * from the provided Earth visual, handling antimeridian crossings cleanly with zero streaks.
 */
export function paintEquirectangularEarth(
  colorCanvas: HTMLCanvasElement,
  roughCanvas?: HTMLCanvasElement,
): void {
  const w = colorCanvas.width;
  const h = colorCanvas.height;
  const cCtx = colorCanvas.getContext('2d')!;

  const oceanGrad = cCtx.createLinearGradient(0, 0, 0, h);
  oceanGrad.addColorStop(0, '#072757');
  oceanGrad.addColorStop(0.5, EARTH_PALETTE.oceanMid);
  oceanGrad.addColorStop(1, '#06244f');
  cCtx.fillStyle = oceanGrad;
  cCtx.fillRect(0, 0, w, h);

  let rCtx: CanvasRenderingContext2D | null = null;
  if (roughCanvas) {
    rCtx = roughCanvas.getContext('2d');
    if (rCtx) {
      rCtx.fillStyle = '#363636'; // Subtle glossy ocean
      rCtx.fillRect(0, 0, w, h);
    }
  }

  const projectX = (lng: number) => ((lng + 180) / 360) * w;
  const projectY = (lat: number) => ((90 - lat) / 180) * h;

  const rings = getWorldLandRings();

  for (const ring of rings) {
    // Unwrap longitudes continuously so rings crossing +-180 never streak across the canvas
    const unwrapped: LngLat[] = [];
    let minLng = Infinity;
    let maxLng = -Infinity;
    for (let i = 0; i < ring.length; i++) {
      let [lng, lat] = ring[i];
      if (i > 0) {
        const prev = unwrapped[i - 1][0];
        while (lng - prev > 180) lng -= 360;
        while (lng - prev < -180) lng += 360;
      }
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      unwrapped.push([lng, lat]);
    }

    const shifts = [0];
    if (minLng < -180) shifts.push(360);
    if (maxLng > 180) shifts.push(-360);

    for (const shiftLng of shifts) {
      cCtx.beginPath();
      unwrapped.forEach(([lng, lat], idx) => {
        const x = projectX(lng + shiftLng);
        const y = projectY(lat);
        if (idx === 0) cCtx.moveTo(x, y);
        else cCtx.lineTo(x, y);
      });
      cCtx.closePath();
      cCtx.fillStyle = EARTH_PALETTE.landFill;
      cCtx.fill();
      cCtx.lineWidth = 1.4;
      cCtx.lineJoin = 'round';
      cCtx.strokeStyle = EARTH_PALETTE.landStroke;
      cCtx.stroke();

      if (rCtx) {
        rCtx.beginPath();
        unwrapped.forEach(([lng, lat], idx) => {
          const x = projectX(lng + shiftLng);
          const y = projectY(lat);
          if (idx === 0) rCtx.moveTo(x, y);
          else rCtx.lineTo(x, y);
        });
        rCtx.closePath();
        rCtx.fillStyle = '#c8c8c8'; // Crisp matte continents vs glossy ocean
        rCtx.fill();
      }
    }
  }
}

export interface OrthoProjectedPoint {
  x: number;
  y: number;
  visible: boolean;
  vz: number;
}

const DEG2RAD = Math.PI / 180;

/**
 * Rotates a geographic coordinate (lng, lat) into camera space centered at (centerLng, centerLat).
 */
function rotateToView(
  lng: number,
  lat: number,
  centerLng: number,
  centerLat: number,
): [number, number, number] {
  const phi = lat * DEG2RAD;
  const lam = (lng - centerLng) * DEG2RAD;
  const phi0 = centerLat * DEG2RAD;

  const cosPhi = Math.cos(phi);
  const sinPhi = Math.sin(phi);
  const cosLam = Math.cos(lam);
  const sinLam = Math.sin(lam);
  const cosPhi0 = Math.cos(phi0);
  const sinPhi0 = Math.sin(phi0);

  const vx = cosPhi * sinLam;
  const vy = cosPhi0 * sinPhi - sinPhi0 * cosPhi * cosLam;
  const vz = sinPhi0 * sinPhi + cosPhi0 * cosPhi * cosLam;
  return [vx, vy, vz];
}

export function projectOrthographic(
  lng: number,
  lat: number,
  centerLng: number,
  centerLat: number,
  cx: number,
  cy: number,
  radius: number,
): OrthoProjectedPoint {
  const [vx, vy, vz] = rotateToView(lng, lat, centerLng, centerLat);
  return {
    x: cx + vx * radius,
    y: cy - vy * radius,
    visible: vz >= -0.02,
    vz,
  };
}

/**
 * Computes the spherical midpoint between two lat/lng points so both pins
 * remain visible on the front hemisphere of an orthographic globe.
 */
export function computeSphericalMidpoint(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): { lat: number; lng: number } {
  const p1 = lat1 * DEG2RAD;
  const l1 = lng1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const l2 = lng2 * DEG2RAD;

  const x = Math.cos(p1) * Math.cos(l1) + Math.cos(p2) * Math.cos(l2);
  const y = Math.cos(p1) * Math.sin(l1) + Math.cos(p2) * Math.sin(l2);
  const z = Math.sin(p1) + Math.sin(p2);

  const mag = Math.hypot(x, y, z);
  if (mag < 1e-4) {
    return { lat: (lat1 + lat2) * 0.5, lng: lng1 };
  }
  const midLat = Math.atan2(z, Math.hypot(x, y)) / DEG2RAD;
  const midLng = Math.atan2(y, x) / DEG2RAD;
  return { lat: midLat, lng: midLng };
}

/**
 * Draws the exact matching Natural Earth globe on a 2D Canvas (used on 9:16 Story Cards).
 */
export function drawRealEarth2D(params: {
  ctx: CanvasRenderingContext2D;
  cx: number;
  cy: number;
  radius: number;
  centerLat: number;
  centerLng: number;
  goldenDots?: { lat: number; lng: number }[];
  userPin: {
    lat: number;
    lng: number;
    goldenAura?: boolean;
    label?: string;
    isRealCurrentLocation?: boolean;
  };
  dualTarget?: { fromLat?: number; fromLng?: number; lat: number; lng: number; label?: string; locked?: boolean } | null;
  dualTargets?: { fromLat?: number; fromLng?: number; lat: number; lng: number; label?: string; locked?: boolean }[];
}): void {
  const {
    ctx,
    cx,
    cy,
    radius,
    centerLat,
    centerLng,
    goldenDots = [],
    userPin,
    dualTarget,
    dualTargets = [],
  } = params;

  const resolvedDualTargets = dualTargets.length > 0 ? dualTargets : dualTarget ? [dualTarget] : [];

  // 1. Emerald-teal outer atmospheric glow matching the reference globe
  const atmosAura = ctx.createRadialGradient(cx, cy, radius * 0.78, cx, cy, radius * 1.32);
  atmosAura.addColorStop(0, EARTH_PALETTE.atmosGlowInner);
  atmosAura.addColorStop(0.55, EARTH_PALETTE.atmosGlowMid);
  atmosAura.addColorStop(1, 'rgba(3, 7, 18, 0)');
  ctx.fillStyle = atmosAura;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 1.32, 0, Math.PI * 2);
  ctx.fill();

  // 2. Deep midnight-navy sphere ocean
  const globeGrad = ctx.createRadialGradient(
    cx - radius * 0.28,
    cy - radius * 0.28,
    radius * 0.08,
    cx,
    cy,
    radius,
  );
  globeGrad.addColorStop(0, EARTH_PALETTE.oceanLight);
  globeGrad.addColorStop(0.58, EARTH_PALETTE.oceanMid);
  globeGrad.addColorStop(1, EARTH_PALETTE.oceanDeep);
  ctx.fillStyle = globeGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fill();

  // 3. Clip inside globe and paint real Natural Earth continents orthographically
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius - 1, 0, Math.PI * 2);
  ctx.clip();

  const rings = getWorldLandRings();
  for (const ring of rings) {
    // Subdivide long segments for clean horizon silhouette and check visibility
    const projected: [number, number][] = [];
    let maxVz = -1;

    for (let i = 0; i < ring.length; i++) {
      const [lngA, latA] = ring[i];
      const [lngB, latB] = ring[(i + 1) % ring.length];
      let dLng = lngB - lngA;
      if (dLng > 180) dLng -= 360;
      if (dLng < -180) dLng += 360;
      const dLat = latB - latA;
      const steps = Math.max(1, Math.ceil(Math.hypot(dLng, dLat) / 5));

      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const lng = lngA + dLng * t;
        const lat = latA + dLat * t;
        const [vx, vy, vz] = rotateToView(lng, lat, centerLng, centerLat);
        if (vz > maxVz) maxVz = vz;

        if (vz >= 0) {
          projected.push([cx + vx * radius, cy - vy * radius]);
        } else {
          // Clamp back-hemisphere vertices smoothly onto the sphere horizon
          const len = Math.hypot(vx, vy) || 1;
          projected.push([cx + (vx / len) * (radius + 2), cy - (vy / len) * (radius + 2)]);
        }
      }
    }

    if (maxVz < -0.08 || projected.length < 3) continue;

    ctx.beginPath();
    projected.forEach(([px, py], idx) => {
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fillStyle = EARTH_PALETTE.landFill;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = EARTH_PALETTE.landStroke;
    ctx.stroke();
  }

  // 4. Subtle global community network arcs & golden participant dots on visible hemisphere
  const visibleDots: OrthoProjectedPoint[] = [];
  for (const d of goldenDots) {
    const pt = projectOrthographic(d.lng, d.lat, centerLng, centerLat, cx, cy, radius * 0.96);
    if (pt.visible) visibleDots.push(pt);
  }

  ctx.strokeStyle = EARTH_PALETTE.networkArc;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < Math.min(visibleDots.length - 1, 10); i++) {
    const a = visibleDots[i];
    const b = visibleDots[(i + 2) % visibleDots.length];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 35) continue;
    const midX = (a.x + b.x) * 0.5;
    const midY = (a.y + b.y) * 0.5 - 24;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(midX, midY, b.x, b.y);
    ctx.stroke();
  }

  for (const dot of visibleDots) {
    const g = ctx.createRadialGradient(dot.x, dot.y, 1, dot.x, dot.y, 13);
    g.addColorStop(0, EARTH_PALETTE.goldenDotCore);
    g.addColorStop(0.4, EARTH_PALETTE.goldenDotGlow);
    g.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = EARTH_PALETTE.goldenDotMid;
    ctx.beginPath();
    ctx.arc(dot.x, dot.y, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();

  // 5. Crisp luminous teal limb border
  const rimGrad = ctx.createRadialGradient(cx, cy, radius * 0.88, cx, cy, radius + 3);
  rimGrad.addColorStop(0, 'rgba(34, 211, 184, 0)');
  rimGrad.addColorStop(0.82, 'rgba(34, 211, 184, 0.22)');
  rimGrad.addColorStop(1, 'rgba(45, 212, 191, 0.78)');
  ctx.fillStyle = rimGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 3, 0, Math.PI * 2);
  ctx.fill();

  // 6. User's Live Dot & Optional Dual Star Connecting Line(s) across Earth
  const fromPt = projectOrthographic(userPin.lng, userPin.lat, centerLng, centerLat, cx, cy, radius * 0.94);
  const renderedDestLabels: { label?: string; locked?: boolean; pt: OrthoProjectedPoint }[] = [];

  for (const target of resolvedDualTargets.slice(0, 10)) {
    const originLat = target.fromLat ?? userPin.lat;
    const originLng = target.fromLng ?? userPin.lng;
    const toPt = projectOrthographic(target.lng, target.lat, centerLng, centerLat, cx, cy, radius * 0.94);

    // Draw great-circle curved line across the Earth connecting origin & recipient live dots
    const curvePts: [number, number][] = [];
    const segs = 28;
    const p1 = originLat * DEG2RAD;
    const l1 = originLng * DEG2RAD;
    const p2 = target.lat * DEG2RAD;
    const l2 = target.lng * DEG2RAD;
    const v1 = [Math.cos(p1) * Math.cos(l1), Math.cos(p1) * Math.sin(l1), Math.sin(p1)];
    const v2 = [Math.cos(p2) * Math.cos(l2), Math.cos(p2) * Math.sin(l2), Math.sin(p2)];

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const sx = v1[0] * (1 - t) + v2[0] * t;
      const sy = v1[1] * (1 - t) + v2[1] * t;
      const sz = v1[2] * (1 - t) + v2[2] * t;
      const norm = Math.hypot(sx, sy, sz) || 1;
      const nx = sx / norm;
      const ny = sy / norm;
      const nz = sz / norm;
      const lat = Math.asin(Math.max(-1, Math.min(1, nz))) / DEG2RAD;
      const lng = Math.atan2(ny, nx) / DEG2RAD;
      const liftR = radius * (0.94 + Math.sin(t * Math.PI) * 0.14);
      const pt = projectOrthographic(lng, lat, centerLng, centerLat, cx, cy, liftR);
      curvePts.push([pt.x, pt.y]);
    }

    // Soft golden glow under the connecting line
    ctx.strokeStyle = EARTH_PALETTE.dualLineGlow;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    curvePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    // Crisp bright golden connecting line
    ctx.strokeStyle = EARTH_PALETTE.dualLine;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    curvePts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();

    // Recipient live dot on Earth
    const destGlow = ctx.createRadialGradient(toPt.x, toPt.y, 2, toPt.x, toPt.y, 32);
    destGlow.addColorStop(0, 'rgba(254, 240, 138, 0.98)');
    destGlow.addColorStop(0.45, 'rgba(52, 211, 153, 0.52)');
    destGlow.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.fillStyle = destGlow;
    ctx.beginPath();
    ctx.arc(toPt.x, toPt.y, 32, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(toPt.x, toPt.y, 10, 0, Math.PI * 2);
    ctx.fill();

    if (target.locked) {
      renderedDestLabels.push({ locked: true, pt: toPt });
    } else if (target.label) {
      renderedDestLabels.push({ label: target.label, pt: toPt });
    }
  }

  // User's primary real current location dot + beacon ring + optional Golden Aura
  const haloR = userPin.goldenAura ? 68 : userPin.isRealCurrentLocation ? 54 : 42;
  const pinHalo = ctx.createRadialGradient(fromPt.x, fromPt.y, 3, fromPt.x, fromPt.y, haloR);
  pinHalo.addColorStop(0, 'rgba(254, 240, 138, 1)');
  pinHalo.addColorStop(
    0.42,
    userPin.goldenAura
      ? 'rgba(250, 204, 21, 0.62)'
      : userPin.isRealCurrentLocation
        ? 'rgba(52, 211, 153, 0.55)'
        : 'rgba(250, 204, 21, 0.4)',
  );
  pinHalo.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = pinHalo;
  ctx.beginPath();
  ctx.arc(fromPt.x, fromPt.y, haloR, 0, Math.PI * 2);
  ctx.fill();

  if (userPin.isRealCurrentLocation) {
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(fromPt.x, fromPt.y, 22, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (userPin.goldenAura) {
    ctx.strokeStyle = 'rgba(254, 240, 138, 0.92)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(fromPt.x, fromPt.y, 31, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.fillStyle = '#fef08a';
  ctx.beginPath();
  ctx.arc(fromPt.x, fromPt.y, 12, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Render consented dot names or lock icons cleanly on the Story Card Earth with de-overlapping
  const globeBounds = {
    left: cx - radius * 1.15,
    top: cy - radius * 1.15,
    right: cx + radius * 1.15,
    bottom: cy + radius * 1.15,
  };
  const placedLabels: { x: number; y: number }[] = [];
  if (userPin.label) {
    drawDotNamePill(ctx, userPin.label, fromPt.x, fromPt.y, globeBounds, 'gold', 2.05);
    placedLabels.push({ x: fromPt.x, y: fromPt.y });
  }
  for (const dest of renderedDestLabels) {
    if (dest.locked) {
      drawDotLockBadge(ctx, dest.pt.x, dest.pt.y, globeBounds, 2.05);
      placedLabels.push({ x: dest.pt.x, y: dest.pt.y });
      continue;
    }
    if (!dest.label) continue;
    const overlaps = placedLabels.some(
      (p) => Math.abs(p.x - dest.pt.x) < 120 && Math.abs(p.y - dest.pt.y) < 42,
    );
    if (overlaps) continue;
    placedLabels.push({ x: dest.pt.x, y: dest.pt.y });
    drawDotNamePill(ctx, dest.label, dest.pt.x, dest.pt.y, globeBounds, 'teal', 2.05);
  }
}

let cachedHorizBaseCanvas: HTMLCanvasElement | null = null;
let cachedPaperGrainCanvas: HTMLCanvasElement | null = null;

function getHorizontalBaseCanvas(): HTMLCanvasElement {
  if (cachedHorizBaseCanvas) return cachedHorizBaseCanvas;
  const c = document.createElement('canvas');
  c.width = 1600;
  c.height = 800;
  paintEquirectangularEarth(c);
  cachedHorizBaseCanvas = c;
  return c;
}

function getPaperGrainCanvas(): HTMLCanvasElement {
  if (cachedPaperGrainCanvas) return cachedPaperGrainCanvas;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const gCtx = c.getContext('2d')!;
  const img = gCtx.createImageData(256, 256);
  // Deterministic soft archival paper grain
  let seed = 1337;
  for (let i = 0; i < img.data.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = 225 + (seed % 30);
    img.data[i] = v;
    img.data[i + 1] = v - 6;
    img.data[i + 2] = v - 18;
    img.data[i + 3] = 20;
  }
  gCtx.putImageData(img, 0, 0);
  cachedPaperGrainCanvas = c;
  return c;
}

export function projectHorizontal(
  lat: number,
  lng: number,
  centerLng: number,
  width: number,
  height: number,
  originX = 0,
  originY = 0,
): { x: number; y: number } {
  let dLng = (((lng - centerLng + 180) % 360) + 360) % 360 - 180;
  if (dLng < -180) dLng += 360;
  return {
    x: originX + ((dLng + 180) / 360) * width,
    y: originY + ((90 - Math.max(-85, Math.min(85, lat))) / 180) * height,
  };
}

export interface HorizontalMarkerInput {
  countryCode: string;
  approxLat: number;
  approxLng: number;
  hasWish: boolean;
  publicName?: string;
}

export interface HorizontalDualArcInput {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  senderLabel?: string;
  label?: string;
  recipientShowName?: boolean;
  recipientLocked?: boolean;
}

function drawDotLockBadge(
  ctx: CanvasRenderingContext2D,
  dotX: number,
  dotY: number,
  bounds: { left: number; top: number; right: number; bottom: number },
  scale = 1,
) {
  ctx.save();
  const size = Math.round(20 * scale);
  const offset = Math.round(12 * scale);
  let bx = dotX - size / 2;
  let by = dotY - offset - size;
  if (by < bounds.top + 4 * scale) {
    by = dotY + offset;
  }
  bx = Math.max(bounds.left + 4 * scale, Math.min(bounds.right - size - 4 * scale, bx));
  by = Math.max(bounds.top + 4 * scale, Math.min(bounds.bottom - size - 4 * scale, by));

  const cx = bx + size / 2;
  const cy = by + size / 2;

  ctx.fillStyle = 'rgba(2, 6, 23, 0.92)';
  ctx.strokeStyle = 'rgba(250, 204, 21, 0.92)';
  ctx.lineWidth = Math.max(1.2, 1.1 * scale);
  ctx.beginPath();
  ctx.arc(cx, cy, size / 2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Crisp vector padlock icon
  const bodyW = 8.4 * scale;
  const bodyH = 6.2 * scale;
  const bodyX = cx - bodyW / 2;
  const bodyY = cy - bodyH / 2 + 1.8 * scale;

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = Math.max(1.3, 1.3 * scale);
  ctx.beginPath();
  ctx.arc(cx, bodyY, 2.7 * scale, Math.PI, 0, false);
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  ctx.beginPath();
  ctx.roundRect(bodyX, bodyY, bodyW, bodyH, 1.6 * scale);
  ctx.fill();

  ctx.fillStyle = '#020617';
  ctx.beginPath();
  ctx.arc(cx, bodyY + bodyH * 0.48, 1.1 * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawDotNamePill(
  ctx: CanvasRenderingContext2D,
  text: string,
  dotX: number,
  dotY: number,
  bounds: { left: number; top: number; right: number; bottom: number },
  variant: 'gold' | 'teal' = 'gold',
  scale = 1,
) {
  const clean = text.trim().slice(0, 28);
  if (!clean) return;
  ctx.save();
  const fontSize = Math.round(11 * scale);
  ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
  const textW = ctx.measureText(clean).width;
  const padX = Math.round(7 * scale);
  const boxW = textW + padX * 2;
  const boxH = Math.round(19 * scale);
  const offset = Math.round(12 * scale);

  let bx = dotX - boxW / 2;
  let by = dotY - offset - boxH;
  if (by < bounds.top + 4 * scale) {
    by = dotY + offset;
  }
  bx = Math.max(bounds.left + 4 * scale, Math.min(bounds.right - boxW - 4 * scale, bx));
  by = Math.max(bounds.top + 4 * scale, Math.min(bounds.bottom - boxH - 4 * scale, by));

  ctx.fillStyle = 'rgba(2, 6, 23, 0.88)';
  ctx.strokeStyle = variant === 'gold' ? 'rgba(250, 204, 21, 0.88)' : 'rgba(45, 212, 191, 0.82)';
  ctx.lineWidth = Math.max(1, scale * 0.9);
  ctx.beginPath();
  ctx.roundRect(bx, by, boxW, boxH, Math.round(6 * scale));
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = variant === 'gold' ? '#fef08a' : '#ccfbf1';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clean, bx + boxW / 2, by + boxH / 2 + 0.5 * scale);
  ctx.restore();
}

function drawPaperCompassRose(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(68, 64, 60, 0.72)';
  ctx.fillStyle = 'rgba(68, 64, 60, 0.82)';
  ctx.lineWidth = 1;

  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.stroke();

  // 4-point compass star
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.22, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(-r * 0.22, 0);
    ctx.lineTo(0, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  ctx.font = '700 8px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillText('N', 0, -r - 2);
  ctx.restore();
}

/**
 * Renders the Earth unwrapped horizontally onto a flat cartographic paper world map sheet
 * ("Earth view on paper") with archival margins, degree ticks, folded-paper texture,
 * glowing participant dots, Dual Star connecting lines, and permission-granted dot names.
 */
export function drawHorizontalEarth2D(params: {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  centerLng: number;
  markers: HorizontalMarkerInput[];
  userMarker?: { lat: number; lng: number; displayName?: string } | null;
  dualArcs?: HorizontalDualArcInput[];
  goldenAuraActive?: boolean;
  focusSpot?: { lat: number; lng: number } | null;
  elapsedSec?: number;
  footerTitle?: string;
}): { x: number; y: number; index: number }[] {
  const {
    ctx,
    width,
    height,
    centerLng,
    markers,
    userMarker,
    dualArcs = [],
    goldenAuraActive = false,
    focusSpot = null,
    elapsedSec = 0,
    footerTitle,
  } = params;

  ctx.clearRect(0, 0, width, height);

  // 1. Warm archival atlas paper background sheet
  const paperGrad = ctx.createLinearGradient(0, 0, width, height);
  paperGrad.addColorStop(0, '#f5ecd8');
  paperGrad.addColorStop(0.5, '#efe2c6');
  paperGrad.addColorStop(1, '#e6d5b2');
  ctx.fillStyle = paperGrad;
  ctx.fillRect(0, 0, width, height);

  // Inset map frame margins leaving room for cartographic neatline, degree markings, and title plate
  const padX = Math.max(24, Math.round(width * 0.045));
  const padTop = Math.max(22, Math.round(height * 0.08));
  const padBottom = Math.max(28, Math.round(height * 0.11));
  const mapX = padX;
  const mapY = padTop;
  const mapW = Math.max(120, width - padX * 2);
  const mapH = Math.max(80, height - padTop - padBottom);
  const mapBounds = {
    left: mapX,
    top: mapY,
    right: mapX + mapW,
    bottom: mapY + mapH,
  };

  // Outer engraved double border on paper sheet
  ctx.strokeStyle = '#574c3b';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(8, 8, width - 16, height - 16);
  ctx.strokeStyle = 'rgba(87, 76, 59, 0.42)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(12, 12, width - 24, height - 24);

  // Alternating black/ivory cartographic degree scale border around the map box
  const tickBand = 5;
  ctx.strokeStyle = '#292524';
  ctx.lineWidth = 1;
  ctx.strokeRect(mapX - tickBand, mapY - tickBand, mapW + tickBand * 2, mapH + tickBand * 2);

  const lonSegments = 12; // 30 deg each
  for (let i = 0; i < lonSegments; i++) {
    const sx = mapX + (i / lonSegments) * mapW;
    const sw = mapW / lonSegments;
    ctx.fillStyle = i % 2 === 0 ? '#292524' : '#f5ecd8';
    ctx.fillRect(sx, mapY - tickBand, sw, tickBand);
    ctx.fillRect(sx, mapY + mapH, sw, tickBand);
  }
  const latSegments = 6; // 30 deg each
  for (let j = 0; j < latSegments; j++) {
    const sy = mapY + (j / latSegments) * mapH;
    const sh = mapH / latSegments;
    ctx.fillStyle = j % 2 === 0 ? '#292524' : '#f5ecd8';
    ctx.fillRect(mapX - tickBand, sy, tickBand, sh);
    ctx.fillRect(mapX + mapW, sy, tickBand, sh);
  }

  // Degree labels along left edge and top edge
  ctx.fillStyle = '#44403c';
  ctx.font = '600 9px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (const lat of [60, 0, -60]) {
    const ly = mapY + ((90 - lat) / 180) * mapH;
    const txt = lat === 0 ? '0°' : lat > 0 ? `${lat}°N` : `${Math.abs(lat)}°S`;
    ctx.fillText(txt, mapX - 8, ly);
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (let i = 1; i < 6; i++) {
    const lx = mapX + (i / 6) * mapW;
    const rawLng = (((centerLng - 180 + (i / 6) * 360 + 180) % 360) + 360) % 360 - 180;
    const rounded = Math.round(rawLng / 10) * 10;
    const label = rounded === 0 ? '0°' : rounded > 0 ? `${rounded}°E` : `${Math.abs(rounded)}°W`;
    ctx.fillText(label, lx, mapY - 7);
  }

  // 2. Render Natural Earth equirectangular map cleanly clipped inside the inset atlas viewport
  const base = getHorizontalBaseCanvas();
  const normCenter = (((centerLng % 360) + 540) % 360) - 180;
  const shiftPx = (-normCenter / 360) * mapW;

  ctx.save();
  ctx.beginPath();
  ctx.rect(mapX, mapY, mapW, mapH);
  ctx.clip();

  ctx.drawImage(base, mapX + shiftPx - mapW, mapY, mapW, mapH);
  ctx.drawImage(base, mapX + shiftPx, mapY, mapW, mapH);
  ctx.drawImage(base, mapX + shiftPx + mapW, mapY, mapW, mapH);

  // Classic paper-printed atlas graticule lines inside map frame
  ctx.strokeStyle = 'rgba(148, 224, 232, 0.16)';
  ctx.lineWidth = 0.9;
  for (let lat = -60; lat <= 60; lat += 30) {
    const y = mapY + ((90 - lat) / 180) * mapH;
    ctx.beginPath();
    ctx.moveTo(mapX, y);
    ctx.lineTo(mapX + mapW, y);
    ctx.stroke();
  }
  for (let lng = -150; lng <= 150; lng += 30) {
    const pt = projectHorizontal(0, lng, centerLng, mapW, mapH, mapX, mapY);
    ctx.beginPath();
    ctx.moveTo(pt.x, mapY);
    ctx.lineTo(pt.x, mapY + mapH);
    ctx.stroke();
  }

  // Ambient network curves between global clusters
  const ambientPairs: [number, number][] = [
    [0, 1],
    [1, 5],
    [5, 6],
    [6, 13],
    [13, 16],
    [0, 2],
    [2, 3],
    [3, 10],
    [10, 11],
    [6, 10],
    [1, 13],
    [11, 14],
  ];
  ctx.strokeStyle = 'rgba(148, 224, 232, 0.24)';
  ctx.lineWidth = 1.05;
  for (const [ia, ib] of ambientPairs) {
    const a = MAJOR_CITY_CLUSTERS[ia];
    const b = MAJOR_CITY_CLUSTERS[ib];
    if (!a || !b) continue;
    const pA = projectHorizontal(a[1], a[0], centerLng, mapW, mapH, mapX, mapY);
    const pB = projectHorizontal(b[1], b[0], centerLng, mapW, mapH, mapX, mapY);
    if (Math.abs(pA.x - pB.x) > mapW * 0.55) continue;
    const mx = (pA.x + pB.x) * 0.5;
    const my = Math.min(pA.y, pB.y) - Math.max(10, Math.abs(pA.x - pB.x) * 0.14);
    ctx.beginPath();
    ctx.moveTo(pA.x, pA.y);
    ctx.quadraticCurveTo(mx, my, pB.x, pB.y);
    ctx.stroke();
  }

  const drawGoldDot = (x: number, y: number, rCore: number, rGlow: number, alpha = 0.9) => {
    const g = ctx.createRadialGradient(x, y, 0.5, x, y, rGlow);
    g.addColorStop(0, `rgba(254, 240, 138, ${alpha})`);
    g.addColorStop(0.42, `rgba(250, 204, 21, ${alpha * 0.5})`);
    g.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, rGlow, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(x, y, rCore, 0, Math.PI * 2);
    ctx.fill();
  };

  for (const [cLng, cLat] of MAJOR_CITY_CLUSTERS) {
    const pt = projectHorizontal(cLat, cLng, centerLng, mapW, mapH, mapX, mapY);
    drawGoldDot(pt.x, pt.y, 2.2, 8, 0.72);
  }

  // Real participant beacon dots (returned for hover/click inspection)
  const hitTargets: { x: number; y: number; index: number }[] = [];
  const labelQueue: { text: string; x: number; y: number; variant: 'gold' | 'teal' | 'locked' }[] = [];

  for (let i = 0; i < markers.length; i++) {
    const m = markers[i];
    const pt = projectHorizontal(m.approxLat, m.approxLng, centerLng, mapW, mapH, mapX, mapY);
    const pulse = 1 + 0.16 * Math.sin(elapsedSec * 2.8 + i * 0.7);
    drawGoldDot(pt.x, pt.y, (m.hasWish ? 3.2 : 2.5) * pulse, 10 * pulse, 0.95);
    hitTargets.push({ x: pt.x, y: pt.y, index: i });
    if (m.publicName) {
      labelQueue.push({ text: m.publicName, x: pt.x, y: pt.y, variant: 'teal' });
    }
  }

  // Focus ring highlight
  if (focusSpot) {
    const fp = projectHorizontal(focusSpot.lat, focusSpot.lng, centerLng, mapW, mapH, mapX, mapY);
    const ringR = 11 + (elapsedSec % 1) * 11;
    ctx.strokeStyle = `rgba(254, 240, 138, ${(1 - (elapsedSec % 1)) * 0.9})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(fp.x, fp.y, ringR, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Paid Dual Star connecting great-circle line across the paper atlas
  dualArcs.slice(0, 16).forEach((arc, idx) => {
    const segs = 48;
    const p1 = arc.fromLat * DEG2RAD;
    const l1 = arc.fromLng * DEG2RAD;
    const p2 = arc.toLat * DEG2RAD;
    const l2 = arc.toLng * DEG2RAD;
    const v1 = [Math.cos(p1) * Math.cos(l1), Math.cos(p1) * Math.sin(l1), Math.sin(p1)];
    const v2 = [Math.cos(p2) * Math.cos(l2), Math.cos(p2) * Math.sin(l2), Math.sin(p2)];

    const pts: { x: number; y: number }[] = [];
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const sx = v1[0] * (1 - t) + v2[0] * t;
      const sy = v1[1] * (1 - t) + v2[1] * t;
      const sz = v1[2] * (1 - t) + v2[2] * t;
      const norm = Math.hypot(sx, sy, sz) || 1;
      const lat = Math.asin(Math.max(-1, Math.min(1, sz / norm))) / DEG2RAD;
      const lng = Math.atan2(sy / norm, sx / norm) / DEG2RAD;
      pts.push(projectHorizontal(lat, lng, centerLng, mapW, mapH, mapX, mapY));
    }

    const strokeCurve = (color: string, lineWidth: number) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        if (i === 0 || Math.abs(pt.x - pts[i - 1].x) > mapW * 0.5) {
          ctx.moveTo(pt.x, pt.y);
        } else {
          ctx.lineTo(pt.x, pt.y);
        }
      }
      ctx.stroke();
    };

    strokeCurve(EARTH_PALETTE.dualLineGlow, 7);
    strokeCurve(EARTH_PALETTE.dualLine, 2.6);

    const startPt = pts[0];
    const endPt = pts[pts.length - 1];
    drawGoldDot(startPt.x, startPt.y, 4.8, 17, 1);
    drawGoldDot(endPt.x, endPt.y, 4.8, 17, 1);

    // Animated light traveler gliding along the connecting line
    const travelerPos = Math.floor(((elapsedSec * 0.32 + idx * 0.25) % 1) * (pts.length - 1));
    const tp = pts[travelerPos];
    if (tp) {
      drawGoldDot(tp.x, tp.y, 3.2, 11, 1);
    }

    if (arc.senderLabel) {
      labelQueue.push({ text: arc.senderLabel, x: startPt.x, y: startPt.y, variant: 'gold' });
    }
    if (arc.recipientLocked) {
      labelQueue.push({ text: 'LOCK', x: endPt.x, y: endPt.y, variant: 'locked' });
    } else if (arc.recipientShowName && arc.label) {
      labelQueue.push({ text: arc.label, x: endPt.x, y: endPt.y, variant: 'gold' });
    }
  });

  // User's live dot + optional Golden Aura
  if (userMarker) {
    const up = projectHorizontal(userMarker.lat, userMarker.lng, centerLng, mapW, mapH, mapX, mapY);
    if (goldenAuraActive) {
      ctx.strokeStyle = 'rgba(254, 240, 138, 0.9)';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(up.x, up.y, 13 + Math.sin(elapsedSec * 3) * 2.5, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawGoldDot(up.x, up.y, 5, goldenAuraActive ? 22 : 16, 1);
    if (userMarker.displayName) {
      labelQueue.push({ text: userMarker.displayName, x: up.x, y: up.y, variant: 'gold' });
    }
  }

  // Render all consented dot name labels & lock icons cleanly inside the map area
  const placedBoxes: { x: number; y: number }[] = [];
  for (const item of labelQueue.slice(-18).reverse()) {
    if (item.variant === 'locked') {
      drawDotLockBadge(ctx, item.x, item.y, mapBounds, 1);
      placedBoxes.push({ x: item.x, y: item.y });
      continue;
    }
    const tooClose = placedBoxes.some(
      (b) => Math.abs(b.x - item.x) < 62 && Math.abs(b.y - item.y) < 22,
    );
    if (tooClose) continue;
    placedBoxes.push({ x: item.x, y: item.y });
    drawDotNamePill(ctx, item.text, item.x, item.y, mapBounds, item.variant);
  }

  ctx.restore();

  // 3. Tactile paper atlas overlay: archival paper grain + subtle tri-fold paper creases
  const grain = getPaperGrainCanvas();
  const grainPat = ctx.createPattern(grain, 'repeat');
  if (grainPat) {
    ctx.fillStyle = grainPat;
    ctx.fillRect(0, 0, width, height);
  }

  for (const foldRatio of [0.333, 0.5, 0.667]) {
    const fx = Math.round(width * foldRatio);
    const foldGrad = ctx.createLinearGradient(fx - 4, 0, fx + 4, 0);
    foldGrad.addColorStop(0, 'rgba(68, 55, 38, 0)');
    foldGrad.addColorStop(0.45, 'rgba(41, 32, 20, 0.14)');
    foldGrad.addColorStop(0.55, 'rgba(255, 250, 240, 0.16)');
    foldGrad.addColorStop(1, 'rgba(68, 55, 38, 0)');
    ctx.fillStyle = foldGrad;
    ctx.fillRect(fx - 4, 8, 8, height - 16);
  }

  // Subtle horizontal midpoint paper crease
  const midY = Math.round(height * 0.5);
  const hFold = ctx.createLinearGradient(0, midY - 3, 0, midY + 3);
  hFold.addColorStop(0, 'rgba(68, 55, 38, 0)');
  hFold.addColorStop(0.5, 'rgba(41, 32, 20, 0.09)');
  hFold.addColorStop(1, 'rgba(68, 55, 38, 0)');
  ctx.fillStyle = hFold;
  ctx.fillRect(8, midY - 3, width - 16, 6);

  // 4. Compass rose & footer cartographic legend in bottom paper margin
  drawPaperCompassRose(ctx, width - padX + 2, height - 14, 9);

  ctx.fillStyle = '#3f3528';
  ctx.font = '700 9.5px "Cinzel", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    footerTitle || 'WISH TOGETHER WORLD PAPER ATLAS  ·  1 JANUARY 2027  ·  EQUATORIAL PROJECTION',
    width * 0.5,
    height - Math.max(13, padBottom * 0.42),
  );

  return hitTargets;
}
