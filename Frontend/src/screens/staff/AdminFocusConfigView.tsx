import React, { useState, useEffect } from 'react';
import {
  Clock,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Save,
  Lock,
  Layers,
  Coins,
  X,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export const AdminFocusConfigView: React.FC = () => {
  const [timers, setTimers] = useState<{ Easy: number; Medium: number; Hard: number }>({
    Easy: 600,
    Medium: 1200,
    Hard: 1800,
  });
  const [subsequentPrice, setSubsequentPrice] = useState<number>(20);
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const fetchConfig = async () => {
    setLoading(true);
    setBanner(null);
    try {
      const res = await apiClient.adminGetFocusTimerConfig();
      if (res && res.success && res.timers) {
        setTimers(res.timers);
        if (res.subsequentPriceAC) setSubsequentPrice(res.subsequentPriceAC);
      } else {
        setBanner({
          message: res?.error || 'Failed to fetch focus timer configuration.',
          type: 'error',
        });
      }
    } catch (err: any) {
      setBanner({
        message: err.message || 'Error communicating with configuration server.',
        type: 'error',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConfig();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (timers.Easy < 60 || timers.Medium < 60 || timers.Hard < 60) {
      setBanner({ message: 'All timers must be at least 60 seconds (1 minute).', type: 'error' });
      return;
    }
    if (timers.Easy > 7200 || timers.Medium > 7200 || timers.Hard > 7200) {
      setBanner({ message: 'Timers cannot exceed 7200 seconds (120 minutes).', type: 'error' });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const res = await apiClient.adminUpdateFocusTimerConfig({
        timers: {
          Easy: Math.round(timers.Easy),
          Medium: Math.round(timers.Medium),
          Hard: Math.round(timers.Hard),
        },
        subsequentPriceAC: subsequentPrice,
      });

      if (res && res.success) {
        setBanner({
          message:
            'Focus tier timers updated successfully. Active learner deadlines are preserved.',
          type: 'success',
        });
        if (res.timers) setTimers(res.timers);
      } else {
        setBanner({
          message: res?.error || 'Failed to update focus configuration.',
          type: 'error',
        });
      }
    } catch (err: any) {
      setBanner({ message: err.message || 'Error updating focus timers.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '880px' }}>
      {/* Header */}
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
          <Clock size={22} style={{ color: '#7c3aed' }} />
          Focus Lab: Tier Timer Configuration
        </h2>
        <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>
          Configure task execution duration independently for Easy, Medium, and Hard tiers.
        </p>
      </div>

      {/* Preservation & Integrity Notice */}
      <div
        style={{
          padding: '14px 18px',
          borderRadius: '8px',
          backgroundColor: '#eff6ff',
          border: '1px solid #bfdbfe',
          display: 'flex',
          gap: '12px',
          alignItems: 'flex-start',
        }}
      >
        <ShieldCheck size={20} style={{ color: '#1d4ed8', marginTop: '2px', flexShrink: 0 }} />
        <div style={{ fontSize: '13px', color: '#1e3a8a', lineHeight: 1.5 }}>
          <strong>Session Integrity &amp; Deadline Preservation:</strong> Target completion
          deadlines for active learner attempts are computed server-side and locked at start time (
          <code>targetEndTime = startedAt + durationSeconds</code>). Modifying tier durations
          strictly applies to newly initiated attempts and will{' '}
          <strong>never reset, shorten, or disrupt active ongoing sessions</strong>.
        </div>
      </div>

      {/* Banners */}
      {banner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: banner.type === 'success' ? '#ecfdf5' : '#fef2f2',
            border: `1px solid ${banner.type === 'success' ? '#a7f3d0' : '#fecaca'}`,
            color: banner.type === 'success' ? '#065f46' : '#991b1b',
            fontSize: '13px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {banner.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{banner.message}</span>
          </div>
          <button
            onClick={() => setBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: banner.type === 'success' ? '#065f46' : '#991b1b',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Configuration Form */}
      <Surface variant="bordered" padding="lg">
        <form
          onSubmit={handleSave}
          style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}
        >
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
              gap: '16px',
            }}
          >
            {/* Easy Tier Card */}
            <div
              style={{
                padding: '16px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
                  Easy Tier Timer
                </span>
                <Badge variant="success" size="sm">
                  Easy
                </Badge>
              </div>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Standard challenge execution limit for introductory prompt engineering &amp;
                verification tasks.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: 'auto' }}>
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={Math.round(timers.Easy / 60)}
                  onChange={(e) =>
                    setTimers({
                      ...timers,
                      Easy: Math.max(1, parseInt(e.target.value, 10) || 1) * 60,
                    })
                  }
                  style={{
                    width: '80px',
                    padding: '8px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '14px',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
                <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                  Minutes ({timers.Easy}s)
                </span>
              </div>
            </div>

            {/* Medium Tier Card */}
            <div
              style={{
                padding: '16px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
                  Medium Tier Timer
                </span>
                <Badge variant="warning" size="sm">
                  Medium
                </Badge>
              </div>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Challenge limit for multi-turn adversarial robustness, complex schemas, and RAG
                audits.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: 'auto' }}>
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={Math.round(timers.Medium / 60)}
                  onChange={(e) =>
                    setTimers({
                      ...timers,
                      Medium: Math.max(1, parseInt(e.target.value, 10) || 1) * 60,
                    })
                  }
                  style={{
                    width: '80px',
                    padding: '8px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '14px',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
                <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                  Minutes ({timers.Medium}s)
                </span>
              </div>
            </div>

            {/* Hard Tier Card */}
            <div
              style={{
                padding: '16px',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                backgroundColor: '#f8fafc',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <span style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a' }}>
                  Hard Tier Timer
                </span>
                <Badge variant="coral" size="sm">
                  Hard
                </Badge>
              </div>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Comprehensive execution window for multi-agent DAG architectures and full-system
                integrations.
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: 'auto' }}>
                <input
                  type="number"
                  min="1"
                  max="120"
                  value={Math.round(timers.Hard / 60)}
                  onChange={(e) =>
                    setTimers({
                      ...timers,
                      Hard: Math.max(1, parseInt(e.target.value, 10) || 1) * 60,
                    })
                  }
                  style={{
                    width: '80px',
                    padding: '8px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    fontSize: '14px',
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                />
                <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                  Minutes ({timers.Hard}s)
                </span>
              </div>
            </div>
          </div>

          {/* Pricing Row */}
          <div
            style={{
              padding: '16px',
              borderRadius: '8px',
              border: '1px solid #e2e8f0',
              backgroundColor: '#f8fafc',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '12px',
            }}
          >
            <div>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: '14px',
                  color: '#0f172a',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Coins size={16} style={{ color: '#d97706' }} />
                Subsequent Attempt Submission Fee
              </div>
              <div style={{ fontSize: '12px', color: '#64748b' }}>
                Credit charge deducted per attempt after the initial free attempt has been claimed.
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <input
                type="number"
                min="0"
                max="100"
                value={subsequentPrice}
                onChange={(e) => setSubsequentPrice(Math.max(0, parseInt(e.target.value, 10) || 0))}
                style={{
                  width: '80px',
                  padding: '8px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  fontSize: '14px',
                  fontWeight: 700,
                  textAlign: 'center',
                }}
              />
              <span style={{ fontSize: '13px', fontWeight: 600, color: '#334155' }}>
                AC (AIIMS Credits)
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px' }}>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              onClick={fetchConfig}
              disabled={loading || saving}
            >
              Reset to Current
            </Button>
            <Button
              variant="primary"
              size="md"
              type="submit"
              icon={<Save size={16} />}
              disabled={loading || saving}
            >
              {saving ? 'Validating & Saving...' : 'Save Timer Configurations'}
            </Button>
          </div>
        </form>
      </Surface>
    </div>
  );
};
