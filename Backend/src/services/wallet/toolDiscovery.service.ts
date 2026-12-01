import { ToolCatalogService } from './toolCatalog.service';
import { ToolIntelligenceService } from './toolIntelligence.service';

export interface DiscoveryJobStatus {
  lastRunTimestamp: string;
  totalToolsScanned: number;
  newToolsDiscovered: number;
  toolsUpdated: number;
  status: 'IDLE' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  sourceLogs: { source: string; status: 'SUCCESS' | 'FAILED'; count: number }[];
}

/**
 * Tool Discovery & Refresh Service — Dynamic Automated AI Tool Discovery System
 * Delegates execution to the modular ToolIntelligenceService.
 */
export class ToolDiscoveryService {
  private static discoveryLog: DiscoveryJobStatus = {
    lastRunTimestamp: '',
    totalToolsScanned: 0,
    newToolsDiscovered: 0,
    toolsUpdated: 0,
    status: 'IDLE',
    sourceLogs: [],
  };

  private static isJobRunning = false;
  private static schedulerInitialized = false;

  public static getStatus(): DiscoveryJobStatus {
    return this.discoveryLog;
  }

  /**
   * Start scheduled background discovery worker.
   */
  public static startDiscoveryScheduler(): void {
    if (this.schedulerInitialized) return;
    this.schedulerInitialized = true;

    console.log('[ToolDiscovery] Initializing daily AI tool discovery scheduler...');

    // Initial run after server startup (5s delay)
    if (process.env.RUN_DISCOVERY_ON_START === 'true') {
      setTimeout(() => {
        this.runDiscoveryJob().catch((err) =>
          console.error('[ToolDiscovery] Startup job error:', err.message)
        );
      }, 5000);
    } else {
      console.log('[ToolDiscovery] Startup discovery skipped (RUN_DISCOVERY_ON_START !== "true").');
    }

    // Schedule 24-hour periodic worker (86,400,000 ms)
    setInterval(
      () => {
        console.log('[ToolDiscovery] Running scheduled 24-hour AI tool discovery worker...');
        this.runDiscoveryJob().catch((err) =>
          console.error('[ToolDiscovery] Scheduled job error:', err.message)
        );
      },
      24 * 60 * 60 * 1000
    );
  }

  /**
   * Run automated tool discovery & catalog refresh background job.
   */
  public static async runDiscoveryJob(): Promise<DiscoveryJobStatus> {
    if (this.isJobRunning) return this.discoveryLog;
    this.isJobRunning = true;

    try {
      this.discoveryLog.status = 'RUNNING';
      const intelStatus = await ToolIntelligenceService.executeIntelligencePipeline();

      this.discoveryLog = {
        lastRunTimestamp: intelStatus.lastRunTimestamp,
        totalToolsScanned: ToolCatalogService.getCatalog().length,
        newToolsDiscovered: intelStatus.newToolsDiscovered,
        toolsUpdated: intelStatus.existingToolsUpdated,
        status: intelStatus.status,
        sourceLogs: [
          {
            source: 'Enabled External Sources',
            status: intelStatus.failedSources.length > 0 ? 'FAILED' : 'SUCCESS',
            count: intelStatus.candidatesProcessed,
          },
        ],
      };
    } catch (err: any) {
      this.discoveryLog.status = 'FAILED';
      console.error('[ToolDiscovery] Discovery job error:', err.message);
    } finally {
      this.isJobRunning = false;
    }

    return this.discoveryLog;
  }
}
