import React, { useState, useEffect } from 'react';
import {
  Layers,
  Sparkles,
  CheckCircle2,
  Clock,
  RefreshCw,
  Users,
  AlertCircle,
  Activity,
  BarChart2,
  Check,
  Shield,
  BookOpen,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface ModuleStat {
  id: string;
  title: string;
  description: string;
  activeLearners: number;
  completedLearners: number;
  status: string;
}

export const AdminModulesOverviewView: React.FC = () => {
  const [modules, setModules] = useState<ModuleStat[]>([]);
  const [totalLearners, setTotalLearners] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const fetchModules = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminGetModulesOverview();
      if (res && res.success) {
        setModules(res.modules || []);
        setTotalLearners(res.totalLearners || 0);
      } else {
        setErrorBanner(res?.error || 'Failed to fetch modules overview.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error connecting to curriculum server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchModules();
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h2
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: 'var(--text-primary, #0f172a)',
              margin: 0,
            }}
          >
            10-Stage Learning Curriculum Oversight
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Administrative monitoring across all 10 platform learning stages, completion rates, and
            learner progression.
          </p>
        </div>
        <Button onClick={fetchModules} variant="secondary" size="sm">
          <RefreshCw
            size={14}
            style={{ marginRight: 6 }}
            className={loading ? 'animate-spin' : ''}
          />
          Refresh
        </Button>
      </div>

      {errorBanner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            background: '#fee2e2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          {errorBanner}
        </div>
      )}

      {/* Grid of 10 Modules */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
          gap: 16,
        }}
      >
        {loading && modules.length === 0 ? (
          <div
            style={{
              gridColumn: '1 / -1',
              padding: 40,
              textAlign: 'center',
              color: 'var(--text-secondary, #64748b)',
            }}
          >
            <RefreshCw
              size={24}
              className="animate-spin"
              style={{ margin: '0 auto 8px', color: 'var(--aiims-purple, #6366f1)' }}
            />
            Aggregating 10-module telemetry...
          </div>
        ) : (
          modules.map((mod, index) => {
            const completionPercent =
              totalLearners > 0
                ? Math.min(100, Math.round((mod.completedLearners / totalLearners) * 100))
                : 0;

            return (
              <Surface
                key={mod.id}
                style={{
                  padding: 20,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 16,
                  borderTop: '3px solid var(--aiims-purple, #6366f1)',
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 24,
                          height: 24,
                          borderRadius: 12,
                          background: 'rgba(99, 102, 241, 0.1)',
                          color: 'var(--aiims-purple, #6366f1)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 12,
                          fontWeight: 700,
                        }}
                      >
                        {index + 1}
                      </span>
                      <h3
                        style={{
                          fontSize: 16,
                          fontWeight: 700,
                          color: 'var(--text-primary, #0f172a)',
                          margin: 0,
                        }}
                      >
                        {mod.title}
                      </h3>
                    </div>
                    <Badge variant="success">Active</Badge>
                  </div>
                  <p
                    style={{
                      fontSize: 13,
                      color: 'var(--text-secondary, #64748b)',
                      margin: '10px 0 0',
                      lineHeight: 1.5,
                    }}
                  >
                    {mod.description}
                  </p>
                </div>

                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 12,
                      color: 'var(--text-secondary, #64748b)',
                      marginBottom: 6,
                    }}
                  >
                    <span>Platform Completion Rate</span>
                    <span style={{ fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
                      {mod.completedLearners} completed ({completionPercent}%)
                    </span>
                  </div>
                  <div
                    style={{
                      width: '100%',
                      height: 6,
                      borderRadius: 3,
                      background: 'rgba(0,0,0,0.06)',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        width: `${completionPercent}%`,
                        height: '100%',
                        borderRadius: 3,
                        background:
                          completionPercent >= 70
                            ? '#10b981'
                            : completionPercent >= 40
                              ? 'var(--aiims-purple, #6366f1)'
                              : '#f59e0b',
                      }}
                    />
                  </div>

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 12,
                      paddingTop: 10,
                      borderTop: '1px solid var(--border-color, #e2e8f0)',
                      fontSize: 11,
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    <span>Active Engagements: {mod.activeLearners}</span>
                    <span style={{ color: '#10b981', fontWeight: 600 }}>
                      Zero Service Disruptions
                    </span>
                  </div>
                </div>
              </Surface>
            );
          })
        )}
      </div>
    </div>
  );
};
