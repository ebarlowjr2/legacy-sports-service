import { supabaseAdmin } from '../lib/supabaseAdmin';
import { espnRosterProvider } from '../providers/espn';
import {
  SportsPlayerRow,
  upsertSportsPlayers,
  upsertRosterSnapshot,
  upsertRosterMembers,
} from '../lib/upsertPlayers';

interface TeamRow {
  id: string;
  provider_team_id: string;
  display_name: string;
}

async function getTeamsForSport(sport: string): Promise<TeamRow[]> {
  const { data, error } = await supabaseAdmin
    .from('sports_teams')
    .select('id, provider_team_id, display_name')
    .eq('sport', sport.toUpperCase())
    .eq('provider', 'espn');

  if (error) {
    console.error(`[Rosters] Failed to fetch teams for ${sport}:`, error);
    return [];
  }

  return (data || []) as TeamRow[];
}

export async function ingestRostersForSport(sport: string): Promise<{
  sport: string;
  teamsProcessed: number;
  playersUpserted: number;
  snapshotsCreated: number;
  errors: number;
}> {
  const upperSport = sport.toUpperCase();
  const teams = await getTeamsForSport(upperSport);

  console.log(`[Rosters] Starting ${upperSport} roster ingestion for ${teams.length} teams`);

  let playersUpserted = 0;
  let snapshotsCreated = 0;
  let errors = 0;

  const today = new Date().toISOString().split('T')[0];
  const currentYear = new Date().getFullYear();

  for (const team of teams) {
    try {
      const roster = await espnRosterProvider.getTeamRoster(upperSport, team.provider_team_id);

      if (roster.players.length === 0) {
        console.log(`[Rosters] ${upperSport} ${team.display_name}: 0 players (empty roster)`);
        continue;
      }

      const now = new Date().toISOString();
      const playerRows: SportsPlayerRow[] = roster.players.map(p => ({
        provider: 'espn',
        sport: upperSport,
        provider_player_id: p.provider_player_id,
        team_id: team.id,
        full_name: p.full_name,
        short_name: p.short_name,
        position: p.position_abbreviation || p.position,
        jersey: p.jersey,
        headshot_url: p.headshot_url,
        status: p.status,
        last_seen_at: now,
        updated_at: now,
      }));

      const written = await upsertSportsPlayers(playerRows);
      playersUpserted += written;

      const snapshotId = await upsertRosterSnapshot({
        provider: 'espn',
        sport: upperSport,
        team_id: team.id,
        season_year: currentYear,
        as_of_date: today,
      });

      if (snapshotId) {
        snapshotsCreated++;

        const { data: playerIdRows } = await supabaseAdmin
          .from('sports_players')
          .select('id')
          .eq('provider', 'espn')
          .eq('sport', upperSport)
          .eq('team_id', team.id);

        const playerIds = (playerIdRows || []).map((r: { id: string }) => r.id);
        if (playerIds.length > 0) {
          await upsertRosterMembers(snapshotId, playerIds);
        }
      }

      console.log(`[Rosters] ${upperSport} ${team.display_name}: ${written} players`);

      await new Promise(resolve => setTimeout(resolve, 300));
    } catch (err: any) {
      errors++;
      console.error(`[Rosters] ${upperSport} ${team.display_name} failed: ${err?.message}`);
    }
  }

  console.log(`[Rosters] ${upperSport} complete: ${teams.length} teams, ${playersUpserted} players, ${snapshotsCreated} snapshots, ${errors} errors`);

  return {
    sport: upperSport,
    teamsProcessed: teams.length,
    playersUpserted,
    snapshotsCreated,
    errors,
  };
}

export async function ingestRosterForTeam(sport: string, supabaseTeamId: string): Promise<{
  sport: string;
  teamId: string;
  playersUpserted: number;
}> {
  const upperSport = sport.toUpperCase();

  const { data: team, error } = await supabaseAdmin
    .from('sports_teams')
    .select('id, provider_team_id, display_name')
    .eq('id', supabaseTeamId)
    .single();

  if (error || !team) {
    throw new Error(`Team not found: ${supabaseTeamId}`);
  }

  const roster = await espnRosterProvider.getTeamRoster(upperSport, team.provider_team_id);

  const now = new Date().toISOString();
  const playerRows: SportsPlayerRow[] = roster.players.map(p => ({
    provider: 'espn',
    sport: upperSport,
    provider_player_id: p.provider_player_id,
    team_id: team.id,
    full_name: p.full_name,
    short_name: p.short_name,
    position: p.position_abbreviation || p.position,
    jersey: p.jersey,
    headshot_url: p.headshot_url,
    status: p.status,
    last_seen_at: now,
    updated_at: now,
  }));

  const written = await upsertSportsPlayers(playerRows);

  console.log(`[Rosters] ${upperSport} ${team.display_name}: ${written} players (single team)`);

  return {
    sport: upperSport,
    teamId: supabaseTeamId,
    playersUpserted: written,
  };
}

export async function ingestAllRosters(): Promise<{
  results: Awaited<ReturnType<typeof ingestRostersForSport>>[];
  totalPlayers: number;
}> {
  const sports = ['NBA', 'NFL', 'MLB', 'NHL'];
  const results = [];

  for (const sport of sports) {
    try {
      const r = await ingestRostersForSport(sport);
      results.push(r);
    } catch (err: any) {
      console.error(`[Rosters] ${sport} full ingestion failed: ${err?.message}`);
      results.push({
        sport,
        teamsProcessed: 0,
        playersUpserted: 0,
        snapshotsCreated: 0,
        errors: 1,
      });
    }
  }

  const totalPlayers = results.reduce((sum, r) => sum + r.playersUpserted, 0);
  console.log(`[Rosters] All sports complete: ${totalPlayers} total players`);

  return { results, totalPlayers };
}
