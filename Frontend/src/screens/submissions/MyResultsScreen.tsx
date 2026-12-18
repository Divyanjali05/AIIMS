import React, { useState, useEffect, useCallback } from 'react';
import {
  Award,
  CheckCircle2,
  RefreshCw,
  ClipboardCheck,
  Bell,
  Compass,
  Target,
  Star,
} from 'lucide-react';
import { useLearner } from '../../context/LearnerContext';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { PageHeader } from '../../components/common/PageHeader';
import { SubmissionItem } from '../../types';
import {
  EvaluatorFeedbackLists,
  extractEvaluatorFeedback,
} from '../../components/clarity/LearnerSubmissionsSection';
import { FormattedText } from '../../components/common/FormattedText';
import { formatDateTime } from '../../utils/formatDate';
import { countByReviewStage, isEvaluated } from '../../utils/submissionStatus';

interface MyResultsScreenProps {
  setActiveTab: (tab: string) => void;
}

export const MyResultsScreen: React.FC<MyResultsScreenProps> = ({ setActiveTab }) => {
  const { state } = useLearner();
  const [submissions, setSubmissions] = useState<SubmissionItem[]>([]);
  const [loading, setLoading] = useState(true);

  const loadEvaluated = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiClient.getMySubmissions();
      if (res && res.success && Array.isArray(res.submissions)) {
        setSubmissions(res.submissions);
      } else {
        setSubmissions([]);
      }
    } catch {
      setSubmissions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadEvaluated();
  }, [loadEvaluated]);

  const evaluatedSubmissions = submissions.filter((sub) => isEvaluated(sub.status));
  const { pending: pendingCount } = countByReviewStage(submissions);

  const evalResult = state?.assessment?.evaluationResult;
  const isAssessmentDone = state?.assessment?.status === 'completed';

  const evalNotifications = (state?.notifications || []).filter((n) => {
    const t = `${n.title || ''} ${n.message || ''}`.toLowerCase();
    return (
      t.includes('evaluat') ||
      t.includes('feedback') ||
      t.includes('score') ||
      t.includes('submission')
    );
  });

  return (
    <div
      style={{
        maxWidth: '1080px',
        margin: '0 auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '20px',
      }}
    >
      <PageHeader
        icon={<Award size={24} />}
        title="My Results & Evaluator Feedback"
        description="Review your finalized evaluation scores, rubric ratings, written evaluator feedback, and Baseline Assessment results."
        action={
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <Button
              variant="secondary"
              size="sm"
              onClick={loadEvaluated}
              icon={<RefreshCw size={14} />}
            >
              Refresh Results
            </Button>
            <Button variant="outline" size="sm" onClick={() => setActiveTab('submissions')}>
              All My Submissions
            </Button>
          </div>
        }
      />

      {/* Baseline Assessment Result Summary */}
      <Surface style={{ padding: '20px' }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                backgroundColor: isAssessmentDone ? '#ecfdf5' : '#eef2ff',
                color: isAssessmentDone ? '#059669' : '#4f46e5',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ClipboardCheck size={20} />
            </div>
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800 }}>Baseline Assessment Outcome</div>
              <div style={{ fontSize: '13px', color: 'var(--aiims-text-secondary, #64748b)' }}>
                {isAssessmentDone
                  ? `Completed${typeof evalResult?.overallScore === 'number' ? ` • Overall Capability Score: ${evalResult.overallScore}/100` : ''}`
                  : 'Not completed yet. Complete the Baseline Assessment to generate your AI profile.'}
              </div>
            </div>
          </div>
          <Button
            size="sm"
            variant={isAssessmentDone ? 'outline' : 'primary'}
            onClick={() => setActiveTab(isAssessmentDone ? 'analysis' : 'assessment')}
          >
            {isAssessmentDone ? 'View Full AI Profile' : 'Take Baseline Assessment'}
          </Button>
        </div>
      </Surface>

      {/* Evaluation Notifications */}
      {evalNotifications.length > 0 && (
        <Surface style={{ padding: '16px 20px' }}>
          <div
            style={{
              fontSize: '13.5px',
              fontWeight: 800,
              marginBottom: '10px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Bell size={15} color="#4f46e5" /> Recent Evaluation Notifications
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {evalNotifications.slice(0, 5).map((n) => (
              <div
                key={n.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: '8px',
                  backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                  border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                  fontSize: '12.5px',
                }}
              >
                <strong>{n.title || 'Evaluation Update'}:</strong> {n.message}
              </div>
            ))}
          </div>
        </Surface>
      )}

      {/* Finalized Evaluator Results List */}
      {loading ? (
        <Surface
          style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}
        >
          Loading your results...
        </Surface>
      ) : evaluatedSubmissions.length === 0 ? (
        <Surface style={{ padding: '40px 24px', textAlign: 'center' }}>
          <Award size={32} color="#94a3b8" style={{ margin: '0 auto 10px' }} />
          <div style={{ fontSize: '15px', fontWeight: 700, marginBottom: '6px' }}>
            {pendingCount > 0
              ? `${pendingCount} ${pendingCount === 1 ? 'submission is' : 'submissions are'} awaiting evaluator review`
              : 'No completed evaluations yet'}
          </div>
          <p style={{ fontSize: '13px', color: '#64748b', margin: '0 0 16px' }}>
            {pendingCount > 0
              ? 'You can track their status in My Submissions. Your final score and evaluator feedback appear here once the review is finished.'
              : 'Once an Evaluator finalizes a Clarity or Focus submission, your score, rubric criteria, and written feedback will appear here.'}
          </p>
          <Button variant="primary" size="sm" onClick={() => setActiveTab('submissions')}>
            View My Submissions
          </Button>
        </Surface>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {evaluatedSubmissions.map((sub) => {
            const fb = extractEvaluatorFeedback(sub);
            const rawMod = String(
              (sub as any).module || (sub.rubricScores as any)?.module || sub.taskId || ''
            );
            const isFocus = rawMod.toLowerCase().includes('focus');
            const rewardAwarded = Boolean(
              (sub as any).rewardAwarded || (sub.rubricScores as any)?.rewardAwarded
            );
            const evalDate =
              sub.reviewedAt || (sub as any).reviewedDate || sub.updatedAt || sub.submittedAt;

            return (
              <Surface key={sub.id} style={{ padding: '20px' }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    flexWrap: 'wrap',
                    gap: '12px',
                    marginBottom: '12px',
                  }}
                >
                  <div>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '8px',
                        flexWrap: 'wrap',
                        marginBottom: '4px',
                      }}
                    >
                      <Badge variant={isFocus ? 'lavender' : 'sky'}>
                        {isFocus ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Target size={11} /> Focus
                          </span>
                        ) : (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Compass size={11} /> Clarity
                          </span>
                        )}
                      </Badge>
                      <Badge variant="success">
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <CheckCircle2 size={11} /> Completed
                        </span>
                      </Badge>
                      {rewardAwarded && (
                        <Badge variant="warning">
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <Star size={11} /> +10 AC High-Score Reward
                          </span>
                        </Badge>
                      )}
                    </div>
                    <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800 }}>
                      {sub.taskTitle || sub.taskId}
                    </h3>
                    <div
                      style={{
                        fontSize: '12px',
                        color: 'var(--aiims-text-secondary, #64748b)',
                        marginTop: '3px',
                      }}
                    >
                      Evaluated {evalDate ? formatDateTime(evalDate) : '—'}
                      {fb.evaluatorName ? ` • Evaluator: ${fb.evaluatorName}` : ''}
                    </div>
                  </div>

                  {fb.scoreSummary && (
                    <div
                      style={{
                        padding: '8px 14px',
                        borderRadius: '10px',
                        backgroundColor: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                        textAlign: 'right',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '10.5px',
                          fontWeight: 800,
                          color: '#065f46',
                          textTransform: 'uppercase',
                        }}
                      >
                        Final Score
                      </div>
                      <div style={{ fontSize: '20px', fontWeight: 800, color: '#047857' }}>
                        {fb.scoreSummary.percentage}%
                      </div>
                    </div>
                  )}
                </div>

                {fb.rubricCriteria.length > 0 && (
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                      gap: '8px',
                      marginBottom: '12px',
                    }}
                  >
                    {fb.rubricCriteria.map((rc) => (
                      <div
                        key={rc.id}
                        style={{
                          padding: '8px 10px',
                          borderRadius: '8px',
                          backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                          border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                          fontSize: '12px',
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>{rc.label}</div>
                        <div style={{ color: '#059669', fontWeight: 800, marginTop: '2px' }}>
                          {rc.score} / {rc.maxScore} ({rc.percentage}%)
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: '10px',
                    backgroundColor: 'var(--aiims-bg-card-subtle, #f8fafc)',
                    border: '1px solid var(--aiims-border-subtle, #e2e8f0)',
                    fontSize: '13px',
                    lineHeight: 1.5,
                  }}
                >
                  <div
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 800,
                      color: '#64748b',
                      marginBottom: '4px',
                      textTransform: 'uppercase',
                    }}
                  >
                    Written Feedback
                  </div>
                  <FormattedText text={fb.writtenFeedback || 'Evaluation finalized.'} />
                </div>
                {(fb.strengths.length > 0 || fb.suggestions.length > 0) && (
                  <div style={{ marginTop: '10px' }}>
                    <EvaluatorFeedbackLists strengths={fb.strengths} suggestions={fb.suggestions} />
                  </div>
                )}
              </Surface>
            );
          })}
        </div>
      )}
    </div>
  );
};
