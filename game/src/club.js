export const RECORDS_KEY = 'granite-gold-records-v2';
export const TOURNAMENT_KEY = 'granite-gold-tournament-v2';
export const TUTORIAL_KEY = 'granite-gold-tutorial-v2';

export function emptyRecords() {
  return {
    matchesWon: 0,
    matchesLost: 0,
    endsWon: 0,
    totalPoints: 0,
    bestEndScore: 0,
    takeoutsMade: 0,
    tournamentTitles: 0,
    bestTournamentRound: 0,
  };
}

export function loadRecords(storage) {
  const parsed = JSON.parse(storage.getItem(RECORDS_KEY) || 'null');
  if (!parsed || typeof parsed !== 'object') return emptyRecords();
  const defaults = emptyRecords();
  return Object.fromEntries(Object.keys(defaults).map((key) => [
    key,
    Number.isFinite(parsed[key]) && parsed[key] >= 0 ? parsed[key] : defaults[key],
  ]));
}

export function saveRecords(storage, records) {
  storage.setItem(RECORDS_KEY, JSON.stringify(records));
}

export function loadTournament(storage) {
  const parsed = JSON.parse(storage.getItem(TOURNAMENT_KEY) || 'null');
  if (!parsed || !Number.isInteger(parsed.round) || parsed.round < 0 || parsed.round > 2) return null;
  return {
    round: parsed.round,
    status: ['active', 'advance', 'champion', 'eliminated'].includes(parsed.status) ? parsed.status : 'active',
    wins: Number.isInteger(parsed.wins) && parsed.wins >= 0 && parsed.wins <= 3 ? parsed.wins : 0,
    opponent: typeof parsed.opponent === 'string' ? parsed.opponent : '',
  };
}

export function saveTournament(storage, tournament) {
  storage.setItem(TOURNAMENT_KEY, JSON.stringify(tournament));
}

export function clearTournament(storage) {
  storage.removeItem(TOURNAMENT_KEY);
}
