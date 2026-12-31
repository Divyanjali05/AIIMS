import React from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Clock,
  History,
  RotateCcw,
  XCircle,
  MinusCircle,
  Wallet,
} from 'lucide-react';
import { FocusSetResultsResponse } from '../../types';
import { Surface } from '../common/Surface';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { formatDateTime } from '../../utils/formatDate';
import { isAwaitingReview, summarizeFocusResults } from '../../utils/focusResults';

interface FocusSetResultsViewProps {
  results: FocusSetResultsResponse;
  onRetakeSet: (setId: string) => void;
  onBackToSets: () => void;
  onBackToHome: () => void;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
}

export const FocusSetResultsView: React.FC<FocusSetResultsViewProps> = ({
  results,
  onRetakeSet,
  onBackToSets,
  onBackToHome,
}) => {
  const { attempt, set, previousAttempts } = results;
  const passed = attempt.score >= set.passingScore;
  // Written answers go to the evaluator queue, so their AI marks are not final yet
  const counts = summarizeFocusResults(attempt.questionResults);
  const scoreIsProvisional = counts.pendingReviewCount > 0;
  const accuracyLabel =
    counts.accuracyPct === null
      ? 'Accuracy: after review'
      : scoreIsProvisional
        ? `Accuracy: ${counts.accuracyPct}% of ${counts.finalisedCount} marked`
        : `Accuracy: ${counts.accuracyPct}%`;

  return (
    <div
      style={{
        maxWidth: '1120px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      {/* Top Actions */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
        }}
      >
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          <Button variant="outline" size="sm" icon={<ArrowLeft size={14} />} onClick={onBackToSets}>
            Back to {set.difficulty} Sets
          </Button>
          <Button variant="secondary" size="sm" onClick={onBackToHome}>
            Focus Home
          </Button>
        </div>

        <Button
          variant="primary"
          size="sm"
          icon={<RotateCcw size={14} />}
          onClick={() => onRetakeSet(set.id)}
        >
          Start New Attempt
        </Button>
      </div>

      {/* Results Hero Banner */}
      <div
        style={{
          borderRadius: '20px',
          padding: '26px 28px',
          background: 'linear-gradient(135deg, #4c1d95 0%, #6d28d9 52%, #7c3aed 100%)',
          color: '#ffffff',
          boxShadow: '0 14px 32px rgba(109, 40, 217, 0.22)',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '18px',
          }}
        >
          <div>
            <div style={{ display: 'flex', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
              <Badge
                variant={passed ? 'success' : scoreIsProvisional ? 'sky' : 'warning'}
                size="sm"
              >
                {passed ? 'Target Met' : scoreIsProvisional ? 'Awaiting Review' : 'Needs Practice'}
              </Badge>
              <span
                style={{
                  padding: '3px 10px',
                  borderRadius: '9999px',
                  backgroundColor: 'rgba(255,255,255,0.18)',
                  fontSize: '11.5px',
                  fontWeight: 700,
                }}
              >
                {set.difficulty} · Attempt #{attempt.attemptNumber}
              </span>
            </div>
            <h1
              style={{
                margin: '0 0 6px',
                fontSize: '26px',
                fontWeight: 800,
                fontFamily: "'Fredoka', sans-serif",
                color: '#ffffff',
              }}
            >
              {set.title} — Evaluation Summary
            </h1>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'rgba(245, 243, 255, 0.9)' }}>
              Your answers are submitted and saved. Review your question-wise breakdown and compare
              against prior attempts below.
            </p>
          </div>

          <div
            style={{
              padding: '16px 22px',
              borderRadius: '16px',
              backgroundColor: 'rgba(15, 23, 42, 0.3)',
              border: '1px solid rgba(255,255,255,0.22)',
              textAlign: 'center',
              minWidth: '160px',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 700,
                textTransform: 'uppercase',
                opacity: 0.85,
              }}
            >
              {scoreIsProvisional ? 'AI Score (provisional)' : 'Final Score'}
            </div>
            <div style={{ fontSize: '34px', fontWeight: 800, lineHeight: 1.15 }}>
              {attempt.score}%
            </div>
            <div style={{ fontSize: '12px', opacity: 0.9 }}>{accuracyLabel}</div>
            {scoreIsProvisional && (
              <div
                style={{ fontSize: '11.5px', opacity: 0.9, marginTop: '4px', maxWidth: '190px' }}
              >
                Written answers are awaiting evaluator review.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Key Metric Summary Grid */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
          gap: '12px',
        }}
      >
        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: '#059669',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <CheckCircle2 size={16} /> CORRECT ANSWERS
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              marginTop: '4px',
            }}
          >
            {counts.correctCount} / {attempt.totalQuestions}
          </div>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: '#dc2626',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <XCircle size={16} /> INCORRECT ANSWERS
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              marginTop: '4px',
            }}
          >
            {counts.incorrectCount}
          </div>
        </Surface>

        {counts.pendingReviewCount > 0 && (
          <Surface variant="bordered" radius="lg" padding="md">
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: 'var(--aiims-primary-text, #4338ca)',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              <Clock size={16} /> AWAITING REVIEW
            </div>
            <div
              style={{
                fontSize: '24px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
                marginTop: '4px',
              }}
            >
              {counts.pendingReviewCount}
            </div>
          </Surface>
        )}

        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: 'var(--aiims-text-muted)',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <MinusCircle size={16} /> UNANSWERED
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              marginTop: '4px',
            }}
          >
            {attempt.unansweredCount}
          </div>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: '#7c3aed',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <Clock size={16} /> TIME CONSUMED
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              marginTop: '4px',
            }}
          >
            {formatDuration(attempt.timeSpentSeconds)}
          </div>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              color: '#d97706',
              fontSize: '12px',
              fontWeight: 700,
            }}
          >
            <Wallet size={16} /> CREDITS CHARGED
          </div>
          <div
            style={{
              fontSize: '24px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
              marginTop: '4px',
            }}
          >
            {attempt.creditsCharged} AC
          </div>
        </Surface>
      </div>

      {/* Previous Attempts Comparison */}
      {previousAttempts && previousAttempts.length > 0 && (
        <Surface variant="bordered" radius="lg" padding="md">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <History size={18} style={{ color: '#7c3aed' }} />
            <h2
              style={{
                margin: 0,
                fontSize: '17px',
                fontWeight: 800,
                color: 'var(--aiims-text-heading)',
              }}
            >
              Previous Attempts Comparison
            </h2>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr
                  style={{
                    textAlign: 'left',
                    borderBottom: '1px solid var(--aiims-border-card)',
                    color: 'var(--aiims-text-muted)',
                  }}
                >
                  <th style={{ padding: '8px' }}>Attempt</th>
                  <th style={{ padding: '8px' }}>Score</th>
                  <th style={{ padding: '8px' }}>Accuracy</th>
                  <th style={{ padding: '8px' }}>Correct / Total</th>
                  <th style={{ padding: '8px' }}>Time</th>
                  <th style={{ padding: '8px' }}>Credits</th>
                  <th style={{ padding: '8px' }}>Submitted</th>
                </tr>
              </thead>
              <tbody>
                {previousAttempts.map((pa) => (
                  <tr
                    key={pa.id}
                    style={{
                      borderBottom: '1px solid var(--aiims-border-card)',
                      backgroundColor:
                        pa.id === attempt.id ? 'rgba(124, 58, 237, 0.06)' : 'transparent',
                    }}
                  >
                    <td style={{ padding: '8px', fontWeight: 700 }}>
                      #{pa.attemptNumber} {pa.id === attempt.id ? '(Current)' : ''}
                    </td>
                    <td style={{ padding: '8px', fontWeight: 800, color: '#7c3aed' }}>
                      {Math.round(pa.score)}%
                    </td>
                    <td style={{ padding: '8px' }}>{Math.round(pa.accuracyPct)}%</td>
                    <td style={{ padding: '8px' }}>
                      {pa.correctCount} / {pa.totalQuestions}
                    </td>
                    <td style={{ padding: '8px' }}>{formatDuration(pa.timeSpentSeconds)}</td>
                    <td style={{ padding: '8px' }}>{pa.creditsCharged} AC</td>
                    <td style={{ padding: '8px', color: 'var(--aiims-text-muted)' }}>
                      {pa.submittedAt ? formatDateTime(pa.submittedAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Surface>
      )}

      {/* Question-Wise Results */}
      <Surface variant="bordered" radius="lg" padding="md">
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px' }}>
          <Award size={18} style={{ color: '#7c3aed' }} />
          <h2
            style={{
              margin: 0,
              fontSize: '17px',
              fontWeight: 800,
              color: 'var(--aiims-text-heading)',
            }}
          >
            Question-Wise Results
          </h2>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {attempt.questionResults.map((qr, idx) => {
            const pendingReview = isAwaitingReview(qr);
            const statusVariant = !qr.isAnswered
              ? 'neutral'
              : pendingReview
                ? 'sky'
                : qr.isCorrect
                  ? 'success'
                  : 'coral';
            const statusLabel = !qr.isAnswered
              ? 'Unanswered'
              : pendingReview
                ? 'Awaiting Review'
                : qr.isCorrect
                  ? 'Correct / Passed'
                  : 'Needs Improvement';

            return (
              <div
                key={qr.setQuestionId || idx}
                style={{
                  padding: '14px 16px',
                  borderRadius: '12px',
                  border: '1px solid var(--aiims-border-card)',
                  backgroundColor: 'var(--aiims-bg-card-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '8px',
                  }}
                >
                  <div
                    style={{
                      fontSize: '14.5px',
                      fontWeight: 800,
                      color: 'var(--aiims-text-heading)',
                    }}
                  >
                    Q{idx + 1}. {qr.title}
                  </div>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                    <Badge variant={statusVariant} size="sm">
                      {statusLabel}
                    </Badge>
                    <Badge variant="purple" size="sm">
                      {qr.score} / {qr.maxScore}
                    </Badge>
                    <span style={{ fontSize: '11.5px', color: 'var(--aiims-text-muted)' }}>
                      {qr.costAC} AC
                    </span>
                  </div>
                </div>

                <div style={{ fontSize: '13px', color: 'var(--aiims-text-secondary)' }}>
                  <strong>Your Answer:</strong>{' '}
                  {qr.isAnswered ? qr.submittedAnswer : 'No response submitted'}
                </div>

                {qr.questionType === 'MCQ' && qr.correctOptionId && (
                  <div style={{ fontSize: '13px', color: '#059669', fontWeight: 700 }}>
                    Correct Answer: {qr.correctOptionId}
                  </div>
                )}

                {(qr.explanation || qr.feedback) && (
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: 'var(--aiims-text-heading)',
                      lineHeight: 1.5,
                    }}
                  >
                    <strong>
                      {qr.questionType === 'MCQ' ? 'Explanation:' : 'Evaluation Feedback:'}
                    </strong>{' '}
                    {qr.explanation || qr.feedback}
                  </div>
                )}

                {qr.rubricFeedback && qr.rubricFeedback.length > 0 && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                    {qr.rubricFeedback.map((rf, rIdx) => (
                      <Badge key={rIdx} variant="neutral" size="sm">
                        {rf.criterion}: {rf.score}/{rf.maxScore}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </Surface>
    </div>
  );
};
