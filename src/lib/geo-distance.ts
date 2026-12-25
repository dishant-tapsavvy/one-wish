export const MIN_CONNECTION_DISTANCE_KM = 25;

export function distanceBetweenCoordinatesKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) {
    return Number.POSITIVE_INFINITY;
  }

  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const deltaLat = radians(lat2 - lat1);
  const deltaLng = radians((((lng2 - lng1) % 360) + 540) % 360 - 180);
  const a =
    Math.sin(deltaLat / 2) ** 2 +
    Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * Math.sin(deltaLng / 2) ** 2;

  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, a)));
}
