import { useEffect, useRef, useState } from 'react';
import { ArrowRight, BarChart3, BookOpen, CalendarDays, Check, Clock3, Download, FileUp, MoreHorizontal, Plus, Users, Wallet, X } from 'lucide-react';
import TableSkeleton from './components/TableSkeleton.jsx';
import LoadingStatus from './components/LoadingStatus.jsx';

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
    ['duties', 'Jadwal piket'],
    ['extracurricular', 'Ekstrakurikuler'],
    ['holidays', 'Hari libur'],
    ['announcements', 'Pengumuman'],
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

export function ClassManagementView({ rows, students, loading, onEdit, onManageStudents, onViewStats }) {
    const assignedCount = students.filter((student) => student.status !== 'inactive' && student.classId).length;
    return <div className="classes-view">
        <div className="class-summary-row"><div><span className="class-summary-number">{rows.length}</span><span>kelas terdaftar</span></div><p>{assignedCount} siswa telah ditempatkan dalam kelas.</p><span className="summary-flower" aria-hidden="true">✳</span></div>
        {rows.length ? <div className="class-grid">{rows.map((item, index) => {
            const roster = students.filter((student) => student.status !== 'inactive' && student.classId === item.id);
            const actionsId = `class-actions-${index}-${item.id.replace(/[^a-zA-Z0-9_-]/g, '-')}`;
            return <article className={`class-card class-card-${item.accent || ['lavender', 'mint', 'peach', 'blue'][index % 4]}`} key={item.id}>
                <div className="class-card-top"><span className="class-card-icon"><BookOpen size={18} /></span><div className="class-card-menu-wrap">
                    <button type="button" className="class-menu-trigger" popoverTarget={actionsId} aria-label={`Aksi kelas ${item.name}`}><MoreHorizontal size={20} /></button>
                    <div id={actionsId} popover="auto" className="class-card-action-popover" aria-label={`Aksi ${item.name}`}>
                        <button type="button" onClick={(event) => { event.currentTarget.closest('[popover]')?.hidePopover(); onEdit(item); }}>Edit kelas</button>
                    </div>
                </div></div>
                <span className="class-grade">{item.grade || 'Tingkat belum ditentukan'} · {item.academicYear || '2026/2027'}</span><h2>{item.name}</h2><div className="class-card-divider" />
                <div className="class-card-info"><span><Users size={15} />{roster.length} siswa aktif</span><span>{item.homeroomTeacher || 'Wali kelas belum ditentukan'}</span></div>
                <ClassRoster roster={roster} />
                <div className="class-card-actions">
                    <button type="button" className="class-assign-link" onClick={onManageStudents}>Kelola penempatan siswa <ArrowRight size={14} /></button>
                    <button type="button" className="class-assign-link class-stats-action" onClick={() => onViewStats(item)}><span><BarChart3 size={15} />Lihat statistik kelas</span><ArrowRight size={14} /></button>
                </div>
            </article>;
        })}</div> : <div className="empty-panel">{loading ? <LoadingStatus>Memuat kelas…</LoadingStatus> : <span>Belum ada kelas yang ditambahkan.</span>}</div>}
    </div>;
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

function ClassRoster({ roster }) {
    const [expanded, setExpanded] = useState(false);
    const visibleRoster = expanded ? roster : roster.slice(0, 5);
    return <div className="class-roster"><strong>Daftar siswa</strong>{roster.length ? <ul>{visibleRoster.map((student) => <li key={student.id}>{student.fullName}<small>{student.nis || 'NIS belum diisi'}</small></li>)}</ul> : <p>Belum ada siswa pada kelas ini.</p>}{roster.length > 5 && <button className="roster-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>{expanded ? 'Tampilkan lebih sedikit' : `Lihat semua ${roster.length} siswa`}</button>}</div>;
}

export function ManagementWorkspace({ variant, data, loading, onAdd, onEdit, school, onSaveSchool }) {
    const tabs = variant === 'academic' ? academicTabs : administrationTabs;
    const [activeTab, setActiveTab] = useState(tabs[0][0]);
    useEffect(() => setActiveTab(tabs[0][0]), [variant]);
    const activeMeta = tabs.find(([key]) => key === activeTab);
    const category = { extracurricular: 'Ekstrakurikuler', holidays: 'Libur', announcements: 'Pengumuman' }[activeTab];
    const rows = activeTab === 'school' ? [] : activeTab === 'events'
        ? data.events || []
        : category ? (data.events || []).filter((event) => event.type === category) : data[activeTab] || [];

    return <div className="management-workspace">
        <div className="module-tabs" aria-label={variant === 'academic' ? 'Bagian akademik' : 'Bagian administrasi'}>
            {tabs.map(([key, label]) => <button key={key} type="button" aria-pressed={activeTab === key} className={activeTab === key ? 'selected' : ''} onClick={() => setActiveTab(key)}>{label}</button>)}
        </div>
        {activeTab === 'school' ? <SchoolSettingsForm school={school} onSave={onSaveSchool} /> : <ResourceTable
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
    useEffect(() => setDays(school?.schoolDays || weekdays.slice(0, 5)), [school]);
    const handleSubmit = async (event) => {
        event.preventDefault();
        setSaving(true);
        const form = new FormData(event.currentTarget);
        const payload = Object.fromEntries(form.entries());
        payload.schoolDays = days;
        try { await onSave(payload); } finally { setSaving(false); }
    };
    const toggleDay = (day) => setDays((current) => current.includes(day) ? current.filter((item) => item !== day) : [...current, day].sort((a, b) => weekdays.indexOf(a) - weekdays.indexOf(b)));

    return <section className="panel school-settings-panel"><div className="section-toolbar"><div><h2>Profil dan jam sekolah</h2><p>Informasi ini dipakai pada jadwal, kalender, dan ringkasan admin.</p></div><CalendarDays size={19} /></div>
        <form className="school-settings-form" onSubmit={handleSubmit}>
            <div className="form-grid"><label>Nama sekolah<input name="name" defaultValue={school?.name || ''} required /></label><label>Kota<input name="city" defaultValue={school?.city || ''} /></label><label>Tahun ajaran<input name="academicYear" defaultValue={school?.academicYear || '2026/2027'} required placeholder="2026/2027" /></label><label>Semester<select name="semester" defaultValue={school?.semester || 'Ganjil'}><option>Ganjil</option><option>Genap</option></select></label></div>
            <fieldset className="weekday-picker"><legend>Hari sekolah</legend><div>{weekdays.map((day) => <label key={day}><input type="checkbox" checked={days.includes(day)} onChange={() => toggleDay(day)} />{day}</label>)}</div></fieldset>
            <div className="form-grid time-grid"><label>Jam masuk<input type="time" name="startTime" defaultValue={school?.startTime || '07:00'} /></label><label>Jam pulang<input type="time" name="endTime" defaultValue={school?.endTime || '15:00'} /></label><label>Istirahat mulai<input type="time" name="breakStart" defaultValue={school?.breakStart || '12:00'} /></label><label>Istirahat selesai<input type="time" name="breakEnd" defaultValue={school?.breakEnd || '12:45'} /></label></div>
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
        <div className="backup-actions"><div><strong>Cadangkan sekarang</strong><p>File JSON berisi profil sekolah dan catatan admin yang tersimpan.</p><button className="button button-soft" onClick={onBackup}><Download size={15} />Unduh backup</button></div>
            <div><strong>Pulihkan dari file</strong><p>Pemulihan menggabungkan atau memperbarui catatan berdasarkan ID.</p><label className="file-input-label"><FileUp size={15} />{file?.name || 'Pilih file backup'}<input type="file" accept="application/json,.json" onChange={(event) => setFile(event.target.files?.[0] || null)} /></label><button className="button button-primary" onClick={restore} disabled={!file || busy}>{busy ? 'Memulihkan…' : 'Pulihkan data'}<ArrowRight size={15} /></button></div></div>
        <p className="backup-note"><Clock3 size={14} />Pulihkan data tidak menghapus catatan yang tidak ada di dalam file backup.</p>
    </section>;
}

function formatDate(value) {
    if (!value) return '—';
    const seconds = value?.seconds ?? value?._seconds;
    const date = Number.isFinite(seconds) ? new Date(seconds * 1000) : new Date(value);
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
}
