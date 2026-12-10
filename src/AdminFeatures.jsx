import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BarChart3, BookOpen, CalendarDays, Check, Clock3, Download, FileUp, MoreHorizontal, Plus, RefreshCw, Users, Wallet, X } from 'lucide-react';
import TableSkeleton from './components/TableSkeleton.jsx';
import LoadingStatus from './components/LoadingStatus.jsx';
import UiloraSegmented from './components/UiloraSegmented.jsx';

const weekdays = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];

const academicTabs = [
    ['subjects', 'Mata pelajaran'],
    ['schedules', 'Jadwal pelajaran'],
    ['assignments', 'Tugas & ujian'],
    ['grades', 'Nilai'],
    ['events', 'Kalender sekolah'],
    ['school', 'Hari & jam sekolah'],
];

const administrationTabs = [
    ['uniforms', 'Seragam'],
    ['uniform-violations', 'Pelanggaran seragam'],
    ['duties', 'Jadwal piket'],
    ['extracurricular', 'Ekstrakurikuler'],
    ['holidays', 'Hari libur'],
    ['announcements', 'Pengumuman'],
    ['support-feedback', 'Masukan pengguna'],
];

const resourceConfig = {
    subjects: {
        title: 'Mata pelajaran', description: 'Daftarkan mapel dan guru pengampunya untuk tahun ajaran ini.', empty: 'Belum ada mata pelajaran.',
        columns: [['Nama mapel', (row) => row.name], ['Kode', (row) => row.code || '—'], ['Tingkat', (row) => row.grade || 'Semua tingkat'], ['Guru pengampu', (row) => row.teacherName || 'Belum ditentukan'], ['Periode', (row) => `${row.semester || 'Ganjil'} · ${row.academicYear || '2026/2027'}`]],
    },
    schedules: {
        title: 'Jadwal pelajaran', description: 'Atur guru, kelas, jam, dan semester untuk setiap pertemuan.', empty: 'Belum ada jadwal pelajaran.',
        columns: [['Hari', (row) => row.dayOfWeek], ['Jam', (row) => `${row.startTime}–${row.endTime}`], ['Kelas', (row) => row.className], ['Mata pelajaran', (row) => row.subjectName], ['Guru', (row) => row.teacherName], ['Semester', (row) => `${row.semester} · ${row.academicYear}`]],
    },
    assignments: {
        title: 'Tugas & ujian', description: 'Buat pekerjaan rumah dan ujian, lalu pantau tenggat serta nilai maksimal.', empty: 'Belum ada tugas atau ujian.',
        columns: [['Judul', (row) => row.title], ['Jenis', (row) => row.type === 'ujian' ? 'Ujian' : 'Tugas'], ['Kelas', (row) => row.className], ['Mapel', (row) => row.subjectName], ['Tenggat', (row) => formatDate(row.dueAt)], ['Nilai maks.', (row) => row.maxScore]],
    },
    grades: {
        title: 'Nilai siswa', description: 'Catat hasil tugas dan ujian per siswa dan mata pelajaran.', empty: 'Belum ada nilai yang dicatat.',
        columns: [['Siswa', (row) => row.studentName], ['Kelas', (row) => row.className || '—'], ['Mata pelajaran', (row) => row.subjectName], ['Penilaian', (row) => row.assessmentName], ['Nilai', (row) => `${row.score} / ${row.maxScore}`], ['Tanggal', (row) => formatDate(row.date)]],
    },
    uniforms: {
        title: 'Informasi seragam', description: 'Catat seragam yang digunakan setiap hari sekolah.', empty: 'Belum ada jadwal seragam.',
        columns: [['Hari', (row) => row.day], ['Seragam', (row) => row.name], ['Keterangan', (row) => row.description || row.notes || '—']],
    },
    duties: {
        title: 'Jadwal piket', description: 'Atur petugas kebersihan untuk setiap kelas dan hari.', empty: 'Belum ada jadwal piket.',
        columns: [['Hari', (row) => row.dayOfWeek], ['Kelas', (row) => row.className], ['Petugas', (row) => row.studentNames], ['Catatan', (row) => row.notes || '—']],
    },
    events: {
        title: 'Kalender sekolah', description: 'Satu kalender untuk kegiatan, ujian, ekstrakurikuler, libur, dan pengumuman.', empty: 'Belum ada agenda pada kategori ini.',
        columns: [['Tanggal', (row) => formatDate(row.startsAt)], ['Jenis', (row) => row.type || 'Kegiatan sekolah'], ['Agenda', (row) => row.title], ['Kelas', (row) => row.className || 'Semua kelas'], ['Lokasi', (row) => row.location || '—']],
    },
};

export function ClassManagementView({ rows, students, loading, onEdit, onManageStudents, onViewStats, onViewStudent }) {
    const assignedCount = students.filter((student) => student.status !== 'inactive' && student.classId).length;
    return <div className="classes-view">
        <div className="class-summary-row"><div><span className="class-summary-number">{rows.length}</span><span>kelas terdaftar</span></div><p>{assignedCount} siswa telah ditempatkan dalam kelas.</p></div>
        {rows.length ? <div className="class-grid">{rows.map((item, index) => {
            const roster = students.filter((student) => student.status !== 'inactive' && student.classId === item.id);
            return <article className={`class-card class-card-${item.accent || ['lavender', 'mint', 'peach', 'blue'][index % 4]}`} key={item.id}>
                <div className="class-card-top"><span className="class-card-icon"><BookOpen size={18} /></span><button type="button" className="class-menu-trigger" aria-label={`Edit kelas ${item.name}`} title="Edit kelas" onClick={() => onEdit(item)}><MoreHorizontal size={20} /></button></div>
                <span className="class-grade">{item.grade || 'Tingkat belum ditentukan'} · {item.academicYear || '2026/2027'}</span><h2>{item.name}</h2><div className="class-card-divider" />
                <div className="class-card-info"><span><Users size={15} />{roster.length} siswa aktif</span><span>{item.homeroomTeacher || 'Wali kelas belum ditentukan'}</span></div>
                <ClassRoster roster={roster} onViewStudent={onViewStudent} />
                <div className="class-card-actions">
                    <button type="button" className="class-assign-link" onClick={onManageStudents}>Kelola penempatan siswa <ArrowRight size={14} /></button>
                    <button type="button" className="class-assign-link class-stats-action" onClick={() => onViewStats(item)}><span><BarChart3 size={15} />Lihat statistik kelas</span><ArrowRight size={14} /></button>
                </div>
            </article>;
        })}</div> : <div className="empty-panel">{loading ? <LoadingStatus>Memuat kelas…</LoadingStatus> : <span>Belum ada kelas yang ditambahkan.</span>}</div>}
    </div>;
}

export function StudentProfileDialog({ student, classes, onClose }) {
    const ref = useRef(null);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        if (student && !dialog.open) dialog.showModal();
        else if (!student && dialog.open) dialog.close();
    }, [student]);

    const className = student?.classId
        ? classes.find((item) => item.id === student.classId)?.name || 'Kelas tidak ditemukan'
        : 'Belum ditempatkan';

    return <dialog className="dialog student-profile-dialog" ref={ref} aria-labelledby="student-profile-title" onClose={onClose} onClick={(event) => { if (event.target === ref.current) ref.current?.close(); }}>
        {student && <>
            <div className="dialog-heading student-profile-heading">
                <div><span className="dialog-icon"><Users size={19} /></span><h1 id="student-profile-title">{student.fullName}</h1><p>{className} · {student.nis ? `NIS ${student.nis}` : 'NIS belum diisi'}</p></div>
                <button className="icon-button" type="button" autoFocus aria-label="Tutup profil siswa" onClick={() => ref.current?.close()}><X size={18} /></button>
            </div>
            <div className="student-profile-content">
                <dl className="student-profile-facts">
                    <div><dt>Email</dt><dd>{student.email || '—'}</dd></div>
                    <div><dt>Nomor telepon</dt><dd>{student.phone || '—'}</dd></div>
                </dl>
                <section className="student-profile-note" aria-labelledby="student-homeroom-note-title">
                    <h2 id="student-homeroom-note-title"><BookOpen size={16} aria-hidden="true" />Catatan Wali Kelas</h2>
                    <p>{student.homeroomNote?.trim() || 'Belum ada catatan wali kelas untuk siswa ini.'}</p>
                </section>
            </div>
            <div className="dialog-actions student-profile-actions"><button className="button button-quiet" type="button" onClick={() => ref.current?.close()}>Tutup</button></div>
        </>}
    </dialog>;
}

export function ClassStatsDialog({ record, stats, loading, error, onClose, onRetry }) {
    const ref = useRef(null);
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog?.open) dialog?.showModal();
    }, []);

    const attendance = stats?.attendance;
    const grades = stats?.grades;
    const payments = stats?.payments;
    const formatCurrency = (amount) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount || 0);

    return <dialog className="dialog class-stats-dialog" ref={ref} aria-labelledby="class-stats-title" onClose={onClose}>
        <div className="dialog-heading class-stats-heading">
            <div><span className="dialog-icon"><BarChart3 size={19} /></span><h1 id="class-stats-title">Statistik {record.name}</h1><p>{record.grade || 'Tingkat belum ditentukan'} · {record.academicYear || '2026/2027'}</p></div>
            <button className="icon-button" type="button" autoFocus aria-label="Tutup statistik kelas" onClick={() => ref.current?.close()}><X size={18} /></button>
        </div>
        <div className="class-stats-content" aria-busy={loading}>
            {loading && <div className="class-stats-loading"><LoadingStatus>Memuat statistik kelas…</LoadingStatus></div>}
            {error && <div className="class-stats-error" role="alert"><span>{error}</span><button className="button button-quiet" type="button" onClick={onRetry}>Coba lagi</button></div>}
            {!loading && !error && stats && <>
                <div className="class-stats-grid">
                    <ClassStatCard icon={Users} title="Siswa aktif" value={stats.studentCount} detail="siswa aktif di kelas ini" />
                    <ClassStatCard icon={CalendarDays} title="Kehadiran · 30 hari" value={attendance?.rate == null ? '—' : `${attendance.rate}%`} detail={attendance?.recordCount ? `${attendance.presentCount} hadir dari ${attendance.recordCount} catatan` : 'Belum ada catatan kehadiran'} />
                    <ClassStatCard icon={BookOpen} title="Rata-rata nilai" value={grades?.averagePercent == null ? '—' : `${grades.averagePercent}%`} detail={grades?.count ? `dari ${grades.count} penilaian tercatat` : 'Belum ada nilai yang dicatat'} />
                    <ClassStatCard icon={Wallet} title="Pembayaran lunas" value={payments?.transactionCount ? formatCurrency(payments.paidAmount) : '—'} detail={payments?.transactionCount ? `${payments.paidCount} lunas dari ${payments.transactionCount} transaksi` : 'Belum ada transaksi pembayaran'} />
                </div>
                <p className="class-stats-note">Kehadiran memakai catatan 30 hari terakhir. Rata-rata nilai dihitung sebagai persentase dari nilai maksimal setiap penilaian. Pembayaran hanya menjumlahkan transaksi berstatus lunas.</p>
            </>}
        </div>
        <div className="dialog-actions class-stats-actions"><button className="button button-quiet" type="button" onClick={() => ref.current?.close()}>Tutup</button></div>
    </dialog>;
}

function ClassStatCard({ icon: Icon, title, value, detail }) {
    return <section className="class-stat-card" aria-label={title}>
        <div className="class-stat-heading"><span className="class-stat-icon" aria-hidden="true"><Icon size={17} /></span><h2>{title}</h2></div>
        <strong>{value}</strong>
        <p>{detail}</p>
    </section>;
}

function ClassRoster({ roster, onViewStudent }) {
    const [expanded, setExpanded] = useState(false);
    const visibleRoster = expanded ? roster : roster.slice(0, 5);
    return <div className="class-roster"><strong>Daftar siswa</strong>{roster.length ? <ul>{visibleRoster.map((student) => <li key={student.id}><button type="button" className="student-roster-profile" aria-label={`Lihat profil ${student.fullName}`} onClick={() => onViewStudent(student)}>{student.fullName}</button><small>{student.nis || 'NIS belum diisi'}</small></li>)}</ul> : <p>Belum ada siswa pada kelas ini.</p>}{roster.length > 5 && <button className="roster-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>{expanded ? 'Tampilkan lebih sedikit' : `Lihat semua ${roster.length} siswa`}</button>}</div>;
}

export function ManagementWorkspace({ variant, data, loading, onAdd, onEdit, school, onSaveSchool, onRefreshViolations, onRefreshFeedback, onUpdateFeedback }) {
    const tabs = variant === 'academic' ? academicTabs : administrationTabs;
    const [activeTab, setActiveTab] = useState(tabs[0][0]);
    useEffect(() => setActiveTab(tabs[0][0]), [variant]);
    const activeMeta = tabs.find(([key]) => key === activeTab);
    const category = { extracurricular: 'Ekstrakurikuler', holidays: 'Libur', announcements: 'Pengumuman' }[activeTab];
    const rows = activeTab === 'school' ? [] : activeTab === 'events'
        ? data.events || []
        : category ? (data.events || []).filter((event) => event.type === category) : data[activeTab] || [];

    return <div className="management-workspace">
        <UiloraSegmented className="module-tabs" ariaLabel={variant === 'academic' ? 'Bagian akademik' : 'Bagian administrasi'} value={activeTab} onChange={setActiveTab} options={tabs.map(([key, label]) => ({ value: key, label }))} />
        {activeTab === 'support-feedback' ? <SupportFeedbackTable rows={data.supportFeedback || []} loading={loading} onRefresh={onRefreshFeedback} onUpdate={onUpdateFeedback} /> : activeTab === 'uniform-violations' ? <UniformViolationTable rows={data.uniformViolations || []} loading={loading} onRefresh={onRefreshViolations} /> : activeTab === 'school' ? <SchoolSettingsForm school={school} onSave={onSaveSchool} /> : <ResourceTable
            resource={activeTab === 'extracurricular' || activeTab === 'holidays' || activeTab === 'announcements' ? 'events' : activeTab}
            category={category}
            rows={rows}
            loading={loading}
            onAdd={() => onAdd(
                activeMeta?.[0] === 'extracurricular' || activeMeta?.[0] === 'holidays' || activeMeta?.[0] === 'announcements' || activeTab === 'events' ? 'event' : activeTab,
                null,
                category ? { type: category } : {},
            )}
            onEdit={onEdit}
        />}
    </div>;
}

function SupportFeedbackTable({ rows, loading, onRefresh, onUpdate }) {
    const [refreshing, setRefreshing] = useState(false);
    const [savingId, setSavingId] = useState('');
    const [refreshError, setRefreshError] = useState('');
    const [saveError, setSaveError] = useState('');
    const [drafts, setDrafts] = useState({});

    const refresh = async () => {
        if (!onRefresh || refreshing) return;
        setRefreshing(true);
        setRefreshError('');
        try { await onRefresh(); } catch (error) { setRefreshError(error.message || 'Masukan belum dapat dimuat.'); }
        finally { setRefreshing(false); }
    };

    useEffect(() => {
        if (!rows.length && onRefresh) void refresh();
    }, []);

    const updateStatus = async (item) => {
        const status = drafts[item.id] || item.status;
        if (!onUpdate || status === item.status) return;
        setSavingId(item.id);
        setSaveError('');
        try {
            await onUpdate(item.id, status);
            setDrafts((current) => {
                const next = { ...current };
                delete next[item.id];
                return next;
            });
        } catch (error) {
            setSaveError(error.message || 'Status masukan belum dapat disimpan.');
        } finally {
            setSavingId('');
        }
    };

    const statusLabels = { new: 'Baru', in_review: 'Ditinjau', resolved: 'Selesai' };
    return <section className="panel resource-panel support-feedback-panel">
        <div className="section-toolbar">
            <div><h2>Masukan pengguna</h2><p>Tinjau masukan yang dikirim guru dan siswa dari aplikasi Classify.</p></div>
            <button type="button" className="button button-soft" onClick={() => void refresh()} disabled={loading || refreshing} aria-label="Muat ulang masukan">
                <RefreshCw size={15} className={refreshing ? 'is-spinning' : ''} />{refreshing ? 'Memuat…' : 'Muat ulang'}
            </button>
        </div>
        {refreshError && <p className="uniform-violations-error" role="alert">{refreshError}</p>}
        {saveError && <p className="uniform-violations-error" role="alert">{saveError}</p>}
        <div className="table-wrap resource-table-wrap" role="region" aria-label="Daftar masukan pengguna" tabIndex={0}>
            <table className="resource-table" aria-busy={loading || refreshing}>
                <caption className="sr-only">Masukan pengguna</caption>
                <thead><tr><th scope="col">Tanggal</th><th scope="col">Pengguna</th><th scope="col">Kategori</th><th scope="col">Pesan</th><th scope="col">Status</th><th scope="col">Tindakan</th></tr></thead>
                <tbody>
                    {rows.map((item) => (
                        <tr key={item.id}>
                            <td>{item.createdAt ? new Date(item.createdAt).toLocaleString('id-ID') : '—'}</td>
                            <td><strong>{item.fullName}</strong>{item.email && <small>{item.email}</small>}</td>
                            <td>{item.category}</td>
                            <td className="feedback-message-cell">{item.message}</td>
                            <td>
                                <select aria-label={'Status masukan dari ' + item.fullName} value={drafts[item.id] || item.status} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: event.target.value }))}>
                                    {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                                </select>
                            </td>
                            <td><button type="button" className="button button-soft" onClick={() => void updateStatus(item)} disabled={savingId === item.id || (drafts[item.id] || item.status) === item.status}>{savingId === item.id ? 'Menyimpan…' : 'Simpan'}</button></td>
                        </tr>
                    ))}
                    {!rows.length && <tr><td colSpan={6} className="empty-cell">{loading || refreshing ? <LoadingStatus>Memuat masukan…</LoadingStatus> : 'Belum ada masukan pengguna.'}</td></tr>}
                </tbody>
            </table>
        </div>
    </section>;
}

function UniformViolationTable({ rows, loading, onRefresh }) {
    const [refreshing, setRefreshing] = useState(false);
    const [refreshError, setRefreshError] = useState('');
    const refresh = async () => {
        if (!onRefresh || refreshing) return;
        setRefreshing(true);
        setRefreshError('');
        try { await onRefresh(); } catch (error) { setRefreshError(error.message || 'Laporan belum dapat dimuat.'); }
        finally { setRefreshing(false); }
    };
    const categoryLabels = {
        'Missing Tie / Belt': 'Dasi / ikat pinggang tidak dipakai',
        'Incorrect Footwear': 'Sepatu tidak sesuai',
        'Missing School Badge': 'Lencana sekolah tidak dipakai',
        'Untucked Shirt': 'Kemeja tidak dimasukkan',
    };

    return <section className="panel resource-panel uniform-violations-panel">
        <div className="section-toolbar"><div><h2>Laporan pelanggaran seragam</h2><p>Catatan yang dikirim guru untuk ditinjau sekolah.</p></div><button type="button" className="button button-soft" onClick={refresh} disabled={loading || refreshing} aria-label="Muat ulang laporan pelanggaran seragam"><RefreshCw size={15} className={refreshing ? 'is-spinning' : ''} />{refreshing ? 'Memuat…' : 'Muat ulang'}</button></div>
        {refreshError && <p className="uniform-violations-error" role="alert">{refreshError}</p>}
        <div className="table-wrap resource-table-wrap uniform-violations-table-wrap" role="region" aria-label="Daftar laporan pelanggaran seragam" tabIndex={0}>
            <table className="resource-table" aria-busy={loading || refreshing}>
                <caption className="sr-only">Laporan pelanggaran seragam</caption>
                <thead><tr><th scope="col">Tanggal</th><th scope="col">Siswa</th><th scope="col">Kelas</th><th scope="col">Pelanggaran</th><th scope="col">Dicatat oleh</th><th scope="col">Catatan</th></tr></thead>
                <tbody>
                    {rows.map((row) => <tr key={row.id}><td>{formatDate(row.recordedOn)}</td><td>{row.studentName}</td><td>{row.className}</td><td>{categoryLabels[row.category] || row.category || '—'}</td><td>{row.teacherName}</td><td className="uniform-violation-note">{row.note || '—'}</td></tr>)}
                    {!rows.length && (loading || refreshing ? <TableSkeleton columns={6} label="Memuat laporan pelanggaran seragam…" /> : <tr><td colSpan={6}><div className="resource-empty">Belum ada laporan pelanggaran seragam.</div></td></tr>)}
                </tbody>
            </table>
        </div>
        <div className="resource-footer"><span aria-live="polite">{rows.length} laporan</span><span>Diperbarui saat halaman dibuka atau dimuat ulang</span></div>
    </section>;
}

function ResourceTable({ resource, category, rows, loading, onAdd, onEdit }) {
    const config = resourceConfig[resource];
    const visibleRows = category ? rows.filter((row) => row.type === category) : rows;
    return <section className="panel resource-panel">
        <div className="section-toolbar"><div><h2>{category || config.title}</h2><p>{config.description}</p></div><button className="button button-primary" onClick={onAdd}><Plus size={16} />Tambah data</button></div>
        <div className="table-wrap resource-table-wrap" role="region" aria-label={`${category || config.title}, geser tabel untuk melihat semua kolom`} tabIndex={0}>
            <table className="resource-table" aria-busy={loading}><caption className="sr-only">{category || config.title}</caption><thead><tr>{config.columns.map(([label]) => <th scope="col" key={label}>{label}</th>)}<th scope="col">Aksi</th></tr></thead><tbody>
                {visibleRows.map((row) => <tr key={row.id}>{config.columns.map(([label, value]) => <td key={label}>{value(row) || '—'}</td>)}<td><button className="button button-quiet row-edit-button" onClick={() => onEdit(resource === 'events' ? 'event' : resource, row)}>Ubah</button></td></tr>)}
                {!visibleRows.length && (loading ? <TableSkeleton columns={config.columns.length + 1} label={`Memuat ${category?.toLowerCase() || config.title.toLowerCase()}…`} /> : <tr><td colSpan={config.columns.length + 1}><div className="resource-empty">{config.empty}</div></td></tr>)}
            </tbody></table>
        </div>
        <div className="resource-footer"><span>{visibleRows.length} catatan</span><span><Check size={14} />Tersimpan di data sekolah</span></div>
    </section>;
}

export function SchoolSettingsForm({ school, onSave }) {
    const [saving, setSaving] = useState(false);
    const [days, setDays] = useState(school?.schoolDays || weekdays.slice(0, 5));
    const [recesses, setRecesses] = useState(() => school?.recessPeriods || (school?.breakStart && school?.breakEnd ? [{ start: school.breakStart, end: school.breakEnd }] : [{ start: '12:00', end: '12:45' }]));
    const [recessError, setRecessError] = useState('');
    useEffect(() => setDays(school?.schoolDays || weekdays.slice(0, 5)), [school]);
    useEffect(() => setRecesses(school?.recessPeriods || (school?.breakStart && school?.breakEnd ? [{ start: school.breakStart, end: school.breakEnd }] : [{ start: '12:00', end: '12:45' }])), [school]);
    const handleSubmit = async (event) => {
        event.preventDefault();
        const form = new FormData(event.currentTarget);
        const payload = Object.fromEntries(form.entries());
        const sortedRecesses = [...recesses].sort((a, b) => a.start.localeCompare(b.start));
        const invalid = sortedRecesses.some((period, index) => !period.start || !period.end || period.start >= period.end || period.start < payload.startTime || period.end > payload.endTime || (index > 0 && period.start < sortedRecesses[index - 1].end));
        if (invalid || payload.startTime >= payload.endTime) {
            setRecessError('Periksa jam sekolah dan waktu istirahat. Istirahat harus berada dalam jam sekolah dan tidak saling bertumpuk.');
            return;
        }
        setRecessError('');
        setSaving(true);
        payload.schoolDays = days;
        payload.recessPeriods = sortedRecesses;
        payload.breakStart = sortedRecesses[0]?.start || '';
        payload.breakEnd = sortedRecesses[0]?.end || '';
        try { await onSave(payload); } finally { setSaving(false); }
    };
    const toggleDay = (day) => setDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => weekdays.indexOf(a) - weekdays.indexOf(b)));
    const updateRecess = (index, field, value) => {
        setRecessError('');
        setRecesses((current) => current.map((period, position) => position === index ? { ...period, [field]: value } : period));
    };

    return <section className="panel school-settings-panel"><div className="section-toolbar"><div><h2>Profil dan jam sekolah</h2><p>Informasi ini dipakai pada jadwal, kalender, dan ringkasan admin.</p></div><CalendarDays size={19} /></div>
        <form className="school-settings-form" onSubmit={handleSubmit}>
            <div className="form-grid"><label>Nama sekolah<input name="name" defaultValue={school?.name || ''} required /></label><label>Kota<input name="city" defaultValue={school?.city || ''} /></label><label>Tahun ajaran<input name="academicYear" defaultValue={school?.academicYear || '2026/2027'} required placeholder="2026/2027" /></label><label>Semester<select name="semester" defaultValue={school?.semester || 'Ganjil'}><option>Ganjil</option><option>Genap</option></select></label></div>
            <fieldset className="weekday-picker"><legend>Hari sekolah</legend><div>{weekdays.map((day) => <label className={days.includes(day) ? 'is-selected' : ''} key={day}><input type="checkbox" checked={days.includes(day)} onChange={() => toggleDay(day)} /><span className="weekday-check" aria-hidden="true"><Check size={13} strokeWidth={3} /></span><span>{day}</span></label>)}</div></fieldset>
            <div className="form-grid time-grid"><label>Jam masuk<input type="time" name="startTime" defaultValue={school?.startTime || '07:00'} required /></label><label>Jam pulang<input type="time" name="endTime" defaultValue={school?.endTime || '15:00'} required /></label></div>
            <div className="recess-picker"><div className="recess-heading"><div><h3>Waktu istirahat</h3><p>Tambahkan jeda sesuai jadwal sekolah.</p></div><button type="button" className="button button-soft recess-add" onClick={() => setRecesses((current) => [...current, { start: '', end: '' }])} disabled={recesses.length >= 6}><Plus size={16} />Tambah istirahat</button></div>
                {recesses.length ? <div className="recess-list">{recesses.map((period, index) => <div className="recess-row" key={index}><strong>Istirahat {index + 1}</strong><label>Mulai<input type="time" value={period.start} onChange={(event) => updateRecess(index, 'start', event.target.value)} required /></label><label>Selesai<input type="time" value={period.end} onChange={(event) => updateRecess(index, 'end', event.target.value)} required /></label><button type="button" className="recess-remove" onClick={() => { setRecessError(''); setRecesses((current) => current.filter((_, position) => position !== index)); }} aria-label={`Hapus istirahat ${index + 1}`} title="Hapus istirahat"><X size={17} /></button></div>)}</div> : <p className="recess-empty">Belum ada waktu istirahat.</p>}
                {recessError && <p className="recess-error" role="alert">{recessError}</p>}
            </div>
            <div className="dialog-actions"><button className="button button-primary" disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan pengaturan'}<ArrowRight size={15} /></button></div>
        </form>
    </section>;
}

export function BackupPanel({ onBackup, onRestore }) {
    const [file, setFile] = useState(null);
    const [busy, setBusy] = useState(false);
    const restore = async () => {
        if (!file || !window.confirm('Pulihkan data dari file ini? Data dengan ID yang sama akan diperbarui; catatan lain tetap tersimpan.')) return;
        setBusy(true);
        try { if (await onRestore(file)) setFile(null); } finally { setBusy(false); }
    };
    return <section className="panel backup-panel"><div className="section-toolbar"><div><h2>Cadangkan dan pulihkan data</h2><p>Unduh salinan data sekolah atau gabungkan kembali file backup Classify.</p></div><Download size={19} /></div>
        <div className="backup-actions"><div><strong>Cadangkan sekarang</strong><p>File JSON berisi profil sekolah, catatan admin, dan data bersama guru serta siswa.</p><button className="button button-soft" onClick={onBackup}><Download size={15} />Unduh backup</button></div>
            <div><strong>Pulihkan dari file</strong><p>Pemulihan menerima backup dari sekolah dan proyek Supabase yang sama, lalu menggabungkan catatan berdasarkan ID.</p><label className="file-input-label"><FileUp size={15} />{file?.name || 'Pilih file backup'}<input type="file" accept="application/json,.json" onChange={(event) => setFile(event.target.files?.[0] || null)} /></label><button className="button button-primary" onClick={restore} disabled={!file || busy}>{busy ? 'Memulihkan…' : 'Pulihkan data'}<ArrowRight size={15} /></button></div></div>
        <p className="backup-note"><Clock3 size={14} />Berkas JSON tidak memuat file materi atau lampiran tugas; file tersebut tetap berada di Supabase Storage. Pemulihan tidak menghapus catatan yang tidak ada di dalam file.</p>
    </section>;
}

function formatDate(value) {
    if (!value) return '—';
    const seconds = value?.seconds ?? value?._seconds;
    const date = Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date(value);
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
