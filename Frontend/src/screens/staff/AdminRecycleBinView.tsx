import React, { useEffect, useState } from 'react';
import {
  RotateCcw,
  RefreshCw,
  Search,
  Eye,
  X,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Archive,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { RecycleBinEntry } from '../../types';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { ModalOverlay } from '../../components/common/ModalOverlay';
import { formatDateTime } from '../../utils/formatDate';

const ITEM_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'ALL', label: 'All Item Types' },
  { value: 'CLARITY_STREAM', label: 'Clarity Stream' },
  { value: 'STUDY_MATERIAL', label: 'Study Material' },
  { value: 'LINKED_AI_TOOL', label: 'Linked AI Tool' },
  { value: 'CLARITY_ASSIGNMENT', label: 'Clarity Assignment' },
  { value: 'FOCUS_QUESTION_SET', label: 'Focus Practice Set' },
  { value: 'FOCUS_SET_QUESTION', label: 'Focus Set Question' },
  { value: 'QUESTION_BANK_ITEM', label: 'Question Bank Item' },
  { value: 'TASK', label: 'Clarity / Legacy Task' },
];

export const AdminRecycleBinView: React.FC = () => {
  const [items, setItems] = useState<RecycleBinEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [detailEntry, setDetailEntry] = useState<RecycleBinEntry | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadRecycleBin = async (overrideSearch?: string) => {
    setLoading(true);
    setErrorMsg(null);
    const activeSearch = overrideSearch !== undefined ? overrideSearch : appliedSearch;
    try {
      const res = await apiClient.adminListRecycleBin({
        search: activeSearch.trim() || undefined,
        itemType: typeFilter !== 'ALL' ? typeFilter : undefined,
        sortOrder,
      });
      if (res?.success && Array.isArray(res.items)) {
        setItems(res.items);
      } else {
        setErrorMsg(res?.error || 'Failed to load Recycle Bin items.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading Recycle Bin.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRecycleBin();
  }, [typeFilter, sortOrder, appliedSearch]);

  const handleRestore = async (entry: RecycleBinEntry) => {
    setRestoringId(`${entry.itemType}:${entry.id}`);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminRestoreRecycleBinItem({
        itemType: entry.itemType,
        id: entry.id,
      });
      if (res?.success) {
        const conflictMsg =
          res?.restored?.conflictResolutionNote || res?.conflictResolutionNote || '';
        setSuccessMsg(
          `Restored "${entry.itemName}" (${entry.itemTypeLabel}) back to active status.${conflictMsg ? ` ${conflictMsg}` : ''}`
        );
        if (detailEntry?.id === entry.id) {
          setDetailEntry(null);
        }
        await loadRecycleBin();
      } else {
        setErrorMsg(res?.error || `Could not restore "${entry.itemName}".`);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : `Failed to restore "${entry.itemName}".`);
    } finally {
      setRestoringId(null);
    }
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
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
              margin: 0,
              fontSize: '22px',
              fontWeight: 800,
              color: 'var(--text-primary, #0f172a)',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <Archive size={22} /> Permanent Recycle Bin
          </h2>
          <p
            style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary, #64748b)' }}
          >
            Soft-deleted Clarity Streams, Materials, AI Tools, Focus Sets, Questions, and Tasks are
            stored here safely for lifetime recovery.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => loadRecycleBin()}
          icon={<RefreshCw size={14} />}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </Button>
      </div>

      {/* Lifetime Retention Policy Banner */}
      <div
        style={{
          padding: '12px 16px',
          borderRadius: '10px',
          backgroundColor: 'rgba(14, 165, 233, 0.08)',
          border: '1px solid rgba(14, 165, 233, 0.28)',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          fontSize: '13px',
          color: 'var(--text-primary, #0f172a)',
        }}
      >
        <ShieldCheck
          size={18}
          style={{ color: 'var(--aiims-token-sky-accent, #0284c7)', flexShrink: 0 }}
        />
        <div>
          <strong>Lifetime Data Retention Enabled:</strong> Records and uploaded files moved to the
          Recycle Bin never expire automatically and remain restorable indefinitely with original
          relationships preserved.
        </div>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-rose-bg, #fee2e2)',
            color: 'var(--aiims-card-rose-text, #991b1b)',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <AlertCircle size={16} /> <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: 'var(--aiims-card-mint-bg, #dcfce7)',
            color: 'var(--aiims-card-mint-text, #166534)',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <CheckCircle2 size={16} /> <span>{successMsg}</span>
        </div>
      )}

      {/* Search & Filter Controls */}
      <Surface variant="bordered" radius="lg" padding="md">
        <form
          onSubmit={handleSearchSubmit}
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: '10px',
            alignItems: 'center',
          }}
        >
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: '220px' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: '11px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-secondary, #64748b)',
              }}
            />
            <input
              aria-label="Search deleted items, location, or admin email..."
              type="text"
              placeholder="Search deleted items, location, or admin email..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px 8px 32px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #cbd5e1)',
                fontSize: '13px',
                backgroundColor: 'var(--surface-primary, #ffffff)',
                color: 'var(--text-primary, #0f172a)',
              }}
            />
          </div>

          <Button type="submit" variant="primary" size="sm" icon={<Search size={13} />}>
            Search
          </Button>

          {appliedSearch && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchInput('');
                setAppliedSearch('');
              }}
            >
              Clear
            </Button>
          )}

          <select
            aria-label="Filter by Item Type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border-color, #cbd5e1)',
              fontSize: '13px',
              backgroundColor: 'var(--surface-primary, #ffffff)',
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            {ITEM_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort by Deletion Date"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value === 'asc' ? 'asc' : 'desc')}
            style={{
              padding: '8px 10px',
              borderRadius: '8px',
              border: '1px solid var(--border-color, #cbd5e1)',
              fontSize: '13px',
              backgroundColor: 'var(--surface-primary, #ffffff)',
              color: 'var(--text-primary, #0f172a)',
            }}
          >
            <option value="desc">Deletion Date: Newest First</option>
            <option value="asc">Deletion Date: Oldest First</option>
          </select>
        </form>
      </Surface>

      {/* Recycled Items Table */}
      <Surface variant="bordered" radius="lg" padding="md">
        {loading && items.length === 0 ? (
          <div
            style={{
              padding: '32px',
              textAlign: 'center',
              color: 'var(--text-secondary, #64748b)',
              fontSize: '13.5px',
            }}
          >
            Loading Recycle Bin items...
          </div>
        ) : items.length === 0 ? (
          <div
            style={{
              padding: '36px 20px',
              textAlign: 'center',
              color: 'var(--text-secondary, #64748b)',
              fontSize: '13.5px',
            }}
          >
            <strong>Recycle Bin is empty</strong>
            <div style={{ marginTop: '6px', fontSize: '12.5px' }}>
              No soft-deleted records matched your active search or type filter.
            </div>
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                fontSize: '13px',
              }}
            >
              <thead>
                <tr
                  style={{
                    borderBottom: '1px solid var(--border-color, #e2e8f0)',
                    textAlign: 'left',
                    color: 'var(--text-secondary, #64748b)',
                    fontSize: '12px',
                  }}
                >
                  <th style={{ padding: '10px 8px' }}>Item Name</th>
                  <th style={{ padding: '10px 8px' }}>Item Type</th>
                  <th style={{ padding: '10px 8px' }}>Original Location</th>
                  <th style={{ padding: '10px 8px' }}>Deleted By</th>
                  <th style={{ padding: '10px 8px' }}>Deletion Date</th>
                  <th style={{ padding: '10px 8px' }}>Current Status</th>
                  <th style={{ padding: '10px 8px', textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((entry) => {
                  const key = `${entry.itemType}:${entry.id}`;
                  const isRestoring = restoringId === key;
                  return (
                    <tr
                      key={key}
                      style={{
                        borderBottom: '1px solid var(--border-color, #f1f5f9)',
                        verticalAlign: 'middle',
                      }}
                    >
                      <td style={{ padding: '10px 8px', maxWidth: '280px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary, #0f172a)' }}>
                          {entry.itemName}
                        </div>
                        {entry.relatedSummary && (
                          <div
                            style={{
                              fontSize: '11.5px',
                              color: 'var(--text-secondary, #64748b)',
                              marginTop: '2px',
                            }}
                          >
                            {entry.relatedSummary}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>
                        <Badge variant="sky" size="sm">
                          {entry.itemTypeLabel}
                        </Badge>
                      </td>
                      <td
                        style={{
                          padding: '10px 8px',
                          color: 'var(--text-secondary, #475569)',
                          maxWidth: '240px',
                        }}
                      >
                        {entry.originalLocation}
                      </td>
                      <td style={{ padding: '10px 8px', color: 'var(--text-secondary, #475569)' }}>
                        {entry.deletedBy}
                      </td>
                      <td
                        style={{
                          padding: '10px 8px',
                          whiteSpace: 'nowrap',
                          color: 'var(--text-secondary, #475569)',
                        }}
                      >
                        {formatDateTime(entry.deletedAt)}
                      </td>
                      <td style={{ padding: '10px 8px', whiteSpace: 'nowrap' }}>
                        <Badge variant="warning" size="sm">
                          In Recycle Bin
                        </Badge>
                      </td>
                      <td
                        style={{
                          padding: '10px 8px',
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        <div style={{ display: 'inline-flex', gap: '6px' }}>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setDetailEntry(entry)}
                            icon={<Eye size={13} />}
                          >
                            View Details
                          </Button>
                          <Button
                            type="button"
                            variant="primary"
                            size="sm"
                            disabled={isRestoring}
                            onClick={() => handleRestore(entry)}
                            icon={<RotateCcw size={13} />}
                          >
                            {isRestoring ? 'Restoring...' : 'Restore'}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Surface>

      {/* Item Inspection Modal */}
      {detailEntry && (
        <ModalOverlay
          onClose={() => setDetailEntry(null)}
          label={detailEntry.itemName}
          zIndex={1000}
        >
          <div
            style={{
              backgroundColor: 'var(--surface-primary, #ffffff)',
              borderRadius: '14px',
              border: '1px solid var(--border-color, #e2e8f0)',
              width: '100%',
              maxWidth: '640px',
              maxHeight: '85vh',
              overflowY: 'auto',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '12px',
              }}
            >
              <div>
                <Badge variant="sky" size="sm">
                  {detailEntry.itemTypeLabel}
                </Badge>
                <h3
                  style={{
                    margin: '6px 0 2px',
                    fontSize: '18px',
                    fontWeight: 800,
                    color: 'var(--text-primary, #0f172a)',
                  }}
                >
                  {detailEntry.itemName}
                </h3>
                <div style={{ fontSize: '12px', color: 'var(--text-secondary, #64748b)' }}>
                  Original Location: {detailEntry.originalLocation}
                </div>
              </div>
              <button
                type="button"
                aria-label="Close details"
                onClick={() => setDetailEntry(null)}
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  color: 'var(--text-secondary, #64748b)',
                }}
              >
                <X size={18} />
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                gap: '10px',
                padding: '12px',
                borderRadius: '10px',
                backgroundColor: 'var(--surface-secondary, #f8fafc)',
                fontSize: '12.5px',
              }}
            >
              <div>
                <strong>Deleted By:</strong> {detailEntry.deletedBy}
              </div>
              <div>
                <strong>Deleted At:</strong> {formatDateTime(detailEntry.deletedAt)}
              </div>
              <div>
                <strong>Previous Status:</strong> {detailEntry.originalStatus}
              </div>
              <div>
                <strong>Retention:</strong> Lifetime (Never Expires)
              </div>
            </div>

            {detailEntry.deletionReason && (
              <div style={{ fontSize: '12.5px' }}>
                <strong>Deletion Note:</strong> {detailEntry.deletionReason}
              </div>
            )}

            <div>
              <strong style={{ fontSize: '12.5px', display: 'block', marginBottom: '6px' }}>
                Preserved Metadata
              </strong>
              <pre
                style={{
                  margin: 0,
                  padding: '12px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--surface-secondary, #f8fafc)',
                  border: '1px solid var(--border-color, #e2e8f0)',
                  fontSize: '12px',
                  overflowX: 'auto',
                }}
              >
                {JSON.stringify(detailEntry.details, null, 2)}
              </pre>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <Button variant="secondary" size="sm" onClick={() => setDetailEntry(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={restoringId === `${detailEntry.itemType}:${detailEntry.id}`}
                onClick={() => handleRestore(detailEntry)}
                icon={<RotateCcw size={13} />}
              >
                Restore Item
              </Button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
};
