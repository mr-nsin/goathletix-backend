import {
  divisionProblem,
  surveyQuestions,
  surveyRows,
  teamProblem,
  type DivisionRow,
} from './registration-config';

const divs: DivisionRow[] = [
  { id: 'w', name: 'Women', gender: 'female', min_age: 18, max_age: 39 },
  { id: 'o', name: 'Open', gender: 'open', min_age: null, max_age: null },
];

describe('divisionProblem', () => {
  it('requires a fitting choice only when one fits', () => {
    expect(divisionProblem(divs, undefined, 25, 'male').problem).toBe(
      'choose a division',
    );
    expect(
      divisionProblem([divs[0]], undefined, 25, 'male').problem,
    ).toBeNull();
    expect(divisionProblem(divs, 'w', 25, 'female').division?.id).toBe('w');
    expect(divisionProblem(divs, 'w', 45, 'female').problem).toContain(
      'not open',
    );
    expect(divisionProblem(divs, 'zz', 25, 'female').problem).toContain(
      'not part',
    );
    expect(divisionProblem([], 'w', 25, 'female').problem).toContain(
      'no divisions',
    );
  });
});

describe('survey', () => {
  it('reads only an enabled survey and keeps its answers by position', () => {
    expect(surveyQuestions({ is_enabled: false, questions: ['a'] })).toEqual(
      [],
    );
    expect(
      surveyQuestions({ is_enabled: true, questions: ['a', ' ', 3] }),
    ).toEqual(['a']);
    const r = surveyRows(['Q1', 'Q2'], ['yes', '  ']);
    expect(r.rows.map((x) => x.field_key)).toEqual(['survey_pre_1']);
    expect(surveyRows(['Q1'], ['a', 'b']).error).toBeTruthy();
    expect(surveyRows(['Q1'], ['x'.repeat(601)]).error).toBeTruthy();
  });
});

describe('teamProblem', () => {
  it('ignores team fields on an individual ticket and checks limits on a team ticket', () => {
    expect(
      teamProblem({ team_size_max: 1 }, undefined, undefined).problem,
    ).toBeNull();
    expect(
      teamProblem({ team_size_min: 2, team_size_max: 4 }, ' ', 3).problem,
    ).toBe('enter a team name');
    expect(
      teamProblem({ team_size_min: 2, team_size_max: 4 }, 'Hawks', 9).problem,
    ).toContain('between 2 and 4');
    expect(
      teamProblem({ team_size_min: 2, team_size_max: 4 }, 'Hawks', 3),
    ).toEqual({ problem: null, name: 'Hawks', size: 3 });
  });
});
