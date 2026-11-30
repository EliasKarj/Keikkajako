import type { GeoPoint, PlannerConfig } from "./types";

const EARTH_RADIUS_KM = 6371;

/** Straight-line ("as the crow flies") distance in km. */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** Estimated road distance: straight line times a city detour factor. */
export function roadKm(a: GeoPoint, b: GeoPoint, cfg: PlannerConfig): number {
  return haversineKm(a, b) * cfg.roadFactor;
}

/** Driving minutes for a distance, without parking overhead. */
export function driveMin(km: number, cfg: PlannerConfig): number {
  return (km / cfg.avgSpeedKmh) * 60;
}

/** Door-to-door travel minutes between two points (0 if it is the same place). */
export function travelMin(a: GeoPoint, b: GeoPoint, cfg: PlannerConfig): number {
  const km = roadKm(a, b, cfg);
  if (km < 0.05) return 0;
  return Math.ceil(driveMin(km, cfg) + cfg.arrivalOverheadMin);
}
