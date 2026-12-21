import type { AnswerRow } from './registrations.logic';

/**
 * Event settings an organiser saves that a booking has to honour: divisions (age and gender groups), the pre-event survey and
 * team entries. Pure functions; the service loads the rows and calls these.
 */

export interface DivisionRow {
  id: string;
  name: string;
  gender: string;
  min_age: number | null;
  max_age: number | null;
}

/** A division fits a person when their age (on the event day) is inside its band and, for a women's or men's division, their gender matches. */
export function fitsDivision(
  d: DivisionRow,
  age: number,
  gender: string,
): boolean {
  if (d.min_age !== null && age < d.min_age) return false;
  if (d.max_age !== null && age > d.max_age) return false;
  if ((d.gender === 'female' || d.gender === 'male') && gender !== d.gender)
    return false;
  return true;
}

export const eligibleDivisions = (
  divisions: DivisionRow[],
  age: number,
  gender: string,
): DivisionRow[] => divisions.filter((d) => fitsDivision(d, age, gender));

/**
 * What to say about the division a participant chose, or null when it is fine. When the event has divisions and at least one fits the
 * person, they must pick one that fits. When none fits, no division is asked for (the organiser can place them later).
 */
export function divisionProblem(
  divisions: DivisionRow[],
  chosenId: string | undefined,
  age: number,
  gender: string,
): { problem: string | null; division: DivisionRow | null } {
  if (divisions.length === 0) {
    return chosenId
      ? { problem: 'this event has no divisions', division: null }
      : { problem: null, division: null };
  }
  const fits = eligibleDivisions(divisions, age, gender);
  if (!chosenId) {
    return fits.length > 0
      ? { problem: 'choose a division', division: null }
      : { problem: null, division: null };
  }
  const chosen = divisions.find((d) => d.id === chosenId);
  if (!chosen)
    return {
      problem: 'that division is not part of this event',
      division: null,
    };
  if (!fitsDivision(chosen, age, gender))
    return {
      problem: `${chosen.name} is not open to this participant (age ${age} on the event day)`,
      division: null,
    };
  return { problem: null, division: chosen };
}

/** Survey questions the organiser switched on: a list of plain strings, blank ones removed. */
export function surveyQuestions(
  row: { is_enabled?: unknown; questions?: unknown } | null | undefined,
): string[] {
  if (!row || row.is_enabled !== true || !Array.isArray(row.questions))
    return [];
  return row.questions
    .filter((q): q is string => typeof q === 'string')
    .map((q) => q.trim())
    .filter((q) => q.length > 0)
    .slice(0, 20);
}

const MAX_SURVEY_TEXT = 600;

/**
 * The buyer's answers to the pre-event survey as rows for registration_answers (keys survey_pre_1, survey_pre_2, and so on, saved with
 * the question as the label). Answers are optional. Returns nothing for a question left blank.
 */
export function surveyRows(
  questions: string[],
  given: string[] | undefined,
): { rows: AnswerRow[]; error: string | null } {
  const rows: AnswerRow[] = [];
  if (!given) return { rows, error: null };
  if (given.length > questions.length)
    return { rows, error: 'More survey answers than questions' };
  for (let i = 0; i < questions.length; i++) {
    const text = typeof given[i] === 'string' ? given[i].trim() : '';
    if (!text) continue;
    if (text.length > MAX_SURVEY_TEXT)
      return {
        rows: [],
        error: `Survey answer ${i + 1} is too long (${MAX_SURVEY_TEXT} characters at most)`,
      };
    rows.push({
      field_id: null,
      field_key: `survey_pre_${i + 1}`,
      field_label: questions[i],
      field_type: 'text',
      value_text: text,
      value_json: text,
      is_sensitive: false,
    });
  }
  return { rows, error: null };
}

export interface TeamTicket {
  team_size_min?: number | null;
  team_size_max?: number | null;
}

/** A ticket type with a team size above one is a team entry: it needs a team name and a head count inside the limits. */
export const isTeamTicket = (c: TeamTicket): boolean =>
  (c.team_size_max ?? 0) > 1;

export function teamProblem(
  c: TeamTicket,
  teamName: string | undefined,
  teamSize: number | undefined,
): { problem: string | null; name: string | null; size: number | null } {
  const name = teamName?.trim() || null;
  if (!isTeamTicket(c)) return { problem: null, name, size: null };
  if (!name || name.length < 2)
    return { problem: 'enter a team name', name: null, size: null };
  const min = c.team_size_min ?? 1;
  const max = c.team_size_max as number;
  if (teamSize === undefined)
    return {
      problem: `enter the team size (${min} to ${max})`,
      name,
      size: null,
    };
  if (teamSize < min || teamSize > max)
    return {
      problem: `the team size must be between ${min} and ${max}`,
      name,
      size: null,
    };
  return { problem: null, name, size: teamSize };
}
