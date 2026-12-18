import React, { useState, useEffect, useRef } from 'react';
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
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { InlineAlert } from '../../components/common/InlineAlert';
import { formatDateTime } from '../../utils/formatDate';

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
  const [formError, setFormError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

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
    if (submitLockRef.current) return;
    if (!title.trim() || !message.trim()) {
      setFormError('Title and message are required.');
      return;
    }
    // The server applies the same minimums, so test text cannot reach students
    if (title.trim().length < 5 || message.trim().length < 15) {
      setFormError('Use a title of at least 5 characters and a message of at least 15 characters.');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setFormError(null);
    setSuccessBanner(null);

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
        setFormError(res?.error || 'Failed to broadcast announcement.');
      }
    } catch (err: any) {
      setFormError(err?.message || 'Error broadcasting notification.');
    } finally {
      submitLockRef.current = false;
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
            active learners. Delivery counts are recorded when an announcement is sent and do not
            change when accounts are added or removed later.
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
            background: 'var(--aiims-card-rose-bg, #fee2e2)',
            border: '1px solid var(--aiims-card-rose-border, #fecaca)',
            color: 'var(--aiims-card-rose-text, #991b1b)',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorBanner}</span>
          </div>
          <button
            aria-label="Close"
            onClick={() => setErrorBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-rose-text, #991b1b)',
            }}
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
            background: 'var(--aiims-card-mint-bg, #dcfce7)',
            border: '1px solid var(--aiims-card-mint-border, #bbf7d0)',
            color: 'var(--aiims-card-mint-text, #166534)',
            fontSize: 13,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={16} />
            <span>{successBanner}</span>
          </div>
          <button
            aria-label="Close"
            onClick={() => setSuccessBanner(null)}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--aiims-card-mint-text, #166534)',
            }}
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
                      Delivered to:{' '}
                      <strong>
                        {item.recipientsCount} learner{item.recipientsCount === 1 ? '' : 's'}
                      </strong>{' '}
                      at send time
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
                  {formatDateTime(item.sentAt)}
                </div>
              </div>
            ))
          )}
        </div>
      </Surface>

      {/* Broadcast Announcement Modal */}
      {showModal && (
        <ModalOverlay
          onClose={() => setShowModal(false)}
          label="Broadcast Platform Announcement"
          busy={submitting}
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
                aria-label="Close"
                onClick={() => setShowModal(false)}
                disabled={submitting}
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
              onChange={() => setFormError(null)}
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <InlineAlert message={formError} />
              <div>
                <label
                  htmlFor="admin-notifications-view-field-1"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Announcement Title *
                </label>
                <input
                  id="admin-notifications-view-field-1"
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
                <label
                  htmlFor="admin-notifications-view-field-2"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Target Audience
                </label>
                <select
                  id="admin-notifications-view-field-2"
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
                  <option value="All">All Active Students</option>
                  <option value="Student">Student Accounts</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="admin-notifications-view-field-3"
                  style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}
                >
                  Announcement Message *
                </label>
                <textarea
                  id="admin-notifications-view-field-3"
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
                  disabled={submitting}
                  type="button"
                  variant="secondary"
                  size="sm"
                >
                  Cancel
                </Button>
                {/* Spaces alone are not a title or a message */}
                <Button
                  type="submit"
                  disabled={submitting || !title.trim() || !message.trim()}
                  variant="primary"
                  size="sm"
                >
                  {submitting ? 'Broadcasting...' : 'Broadcast Announcement'}
                </Button>
              </div>
            </form>
          </Surface>
        </ModalOverlay>
      )}
    </div>
  );
};
