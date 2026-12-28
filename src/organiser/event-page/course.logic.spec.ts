import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { isSlugShaped, slugProblem } from '../../common/event-slug';
import { UpdateEventDto } from '../dto/event.dto';
import {
  cleanCourses,
  courseKm,
  coursesProblem,
  shapeCourses,
  type Course,
} from './course.logic';

const course = (over: Partial<Course> = {}): Course => ({
  id: 'c1',
  name: '10K',
  category: '10K',
  distance_km: 999,
  points: [
    [73, 18],
    [73, 18.01],
  ],
  ...over,
});

describe('event slug', () => {
  it('accepts a plain link and refuses bad or reserved ones', () => {
    expect(slugProblem('pune-monsoon-10k')).toBeNull();
    for (const bad of [
      'ab',
      'Pune',
      'a--b',
      '-ab',
      'a b c',
      'admin',
      'sample-run',
      '11111111-1111-1111-1111-111111111111',
      'x'.repeat(61),
    ]) {
      expect(slugProblem(bad)).not.toBeNull();
    }
  });

  it('keeps older links lookup-able but never treats an id as a slug', () => {
    expect(isSlugShaped('x'.repeat(120))).toBe(true);
    expect(isSlugShaped('11111111-1111-1111-1111-111111111111')).toBe(false);
    expect(isSlugShaped("a'b")).toBe(false);
  });

  it('is validated on the DTO with a plain message', async () => {
    const errors = await validate(
      plainToInstance(UpdateEventDto, { slug: 'events' }),
    );
    expect(Object.values(errors[0].constraints ?? {})[0]).toContain('reserved');
  });
});

describe('courses', () => {
  it('measures the route itself', () => {
    expect(courseKm(course().points)).toBeCloseTo(1.11, 1);
    expect(cleanCourses([course()])[0].distance_km).toBeCloseTo(1.11, 1);
  });

  it('refuses a single point, a point off the map and too many courses', () => {
    expect(coursesProblem([course()])).toBeNull();
    expect(coursesProblem([course({ points: [[73, 18]] })])).not.toBeNull();
    expect(
      coursesProblem([
        course({
          points: [
            [73, 18],
            [200, 18],
          ],
        }),
      ]),
    ).not.toBeNull();
    expect(coursesProblem(Array(11).fill(course()))).not.toBeNull();
  });

  it('leaves out stored junk', () => {
    expect(shapeCourses(null)).toEqual([]);
    expect(shapeCourses([{ name: 'x' }, course()])).toHaveLength(1);
  });
});
