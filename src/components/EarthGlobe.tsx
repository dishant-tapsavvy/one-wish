import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Globe, Lock, Map as MapIcon, Share2, X } from 'lucide-react';
import {
  computeSphericalMidpoint,
  drawHorizontalEarth2D,
  MAJOR_CITY_CLUSTERS,
  paintEquirectangularEarth,
} from '../lib/world-geography.ts';
import {
  distanceBetweenCoordinatesKm,
  MIN_CONNECTION_DISTANCE_KM,
} from '../lib/geo-distance.ts';
import type { TranslationBundle } from '../i18n/translations.ts';
import type { DualArc, EarthMarker } from '../types/onewish.ts';

interface EarthGlobeProps {
  markers: EarthMarker[];
  userMarker?: { lat: number; lng: number; displayName?: string } | null;
  dualArcs?: DualArc[];
  goldenAuraActive?: boolean;
  focusSpot?: { lat: number; lng: number } | null;
  wishLaunchCount?: number;
  celebrationActive?: boolean;
  onSelectMarker?: (marker: EarthMarker) => void;
  shareUrl?: string;
  compact?: boolean;
  t?: TranslationBundle;
}

interface GlobeLabelSpec {
  key: string;
  lat: number;
  lng: number;
  text: string;
  variant: 'gold' | 'teal' | 'small' | 'connected' | 'locked' | 'cluster';
}

interface MarkerCluster {
  key: string;
  lat: number;
  lng: number;
  markers: EarthMarker[];
}

interface LabelScreenBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function overlapsExistingLabel(
  candidate: LabelScreenBounds,
  collisionGrid: Map<string, LabelScreenBounds[]>,
): boolean {
  const gap = 3;
  const searchBounds = {
    left: candidate.left - gap,
    right: candidate.right + gap,
    top: candidate.top - gap,
    bottom: candidate.bottom + gap,
  };
  return getLabelCollisionCells(searchBounds).some((cell) =>
    (collisionGrid.get(cell) || []).some(
      (label) =>
        candidate.left < label.right + gap &&
        candidate.right + gap > label.left &&
        candidate.top < label.bottom + gap &&
        candidate.bottom + gap > label.top,
    ),
  );
}

function getLabelCollisionCells(bounds: LabelScreenBounds): string[] {
  const cellSize = 64;
  const cells: string[] = [];
  for (let x = Math.floor(bounds.left / cellSize); x <= Math.floor(bounds.right / cellSize); x++) {
    for (let y = Math.floor(bounds.top / cellSize); y <= Math.floor(bounds.bottom / cellSize); y++) {
      cells.push(`${x}:${y}`);
    }
  }
  return cells;
}

// Curated intercontinental arc index pairs into MAJOR_CITY_CLUSTERS (matches reference network lines)
const AMBIENT_ARC_PAIRS: [number, number][] = [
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

function latLngToVec3(lat: number, lng: number, radius: number, out = new THREE.Vector3()): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lng + 180) * (Math.PI / 180);
  out.set(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
  return out;
}

function createGoldenGlowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 1, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(254, 240, 138, 1)');
  grad.addColorStop(0.28, 'rgba(250, 204, 21, 0.72)');
  grad.addColorStop(0.65, 'rgba(250, 204, 21, 0.18)');
  grad.addColorStop(1, 'rgba(250, 204, 21, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEarthSurfaceMaps(maxAnisotropy: number): {
  colorMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const w = 2048;
  const h = 1024;

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;

  paintEquirectangularEarth(colorCanvas, roughCanvas);

  const colorMap = new THREE.CanvasTexture(colorCanvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.anisotropy = maxAnisotropy;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = maxAnisotropy;

  return { colorMap, roughnessMap };
}

export default function EarthGlobe({
  markers,
  userMarker,
  dualArcs = [],
  goldenAuraActive = false,
  focusSpot = null,
  wishLaunchCount = 0,
  celebrationActive = false,
  onSelectMarker,
  shareUrl,
  compact = false,
  t,
}: EarthGlobeProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const horizCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [viewMode, setViewMode] = useState<'globe' | 'horizontal'>('globe');
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [hoveredCountry, setHoveredCountry] = useState<string | null>(null);
  const [expandedClusterKey, setExpandedClusterKey] = useState<string | null>(null);
  const [sharingGlobe, setSharingGlobe] = useState(false);
  const [shareStatus, setShareStatus] = useState('');

  const horizCenterLngRef = useRef<number>(0);
  const horizHitTargetsRef = useRef<{ x: number; y: number; index: number }[]>([]);
  const horizDragRef = useRef<{ active: boolean; lastX: number; moved: boolean }>({
    active: false,
    lastX: 0,
    moved: false,
  });

  const markersRef = useRef<EarthMarker[]>(markers);
  const userMarkerRef = useRef(userMarker);
  const dualArcsRef = useRef<DualArc[]>(dualArcs);
  const dualArcsVersionRef = useRef(0);
  const goldenAuraRef = useRef(goldenAuraActive);
  const focusSpotRef = useRef(focusSpot);
  const focusVersionRef = useRef(0);
  const celebrationRef = useRef(celebrationActive);
  const launchCountRef = useRef(wishLaunchCount);
  const onSelectMarkerRef = useRef(onSelectMarker);
  const labelNodeRefs = useRef<(HTMLDivElement | null)[]>([]);

  const markerClusters = useMemo(() => {
    const groups: MarkerCluster[] = [];
    markers.forEach((marker) => {
      const cluster = groups.find(
        (group) =>
          distanceBetweenCoordinatesKm(group.lat, group.lng, marker.approxLat, marker.approxLng) <=
          MIN_CONNECTION_DISTANCE_KM,
      );
      if (cluster) {
        cluster.markers.push(marker);
        const points = cluster.markers.map((item) => ({
          x: Math.cos((item.approxLat * Math.PI) / 180) * Math.cos((item.approxLng * Math.PI) / 180),
          y: Math.sin((item.approxLat * Math.PI) / 180),
          z: Math.cos((item.approxLat * Math.PI) / 180) * Math.sin((item.approxLng * Math.PI) / 180),
        }));
        const center = points.reduce(
          (sum, point) => ({ x: sum.x + point.x, y: sum.y + point.y, z: sum.z + point.z }),
          { x: 0, y: 0, z: 0 },
        );
        cluster.lat = (Math.atan2(center.y, Math.hypot(center.x, center.z)) * 180) / Math.PI;
        cluster.lng = (Math.atan2(center.z, center.x) * 180) / Math.PI;
      } else {
        groups.push({
          key: marker.uid,
          lat: marker.approxLat,
          lng: marker.approxLng,
          markers: [marker],
        });
      }
    });
    return groups.filter((group) => group.markers.length > 1);
  }, [markers]);

  const globeLabelSpecs = useMemo(() => {
    const items: GlobeLabelSpec[] = [];
    const pushUnique = (
      lat: number,
      lng: number,
      text: string | undefined,
      variant: GlobeLabelSpec['variant'],
      prefix: string,
    ) => {
      if (variant === 'locked') {
        items.push({ key: `${prefix}-${items.length}`, lat, lng, text: 'LOCKED', variant });
        return;
      }
      const clean = text?.trim();
      if (!clean) return;
      const tooClose = items.some(
        (existing) =>
          distanceBetweenCoordinatesKm(existing.lat, existing.lng, lat, lng) <=
          MIN_CONNECTION_DISTANCE_KM,
      );
      if (!tooClose) {
        items.push({ key: `${prefix}-${items.length}`, lat, lng, text: clean.slice(0, 28), variant });
      }
    };

    if (userMarker?.displayName) {
      pushUnique(userMarker.lat, userMarker.lng, userMarker.displayName, 'gold', 'user');
    }
    dualArcs.forEach((arc) => {
      if (arc.senderLabel) pushUnique(arc.fromLat, arc.fromLng, arc.senderLabel, 'connected', 'arc-s');
      if (arc.recipientLocked) {
        pushUnique(arc.toLat, arc.toLng, 'LOCKED', 'locked', 'arc-lock');
      } else if (arc.recipientShowName && arc.label) {
        pushUnique(arc.toLat, arc.toLng, arc.label, 'connected', 'arc-r');
      }
    });
    markerClusters.forEach((cluster) => {
      items.push({
        key: `cluster-${cluster.key}`,
        lat: cluster.lat,
        lng: cluster.lng,
        text: `${cluster.markers.length} dots`,
        variant: 'cluster',
      });
    });
    markers.forEach((m) => {
      if (m.publicName) pushUnique(m.approxLat, m.approxLng, m.publicName, 'small', `m-${m.uid}`);
    });
    return items;
  }, [markers, userMarker, dualArcs, markerClusters]);

  const globeLabelSpecsRef = useRef(globeLabelSpecs);
  useEffect(() => {
    globeLabelSpecsRef.current = globeLabelSpecs;
  }, [globeLabelSpecs]);

  useEffect(() => {
    markersRef.current = markers;
  }, [markers]);

  useEffect(() => {
    userMarkerRef.current = userMarker;
  }, [userMarker]);

  useEffect(() => {
    dualArcsRef.current = dualArcs;
    dualArcsVersionRef.current += 1;
    if (dualArcs.length > 0) {
      const arc = dualArcs[0];
      const mid = computeSphericalMidpoint(arc.fromLat, arc.fromLng, arc.toLat, arc.toLng);
      horizCenterLngRef.current = mid.lng;
    }
  }, [dualArcs]);

  useEffect(() => {
    goldenAuraRef.current = goldenAuraActive;
  }, [goldenAuraActive]);

  useEffect(() => {
    focusSpotRef.current = focusSpot;
    if (focusSpot) {
      focusVersionRef.current += 1;
      if (dualArcsRef.current.length === 0) {
        horizCenterLngRef.current = focusSpot.lng;
      }
    }
  }, [focusSpot]);

  useEffect(() => {
    celebrationRef.current = celebrationActive;
  }, [celebrationActive]);

  useEffect(() => {
    launchCountRef.current = wishLaunchCount;
  }, [wishLaunchCount]);

  useEffect(() => {
    onSelectMarkerRef.current = onSelectMarker;
  }, [onSelectMarker]);

  const markerCount = markers.length;

  useEffect(() => {
    if (viewMode === 'horizontal') {
      setHoveredCountry(null);
      if (dualArcsRef.current.length > 0) {
        const arc = dualArcsRef.current[0];
        horizCenterLngRef.current = computeSphericalMidpoint(
          arc.fromLat,
          arc.fromLng,
          arc.toLat,
          arc.toLng,
        ).lng;
      } else if (focusSpotRef.current) {
        horizCenterLngRef.current = focusSpotRef.current.lng;
      } else if (userMarkerRef.current) {
        horizCenterLngRef.current = userMarkerRef.current.lng;
      }
    }
  }, [viewMode]);

  useEffect(() => {
    if (viewMode !== 'horizontal') return;
    const canvas = horizCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    const startTime = performance.now();

    const renderFrame = () => {
      const rect = canvas.getBoundingClientRect();
      const cssW = Math.max(300, Math.round(rect.width || 640));
      const cssH = Math.max(150, Math.round(rect.height || cssW * 0.5));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(cssW * dpr);
      const targetH = Math.round(cssH * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const elapsedSec = prefersReducedMotion ? 0 : (performance.now() - startTime) / 1000;
      const targets = drawHorizontalEarth2D({
        ctx,
        width: cssW,
        height: cssH,
        centerLng: horizCenterLngRef.current,
        markers: markersRef.current,
        userMarker: userMarkerRef.current,
        dualArcs: dualArcsRef.current,
        goldenAuraActive: goldenAuraRef.current,
        focusSpot: focusSpotRef.current,
        elapsedSec,
        footerTitle: t?.paperAtlasFooter,
      });
      ctx.restore();
      horizHitTargetsRef.current = targets;
    };

    const loop = () => {
      renderFrame();
      if (!prefersReducedMotion) {
        rafId = requestAnimationFrame(loop);
      }
    };
    loop();

    const onResize = () => renderFrame();
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
    };
  }, [viewMode, markers, userMarker, dualArcs, goldenAuraActive, focusSpot, t?.paperAtlasFooter]);

  useEffect(() => {
    if (viewMode !== 'globe') return;
    const mountEl = containerRef.current;
    if (!mountEl) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2') || probe.getContext('webgl');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return true;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = mountEl.clientWidth || 360;
    const height = mountEl.clientHeight || 360;

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.touchAction = 'none';

    mountEl.innerHTML = '';
    mountEl.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const handleContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.25, compact ? 3.25 : 3.0);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    pmremGenerator.dispose();

    // Balanced lighting preserving rich midnight-navy oceans & crisp teal Natural Earth continents
    const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.65);
    scene.add(ambientLight);

    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x051533, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.45);
    keyLight.position.set(3.5, 2.2, 4.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x2dd4bf, 1.15);
    rimLight.position.set(-4.0, -1.2, -3.5);
    scene.add(rimLight);

    // Subtle Cosmic Starfield
    const starCount = 550;
    const starPositions = new Float32Array(starCount * 3);
    const starColors = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 10 + Math.random() * 18;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const isGold = i % 8 === 0;
      const isTeal = i % 10 === 0;
      starColors[i * 3] = isGold ? 0.98 : isTeal ? 0.25 : 0.82;
      starColors[i * 3 + 1] = isGold ? 0.84 : isTeal ? 0.9 : 0.9;
      starColors[i * 3 + 2] = isGold ? 0.35 : isTeal ? 0.82 : 1.0;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starColors, 3));
    const starMat = new THREE.PointsMaterial({
      size: 0.048,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Earth Group
    const earthGroup = new THREE.Group();
    earthGroup.rotation.z = THREE.MathUtils.degToRad(10);
    scene.add(earthGroup);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const { colorMap, roughnessMap } = createEarthSurfaceMaps(maxAniso);
    const goldenGlowTex = createGoldenGlowTexture();

    const earthGeo = new THREE.SphereGeometry(1, 72, 72);
    const earthMat = new THREE.MeshPhysicalMaterial({
      map: colorMap,
      roughnessMap,
      roughness: 0.78,
      metalness: 0.05,
      clearcoat: 0.22,
      clearcoatRoughness: 0.35,
      emissive: new THREE.Color(0x062044),
      emissiveIntensity: 0.42,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    // Start oriented toward Atlantic/Americas/Europe/Africa like reference Earth
    earthMesh.rotation.y = THREE.MathUtils.degToRad(-25);
    earthGroup.add(earthMesh);

    // Emerald-Teal Atmospheric Limb Halo (matches reference Earth edge glow cleanly)
    const atmosGeo = new THREE.SphereGeometry(1.085, 64, 64);
    const atmosMat = new THREE.ShaderMaterial({
      uniforms: {
        uColorInner: { value: new THREE.Color(0x22d3b8) },
        uColorOuter: { value: new THREE.Color(0x14b8a6) },
        uIntensity: { value: 1.05 },
      },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mvPos.xyz);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uColorInner;
        uniform vec3 uColorOuter;
        uniform float uIntensity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          float rim = pow(0.69 - dot(vNormal, vViewDir), 2.8);
          float alpha = clamp(rim, 0.0, 1.0) * 0.85 * uIntensity;
          vec3 col = mix(uColorOuter, uColorInner, clamp(rim * 1.2, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    earthGroup.add(atmosMesh);

    // Subtle Thin Community Network Arcs across the Earth (matches reference visual)
    const networkArcGroup = new THREE.Group();
    earthMesh.add(networkArcGroup);
    const networkLineGeos: THREE.BufferGeometry[] = [];
    const networkLineMat = new THREE.LineBasicMaterial({
      color: 0x94e0e8,
      transparent: true,
      opacity: 0.28,
    });

    AMBIENT_ARC_PAIRS.forEach(([idxA, idxB]) => {
      const a = MAJOR_CITY_CLUSTERS[idxA];
      const b = MAJOR_CITY_CLUSTERS[idxB];
      if (!a || !b) return;
      const start = latLngToVec3(a[1], a[0], 1.006, new THREE.Vector3());
      const end = latLngToVec3(b[1], b[0], 1.006, new THREE.Vector3());
      const chordDist = start.distanceTo(end);
      const liftMax = 0.02 + Math.min(0.14, chordDist * 0.08);
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 28; s++) {
        const t = s / 28;
        const p = new THREE.Vector3().lerpVectors(start, end, t).normalize();
        p.multiplyScalar(1.006 + Math.sin(t * Math.PI) * liftMax);
        pts.push(p);
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(36));
      networkLineGeos.push(lineGeo);
      networkArcGroup.add(new THREE.Line(lineGeo, networkLineMat));
    });

    // Golden reference city cluster glow sprites
    const cityDotsGroup = new THREE.Group();
    earthMesh.add(cityDotsGroup);
    const citySprites: THREE.Sprite[] = [];
    const cityDotMat = new THREE.SpriteMaterial({
      map: goldenGlowTex,
      color: 0xfef08a,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    MAJOR_CITY_CLUSTERS.forEach(([lng, lat]) => {
      const sp = new THREE.Sprite(cityDotMat);
      latLngToVec3(lat, lng, 1.012, sp.position);
      sp.scale.setScalar(0.068);
      cityDotsGroup.add(sp);
      citySprites.push(sp);
    });

    // Celebration Light Wave Ring
    const waveGeo = new THREE.TorusGeometry(1.06, 0.012, 16, 120);
    const waveMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      transparent: true,
      opacity: 0,
    });
    const celebrationWave = new THREE.Mesh(waveGeo, waveMat);
    celebrationWave.rotation.x = Math.PI / 2;
    earthGroup.add(celebrationWave);

    // Instanced Real Participant Lights (warm gold with submitted wishes, soft turquoise joined)
    const maxMarkers = 350;
    const markerGeo = new THREE.SphereGeometry(0.018, 10, 10);
    const markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const markerInstances = new THREE.InstancedMesh(markerGeo, markerMat, maxMarkers);
    markerInstances.frustumCulled = false;
    earthMesh.add(markerInstances);

    // User's Own Live Location Dot + Radiant Glow + Golden Aura Ring
    const userBeaconGroup = new THREE.Group();
    userBeaconGroup.visible = false;
    earthMesh.add(userBeaconGroup);

    const userBeaconGeo = new THREE.SphereGeometry(0.025, 16, 16);
    const userBeaconMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    const userBeacon = new THREE.Mesh(userBeaconGeo, userBeaconMat);
    userBeaconGroup.add(userBeacon);

    const userGlowSpriteMat = new THREE.SpriteMaterial({
      map: goldenGlowTex,
      color: 0xfacc15,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const userGlowSprite = new THREE.Sprite(userGlowSpriteMat);
    userGlowSprite.scale.setScalar(0.11);
    userBeaconGroup.add(userGlowSprite);

    const auraRingGeo = new THREE.RingGeometry(0.044, 0.066, 32);
    const auraRingMat = new THREE.MeshBasicMaterial({
      color: 0xfacc15,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const auraRing = new THREE.Mesh(auraRingGeo, auraRingMat);
    auraRing.visible = false;
    userBeaconGroup.add(auraRing);

    // Paid Dual Star Connecting Line Group (connects Sender Live Dot <-> Recipient Live Dot with ONE bright line)
    const dualArcsGroup = new THREE.Group();
    earthMesh.add(dualArcsGroup);
    const dualArcTravelers: { mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; offset: number }[] = [];

    const rebuildDualArcs = () => {
      while (dualArcsGroup.children.length > 0) {
        const child = dualArcsGroup.children.pop();
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        } else if (child instanceof THREE.Sprite) {
          child.material.dispose();
        }
      }
      dualArcTravelers.length = 0;

      const list = dualArcsRef.current;
      if (!list || list.length === 0) return;

      list.slice(0, 16).forEach((arc, idx) => {
        const start = latLngToVec3(arc.fromLat, arc.fromLng, 1.014, new THREE.Vector3());
        const end = latLngToVec3(arc.toLat, arc.toLng, 1.014, new THREE.Vector3());
        const chordDist = start.distanceTo(end);
        const midHeight = 1.028 + Math.min(0.36, chordDist * 0.22);

        const curvePoints: THREE.Vector3[] = [];
        const steps = 36;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const pt = new THREE.Vector3().lerpVectors(start, end, t).normalize();
          const lift = 1.014 + Math.sin(t * Math.PI) * (midHeight - 1.014);
          pt.multiplyScalar(lift);
          curvePoints.push(pt);
        }

        const curve = new THREE.CatmullRomCurve3(curvePoints);

        // Soft outer luminous halo along the connecting line
        const glowTubeGeo = new THREE.TubeGeometry(curve, 44, 0.015, 8, false);
        const glowTubeMat = new THREE.MeshBasicMaterial({
          color: 0xfacc15,
          transparent: true,
          opacity: 0.26,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        dualArcsGroup.add(new THREE.Mesh(glowTubeGeo, glowTubeMat));

        // Core crisp golden line connecting both live location dots
        const tubeGeo = new THREE.TubeGeometry(curve, 44, 0.0068, 8, false);
        const tubeMat = new THREE.MeshBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.96,
        });
        dualArcsGroup.add(new THREE.Mesh(tubeGeo, tubeMat));

        // Sender & Recipient live location dots + golden halo sprites
        const dotGeo = new THREE.SphereGeometry(0.025, 14, 14);
        const startDot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xfef08a }));
        startDot.position.copy(start);

        const endDot = new THREE.Mesh(dotGeo.clone(), new THREE.MeshBasicMaterial({ color: 0xfef08a }));
        endDot.position.copy(end);

        const startHalo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: goldenGlowTex,
            color: 0xfacc15,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        startHalo.position.copy(start);
        startHalo.scale.setScalar(0.115);

        const endHalo = new THREE.Sprite(
          new THREE.SpriteMaterial({
            map: goldenGlowTex,
            color: 0xfacc15,
            transparent: true,
            opacity: 0.95,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        endHalo.position.copy(end);
        endHalo.scale.setScalar(0.115);

        dualArcsGroup.add(startDot, endDot, startHalo, endHalo);

        // Moving luminous light traveling along the Dual Star connecting line
        const traveler = new THREE.Mesh(
          new THREE.SphereGeometry(0.017, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xffffff }),
        );
        dualArcsGroup.add(traveler);
        dualArcTravelers.push({ mesh: traveler, curve, offset: idx * 0.25 });
      });
    };

    // Focus highlight ring for shared friend links
    const focusRingGeo = new THREE.RingGeometry(0.042, 0.064, 32);
    const focusRingMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
    });
    const focusRing = new THREE.Mesh(focusRingGeo, focusRingMat);
    focusRing.visible = false;
    earthMesh.add(focusRing);

    // Wish Launch Particle Arc
    const launchParticleGeo = new THREE.SphereGeometry(0.032, 14, 14);
    const launchParticleMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0,
    });
    const launchParticle = new THREE.Mesh(launchParticleGeo, launchParticleMat);
    launchParticle.visible = false;
    scene.add(launchParticle);

    // Controls
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.enableZoom = true;
    controls.minDistance = 2.0;
    controls.maxDistance = 5.2;
    controls.enableRotate = true;
    controls.rotateSpeed = 0.92;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.075;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controls.autoRotate = !prefersReducedMotion && !isSoftwareGl;
    controls.autoRotateSpeed = 0.42;

    let isPointerDragging = false;
    let interactCooldown = 0;

    const handleControlStart = () => {
      isPointerDragging = true;
      interactCooldown = 2.8;
      controls.autoRotate = false;
    };
    const handleControlEnd = () => {
      isPointerDragging = false;
      interactCooldown = 2.8;
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('end', handleControlEnd);

    // Pre-allocated math helpers (zero GC inside tick)
    const _pos = new THREE.Vector3();
    const _quat = new THREE.Quaternion();
    const _scale = new THREE.Vector3();
    const _mat4 = new THREE.Matrix4();
    const _col = new THREE.Color();
    const _raycaster = new THREE.Raycaster();
    const _pointer = new THREE.Vector2();

    let lastRaycast = 0;
    const handlePointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastRaycast < 65) return;
      lastRaycast = now;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObject(markerInstances, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const m = markersRef.current[hits[0].instanceId];
        if (m) {
          setHoveredCountry(m.countryCode);
          renderer.domElement.style.cursor = 'pointer';
          return;
        }
      }
      setHoveredCountry(null);
      renderer.domElement.style.cursor = 'grab';
    };

    const handlePointerClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObject(markerInstances, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const m = markersRef.current[hits[0].instanceId];
        if (m && onSelectMarkerRef.current) {
          onSelectMarkerRef.current(m);
        }
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('click', handlePointerClick);

    const handleResize = () => {
      if (!mountEl) return;
      const nw = mountEl.clientWidth || 360;
      const nh = mountEl.clientHeight || 360;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
    };
    window.addEventListener('resize', handleResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let elapsed = 0;
    let prevLaunchCount = launchCountRef.current;
    let launchProgress = -1;
    let renderedDualVersion = -1;
    let handledFocusVersion = -1;
    let focusHoldRemaining = 0;
    let targetFocusRotY = 0;
    const _normal = new THREE.Vector3();
    const _zAxis = new THREE.Vector3(0, 0, 1);
    const _labelLocal = new THREE.Vector3();
    const _labelWorld = new THREE.Vector3();
    const _labelCenterWorld = new THREE.Vector3();
    const _labelDir = new THREE.Vector3();
    const _camToPoint = new THREE.Vector3();
    const _labelProj = new THREE.Vector3();
    const labelMeasureContext = document.createElement('canvas').getContext('2d');

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;

      if (dualArcsVersionRef.current !== renderedDualVersion) {
        renderedDualVersion = dualArcsVersionRef.current;
        rebuildDualArcs();
      }

      if (focusVersionRef.current !== handledFocusVersion && focusSpotRef.current) {
        handledFocusVersion = focusVersionRef.current;
        if (!isPointerDragging) {
          const fs = focusSpotRef.current;
          latLngToVec3(fs.lat, fs.lng, 1.0, _pos);
          targetFocusRotY = -Math.atan2(_pos.x, _pos.z);
          focusHoldRemaining = 3.2;
          controls.autoRotate = false;
        }
      }

      if (interactCooldown > 0 && !isPointerDragging) {
        interactCooldown = Math.max(0, interactCooldown - dt);
      }

      const handBusy = isPointerDragging || interactCooldown > 0;
      if (handBusy) {
        focusHoldRemaining = 0;
        controls.autoRotate = false;
      }

      if (!prefersReducedMotion) {
        if (!handBusy) {
          if (focusHoldRemaining > 0) {
            focusHoldRemaining = Math.max(0, focusHoldRemaining - dt);
            const diff = Math.atan2(
              Math.sin(targetFocusRotY - earthMesh.rotation.y),
              Math.cos(targetFocusRotY - earthMesh.rotation.y),
            );
            earthMesh.rotation.y += diff * Math.min(1, dt * 3.8);
            if (focusHoldRemaining === 0 && !isSoftwareGl) {
              controls.autoRotate = true;
            }
          } else {
            earthMesh.rotation.y += dt * 0.055;
            if (!isSoftwareGl) controls.autoRotate = true;
          }
        }
        stars.rotation.y += dt * 0.008;
      }

      // Gently shimmer ambient cluster dots
      for (let i = 0; i < citySprites.length; i++) {
        const s = 0.058 + 0.014 * Math.sin(elapsed * 2.2 + i * 0.8);
        citySprites[i].scale.setScalar(s);
      }

      // Animate Dual Star traveler sparks along connecting lines
      for (let i = 0; i < dualArcTravelers.length; i++) {
        const item = dualArcTravelers[i];
        const t = (elapsed * 0.32 + item.offset) % 1;
        item.curve.getPointAt(t, item.mesh.position);
      }

      // Update real participant marker instances
      const list = markersRef.current;
      const count = Math.min(list.length, maxMarkers);
      markerInstances.count = count;
      for (let i = 0; i < count; i++) {
        const m = list[i];
        latLngToVec3(m.approxLat, m.approxLng, 1.012, _pos);
        const pulse = 0.85 + 0.32 * Math.sin(elapsed * 2.8 + i * 0.7);
        _scale.setScalar(pulse);
        _mat4.compose(_pos, _quat, _scale);
        markerInstances.setMatrixAt(i, _mat4);
        _col.setHex(m.hasWish ? 0xfef08a : 0xfacc15);
        markerInstances.setColorAt(i, _col);
      }
      markerInstances.instanceMatrix.needsUpdate = true;
      if (markerInstances.instanceColor) markerInstances.instanceColor.needsUpdate = true;

      // User Live Dot & Golden Aura
      const um = userMarkerRef.current;
      if (um) {
        userBeaconGroup.visible = true;
        latLngToVec3(um.lat, um.lng, 1.016, userBeaconGroup.position);
        _normal.copy(userBeaconGroup.position).normalize();
        userBeaconGroup.quaternion.setFromUnitVectors(_zAxis, _normal);

        const s = 1.0 + 0.25 * Math.sin(elapsed * 3.6);
        userBeacon.scale.setScalar(s);
        userGlowSprite.scale.setScalar(goldenAuraRef.current ? 0.16 : 0.115);

        const auraOn = goldenAuraRef.current;
        auraRing.visible = auraOn;
        if (auraOn) {
          const ringPulse = 1.0 + 0.42 * ((elapsed * 0.8) % 1);
          auraRing.scale.setScalar(ringPulse);
          auraRingMat.opacity = (1 - ((elapsed * 0.8) % 1)) * 0.9;
        }
      } else {
        userBeaconGroup.visible = false;
      }

      // Focus highlight ring for shared friend links
      const fs = focusSpotRef.current;
      if (fs) {
        focusRing.visible = true;
        latLngToVec3(fs.lat, fs.lng, 1.018, focusRing.position);
        _normal.copy(focusRing.position).normalize();
        focusRing.quaternion.setFromUnitVectors(_zAxis, _normal);
        const fPulse = 1.0 + 0.5 * ((elapsed * 0.9) % 1);
        focusRing.scale.setScalar(fPulse);
        focusRingMat.opacity = (1 - ((elapsed * 0.9) % 1)) * 0.92;
      } else {
        focusRing.visible = false;
      }

      // Wish launch particle animation
      if (launchCountRef.current !== prevLaunchCount) {
        prevLaunchCount = launchCountRef.current;
        launchProgress = 0;
      }
      if (launchProgress >= 0 && launchProgress <= 1) {
        launchProgress += dt * 0.65;
        launchParticle.visible = true;
        const arcRadius = 1.02 + Math.sin(launchProgress * Math.PI) * 0.62;
        const angle = launchProgress * Math.PI * 1.6;
        launchParticle.position.set(
          Math.sin(angle) * arcRadius * 0.7,
          (launchProgress - 0.3) * 1.4,
          Math.cos(angle) * arcRadius,
        );
        launchParticleMat.opacity = Math.sin(launchProgress * Math.PI);
        if (launchProgress >= 1) {
          launchProgress = -1;
          launchParticle.visible = false;
        }
      }

      // Celebration 2027 mode
      const isCeleb = celebrationRef.current;
      const targetIntensity = isCeleb ? 1.75 : 1.05;
      atmosMat.uniforms.uIntensity.value = THREE.MathUtils.damp(
        atmosMat.uniforms.uIntensity.value,
        targetIntensity,
        3.5,
        dt,
      );
      earthMat.emissiveIntensity = THREE.MathUtils.damp(
        earthMat.emissiveIntensity,
        isCeleb ? 1.3 : 0.42,
        3.5,
        dt,
      );

      if (isCeleb) {
        const waveT = (elapsed * 0.55) % 1;
        const s = 0.8 + waveT * 0.9;
        celebrationWave.scale.set(s, s, 1);
        waveMat.opacity = (1 - waveT) * 0.75;
      } else {
        waveMat.opacity = 0;
      }

      controls.update();
      renderer.render(scene, camera);

      // Project permission-granted dot name labels onto the front hemisphere of the 3D Earth
      const lblSpecs = globeLabelSpecsRef.current;
      const cw = mountEl.clientWidth || width;
      const ch = mountEl.clientHeight || height;
      earthMesh.getWorldPosition(_labelCenterWorld);
      const labelCollisionGrid = new Map<string, LabelScreenBounds[]>();
      for (let i = 0; i < lblSpecs.length; i++) {
        const el = labelNodeRefs.current[i];
        if (!el) continue;
        const spec = lblSpecs[i];
        latLngToVec3(spec.lat, spec.lng, 1.032, _labelLocal);
        _labelWorld.copy(_labelLocal).applyMatrix4(earthMesh.matrixWorld);
        _labelDir.copy(_labelWorld).sub(_labelCenterWorld).normalize();
        _camToPoint.copy(camera.position).sub(_labelWorld).normalize();

        if (_labelDir.dot(_camToPoint) > 0.14) {
          _labelProj.copy(_labelWorld).project(camera);
          const sx = (_labelProj.x * 0.5 + 0.5) * cw;
          const sy = (-_labelProj.y * 0.5 + 0.5) * ch;
          if (sx >= 16 && sx <= cw - 16 && sy >= 14 && sy <= ch - 14) {
            const fontSize =
              spec.variant === 'connected' ? 12 : spec.variant === 'small' ? 8 : 10;
            const isBold = spec.variant === 'connected' || spec.variant === 'cluster';
            if (labelMeasureContext) {
              labelMeasureContext.font = `${isBold ? 700 : 500} ${fontSize}px sans-serif`;
            }
            const textWidth =
              spec.variant === 'locked'
                ? 12
                : labelMeasureContext?.measureText(spec.text).width ?? spec.text.length * fontSize * 0.58;
            const padding = spec.variant === 'cluster' ? 16 : 14;
            const labelHeight = spec.variant === 'locked' ? 20 : fontSize * 1.25 + 2;
            const bottom = sy - 14;
            const bounds = {
              left: sx - (textWidth + padding) / 2,
              right: sx + (textWidth + padding) / 2,
              top: bottom - labelHeight,
              bottom,
            };
            if (overlapsExistingLabel(bounds, labelCollisionGrid)) {
              el.style.display = 'none';
            } else {
              getLabelCollisionCells(bounds).forEach((cell) => {
                const bucket = labelCollisionGrid.get(cell);
                if (bucket) bucket.push(bounds);
                else labelCollisionGrid.set(cell, [bounds]);
              });
              el.style.display = 'inline-flex';
              el.style.transform = `translate3d(${sx.toFixed(1)}px, ${(sy - 14).toFixed(1)}px, 0) translate(-50%, -100%)`;
            }
          } else {
            el.style.display = 'none';
          }
        } else {
          el.style.display = 'none';
        }
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('click', handlePointerClick);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('end', handleControlEnd);
      controls.dispose();
      colorMap.dispose();
      roughnessMap.dispose();
      goldenGlowTex.dispose();
      earthGeo.dispose();
      earthMat.dispose();
      atmosGeo.dispose();
      atmosMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      networkLineGeos.forEach((g) => g.dispose());
      networkLineMat.dispose();
      cityDotMat.dispose();
      waveGeo.dispose();
      waveMat.dispose();
      markerGeo.dispose();
      markerMat.dispose();
      userBeaconGeo.dispose();
      userBeaconMat.dispose();
      userGlowSpriteMat.dispose();
      auraRingGeo.dispose();
      auraRingMat.dispose();
      focusRingGeo.dispose();
      focusRingMat.dispose();
      launchParticleGeo.dispose();
      launchParticleMat.dispose();
      while (dualArcsGroup.children.length > 0) {
        const child = dualArcsGroup.children.pop();
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
          else child.material.dispose();
        } else if (child instanceof THREE.Sprite) {
          child.material.dispose();
        }
      }
      renderer.dispose();
    };
  }, [compact, viewMode]);

  const findNearestHorizontalMarker = (clientX: number, clientY: number): EarthMarker | null => {
    const canvas = horizCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    let bestIdx = -1;
    let bestDist = 16;
    for (const target of horizHitTargetsRef.current) {
      const d = Math.hypot(target.x - x, target.y - y);
      if (d <= bestDist) {
        bestDist = d;
        bestIdx = target.index;
      }
    }
    return bestIdx >= 0 ? markersRef.current[bestIdx] ?? null : null;
  };

  const fallbackGradient = useMemo(
    () =>
      'radial-gradient(circle at 38% 34%, #128990 0%, #082f68 48%, #051d46 82%, #030712 100%)',
    [],
  );

  const handleShareGlobe = async () => {
    if (sharingGlobe) return;
    setSharingGlobe(true);
    setShareStatus('');
    try {
      const source = containerRef.current?.querySelector('canvas');
      const mount = containerRef.current;
      if (!source || !mount) throw new Error('The 3D Earth is not ready to share.');

      const exportCanvas = document.createElement('canvas');
      exportCanvas.width = source.width;
      exportCanvas.height = source.height;
      const context = exportCanvas.getContext('2d');
      if (!context) throw new Error('Could not prepare the Earth image.');
      context.fillStyle = '#030712';
      context.fillRect(0, 0, exportCanvas.width, exportCanvas.height);
      context.drawImage(source, 0, 0);

      const bounds = mount.getBoundingClientRect();
      const scaleX = exportCanvas.width / Math.max(bounds.width, 1);
      const scaleY = exportCanvas.height / Math.max(bounds.height, 1);
      globeLabelSpecs.forEach((spec, index) => {
        const element = labelNodeRefs.current[index];
        if (!element || element.style.display === 'none') return;
        const labelBounds = element.getBoundingClientRect();
        const x = (labelBounds.left - bounds.left) * scaleX;
        const y = (labelBounds.top - bounds.top) * scaleY;
        const labelText = spec.text;
        const fontSize = spec.variant === 'connected' ? 12 : spec.variant === 'small' ? 9 : 10;
        context.font = `600 ${fontSize * scaleX}px Arial, sans-serif`;
        const textWidth = context.measureText(labelText).width;
        const padding = 4 * scaleX;
        context.fillStyle = 'rgba(2, 6, 23, 0.88)';
        context.fillRect(
          x - padding,
          y - padding,
          textWidth + padding * 2,
          fontSize * scaleY + padding * 2,
        );
        context.fillStyle =
          spec.variant === 'gold' || spec.variant === 'connected' || spec.variant === 'cluster'
            ? '#fef3c7'
            : '#ccfbf1';
        context.fillText(labelText, x, y + fontSize * scaleY);
      });

      const blob = await new Promise<Blob>((resolve, reject) => {
        exportCanvas.toBlob((result) => {
          if (result) resolve(result);
          else reject(new Error('Could not create the Earth image.'));
        }, 'image/png');
      });
      const file = new File([blob], 'wish-together-earth.png', { type: 'image/png' });
      const url = shareUrl || window.location.href;
      if (navigator.share && navigator.canShare?.({ files: [file] })) {
        await navigator.share({
          title: 'WISH TOGETHER 3D Earth',
          text: 'My connected dots on the 3D Earth.',
          url,
          files: [file],
        });
        setShareStatus('Earth image and link shared.');
      } else {
        const download = document.createElement('a');
        const imageUrl = URL.createObjectURL(blob);
        download.href = imageUrl;
        download.download = file.name;
        download.click();
        window.setTimeout(() => URL.revokeObjectURL(imageUrl), 1000);
        try {
          await navigator.clipboard.writeText(url);
          setShareStatus('Earth image downloaded and link copied.');
        } catch {
          setShareStatus('Earth image downloaded. Copy the page link to share the live globe.');
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setShareStatus(error instanceof Error ? error.message : 'Could not share the 3D Earth.');
    } finally {
      setSharingGlobe(false);
    }
  };

  const expandedCluster = markerClusters.find((cluster) => cluster.key === expandedClusterKey);

  return (
    <div className="relative w-full flex flex-col items-center justify-center select-none">
      <div
        className={`relative w-full ${
          viewMode === 'horizontal'
            ? compact
              ? 'aspect-[1.82/1] max-w-[600px]'
              : 'aspect-[1.82/1] max-w-[690px]'
            : `${compact ? 'h-[240px] sm:h-[310px]' : 'h-[265px] sm:h-[390px] lg:h-[450px]'} max-w-[680px]`
        } mx-auto flex items-center justify-center`}
      >
        {/* Subtle emerald-teal halo matching the reference Earth */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-8 rounded-full blur-3xl opacity-40"
          style={{
            background: celebrationActive
              ? 'radial-gradient(circle, rgba(250,204,21,0.38) 0%, rgba(34,211,184,0.28) 48%, transparent 74%)'
              : 'radial-gradient(circle, rgba(34,211,184,0.32) 0%, rgba(8,47,104,0.24) 55%, transparent 76%)',
          }}
        />

        {viewMode === 'horizontal' ? (
          <div className="relative z-10 w-full h-full rounded-xl overflow-hidden border-2 border-[#b7a078]/80 bg-[#efe2c6] shadow-[0_18px_45px_rgba(0,0,0,0.68),inset_0_0_24px_rgba(68,55,38,0.16)]">
            <canvas
              ref={horizCanvasRef}
              aria-label="Interactive Horizontal World Map on Paper"
              className="w-full h-full block touch-none cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => {
                horizDragRef.current = { active: true, lastX: e.clientX, moved: false };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (horizDragRef.current.active) {
                  const dx = e.clientX - horizDragRef.current.lastX;
                  if (Math.abs(dx) > 2) horizDragRef.current.moved = true;
                  horizDragRef.current.lastX = e.clientX;
                  const width = e.currentTarget.clientWidth || 640;
                  const nextCenter = horizCenterLngRef.current - (dx / width) * 360;
                  horizCenterLngRef.current = (((nextCenter + 180) % 360) + 360) % 360 - 180;
                  setHoveredCountry(null);
                  return;
                }
                const hit = findNearestHorizontalMarker(e.clientX, e.clientY);
                setHoveredCountry(hit ? hit.countryCode : null);
              }}
              onPointerUp={(e) => {
                const wasMoved = horizDragRef.current.moved;
                horizDragRef.current.active = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
                if (!wasMoved) {
                  const hit = findNearestHorizontalMarker(e.clientX, e.clientY);
                  if (hit && onSelectMarkerRef.current) {
                    onSelectMarkerRef.current(hit);
                  }
                }
              }}
              onPointerCancel={() => {
                horizDragRef.current.active = false;
              }}
              onPointerLeave={() => {
                if (!horizDragRef.current.active) {
                  setHoveredCountry(null);
                }
              }}
            />
          </div>
        ) : webglUnavailable ? (
          <div className="w-full h-full flex items-center justify-center">
            <div
              className="w-60 h-60 sm:w-72 sm:h-72 rounded-full relative shadow-2xl border border-teal-400/50 animate-float-slow"
              style={{
                background: fallbackGradient,
                boxShadow:
                  '0 0 55px rgba(34,211,184,0.42), inset -18px -18px 40px rgba(3,7,18,0.8)',
              }}
            />
          </div>
        ) : (
          <>
            <div ref={containerRef} className="w-full h-full relative z-10" aria-label="Interactive 3D Earth Globe" />
            {globeLabelSpecs.length > 0 && (
              <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
                {globeLabelSpecs.map((spec, idx) => (
                  <div
                    key={spec.key}
                    ref={(el) => {
                      labelNodeRefs.current[idx] = el;
                    }}
                    style={{ display: 'none' }}
                    role={spec.variant === 'cluster' ? 'button' : undefined}
                    tabIndex={spec.variant === 'cluster' ? 0 : undefined}
                    aria-label={spec.variant === 'cluster' ? `Expand ${spec.text}` : undefined}
                    onClick={
                      spec.variant === 'cluster'
                        ? () => setExpandedClusterKey(spec.key.replace(/^cluster-/, ''))
                        : undefined
                    }
                    onKeyDown={
                      spec.variant === 'cluster'
                        ? (event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault();
                              setExpandedClusterKey(spec.key.replace(/^cluster-/, ''));
                            }
                          }
                        : undefined
                    }
                    className={`absolute top-0 left-0 ${
                      spec.variant === 'locked'
                        ? 'p-1.5 rounded-full bg-slate-950/92 text-amber-300 border border-amber-400/80 shadow-md items-center justify-center'
                        : spec.variant === 'cluster'
                          ? 'pointer-events-auto px-2 py-1 rounded-full bg-amber-300 text-slate-950 border border-amber-100 shadow-lg text-[10px] font-bold whitespace-nowrap cursor-pointer'
                          : `px-1.5 py-0 rounded-sm ${
                              spec.variant === 'small'
                                    ? 'text-[8px] font-medium'
                                : spec.variant === 'connected'
                                      ? 'text-[12px] font-bold border border-amber-300/60'
                                      : 'text-[9px] font-medium'
                                } whitespace-nowrap shadow-sm ${
                              spec.variant === 'gold'
                                ? 'bg-slate-950/75 text-amber-100'
                                : spec.variant === 'connected'
                                  ? 'bg-slate-950/90 text-amber-100'
                                  : 'bg-slate-950/75 text-teal-100'
                            }`
                    }`}
                  >
                    {spec.variant === 'locked' ? <Lock className="w-3 h-3" /> : spec.text}
                  </div>
                ))}
              </div>
            )}
            {expandedCluster && (
              <section
                aria-label="Nearby participants"
                className="pointer-events-auto absolute bottom-2 left-2 right-2 z-30 mx-auto max-w-sm rounded-xl border border-amber-300/40 bg-slate-950/95 p-3 shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-amber-200">
                    {expandedCluster.markers.length} nearby dots · select a person
                  </p>
                  <button
                    type="button"
                    aria-label="Close nearby dots"
                    onClick={() => setExpandedClusterKey(null)}
                    className="rounded p-1 text-slate-300 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="max-h-28 space-y-1 overflow-y-auto">
                  {expandedCluster.markers.map((marker) => (
                    <button
                      type="button"
                      key={marker.uid}
                      onClick={() => {
                        onSelectMarkerRef.current?.(marker);
                        setExpandedClusterKey(null);
                      }}
                      className="block w-full rounded-lg px-2 py-1.5 text-left text-xs text-slate-200 hover:bg-white/10"
                    >
                      {marker.publicName || 'Participant'} · {marker.countryCode}
                    </button>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {hoveredCountry && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-lg bg-slate-950/90 border border-teal-400/35 text-xs text-slate-200 whitespace-nowrap">
            {t?.participantBeaconLabel || 'Participant beacon'} · {hoveredCountry}
          </div>
        )}
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2.5 px-2">
        <div
          role="group"
          aria-label="Earth View Mode"
          className="inline-flex items-center rounded-xl bg-slate-900/90 border border-white/15 p-1"
        >
          <button
            type="button"
            onClick={() => setViewMode('globe')}
            className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'globe'
                ? 'bg-teal-500/25 text-teal-100 border border-teal-400/50'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-teal-300" />
            <span>{t?.view3DGlobe || '3D Globe'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('horizontal')}
            className={`min-h-10 px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              viewMode === 'horizontal'
                ? 'bg-amber-400/20 text-amber-100 border border-amber-400/55'
                : 'text-slate-300 hover:text-white border border-transparent'
            }`}
          >
            <MapIcon className="w-3.5 h-3.5 text-amber-300" />
            <span>{t?.viewPaperMap || 'Paper Map View'}</span>
          </button>
        </div>

        {!compact && viewMode === 'globe' && !webglUnavailable && (
          <div className="flex flex-col items-center gap-1">
            <button
              type="button"
              onClick={() => void handleShareGlobe()}
              disabled={sharingGlobe}
              className="min-h-10 px-3 py-1.5 rounded-xl border border-amber-400/40 bg-amber-400/15 text-xs font-semibold text-amber-100 inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Share2 className="h-3.5 w-3.5" />
              {sharingGlobe ? 'Preparing…' : 'Share 3D Earth'}
            </button>
            {shareStatus && <p role="status" className="text-[11px] text-slate-300">{shareStatus}</p>}
            <p className="max-w-xs text-center text-[10px] text-slate-500">
              The live link includes the displayed approximate dot locations and consented names.
            </p>
          </div>
        )}

        <p className="w-full text-center text-xs text-slate-400 tracking-wide">
          {viewMode === 'horizontal'
            ? `${t?.paperMapHintDrag || 'Drag left or right across the flat paper atlas'} · ${
                dualArcs.length > 0
                  ? `${dualArcs.length} ${t?.dualStarConnectedVisible || 'connected Dual Star line(s) visible'}`
                  : `${markerCount} ${t?.sharedBeaconsVisible || 'shared beacons visible'}`
              }`
            : `${t?.globeHintDrag || 'Drag with finger or mouse'} · ${
                markerCount > 0
                  ? `${markerCount} ${t?.sharedBeaconsVisible || 'shared beacons visible'}`
                  : t?.realTimeGlobeLabel || 'Real-time global wish sphere'
              }`}
        </p>
      </div>
    </div>
  );
}
