import React, { useState, useEffect } from 'react';
import {
  Activity,
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Cpu,
  Clock,
  Key,
  Lock,
  Layers,
  Search,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export interface EvaluatorProvider {
  provider: string;
  model: string;
  isConfigured: boolean;
  keyMasked: string;
  status: 'ONLINE' | 'STANDBY' | 'UNCONFIGURED';
  role: string;
}

export interface EvaluatorTelemetry {
  totalEvaluatedAttempts: number;
  highScoringAttempts: number;
  pendingReviewQueue: number;
  failureRatePct: number | string;
}

export const AdminEvaluatorMonitoringView: React.FC = () => {
  const [providers, setProviders] = useState<EvaluatorProvider[]>([]);
  const [metrics, setMetrics] = useState<EvaluatorTelemetry>({
    totalEvaluatedAttempts: 0,
    highScoringAttempts: 0,
    pendingReviewQueue: 0,
    failureRatePct: 0,
  });
  const [recentEvaluations, setRecentEvaluations] = useState<any[]>([]);
  const [diagnosticLogs, setDiagnosticLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const fetchTelemetry = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminGetEvaluatorMonitoring();
      if (res && res.success) {
        setProviders(res.providers || []);
        if (res.metrics) setMetrics(res.metrics);
        setRecentEvaluations(res.recentEvaluations || []);
        setDiagnosticLogs(res.diagnosticLogs || []);
      } else {
        setErrorBanner(res?.error || 'Failed to retrieve AI evaluator monitoring data.');
      }
    } catch (err: any) {
      setErrorBanner(err.message || 'Error communicating with AI evaluator telemetry service.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTelemetry();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2
            style={{
              margin: '0 0 4px',
              fontSize: '20px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading, #0f172a)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Activity size={22} style={{ color: '#0284c7' }} />
            AI Evaluator Monitoring &amp; Engine Telemetry
          </h2>
          <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
            Monitor automated rubric evaluation health, model configuration status, failover
            cascades, and diagnostic logs.
          </p>
        </div>

        <Button
          variant="ghost"
          size="sm"
          onClick={fetchTelemetry}
          icon={<RefreshCw size={14} className={loading ? 'animate-spin' : ''} />}
        >
          Refresh Telemetry
        </Button>
      </div>

      {/* Secrets & Security Assurance Banner */}
      <div
        style={{
          padding: '12px 16px',
          borderRadius: '8px',
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          display: 'flex',
          gap: '10px',
          alignItems: 'center',
          fontSize: '13px',
          color: '#1e3a8a',
        }}
      >
        <ShieldCheck size={18} style={{ color: '#1d4ed8', flexShrink: 0 }} />
        <span>
          <strong>Zero Secrets Exposure Guarantee:</strong> All provider credentials and API tokens
          remain securely isolated in server-side memory with strict masked displays. API keys are
          never transferred to the browser.
        </span>
      </div>

      {errorBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: '13px',
          }}
        >
          {errorBanner}
        </div>
      )}

      {/* Provider Status Grid */}
      <div>
        <h3 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
          AI Provider &amp; Model Configuration Status
        </h3>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '14px',
          }}
        >
          {providers.map((p, idx) => (
            <Surface
              key={idx}
              variant="bordered"
              padding="md"
              style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: '14px',
                    color: '#0f172a',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <Cpu size={16} style={{ color: '#0284c7' }} />
                  {p.provider}
                </span>
                <Badge variant={p.status === 'ONLINE' ? 'success' : 'neutral'} size="sm">
                  {p.status}
                </Badge>
              </div>

              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Role: <strong>{p.role}</strong>
              </div>

              <div
                style={{
                  fontSize: '12px',
                  color: '#475569',
                  backgroundColor: '#f8fafc',
                  padding: '6px 8px',
                  borderRadius: '4px',
                  border: '1px solid #e2e8f0',
                }}
              >
                Model: <code>{p.model}</code>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  fontSize: '11.5px',
                  color: '#64748b',
                  marginTop: 'auto',
                }}
              >
                <Key size={13} />
                <span>
                  Key: <code style={{ color: '#334155' }}>{p.keyMasked}</code>
                </span>
              </div>
            </Surface>
          ))}
        </div>
      </div>

      {/* Evaluator Metrics Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '12px',
        }}
      >
        <Surface variant="bordered" padding="sm" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#0f172a' }}>
            {metrics.totalEvaluatedAttempts}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>Total Evaluated Attempts</div>
        </Surface>
        <Surface
          variant="bordered"
          padding="sm"
          style={{ textAlign: 'center', borderLeft: '4px solid #10b981' }}
        >
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#059669' }}>
            {metrics.highScoringAttempts}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>High-Scoring Tasks (&gt; 95%)</div>
        </Surface>
        <Surface
          variant="bordered"
          padding="sm"
          style={{ textAlign: 'center', borderLeft: '4px solid #f59e0b' }}
        >
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#d97706' }}>
            {metrics.pendingReviewQueue}
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>Pending Human Review</div>
        </Surface>
        <Surface
          variant="bordered"
          padding="sm"
          style={{ textAlign: 'center', borderLeft: '4px solid #6366f1' }}
        >
          <div style={{ fontSize: '22px', fontWeight: 800, color: '#4f46e5' }}>
            {metrics.failureRatePct}%
          </div>
          <div style={{ fontSize: '12px', color: '#64748b' }}>Diagnostic Failover Rate</div>
        </Surface>
      </div>

      {/* Recent Evaluations Telemetry */}
      <div>
        <h3 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
          Recent Automated Evaluation Telemetry
        </h3>
        <Surface variant="bordered" padding="none" style={{ overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                textAlign: 'left',
                fontSize: '13px',
              }}
            >
              <thead>
                <tr
                  style={{
                    backgroundColor: '#f8fafc',
                    borderBottom: '1px solid #e2e8f0',
                    color: '#475569',
                  }}
                >
                  <th style={{ padding: '10px 14px', fontWeight: 700 }}>Attempt ID</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700 }}>Question ID</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700 }}>Topic &amp; Tier</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700 }}>Assigned Score</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700 }}>Evaluation Status</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700 }}>Latency</th>
                  <th style={{ padding: '10px 14px', fontWeight: 700, textAlign: 'right' }}>
                    Submitted At
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentEvaluations.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}
                    >
                      No recent evaluation records available.
                    </td>
                  </tr>
                ) : (
                  recentEvaluations.map((ev) => (
                    <tr key={ev.attemptId} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td
                        style={{
                          padding: '10px 14px',
                          fontFamily: 'monospace',
                          fontSize: '11.5px',
                          color: '#64748b',
                        }}
                      >
                        {ev.attemptId.substring(0, 18)}...
                      </td>
                      <td style={{ padding: '10px 14px', fontWeight: 600, color: '#1e293b' }}>
                        {ev.questionId}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        {ev.topic} ({ev.level})
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            fontWeight: 800,
                            color: ev.score > 95 ? '#059669' : '#0284c7',
                            backgroundColor: ev.score > 95 ? '#ecfdf5' : '#eff6ff',
                            padding: '2px 6px',
                            borderRadius: '4px',
                            fontSize: '11.5px',
                          }}
                        >
                          {ev.score}%
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <Badge variant="success" size="sm">
                          {ev.evaluationStatus}
                        </Badge>
                      </td>
                      <td style={{ padding: '10px 14px', color: '#64748b' }}>
                        {ev.timeTakenSeconds || 0}s
                      </td>
                      <td
                        style={{
                          padding: '10px 14px',
                          textAlign: 'right',
                          color: '#64748b',
                          fontSize: '12px',
                        }}
                      >
                        {new Date(ev.submittedAt).toLocaleTimeString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Surface>
      </div>

      {/* Diagnostic & Error Logs */}
      <div>
        <h3 style={{ margin: '0 0 12px', fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
          Safe Diagnostic &amp; Failover Logs
        </h3>
        {diagnosticLogs.length === 0 ? (
          <Surface
            variant="bordered"
            padding="md"
            style={{ textAlign: 'center', color: '#64748b', fontSize: '13px' }}
          >
            <CheckCircle2
              size={18}
              style={{ color: '#10b981', display: 'inline', marginRight: '6px' }}
            />
            Zero evaluator errors or failover alerts in the current diagnostic window. All cognitive
            pipelines operating normally.
          </Surface>
        ) : (
          <Surface variant="bordered" padding="none" style={{ overflow: 'hidden' }}>
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  textAlign: 'left',
                  fontSize: '13px',
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: '#fef2f2',
                      borderBottom: '1px solid #fee2e2',
                      color: '#991b1b',
                    }}
                  >
                    <th style={{ padding: '10px 14px', fontWeight: 700 }}>Timestamp</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700 }}>Action</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700 }}>Target</th>
                    <th style={{ padding: '10px 14px', fontWeight: 700 }}>Diagnostic Details</th>
                  </tr>
                </thead>
                <tbody>
                  {diagnosticLogs.map((log) => (
                    <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '10px 14px', fontSize: '11.5px', color: '#64748b' }}>
                        {new Date(log.time).toLocaleString()}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <Badge variant="coral" size="sm">
                          {log.action}
                        </Badge>
                      </td>
                      <td
                        style={{ padding: '10px 14px', fontFamily: 'monospace', fontSize: '12px' }}
                      >
                        {log.target || 'Pipeline'}
                      </td>
                      <td style={{ padding: '10px 14px', fontSize: '12px', color: '#475569' }}>
                        {JSON.stringify(log.details)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Surface>
        )}
      </div>
    </div>
  );
};
