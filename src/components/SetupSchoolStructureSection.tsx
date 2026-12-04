import ClassBehaviorOptionsEditor from './ClassBehaviorOptionsEditor'
import { useEffect, useMemo, useState } from 'react'
import { CLASSES, DIVISIONS, CLASS_DIVISION } from './dashboardData'
import { matchesClassAssignmentFilter } from '../utils/instructionalGroupUtils'

type SchoolClass = {
  id: string
  name: string
  grade: string
  teacher: string
  divisionKey: string
}

type SchoolDivision = {
  label: string
  shortLabel: string
}

export default function SetupSchoolStructureSection({
  S,
  canManageClassBehaviors = false,
  students = [],
  studentClassOverrides = {},
  onSaveAssignment = null as ((studentId: number, classId: string, divisionKey: string) => Promise<boolean>) | null,
  onSaveAssignmentBatch = null as ((batch: Array<{ studentId: number; classId: string; divisionKey: string }>) => Promise<boolean>) | null,
  additionalClassIdsByStudent = {} as Record<number, string[]>,
  onAddStudentToClass = null as ((studentId: number, classId: string, className: string) => Promise<boolean>) | null,
  onRemoveStudentFromClass = null as ((studentId: number, classId: string) => Promise<boolean>) | null,
  onBulkAddStudentsToClass = null as ((studentIds: number[], classId: string, className: string) => Promise<boolean>) | null,
  persistedClasses = [] as Array<{ id: string; name: string; grade: string; teacher: string; division_key: string }>,
  onSaveClass = null as ((cls: { id: string; name: string; grade: string; teacher: string; divisionKey: string }) => Promise<boolean>) | null,
  instructionalGroups = [] as Array<{ id: string; name: string; period_id: string; status?: string }>,
  instructionalGroupMemberships = [] as Array<{ group_id: string; student_id: number }>,
}) {
  const [schoolClasses, setSchoolClasses] = useState<SchoolClass[]>(() =>
    CLASSES.map(cls => ({
      ...cls,
      divisionKey: CLASS_DIVISION[cls.id] || Object.keys(DIVISIONS)[0] || 'yeshiva_ketana',
    }))
  )
  const [schoolDivisions, setSchoolDivisions] = useState<Record<string, SchoolDivision>>(() =>
    Object.fromEntries(
      Object.entries(DIVISIONS).map(([key, value]) => [key, { ...value }])
    )
  )
  const [showClassEditor, setShowClassEditor] = useState(false)
  const [showDivisionEditor, setShowDivisionEditor] = useState(false)
  const [classForm, setClassForm] = useState({
    name: '',
    grade: '',
    teacher: '',
    divisionKey: Object.keys(DIVISIONS)[0] || 'yeshiva_ketana',
  })
  const [divisionForm, setDivisionForm] = useState({
    key: '',
    label: '',
    shortLabel: '',
  })
  const [editingClassId, setEditingClassId] = useState<string | null>(null)
  const [editingDivisionKey, setEditingDivisionKey] = useState<string | null>(null)

  useEffect(() => {
    CLASSES.splice(0, CLASSES.length, ...schoolClasses.map(cls => ({
      id: cls.id,
      name: cls.name,
      grade: cls.grade,
      teacher: cls.teacher,
      divisionKey: cls.divisionKey,
    })))

    Object.keys(DIVISIONS).forEach(key => delete DIVISIONS[key])
    Object.entries(schoolDivisions).forEach(([key, value]) => {
      DIVISIONS[key] = { ...(value as SchoolDivision) }
    })

    Object.keys(CLASS_DIVISION).forEach(key => delete CLASS_DIVISION[key])
    schoolClasses.forEach(cls => {
      const divisionKey = cls.divisionKey || Object.keys(schoolDivisions)[0] || 'yeshiva_ketana'
      CLASS_DIVISION[cls.id] = divisionKey
    })
  }, [schoolClasses, schoolDivisions])

  // Merge classes persisted in Supabase in (survives refresh/logout/another device)
  useEffect(() => {
    if (!persistedClasses.length) return
    setSchoolClasses(previous => {
      const byId = new Map(previous.map(cls => [cls.id, cls]))
      persistedClasses.forEach(row => {
        byId.set(row.id, { id: row.id, name: row.name, grade: row.grade, teacher: row.teacher, divisionKey: row.division_key })
      })
      return Array.from(byId.values())
    })
  }, [persistedClasses])

  const defaultDivisionKey = Object.keys(schoolDivisions)[0] || 'yeshiva_ketana'

  const [studentClassMap, setStudentClassMap] = useState<Record<number, string>>({})
  const [selectedStudents, setSelectedStudents] = useState<Set<number>>(new Set())
  const [moveToClass, setMoveToClass] = useState('')
  const [addToClass, setAddToClass] = useState('')
  const [rosterAddStudentId, setRosterAddStudentId] = useState('')
  const [studentSearch, setStudentSearch] = useState('')
  const [classSearch, setClassSearch] = useState('')
  const [savingClass, setSavingClass] = useState(false)
  const [classSaveError, setClassSaveError] = useState('')
  const [classViewFilter, setClassViewFilter] = useState('all')
  const [assignmentError, setAssignmentError] = useState('')

  useEffect(() => {
    const next: Record<number, string> = {}
    Object.entries((studentClassOverrides || {}) as Record<string, { classId: string }>).forEach(([id, { classId }]) => {
      next[Number(id)] = classId
    })
    setStudentClassMap(next)
  }, [studentClassOverrides])

  const activeClassStudents = useMemo(
    () => students.filter(student => student.is_active !== false && !student.archived_at),
    [students],
  )
  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase()
    return activeClassStudents.filter(s => {
      const classId = studentClassMap[s.id] || ''
      if (classViewFilter.startsWith('roster:')) {
        const selectedClassId = classViewFilter.slice('roster:'.length)
        if (classId !== selectedClassId && !(additionalClassIdsByStudent[s.id] ?? []).includes(selectedClassId)) return false
      } else if (!matchesClassAssignmentFilter(s.id, classId, classViewFilter, instructionalGroupMemberships)) {
        return false
      }
      if (q && !s.name.toLowerCase().includes(q)) return false
      return true
    })
  }, [activeClassStudents, studentClassMap, studentSearch, classViewFilter, instructionalGroupMemberships, additionalClassIdsByStudent])

  function toggleStudent(id: number) {
    setSelectedStudents(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  function selectAll() {
    setSelectedStudents(new Set(filteredStudents.map(s => s.id)))
  }

  async function moveSelected() {
    if (!moveToClass || selectedStudents.size === 0) return
    const targetClass = schoolClasses.find(c => c.id === moveToClass)
    const divisionKey = targetClass?.divisionKey || CLASS_DIVISION[moveToClass] || ''
    const batch = Array.from(selectedStudents).map(studentId => ({ studentId, classId: moveToClass, divisionKey }))
    setAssignmentError('')
    const saved = onSaveAssignmentBatch ? await onSaveAssignmentBatch(batch) : false
    if (!saved) {
      setAssignmentError('Unable to save student class assignments.')
      return
    }
    setStudentClassMap(prev => {
      const next = { ...prev }
      batch.forEach(({ studentId, classId }) => { next[studentId] = classId })
      return next
    })
    setSelectedStudents(new Set())
    setMoveToClass('')
  }

  function addSelectedToClass() {
    if (!addToClass || selectedStudents.size === 0 || !onBulkAddStudentsToClass) return
    const targetClass = schoolClasses.find(c => c.id === addToClass)
    onBulkAddStudentsToClass(Array.from(selectedStudents), addToClass, targetClass?.name || addToClass)
    setSelectedStudents(new Set())
    setAddToClass('')
  }

  const resetClassForm = () => {
    setClassSaveError('')
    setClassForm({
      name: '',
      grade: '',
      teacher: '',
      divisionKey: defaultDivisionKey,
    })
    setEditingClassId(null)
    setShowClassEditor(true)
  }

  const startEditClass = (cls: SchoolClass) => {
    setClassSaveError('')
    setEditingClassId(cls.id)
    setClassForm({
      name: cls.name,
      grade: cls.grade || '',
      teacher: cls.teacher || '',
      divisionKey: cls.divisionKey || defaultDivisionKey,
    })
    setShowClassEditor(true)
  }

  const handleSaveClass = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const name = classForm.name.trim()
    const grade = classForm.grade.trim()
    const teacher = classForm.teacher.trim()
    const divisionKey = classForm.divisionKey || defaultDivisionKey

    if (!name || savingClass) return

    const classId = editingClassId || `class-${crypto.randomUUID()}`
    const savedClass = { id: classId, name, grade, teacher, divisionKey }
    setClassSaveError('')
    if (onSaveClass) {
      setSavingClass(true)
      try {
        if (!await onSaveClass(savedClass)) {
          setClassSaveError('Unable to save this class. Please try again.')
          return
        }
      } catch {
        setClassSaveError('Unable to save this class. Please try again.')
        return
      } finally {
        setSavingClass(false)
      }
    }

    if (editingClassId) {
      setSchoolClasses(previous =>
        previous.map(item =>
          item.id === editingClassId
            ? { ...item, name, grade, teacher, divisionKey }
            : item
        )
      )
    } else {
      setSchoolClasses(previous => previous.some(item => item.id === classId)
        ? previous.map(item => item.id === classId ? savedClass : item)
        : [...previous, savedClass])
    }

    setShowClassEditor(false)
    setEditingClassId(null)
    setClassForm({
      name: '',
      grade: '',
      teacher: '',
      divisionKey: defaultDivisionKey,
    })
  }

  const resetDivisionForm = () => {
    setDivisionForm({ key: '', label: '', shortLabel: '' })
    setEditingDivisionKey(null)
    setShowDivisionEditor(true)
  }

  const startEditDivision = (key: string, value: SchoolDivision) => {
    setEditingDivisionKey(key)
    setDivisionForm({ key, label: value.label, shortLabel: value.shortLabel })
    setShowDivisionEditor(true)
  }

  const handleSaveDivision = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const label = divisionForm.label.trim()
    const shortLabel = divisionForm.shortLabel.trim()
    const key = divisionForm.key
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')

    if (!key || !label || !shortLabel) return

    setSchoolDivisions(previous => {
      const next = { ...previous }
      if (editingDivisionKey && editingDivisionKey !== key) {
        delete next[editingDivisionKey]
      }
      next[key] = { label, shortLabel }
      return next
    })

    if (editingDivisionKey && editingDivisionKey !== key) {
      setSchoolClasses(previous =>
        previous.map(item =>
          item.divisionKey === editingDivisionKey
            ? { ...item, divisionKey: key }
            : item
        )
      )
    }

    setShowDivisionEditor(false)
    setEditingDivisionKey(null)
    setDivisionForm({ key: '', label: '', shortLabel: '' })
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#223046' }}>Classes & Divisions</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Add, edit, and keep the structure that drives grouping, reporting, and access.</div>
          </div>
          <button
            onClick={resetClassForm}
            style={{ border: '1px solid #dbe7f1', background: '#ffffff', color: '#31506f', borderRadius: 999, padding: '8px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            + Add Class
          </button>
        </div>

        {showClassEditor && (
          <form onSubmit={handleSaveClass} style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid #e2e8f0', borderRadius: 12, marginBottom: 10, background: '#f8fafc' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#223046' }}>{editingClassId ? 'Edit Class' : 'Add Class'}</div>
            <input
              value={classForm.name}
              onChange={event => setClassForm(previous => ({ ...previous, name: event.target.value }))}
              placeholder="Class name"
              spellCheck
              lang="en"
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            />
            <input
              value={classForm.grade}
              onChange={event => setClassForm(previous => ({ ...previous, grade: event.target.value }))}
              placeholder="Grade (optional)"
              spellCheck
              lang="en"
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            />
            <input
              value={classForm.teacher}
              onChange={event => setClassForm(previous => ({ ...previous, teacher: event.target.value }))}
              placeholder="Teacher"
              spellCheck
              lang="en"
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            />
            <select
              value={classForm.divisionKey}
              onChange={event => setClassForm(previous => ({ ...previous, divisionKey: event.target.value }))}
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            >
              {Object.entries(schoolDivisions).map(([key, value]) => (
                <option key={key} value={key}>{value.label}</option>
              ))}
            </select>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" disabled={savingClass || !classForm.name.trim()} style={{ ...S.btn('primary'), padding: '8px 12px', fontSize: 12 }}>{savingClass ? 'Saving…' : editingClassId ? 'Save Class' : 'Create Class'}</button>
              {classSaveError && <span role="alert" style={{ color: '#9f1239', fontSize: 12 }}>{classSaveError}</span>}
              <button type="button" onClick={() => setShowClassEditor(false)} style={{ ...S.btn('ghost'), padding: '8px 12px', fontSize: 12 }}>Cancel</button>
            </div>
          </form>
        )}

        {canManageClassBehaviors && showClassEditor && editingClassId && (
          <ClassBehaviorOptionsEditor key={editingClassId} classId={editingClassId} cardStyle={S.card} buttonStyle={S.btn('ghost')} />
        )}

        <input aria-label="Search classes" placeholder="Search by class, grade, or teacher" value={classSearch} onChange={event => setClassSearch(event.target.value)} style={{ boxSizing: 'border-box', width: '100%', padding: '8px 10px', marginBottom: 10, border: '1px solid #dbe4ef', borderRadius: 8 }} />
        <div style={{ display: 'grid', gap: 8 }}>
          {schoolClasses.filter(cls => `${cls.name} ${cls.grade} ${cls.teacher}`.toLowerCase().includes(classSearch.trim().toLowerCase())).map(cls => (
            <div key={cls.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff' }}>
              <div>
                <div style={{ fontWeight: 800, color: '#223046', fontSize: 13 }}>{cls.name}</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{cls.grade && cls.grade !== cls.name ? `${cls.grade}${cls.teacher ? ' · ' : ''}` : ''}{cls.teacher || (cls.grade ? '' : 'Grade pending')}</div>
                <div style={{ fontSize: 11, color: '#4f6687', marginTop: 4 }}>{schoolDivisions[cls.divisionKey]?.label || 'Division pending'} · {activeClassStudents.filter(student => studentClassMap[student.id] === cls.id || (additionalClassIdsByStudent[student.id] || []).includes(cls.id)).length} active students</div>
              </div>
              <button onClick={() => {
                setClassViewFilter(`roster:${cls.id}`)
                setStudentSearch('')
                setSelectedStudents(new Set())
                setAddToClass(cls.id)
                document.getElementById('student-class-assignments')?.scrollIntoView({ block: 'start' })
              }} style={S.btn('ghost')}>Manage Students</button>
              <button onClick={() => startEditClass(cls)} style={{ border: '1px solid #dbe7f1', background: '#f8fbff', color: '#31506f', borderRadius: 8, padding: '7px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Edit
              </button>
            </div>
          ))}
        </div>
      </div>

      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 900, color: '#223046' }}>Divisions</div>
            <div style={{ fontSize: 12, color: '#64748b', marginTop: 4 }}>Adjust the division labels and short codes used across the dashboard.</div>
          </div>
          <button
            onClick={resetDivisionForm}
            style={{ border: '1px solid #dbe7f1', background: '#ffffff', color: '#31506f', borderRadius: 999, padding: '8px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            + Add Division
          </button>
        </div>

        {showDivisionEditor && (
          <form onSubmit={handleSaveDivision} style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid #e2e8f0', borderRadius: 12, marginBottom: 10, background: '#f8fafc' }}>
            <div style={{ fontSize: 12, fontWeight: 800, color: '#223046' }}>{editingDivisionKey ? 'Edit Division' : 'Add Division'}</div>
            <input
              value={divisionForm.key}
              onChange={event => setDivisionForm(previous => ({ ...previous, key: event.target.value }))}
              placeholder="Internal key (example: yeshiva_ketana)"
              spellCheck
              lang="en"
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            />
            <input
              value={divisionForm.label}
              onChange={event => setDivisionForm(previous => ({ ...previous, label: event.target.value }))}
              placeholder="Display label"
              spellCheck
              lang="en"
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            />
            <input
              value={divisionForm.shortLabel}
              onChange={event => setDivisionForm(previous => ({ ...previous, shortLabel: event.target.value }))}
              placeholder="Short label"
              spellCheck
              lang="en"
              style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed' }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" style={{ ...S.btn('primary'), padding: '8px 12px', fontSize: 12 }}>{editingDivisionKey ? 'Save Division' : 'Create Division'}</button>
              <button type="button" onClick={() => setShowDivisionEditor(false)} style={{ ...S.btn('ghost'), padding: '8px 12px', fontSize: 12 }}>Cancel</button>
            </div>
          </form>
        )}

        <div style={{ display: 'grid', gap: 8 }}>
          {Object.entries(schoolDivisions || {}).map(([key, value]) => (
            <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, padding: '10px 12px', border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff' }}>
              <div>
                <div style={{ fontWeight: 800, color: '#223046', fontSize: 13 }}>{value.label}</div>
                <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>{value.shortLabel} · {key}</div>
              </div>
              <button onClick={() => startEditDivision(key, value)} style={{ border: '1px solid #dbe7f1', background: '#f8fbff', color: '#31506f', borderRadius: 8, padding: '7px 10px', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                Edit
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Student Assignment Panel */}
      {(students.length > 0 || classViewFilter.startsWith('roster:')) && (
        <div style={S.card}>
          <div id="student-class-assignments" style={{ fontSize: 17, fontWeight: 900, color: '#223046', marginBottom: 6 }}>Student Class Assignments</div>
          <div style={{ fontSize: 12, color: '#64748b', marginBottom: 14 }}>
            The dropdown on each row switches a student's primary/homeroom class. Period-based Math, Reading, and other instructional groups are managed in Periods & Instructional Groups; this view filter includes those persisted memberships.
          </div>

          <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
            <input
              value={studentSearch}
              onChange={e => setStudentSearch(e.target.value)}
              placeholder="Search student..."
              spellCheck={false}
              style={{ flex: '1 1 180px', padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed', fontSize: 12 }}
            />
            <select value={classViewFilter} onChange={e => setClassViewFilter(e.target.value)} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #dce4ed', fontSize: 12 }}>
              <option value="all">All classes</option>
              <optgroup label="Homerooms">
                {schoolClasses.map(c => <option key={c.id} value={`roster:${c.id}`}>{c.name} roster</option>)}
                {schoolClasses.map(c => <option key={c.id} value={`homeroom:${c.id}`}>{c.name}</option>)}
              </optgroup>
              <optgroup label="Instructional Groups">
                {instructionalGroups.filter(group => group.status !== 'archived').map(group => <option key={group.id} value={`group:${group.id}`}>{group.name}</option>)}
              </optgroup>
            </select>
          </div>

          {classViewFilter.startsWith('roster:') && onBulkAddStudentsToClass && (() => {
          const rosterClassId = classViewFilter.slice('roster:'.length)
          const rosterClass = schoolClasses.find(c => c.id === rosterClassId)
          const candidates = activeClassStudents
            .filter(s => (studentClassMap[s.id] || '') !== rosterClassId && !(additionalClassIdsByStudent[s.id] ?? []).includes(rosterClassId))
            .sort((a, b) => a.name.localeCompare(b.name))
          return (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', padding: 10, borderRadius: 8, background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#223046' }}>Add a student to {rosterClass?.name || 'this class'}</span>
              <select value={rosterAddStudentId} onChange={e => setRosterAddStudentId(e.target.value)} style={{ flex: '1 1 200px', padding: '7px 10px', borderRadius: 7, border: '1px solid #dce4ed', fontSize: 12 }}>
                <option value="">Choose a student…</option>
                {candidates.map(s => <option key={s.id} value={String(s.id)}>{s.name}</option>)}
              </select>
              <button
                disabled={!rosterAddStudentId}
                onClick={() => {
                  onBulkAddStudentsToClass([Number(rosterAddStudentId)], rosterClassId, rosterClass?.name || rosterClassId)
                  setRosterAddStudentId('')
                }}
                style={{ padding: '7px 14px', borderRadius: 7, border: 'none', background: rosterAddStudentId ? '#1d4ed8' : '#cbd5e1', color: '#fff', fontSize: 12, fontWeight: 800, cursor: rosterAddStudentId ? 'pointer' : 'not-allowed' }}
              >
                Add to class
              </button>
            </div>
          )
        })()}

          {selectedStudents.size > 0 && (
            <div style={{ display: 'grid', gap: 8, marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '8px 12px', background: '#eff6ff', borderRadius: 8, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 12, fontWeight: 800, color: '#1d4ed8' }}>{selectedStudents.size} student{selectedStudents.size === 1 ? '' : 's'} selected</span>
                <button onClick={() => setSelectedStudents(new Set())} style={{ padding: '5px 10px', borderRadius: 7, border: '1px solid #bfdbfe', background: '#fff', color: '#64748b', fontSize: 11, cursor: 'pointer' }}>Clear selection</button>
              </div>

              <div style={{ padding: '10px 12px', border: '1px solid #dbe4ed', borderRadius: 10, background: '#fff' }}>
                <div style={{ fontSize: 11.5, fontWeight: 800, color: '#334155', marginBottom: 2 }}>Switch homeroom class</div>
                <div style={{ fontSize: 10.5, color: '#94a3b8', marginBottom: 8 }}>Replaces each selected student's primary/homeroom class.</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <select value={moveToClass} onChange={e => setMoveToClass(e.target.value)} style={{ flex: '1 1 160px', padding: '7px 10px', borderRadius: 7, border: '1px solid #bfdbfe', fontSize: 12 }}>
                    <option value="">Choose a class...</option>
                    {schoolClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                  <button onClick={moveSelected} disabled={!moveToClass} style={{ padding: '7px 14px', borderRadius: 7, border: 'none', background: moveToClass ? '#1d4ed8' : '#e2e8f0', color: moveToClass ? '#fff' : '#94a3b8', fontSize: 12, fontWeight: 700, cursor: moveToClass ? 'pointer' : 'default' }}>Switch Homeroom</button>
                </div>
              </div>

              {onBulkAddStudentsToClass && (
                <div style={{ padding: '10px 12px', border: '1px solid #bbf7d0', borderRadius: 10, background: '#f0fdf4' }}>
                  <div style={{ fontSize: 11.5, fontWeight: 800, color: '#166534', marginBottom: 2 }}>+ Add to another class</div>
                  <div style={{ fontSize: 10.5, color: '#4d7c62', marginBottom: 8 }}>Adds an additional class on top of each student's homeroom and any other classes — nothing is removed.</div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <select value={addToClass} onChange={e => setAddToClass(e.target.value)} style={{ flex: '1 1 160px', padding: '7px 10px', borderRadius: 7, border: '1px solid #bbf7d0', fontSize: 12 }}>
                      <option value="">Choose a class...</option>
                      {schoolClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <button onClick={addSelectedToClass} disabled={!addToClass} style={{ padding: '7px 14px', borderRadius: 7, border: 'none', background: addToClass ? '#16a34a' : '#e2e8f0', color: addToClass ? '#fff' : '#94a3b8', fontSize: 12, fontWeight: 700, cursor: addToClass ? 'pointer' : 'default' }}>+ Add to Class (keep existing)</button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={selectAll} style={{ padding: '6px 12px', borderRadius: 7, border: '1px solid #dce4ed', background: '#f8fafc', color: '#475569', fontSize: 11, cursor: 'pointer', fontWeight: 700 }}>Select All</button>
            {selectedStudents.size > 0
              ? <span style={{ fontSize: 11, color: '#64748b' }}>{selectedStudents.size} of {filteredStudents.length} selected</span>
              : <span style={{ fontSize: 11, color: '#94a3b8' }}>Check students below to switch their homeroom or add them to another class.</span>}
          </div>

          {assignmentError && <div style={{ color: '#9f1239', fontSize: 11, fontWeight: 700, marginBottom: 8 }}>{assignmentError}</div>}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 6, maxHeight: 400, overflowY: 'auto' }}>
            {filteredStudents.map(student => {
              const classId = studentClassMap[student.id] || ''
              const cls = schoolClasses.find(c => c.id === classId)
              const divKey = cls?.divisionKey || CLASS_DIVISION[classId] || ''
              const div = schoolDivisions[divKey]
              const isSelected = selectedStudents.has(student.id)
              return (
                <div
                  key={student.id}
                  onClick={() => toggleStudent(student.id)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 8, padding: '8px 10px',
                    border: `1px solid ${isSelected ? '#bfdbfe' : '#e2e8f0'}`,
                    borderRadius: 8, background: isSelected ? '#eff6ff' : '#fff', cursor: 'pointer',
                  }}
                >
                  <input type="checkbox" checked={isSelected} onChange={() => toggleStudent(student.id)} onClick={e => e.stopPropagation()} style={{ width: 14, height: 14 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 12, color: '#0f172a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{student.name}</div>
                    <div style={{ fontSize: 10, color: '#64748b', marginTop: 1 }}>
                      {cls?.name || '—'}{div ? ` · ${div.shortLabel}` : ''}
                    </div>
                    {(additionalClassIdsByStudent[student.id] || []).length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3, marginTop: 3 }}>
                        {(additionalClassIdsByStudent[student.id] || []).map(extraClassId => {
                          const extraClass = schoolClasses.find(c => c.id === extraClassId)
                          return (
                            <span key={extraClassId} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9.5, fontWeight: 700, color: '#166534', background: '#dcfce7', borderRadius: 999, padding: '1px 6px 1px 7px' }}>
                              {extraClass?.name || extraClassId}
                              {onRemoveStudentFromClass && (
                                <button
                                  onClick={e => { e.stopPropagation(); onRemoveStudentFromClass(student.id, extraClassId) }}
                                  title={`Remove from ${extraClass?.name || extraClassId}`}
                                  style={{ border: 'none', background: 'transparent', color: '#166534', cursor: 'pointer', fontSize: 11, fontWeight: 900, lineHeight: 1, padding: 0 }}
                                >
                                  ×
                                </button>
                              )}
                            </span>
                          )
                        })}
                      </div>
                    )}
                  </div>
                  <select
                    value={classId}
                    onChange={async e => {
                      e.stopPropagation()
                      const newClassId = e.target.value
                      if (!newClassId || !onSaveAssignment) return
                      const targetClass = schoolClasses.find(c => c.id === newClassId)
                      const divKey = targetClass?.divisionKey || CLASS_DIVISION[newClassId] || ''
                      setAssignmentError('')
                      const saved = await onSaveAssignment(student.id, newClassId, divKey)
                      if (saved) setStudentClassMap(prev => ({ ...prev, [student.id]: newClassId }))
                      else setAssignmentError(`Unable to update ${student.name}'s class.`)
                    }}
                    onClick={e => e.stopPropagation()}
                    style={{ padding: '3px 6px', borderRadius: 6, border: '1px solid #dce4ed', fontSize: 10 }}
                  >
                    <option value="">Unassigned</option>
                    {schoolClasses.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}
