// Check if a league has games today and count live games
import { formatYYYYMMDD } from './dates';
import { fetchEspnScoreboard } from './normalizeEspn';

function countLive(events: any[]) {
  let live = 0;
  for (const ev of events) {
    const state = ev?.status?.type?.state; // pre | in | post
    const completed = ev?.status?.type?.completed;
    if (!completed && state === 'in') live++;
  }
  return live;
}

export async function espnLeagueTodaySummary(espnPath: string) {
  const dt = formatYYYYMMDD(new Date());
  const json = await fetchEspnScoreboard(espnPath, dt);
  const events = json?.events || [];
  return {
    date: dt,
    events,
    eventsCount: events.length,
    liveCount: countLive(events),
    hasGames: events.length > 0,
  };
}
