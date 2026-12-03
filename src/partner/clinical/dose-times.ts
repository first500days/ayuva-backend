/**
 * Daily dose times from how a doctor writes a frequency ("1-0-1", "twice
 * daily", "BD", "TDS", "at bedtime"), for the patient's reminders in the app.
 * Anything that isn't a daily pattern (weekly, as needed, unclear) has no
 * times: it's listed without reminders rather than guessed at.
 */

const MORNING = '08:00';
const AFTERNOON = '14:00';
const EVENING = '18:00';
const NIGHT = '21:00';

const WORDS: [RegExp, string[]][] = [
  // As needed, weekly or monthly first: "once a week" also contains "once".
  [/\b(sos|prn|as needed|if needed|when required|stat)\b/, []],
  [/week|month|alternate|every other day/, []],
  [
    /\b(qid|qds|q6h|four times|4 times|every 6 hours)\b/,
    [MORNING, '13:00', EVENING, '22:00'],
  ],
  [
    /\b(tds|tid|q8h|three times|thrice|3 times|every 8 hours)\b/,
    [MORNING, AFTERNOON, NIGHT],
  ],
  [
    /\b(bd|bid|q12h|twice|two times|2 times|every 12 hours)\b/,
    [MORNING, '20:00'],
  ],
  [/\b(hs|bedtime|bed time|nocte|at night|night)\b/, [NIGHT]],
  [/\b(evening)\b/, [EVENING]],
  [/\b(afternoon|noon)\b/, [AFTERNOON]],
  [/\b(od|qd|once|daily|every day|morning)\b/, [MORNING]],
];

export function doseTimes(frequency: string | null | undefined): string[] {
  const text = (frequency ?? '').trim().toLowerCase();
  if (!text) return [];
  // 1-0-1 (morning, afternoon, night) or 1-1-1-1 (with an evening dose).
  const parts = /^(\d|½|1\/2|0\.5)(?:\s*-\s*(\d|½|1\/2|0\.5)){2,3}/.exec(
    text,
  )?.[0];
  if (parts) {
    const slots = parts.split('-').map((p) => p.trim() !== '0');
    const at =
      slots.length === 4
        ? [MORNING, AFTERNOON, EVENING, NIGHT]
        : [MORNING, AFTERNOON, NIGHT];
    return at.filter((_, i) => slots[i]);
  }
  return WORDS.find(([re]) => re.test(text))?.[1] ?? [];
}
