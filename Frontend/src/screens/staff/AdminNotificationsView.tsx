import React, { useState, useEffect } from 'react';
import {
  Bell,
  Send,
  Plus,
  RefreshCw,
  Users,
  CheckCircle2,
  AlertCircle,
  X,
  Megaphone,
  Calendar,
  User,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

export interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  targetTrack: string;
  sentBy: string;
  sentAt: string;
  recipientsCount: number;
}

export const AdminNotificationsView: React.FC = () => {
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  // Broadcast Modal State
  const [showModal, setShowModal] = useState<boolean>(false);
  const [title, setTitle] = useState<string>('');
  const [message, setMessage] = useState<string>('');
  const [targetTrack, setTargetTrack] = useState<string>('All');
  const [submitting, setSubmitting] = useState<boolean>(false);

  const fetchAnnouncements = async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const res = await apiClient.adminListNotifications();
      if (res && res.success) {
        setAnnouncements(res.announcements || []);
      } else {
        setErrorBanner(res?.error || 'Failed to fetch announcements.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error communicating with notification server.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAnnouncements();
  }, []);

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !message.trim()) {
      setErrorBanner('Title and message are required.');
      return;
    }

    setSubmitting(true);
    setErrorBanner(null);

    try {
      const res = await apiClient.adminBroadcastNotification({
        title: title.trim(),
        message: message.trim(),
        targetTrack: targetTrack !== 'All' ? targetTrack : undefined,
      });

      if (res && res.success) {
        setSuccessBanner(res.message || 'Notification broadcast successfully.');
        setTitle('');
        setMessage('');
        setShowModal(false);
        fetchAnnouncements();
      } else {
        setErrorBanner(res?.error || 'Failed to broadcast announcement.');
      }
    } catch (err: any) {
      setErrorBanner(err?.message || 'Error broadcasting notification.');
    } finally {
      setSubmitting(false);
    }
  };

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
            Platform Notifications & Announcements
          </h2>
          <p style={{ color: 'var(--text-secondary, #64748b)', fontSize: 13, margin: '4px 0 0' }}>
            Broadcast platform-wide updates, curriculum announcements, and targeted notifications to
            active learners.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={fetchAnnouncements} variant="secondary" size="sm">
            <RefreshCw
              size={14}
              style={{ marginRight: 6 }}
              className={loading ? 'animate-spin' : ''}
            />
            Refresh
          </Button>
          <Button onClick={() => setShowModal(true)} variant="primary" size="sm">
            <Megaphone size={14} style={{ marginRight: 6 }} />
            New Announcement
          </Button>
        </div>
      </div>

      {/* Feedback Banners */}
      {errorBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: 8,
            background: '#fee2e2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorBanner}</span>
          </div>
          <button
            onClick={() => setErrorBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#991b1b' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {successBanner && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 16px',
            borderRadius: 8,
            background: '#dcfce7',
            border: '1px solid #bbf7d0',
            color: '#166534',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{successBanner}</span>
          </div>
          <button
            onClick={() => setSuccessBanner(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534' }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Broadcast History List */}
      <Surface style={{ padding: 0, overflow: 'hidden' }}>
        <div
          style={{
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-color, #e2e8f0)',
            fontWeight: 600,
            fontSize: 14,
            color: 'var(--text-primary, #0f172a)',
          }}
        >
          Announcement & Broadcast Audit History
        </div>

        <div style={{ display: 'flex', flexDirection: 'column' }}>
          {loading && announcements.length === 0 ? (
            <div
              style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary, #64748b)' }}
            >
              <RefreshCw
                size={24}
                className="animate-spin"
                style={{ margin: '0 auto 8px', color: 'var(--aiims-purple, #6366f1)' }}
              />
              Loading announcement records...
            </div>
          ) : announcements.length === 0 ? (
            <div
              style={{ padding: 40, textAlign: 'center', color: 'var(--text-secondary, #64748b)' }}
            >
              No platform announcements broadcast yet. Click "New Announcement" to send one.
            </div>
          ) : (
            announcements.map((item) => (
              <div
                key={item.id}
                style={{
                  padding: '16px 20px',
                  borderBottom: '1px solid var(--border-color, #e2e8f0)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 16,
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                    <h4
                      style={{
                        fontSize: 15,
                        fontWeight: 700,
                        color: 'var(--text-primary, #0f172a)',
                        margin: 0,
                      }}
                    >
                      {item.title}
                    </h4>
                    <Badge variant={item.targetTrack === 'All' ? 'primary' : 'neutral'}>
                      Target: {item.targetTrack}
                    </Badge>
                  </div>
                  <p
                    style={{
                      fontSize: 13,
                      color: 'var(--text-secondary, #64748b)',
                      margin: '4px 0 8px',
                      lineHeight: 1.5,
                    }}
                  >
                    {item.message}
                  </p>
                  <div
                    style={{
                      display: 'flex',
                      gap: 16,
                      fontSize: 12,
                      color: 'var(--text-secondary, #64748b)',
                    }}
                  >
                    <span>
                      Sent by: <strong>{item.sentBy}</strong>
                    </span>
                    <span>
                      Delivered to: <strong>{item.recipientsCount} learners</strong>
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: 'var(--text-secondary, #64748b)',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {new Date(item.sentAt).toLocaleString()}
                </div>
              </div>
            ))
          )}
        </div>
      </Surface>

      {/* Broadcast Announcement Modal */}
      {showModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.7)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1100,
            padding: 16,
          }}
        >
          <Surface style={{ width: '100%', maxWidth: 500, borderRadius: 12, padding: 24 }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 18,
              }}
            >
              <h3
                style={{
                  fontSize: 18,
                  fontWeight: 700,
                  margin: 0,
                  color: 'var(--text-primary, #0f172a)',
                }}
              >
                Broadcast Platform Announcement
              </h3>
              <button
                onClick={() => setShowModal(false)}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <form
              onSubmit={handleBroadcast}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Announcement Title *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. New Focus Execution Challenges Live"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Target Audience
                </label>
                <select
                  value={targetTrack}
                  onChange={(e) => setTargetTrack(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                >
                  <option value="All">All Active Learners</option>
                  <option value="Student">Student Track Only</option>
                  <option value="Entrepreneur">Entrepreneur Track Only</option>
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Announcement Message *
                </label>
                <textarea
                  required
                  rows={4}
                  placeholder="Compose your message here..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: 6,
                    border: '1px solid var(--border-color, #e2e8f0)',
                    fontSize: 13,
                  }}
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
                <Button
                  onClick={() => setShowModal(false)}
                  type="button"
                  variant="secondary"
                  size="sm"
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting} variant="primary" size="sm">
                  {submitting ? 'Broadcasting...' : 'Broadcast Announcement'}
                </Button>
              </div>
            </form>
          </Surface>
        </div>
      )}
    </div>
  );
};
