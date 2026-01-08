import express from 'express';
import cron from 'node-cron';
import { config, validateConfig } from './config';
import { ingestNbaScoreboardToday, ingestNbaScoreboardRange } from './ingest/espnNba';

const app = express();

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    service: 'legacy-sports-service',
  });
});

// Manual trigger endpoint (for testing)
app.get('/ingest/nba/today', async (req, res) => {
  try {
    const count = await ingestNbaScoreboardToday();
    res.json({ success: true, eventsProcessed: count });
  } catch (error) {
    console.error('[API] Error in /ingest/nba/today:', error);
    res.status(500).json({ success: false, error: String(error) });
  }
});

app.get('/ingest/nba/range', async (req, res) => {
  try {
    const daysBack = parseInt(req.query.daysBack as string) || 7;
    const daysForward = parseInt(req.query.daysForward as string) || 7;
    const count = await ingestNbaScoreboardRange(daysBack, daysForward);
    res.json({ success: true, eventsProcessed: count, daysBack, daysForward });
  } catch (error) {
    console.error('[API] Error in /ingest/nba/range:', error);
    res.status(500).json({ success: false, error: String(error) });
  }
});

async function runScheduledIngestion() {
  console.log('[Cron] Starting scheduled NBA ingestion...');
  try {
    // Ingest today's games (most important for live scores)
    await ingestNbaScoreboardToday();
    console.log('[Cron] Scheduled ingestion complete');
  } catch (error) {
    console.error('[Cron] Scheduled ingestion failed:', error);
  }
}

async function runInitialIngestion() {
  console.log('[Startup] Running initial ingestion...');
  try {
    // On startup, fetch a wider range
    await ingestNbaScoreboardRange(7, 7);
    console.log('[Startup] Initial ingestion complete');
  } catch (error) {
    console.error('[Startup] Initial ingestion failed:', error);
  }
}

async function main() {
  console.log('[Startup] Legacy Sports Service starting...');
  
  // Validate environment variables
  validateConfig();
  console.log('[Startup] Configuration validated');
  
  // Start Express server
  app.listen(config.port, () => {
    console.log(`[Startup] Server listening on port ${config.port}`);
    console.log(`[Startup] Health check: http://localhost:${config.port}/health`);
  });
  
  // Run initial ingestion
  await runInitialIngestion();
  
  // Schedule cron job: every 30 minutes
  cron.schedule('*/30 * * * *', runScheduledIngestion);
  console.log('[Startup] Cron job scheduled: every 30 minutes');
  
  console.log('[Startup] Legacy Sports Service ready!');
}

main().catch((error) => {
  console.error('[Fatal] Service failed to start:', error);
  process.exit(1);
});
