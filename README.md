# Legacy Sports Service

Sports data ingestion microservice for Legacy Battle. Fetches NBA scoreboard data from ESPN and writes normalized rows into Supabase `sports_events` table.

## Setup

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

Required variables:
- `SUPABASE_URL` - Your Supabase project URL
- `SUPABASE_SERVICE_ROLE_KEY` - Your Supabase service role key (NOT the anon key)
- `ESPN_BASE` - ESPN API base URL (default provided)
- `PORT` - Server port (default: 3001)

### 3. Build and run

```bash
# Development
npm run dev

# Production
npm run build
npm start
```

## API Endpoints

- `GET /health` - Health check
- `GET /ingest/nba/today` - Manually trigger today's NBA ingestion
- `GET /ingest/nba/range?daysBack=7&daysForward=7` - Ingest a date range

## Cron Schedule

The service automatically ingests NBA scoreboard data every 30 minutes.

## Deployment to Lightsail

1. Create Ubuntu instance on Lightsail
2. SSH into the instance
3. Install Node.js 20:
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
   sudo apt-get install -y nodejs
   ```
4. Clone this repo
5. Install dependencies: `npm install`
6. Create `.env` file with your credentials
7. Build: `npm run build`
8. Install PM2: `sudo npm install -g pm2`
9. Start with PM2: `pm2 start dist/index.js --name legacy-sports-service`
10. Enable auto-start: `pm2 startup && pm2 save`

## Supabase Table Setup

Run the SQL in `sql/setup.sql` in your Supabase SQL editor to create the required table.
