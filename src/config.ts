import dotenv from 'dotenv';

dotenv.config();

export const config = {
  supabaseUrl: process.env.SUPABASE_URL!,
  supabaseServiceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY!,
  espnBase: process.env.ESPN_BASE || 'https://site.api.espn.com/apis/site/v2',
  port: parseInt(process.env.PORT || '3001', 10),
};

export function validateConfig() {
  if (!config.supabaseUrl) {
    throw new Error('Missing SUPABASE_URL environment variable');
  }
  if (!config.supabaseServiceRoleKey) {
    throw new Error('Missing SUPABASE_SERVICE_ROLE_KEY environment variable');
  }
}
