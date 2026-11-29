import React, { useState, useEffect } from 'react';
import {
  Coins,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Save,
  Lock,
  ArrowRight,
  TrendingUp,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export const AdminCreditEconomyView: React.FC = () => {
  const [config, setConfig] = useState({
    initialWalletGrant: 500,
    paidSubmissionCharge: 15,
    promptPasteCharge: 5,
    highScoreThreshold: 95,
    highScoreDefaultReward: 10,
    baselineAssessmentReward: 50,
  });
  const [freeQuestions, setFreeQuestions] = useState<any>(null);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const fetchEconomyData = async () => {
    setLoading(true);
    try {
      const [configRes, ledgerRes] = await Promise.all([
        apiClient.adminGetCreditConfig(),
        apiClient.adminGetLedgerTransactions({ limit: 20 }),
      ]);

      if (configRes && configRes.success) {
        setConfig(configRes.config);
        setFreeQuestions(configRes.freeQuestions);
      }
      if (ledgerRes && ledgerRes.success) {
        setTransactions(ledgerRes.transactions || []);
      }
    } catch (err: any) {
      setBanner({ message: err.message || 'Failed to fetch credit economy data.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEconomyData();
  }, []);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const res = await apiClient.adminUpdateCreditConfig({
        paidSubmissionCharge: config.paidSubmissionCharge,
        promptPasteCharge: config.promptPasteCharge,
        highScoreDefaultReward: config.highScoreDefaultReward,
        highScoreThreshold: config.highScoreThreshold,
      });

      if (res && res.success) {
        setBanner({ message: 'Credit economy parameters updated successfully.', type: 'success' });
      } else {
        setBanner({ message: res?.error || 'Failed to update configuration.', type: 'error' });
      }
    } catch (err: any) {
      setBanner({ message: err.message || 'Failed to save configuration.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Banner */}
      {banner && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '8px',
            backgroundColor: banner.type === 'success' ? '#ecfdf5' : '#fef2f2',
            color: banner.type === 'success' ? '#065f46' : '#991b1b',
            fontSize: '13px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {banner.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{banner.message}</span>
          </div>
          <button
            onClick={() => setBanner(null)}
            style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Parameters Form & Free Questions Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))',
          gap: '20px',
        }}
      >
        {/* Credit Parameters */}
        <Surface variant="bordered" padding="lg">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
            <Coins size={20} color="#6366f1" />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
              Credit Economy Parameters
            </h3>
          </div>

          <form
            onSubmit={handleSaveConfig}
            style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}
          >
            <div>
              <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155' }}>
                Initial User Wallet Grant (AC)
              </label>
              <input
                type="number"
                disabled
                value={config.initialWalletGrant}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '6px',
                  border: '1px solid #e2e8f0',
                  backgroundColor: '#f8fafc',
                  marginTop: '4px',
                  fontSize: '13px',
                }}
              />
              <span style={{ fontSize: '11px', color: '#64748b' }}>
                Awarded exactly once per user via WELCOME_BONUS.
              </span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155' }}>
                  Paid Submission Charge (AC)
                </label>
                <input
                  type="number"
                  value={config.paidSubmissionCharge}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      paidSubmissionCharge: parseInt(e.target.value, 10) || 0,
                    })
                  }
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    marginTop: '4px',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155' }}>
                  Prompt Paste Charge (AC)
                </label>
                <input
                  type="number"
                  value={config.promptPasteCharge}
                  onChange={(e) =>
                    setConfig({ ...config, promptPasteCharge: parseInt(e.target.value, 10) || 0 })
                  }
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    marginTop: '4px',
                    fontSize: '13px',
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155' }}>
                  High-Score Threshold (%)
                </label>
                <input
                  type="number"
                  value={config.highScoreThreshold}
                  onChange={(e) =>
                    setConfig({ ...config, highScoreThreshold: parseInt(e.target.value, 10) || 95 })
                  }
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    marginTop: '4px',
                    fontSize: '13px',
                  }}
                />
              </div>

              <div>
                <label style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155' }}>
                  Approved Bonus Reward (AC)
                </label>
                <input
                  type="number"
                  value={config.highScoreDefaultReward}
                  onChange={(e) =>
                    setConfig({
                      ...config,
                      highScoreDefaultReward: parseInt(e.target.value, 10) || 0,
                    })
                  }
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '6px',
                    border: '1px solid #cbd5e1',
                    marginTop: '4px',
                    fontSize: '13px',
                  }}
                />
              </div>
            </div>

            <Button
              type="submit"
              variant="primary"
              disabled={saving}
              style={{ marginTop: '8px' }}
              icon={<Save size={14} />}
            >
              {saving ? 'Saving...' : 'Save Configuration'}
            </Button>
          </form>
        </Surface>

        {/* Canonical 6 Free Questions Manifest */}
        <Surface variant="bordered" padding="lg">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '16px' }}>
            <ShieldCheck size={20} color="#10b981" />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
              6 Canonical Free Questions
            </h3>
          </div>
          <p style={{ fontSize: '12.5px', color: '#64748b', margin: '0 0 14px 0' }}>
            Exactly 6 questions incur 0 AC submission and 0 AC prompt paste charges across the
            platform:
          </p>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div
              style={{
                padding: '10px 12px',
                backgroundColor: '#f0fdf4',
                borderRadius: '8px',
                border: '1px solid #bbf7d0',
              }}
            >
              <div style={{ fontWeight: 700, color: '#166534', fontSize: '13px' }}>
                Clarity Module (3 Free)
              </div>
              <ul
                style={{
                  margin: '6px 0 0 0',
                  paddingLeft: '18px',
                  fontSize: '12px',
                  color: '#15803d',
                }}
              >
                <li>
                  Level 1 (Understanding) Q1: <code>clarity-und-01</code>
                </li>
                <li>
                  Level 2 (Workflow) Q1: <code>clarity-wf-01</code>
                </li>
                <li>
                  Level 3 (Agentic) Q1: <code>clarity-agt-01</code>
                </li>
              </ul>
            </div>

            <div
              style={{
                padding: '10px 12px',
                backgroundColor: '#eff6ff',
                borderRadius: '8px',
                border: '1px solid #bfdbfe',
              }}
            >
              <div style={{ fontWeight: 700, color: '#1e40af', fontSize: '13px' }}>
                Focus Module (3 Free)
              </div>
              <ul
                style={{
                  margin: '6px 0 0 0',
                  paddingLeft: '18px',
                  fontSize: '12px',
                  color: '#1d4ed8',
                }}
              >
                <li>
                  Level 1 (Easy) Q1: <code>focus-pe-easy-01</code>
                </li>
                <li>
                  Level 2 (Medium) Q1: <code>focus-pe-med-01</code>
                </li>
                <li>
                  Level 3 (Hard) Q1: <code>focus-pe-hard-01</code>
                </li>
              </ul>
            </div>
          </div>
        </Surface>
      </div>

      {/* Authoritative Ledger Audit Table */}
      <Surface variant="bordered" padding="lg">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: '16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <TrendingUp size={20} color="#0284c7" />
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
              Recent Ledger Transactions
            </h3>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={fetchEconomyData}
            icon={<RefreshCw size={14} />}
          >
            Refresh
          </Button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              textAlign: 'left',
              fontSize: '12.5px',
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
                <th style={{ padding: '10px 14px' }}>Date</th>
                <th style={{ padding: '10px 14px' }}>Type</th>
                <th style={{ padding: '10px 14px' }}>Category</th>
                <th style={{ padding: '10px 14px' }}>Amount</th>
                <th style={{ padding: '10px 14px' }}>Source</th>
                <th style={{ padding: '10px 14px' }}>Reason</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}
                  >
                    Loading transactions...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}
                  >
                    No recent transactions found.
                  </td>
                </tr>
              ) : (
                transactions.map((tx: any) => (
                  <tr key={tx.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '10px 14px', color: '#64748b' }}>
                      {new Date(tx.createdAt).toLocaleString()}
                    </td>
                    <td style={{ padding: '10px 14px' }}>
                      <Badge
                        variant={
                          tx.type === 'EARN'
                            ? 'success'
                            : tx.type === 'SPEND'
                              ? 'warning'
                              : 'neutral'
                        }
                        size="sm"
                      >
                        {tx.type}
                      </Badge>
                    </td>
                    <td style={{ padding: '10px 14px', fontWeight: 600 }}>{tx.category || '-'}</td>
                    <td
                      style={{
                        padding: '10px 14px',
                        fontWeight: 800,
                        color: tx.type === 'EARN' ? '#059669' : '#dc2626',
                      }}
                    >
                      {tx.type === 'EARN' ? `+${tx.amount}` : `-${tx.amount}`} AC
                    </td>
                    <td style={{ padding: '10px 14px' }}>{tx.source}</td>
                    <td style={{ padding: '10px 14px', color: '#334155' }}>{tx.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Surface>
    </div>
  );
};
