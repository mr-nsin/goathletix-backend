/**
 * Routes drawn on the map (GA-077), stored in events.courses (supabase/pending/20261230000011).
 * The server never trusts a distance from the browser: it measures the points again.
 */
export const MAX_COURSES = 10;
export const MAX_COURSE_POINTS = 1000;
export const MAX_TOTAL_POINTS = 3000;

/** [longitude, latitude], the order GeoJSON and the map use. */
export type Point = [number, number];
export interface Course {
  id: string;
  name: string;
  /** Ticket-type label this route belongs to; '' means the whole event. */
  category: string;
  distance_km: number;
  points: Point[];
}

export function isPoint(p: unknown): p is Point {
  return (
    Array.isArray(p) &&
    p.length === 2 &&
    typeof p[0] === 'number' &&
    typeof p[1] === 'number' &&
    Number.isFinite(p[0]) &&
    Number.isFinite(p[1]) &&
    Math.abs(p[0]) <= 180 &&
    Math.abs(p[1]) <= 90
  );
}

/** Haversine length of the line, in km to two decimals. */
export function courseKm(points: Point[]): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  let km = 0;
  for (let i = 1; i < points.length; i++) {
    const [lng1, lat1] = points[i - 1];
    const [lng2, lat2] = points[i];
    const h =
      Math.sin(rad(lat2 - lat1) / 2) ** 2 +
      Math.cos(rad(lat1)) *
        Math.cos(rad(lat2)) *
        Math.sin(rad(lng2 - lng1) / 2) ** 2;
    km += 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  return Math.round(km * 100) / 100;
}

/** Why the list cannot be saved; null when it is fine. */
export function coursesProblem(value: unknown): string | null {
  if (!Array.isArray(value)) return 'Courses must be a list';
  if (value.length > MAX_COURSES) {
    return `An event can have up to ${MAX_COURSES} courses`;
  }
  let total = 0;
  for (const item of value) {
    const c = item as Partial<Course> | null;
    if (!c || typeof c !== 'object') return 'A course is not valid';
    if (typeof c.id !== 'string' || !c.id || c.id.length > 40) {
      return 'A course is not valid';
    }
    if (typeof c.name !== 'string' || !c.name.trim() || c.name.length > 60) {
      return 'Each course needs a name of up to 60 characters';
    }
    if (typeof c.category !== 'string' || c.category.length > 60) {
      return 'A course has an unknown ticket type';
    }
    if (!Array.isArray(c.points) || c.points.length < 2) {
      return `Draw at least two points for "${c.name.trim()}"`;
    }
    if (c.points.length > MAX_COURSE_POINTS || !c.points.every(isPoint)) {
      return `The route "${c.name.trim()}" has too many points or a point off the map`;
    }
    total += c.points.length;
  }
  if (total > MAX_TOTAL_POINTS) {
    return `All courses together can have up to ${MAX_TOTAL_POINTS} points`;
  }
  return null;
}

const round = (n: number) => Math.round(n * 100000) / 100000;

/** Only the known keys, rounded to about a metre, with the distance measured here. Call after coursesProblem. */
export function cleanCourses(value: Course[]): Course[] {
  return value.map((c) => {
    const points = c.points.map(([x, y]): Point => [round(x), round(y)]);
    return {
      id: c.id,
      name: c.name.trim(),
      category: c.category.trim(),
      distance_km: courseKm(points),
      points,
    };
  });
}

/** What is stored, read back defensively: anything malformed is left out. */
export function shapeCourses(raw: unknown): Course[] {
  if (!Array.isArray(raw)) return [];
  return cleanCourses(
    raw
      .filter((c) => coursesProblem([c]) === null)
      .slice(0, MAX_COURSES) as Course[],
  );
}
