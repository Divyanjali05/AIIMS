import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  Plus,
  RefreshCw,
  Wrench,
  FileText,
  Layers,
  Trash2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { apiClient } from '../../api/client';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';

interface AdminStreamRow {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  description: string;
  category: string;
  isPublished: boolean;
  courses: Array<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    estimatedHours: number;
    isPublished: boolean;
    levels: Array<{
      id: string;
      slug: string;
      title: string;
      difficulty: string;
      questionLinks: Array<{
        questionId: string;
        question: {
          questionId: string;
          title: string;
          topic: string;
          level: string;
          status: string;
        };
      }>;
    }>;
    materials: Array<{
      id: string;
      materialType: string;
      title: string;
      fileFormat: string;
    }>;
    aiToolLinks: Array<{
      toolId: string;
      roleInCourse: string;
      tool: { id: string; name: string; category: string };
    }>;
    quizzes: Array<{ id: string; title: string; questions: Array<{ id: string }> }>;
    assignments: Array<{ id: string; title: string; maxScore: number }>;
  }>;
}

export const AdminClarityCoursesView: React.FC = () => {
  const [streams, setStreams] = useState<AdminStreamRow[]>([]);
  const [selectedStreamId, setSelectedStreamId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Create Stream form
  const [streamSlug, setStreamSlug] = useState('');
  const [streamTitle, setStreamTitle] = useState('');
  const [streamCategory, setStreamCategory] = useState('Artificial Intelligence');
  const [streamTagline, setStreamTagline] = useState('');

  // Add Material form
  const [matCourseId, setMatCourseId] = useState('');
  const [matType, setMatType] = useState<'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO'>('PPT');
  const [matTitle, setMatTitle] = useState('');
  const [matFormat, setMatFormat] = useState('PPTX');
  const [matContent, setMatContent] = useState('');
  const [matUrl, setMatUrl] = useState('');

  // Link AI Tool form
  const [toolCourseId, setToolCourseId] = useState('');
  const [toolIdInput, setToolIdInput] = useState('tool-chatgpt');
  const [toolRoleInput, setToolRoleInput] = useState('Recommended Tool');

  const loadAdminStreams = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiClient.adminListClarityStreams();
      if (res?.success && Array.isArray(res.streams)) {
        setStreams(res.streams);
        const firstStream =
          res.streams.find((s: AdminStreamRow) => s.id === selectedStreamId) || res.streams[0];
        if (firstStream) {
          setSelectedStreamId(firstStream.id);
          if (firstStream.courses[0]) {
            setMatCourseId((prev) => prev || firstStream.courses[0].id);
            setToolCourseId((prev) => prev || firstStream.courses[0].id);
          }
        }
      } else {
        setErrorMsg(res?.error || 'Failed to load Clarity streams.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error loading Clarity courses.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdminStreams();
  }, []);

  const selectedStream = streams.find((s) => s.id === selectedStreamId) || streams[0] || null;
  const activeCourse = selectedStream?.courses[0] || null;

  const handleSaveStream = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminUpsertClarityStream({
        slug: streamSlug.trim().toLowerCase(),
        title: streamTitle.trim(),
        category: streamCategory.trim(),
        tagline: streamTagline.trim(),
        isPublished: true,
      });
      if (res?.success) {
        setSuccessMsg(`Stream "${res.stream.title}" saved in PostgreSQL.`);
        setStreamSlug('');
        setStreamTitle('');
        setStreamTagline('');
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Could not save stream.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save stream.');
    }
  };

  const handleCreateMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourseId = matCourseId || activeCourse?.id;
    if (!targetCourseId) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminCreateClarityMaterial({
        courseId: targetCourseId,
        materialType: matType,
        title: matTitle.trim(),
        fileFormat: matFormat.trim() || 'PDF',
        contentBody: matContent.trim() || null,
        externalUrl: matUrl.trim() || null,
      });
      if (res?.success) {
        setSuccessMsg(`Material "${res.material.title}" added.`);
        setMatTitle('');
        setMatContent('');
        setMatUrl('');
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Could not add material.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add material.');
    }
  };

  const handleLinkTool = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetCourseId = toolCourseId || activeCourse?.id;
    if (!targetCourseId) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiClient.adminLinkCourseAiTool(targetCourseId, {
        toolId: toolIdInput.trim(),
        roleInCourse: toolRoleInput.trim() || 'Recommended Tool',
      });
      if (res?.success) {
        setSuccessMsg(`Linked tool "${toolIdInput}" to course.`);
        await loadAdminStreams();
      } else {
        setErrorMsg(res?.error || 'Failed to link AI tool.');
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to link AI tool.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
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
            }}
          >
            Clarity Course Management
          </h2>
          <p
            style={{ margin: '4px 0 0', fontSize: '13px', color: 'var(--text-secondary, #64748b)' }}
          >
            Manage PostgreSQL Clarity Streams, Courses, Study Materials, Linked AI Tools, Quizzes,
            Assignments, and Level Question mappings.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={loadAdminStreams}
          icon={<RefreshCw size={14} />}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </Button>
      </div>

      {errorMsg && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: '#fee2e2',
            color: '#991b1b',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <AlertCircle size={16} /> {errorMsg}
        </div>
      )}
      {successMsg && (
        <div
          style={{
            padding: '12px 14px',
            borderRadius: '10px',
            backgroundColor: '#dcfce7',
            color: '#166534',
            fontSize: '13px',
            display: 'flex',
            gap: '8px',
            alignItems: 'center',
          }}
        >
          <CheckCircle2 size={16} /> {successMsg}
        </div>
      )}

      {/* Stream Selector Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: '12px',
        }}
      >
        {streams.map((s) => {
          const isSelected = s.id === selectedStream?.id;
          const totalQ = s.courses.reduce(
            (sum, c) => sum + c.levels.reduce((ls, l) => ls + l.questionLinks.length, 0),
            0
          );
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSelectedStreamId(s.id);
                if (s.courses[0]) {
                  setMatCourseId(s.courses[0].id);
                  setToolCourseId(s.courses[0].id);
                }
              }}
              style={{
                textAlign: 'left',
                padding: '14px',
                borderRadius: '12px',
                border: isSelected ? '2px solid #2563eb' : '1px solid var(--border-color, #e2e8f0)',
                backgroundColor: 'var(--surface-primary, #ffffff)',
                cursor: 'pointer',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                }}
              >
                <strong style={{ fontSize: '15px', color: 'var(--text-primary, #0f172a)' }}>
                  {s.title}
                </strong>
                <Badge variant={s.isPublished ? 'success' : 'neutral'} size="sm">
                  {s.isPublished ? 'Published' : 'Draft'}
                </Badge>
              </div>
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary, #64748b)',
                  marginTop: '6px',
                }}
              >
                {s.courses.length} course(s) · {totalQ} mapped questions
              </div>
            </button>
          );
        })}
      </div>

      {/* Selected Course Details */}
      {selectedStream && activeCourse && (
        <Surface variant="bordered" radius="lg" padding="md">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: '8px',
              }}
            >
              <div>
                <Badge variant="sky" size="sm">
                  {selectedStream.title}
                </Badge>
                <h3 style={{ margin: '6px 0 2px', fontSize: '18px', fontWeight: 800 }}>
                  {activeCourse.title}
                </h3>
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--text-secondary, #64748b)' }}>
                {activeCourse.materials.length} materials · {activeCourse.aiToolLinks.length} AI
                tools · {activeCourse.quizzes.length} quizzes · {activeCourse.assignments.length}{' '}
                assignments
              </div>
            </div>

            {/* Level Question Counts */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
                gap: '10px',
              }}
            >
              {activeCourse.levels.map((lvl) => (
                <div
                  key={lvl.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-color, #e2e8f0)',
                    backgroundColor: 'var(--bg-secondary, #f8fafc)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <strong>{lvl.title}</strong>
                    <Badge variant="sky" size="sm">
                      {lvl.questionLinks.length} Qs
                    </Badge>
                  </div>
                  <div
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--text-secondary, #64748b)',
                      marginTop: '4px',
                    }}
                  >
                    Difficulty: {lvl.difficulty}
                  </div>
                </div>
              ))}
            </div>

            {/* Materials & AI Tools Lists */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
                gap: '14px',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: '13px',
                    fontWeight: 700,
                    marginBottom: '8px',
                    display: 'flex',
                    gap: '6px',
                    alignItems: 'center',
                  }}
                >
                  <FileText size={15} /> Published Materials ({activeCourse.materials.length})
                </div>
                {activeCourse.materials.map((m) => (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      marginBottom: '6px',
                      fontSize: '12.5px',
                    }}
                  >
                    <span>
                      [{m.materialType}] {m.title}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.adminDeleteClarityMaterial(m.id);
                        await loadAdminStreams();
                      }}
                      style={{
                        border: 'none',
                        background: 'none',
                        color: '#dc2626',
                        cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <div
                  style={{
                    fontSize: '13px',
                    fontWeight: 700,
                    marginBottom: '8px',
                    display: 'flex',
                    gap: '6px',
                    alignItems: 'center',
                  }}
                >
                  <Wrench size={15} /> Linked AI Tools ({activeCourse.aiToolLinks.length})
                </div>
                {activeCourse.aiToolLinks.map((t) => (
                  <div
                    key={t.toolId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-color, #e2e8f0)',
                      marginBottom: '6px',
                      fontSize: '12.5px',
                    }}
                  >
                    <span>
                      {t.tool.name} ({t.roleInCourse})
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiClient.adminUnlinkCourseAiTool(activeCourse.id, t.toolId);
                        await loadAdminStreams();
                      }}
                      style={{
                        border: 'none',
                        background: 'none',
                        color: '#dc2626',
                        cursor: 'pointer',
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Surface>
      )}

      {/* Admin Authoring Forms */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          gap: '16px',
        }}
      >
        <Surface variant="bordered" radius="lg" padding="md">
          <form
            onSubmit={handleSaveStream}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Layers size={15} /> Create / Update Clarity Stream
            </div>
            <input
              required
              placeholder="Slug (e.g., data-science)"
              value={streamSlug}
              onChange={(e) => setStreamSlug(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <input
              required
              placeholder="Stream Title"
              value={streamTitle}
              onChange={(e) => setStreamTitle(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <input
              placeholder="Category (e.g., Artificial Intelligence)"
              value={streamCategory}
              onChange={(e) => setStreamCategory(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <input
              placeholder="Tagline"
              value={streamTagline}
              onChange={(e) => setStreamTagline(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <Button type="submit" variant="primary" size="sm" icon={<Plus size={14} />}>
              Save Stream
            </Button>
          </form>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <form
            onSubmit={handleCreateMaterial}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <BookOpen size={15} /> Add Course Study Material
            </div>
            <select
              value={matType}
              onChange={(e) =>
                setMatType(e.target.value as 'PPT' | 'DOCUMENT' | 'HARDWARE_SPEC' | 'VIDEO')
              }
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            >
              <option value="PPT">PPT Presentation</option>
              <option value="DOCUMENT">Document (PDF / DOCX)</option>
              <option value="HARDWARE_SPEC">Hardware Specification</option>
              <option value="VIDEO">Summary Video</option>
            </select>
            <input
              required
              placeholder="Material Title"
              value={matTitle}
              onChange={(e) => setMatTitle(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <input
              placeholder="Format (e.g., PPTX, PDF, MP4)"
              value={matFormat}
              onChange={(e) => setMatFormat(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <input
              placeholder="External / Resource URL (optional)"
              value={matUrl}
              onChange={(e) => setMatUrl(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <textarea
              rows={2}
              placeholder="Inline Markdown / Summary Content (optional)"
              value={matContent}
              onChange={(e) => setMatContent(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <Button type="submit" variant="sky" size="sm" icon={<Plus size={14} />}>
              Publish Material
            </Button>
          </form>
        </Surface>

        <Surface variant="bordered" radius="lg" padding="md">
          <form
            onSubmit={handleLinkTool}
            style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
          >
            <div
              style={{
                fontSize: '14px',
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Wrench size={15} /> Link Catalog AI Tool
            </div>
            <input
              required
              placeholder="Tool ID from ai_tools (e.g., tool-chatgpt)"
              value={toolIdInput}
              onChange={(e) => setToolIdInput(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <input
              placeholder="Role in Course"
              value={toolRoleInput}
              onChange={(e) => setToolRoleInput(e.target.value)}
              style={{
                padding: '8px 10px',
                borderRadius: '8px',
                border: '1px solid var(--border-color, #e2e8f0)',
                fontSize: '13px',
              }}
            />
            <Button type="submit" variant="primary" size="sm" icon={<Plus size={14} />}>
              Link Tool to Course
            </Button>
          </form>
        </Surface>
      </div>
    </div>
  );
};
