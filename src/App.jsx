import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
    ArrowDownLeft, ArrowDownRight, ArrowRight, Bell, BookOpen, CalendarDays, Check,
    ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, Download,
    GraduationCap, LayoutDashboard, LogOut, Menu, Moon, MoreHorizontal,
    Plus, Search, Settings2, ShieldCheck, Sun, Users, Wallet, X,
} from 'lucide-react';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { auth } from './lib/firebaseClient';
import { apiRequest } from './services/api';

const AttendanceChart = lazy(() => import('./components/AttendanceChart.jsx'));
const FinanceDonut = lazy(() => import('./components/FinanceDonut.jsx'));

const navigation = [
    { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard, group: 'Menu utama' },
    { id: 'members', label: 'Pengguna', icon: Users, group: 'Menu utama' },
    { id: 'classes', label: 'Kelas', icon: BookOpen, group: 'Menu utama' },
    { id: 'events', label: 'Jadwal', icon: CalendarDays, group: 'Menu utama' },
    { id: 'attendance', label: 'Kehadiran', icon: Check, group: 'Operasional' },
    { id: 'payments', label: 'Uang kas', icon: Wallet, group: 'Operasional' },
    { id: 'reports', label: 'Laporan', icon: Download, group: 'Operasional' },
];

const pageMeta = {
    dashboard: { title: 'Ringkasan sekolah', description: 'Pantau hal-hal penting di sekolahmu hari ini.' },
    members: { title: 'Pengguna sekolah', description: 'Kelola data siswa dan guru dalam satu tempat.' },
    classes: { title: 'Data kelas', description: 'Atur rombongan belajar dan wali kelas.' },
    attendance: { title: 'Kehadiran', description: 'Catat dan pantau kehadiran siswa.' },
    payments: { title: 'Uang kas', description: 'Pantau pembayaran dan iuran sekolah.' },
    events: { title: 'Agenda sekolah', description: 'Rencanakan kegiatan dan jadwal akademik.' },
    reports: { title: 'Laporan sekolah', description: 'Ringkasan untuk membantu sekolah mengambil langkah berikutnya.' },
    settings: { title: 'Pengaturan', description: 'Atur preferensi portal admin sekolah.' },
};

const formatDate = (date = new Date(), options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) =>
    new Intl.DateTimeFormat('id-ID', options).format(date);
const formatCurrency = (amount = 0) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount);
const getEventDate = (value) => value?.seconds ? new Date(value.seconds * 1000) : value?._seconds ? new Date(value._seconds * 1000) : new Date(value);

function App() {
    const [user, setUser] = useState(undefined);
    const [activePage, setActivePage] = useState('dashboard');
    const [darkMode, setDarkMode] = useState(() => localStorage.getItem('tugasnih-theme') === 'dark');
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [connection, setConnection] = useState('checking');
    const [school, setSchool] = useState(null);
    const [dashboard, setDashboard] = useState(null);
    const [pageData, setPageData] = useState({});
    const [loading, setLoading] = useState(false);
    const [pageError, setPageError] = useState('');
    const [notice, setNotice] = useState('');
    const [dialog, setDialog] = useState(null);
    const [searchQuery, setSearchQuery] = useState('');
    const useDemoCredentials = import.meta.env.DEV && import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true';
    const [loginEmail, setLoginEmail] = useState(useDemoCredentials ? 'admin@tugasnih.local' : '');
    const [loginPassword, setLoginPassword] = useState(useDemoCredentials ? 'TugasNih2026!' : '');
    const [loginError, setLoginError] = useState('');
    const [loginBusy, setLoginBusy] = useState(false);

    useEffect(() => {
        document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
        localStorage.setItem('tugasnih-theme', darkMode ? 'dark' : 'light');
    }, [darkMode]);

    useEffect(() => onAuthStateChanged(auth, setUser), []);

    useEffect(() => {
        apiRequest('/health')
            .then((result) => setConnection(result.mode === 'emulator' ? 'emulator' : 'connected'))
            .catch(() => setConnection('offline'));
    }, []);

    const loadDashboard = useCallback(async () => {
        const result = await apiRequest('/dashboard');
        setDashboard(result);
        return result;
    }, []);

    const loadCurrentPage = useCallback(async () => {
        if (!user) return;
        setLoading(true);
        setPageError('');
        try {
            if (activePage === 'dashboard') {
                const [summary, profile] = await Promise.all([loadDashboard(), apiRequest('/me')]);
                setSchool(profile.school);
                setPageData((data) => ({ ...data, dashboard: summary }));
            } else if (activePage === 'members') {
                const [result, classResult] = await Promise.all([
                    apiRequest(`/members?q=${encodeURIComponent(searchQuery)}`), apiRequest('/classes'),
                ]);
                setPageData((data) => ({ ...data, members: result.members, classes: classResult.classes }));
            } else if (activePage === 'classes') {
                const result = await apiRequest('/classes');
                setPageData((data) => ({ ...data, classes: result.classes }));
            } else if (activePage === 'attendance') {
                const [attendanceResult, membersResult, classResult] = await Promise.all([apiRequest('/attendance'), apiRequest('/members?role=student'), apiRequest('/classes')]);
                setPageData((data) => ({ ...data, attendance: attendanceResult.attendance, students: membersResult.members, classes: classResult.classes }));
            } else if (activePage === 'payments') {
                const [paymentsResult, membersResult, classResult] = await Promise.all([apiRequest('/payments'), apiRequest('/members?role=student'), apiRequest('/classes')]);
                setPageData((data) => ({ ...data, payments: paymentsResult.payments, students: membersResult.members, classes: classResult.classes }));
            } else if (activePage === 'events') {
                const result = await apiRequest('/events');
                setPageData((data) => ({ ...data, events: result.events }));
            } else if (activePage === 'reports') {
                const [summary, members, attendance, payments] = await Promise.all([
                    loadDashboard(), apiRequest('/members'), apiRequest('/attendance'), apiRequest('/payments'),
                ]);
                setPageData((data) => ({ ...data, reportSummary: summary, reportMembers: members.members, reportAttendance: attendance.attendance, reportPayments: payments.payments }));
            }
        } catch (error) {
            setPageError(error.message || 'Data belum dapat dimuat.');
        } finally {
            setLoading(false);
        }
    }, [activePage, loadDashboard, searchQuery, user]);

    useEffect(() => { loadCurrentPage(); }, [loadCurrentPage]);

    useEffect(() => {
        if (!notice) return undefined;
        const timer = window.setTimeout(() => setNotice(''), 3200);
        return () => window.clearTimeout(timer);
    }, [notice]);

    const currentTitle = pageMeta[activePage]?.title || 'Ringkasan sekolah';
    const currentDescription = pageMeta[activePage]?.description || '';

    const handleLogin = async (event) => {
        event.preventDefault();
        setLoginBusy(true);
        setLoginError('');
        try {
            await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
        } catch (error) {
            setLoginError(error.code === 'auth/network-request-failed'
                ? 'Firebase Auth Emulator belum berjalan. Jalankan npm run dev:local.'
                : 'Email atau kata sandi tidak cocok. Coba isi dengan akun demo.');
        } finally {
            setLoginBusy(false);
        }
    };

    const handleLogout = () => signOut(auth);

    const handleSave = async (event) => {
        event.preventDefault();
        if (!dialog) return;
        const formData = new FormData(event.currentTarget);
        const payload = Object.fromEntries(formData.entries());
        try {
            if (dialog.type === 'member') await apiRequest('/members', { method: 'POST', body: JSON.stringify(payload) });
            if (dialog.type === 'class') await apiRequest('/classes', { method: 'POST', body: JSON.stringify(payload) });
            if (dialog.type === 'payment') await apiRequest('/payments', { method: 'POST', body: JSON.stringify(payload) });
            if (dialog.type === 'event') await apiRequest('/events', { method: 'POST', body: JSON.stringify(payload) });
            if (dialog.type === 'attendance') {
                const student = pageData.students?.find((entry) => entry.id === payload.studentId);
                await apiRequest('/attendance', {
                    method: 'POST',
                    body: JSON.stringify({ ...payload, date: new Date().toISOString().slice(0, 10), status: payload.status, classId: student?.classId }),
                });
            }
            setDialog(null);
            setNotice('Data berhasil disimpan.');
            await Promise.all([loadCurrentPage(), loadDashboard()]);
        } catch (error) {
            setNotice(error.message || 'Data belum berhasil disimpan.');
        }
    };

    const openDialog = (type) => setDialog({ type });

    if (user === undefined) return <div className="boot-screen"><span className="brand-mark"><GraduationCap size={22} /></span><span>Menyiapkan ruang kerja…</span></div>;
    if (!user) return <LoginScreen email={loginEmail} setEmail={setLoginEmail} password={loginPassword} setPassword={setLoginPassword} onSubmit={handleLogin} error={loginError} busy={loginBusy} darkMode={darkMode} onToggleTheme={() => setDarkMode((value) => !value)} />;

    const titleForHeader = school?.name || 'SMA Cendekia Nusantara';

    return (
        <div className="app-shell">
            {mobileNavOpen && <button className="mobile-scrim" aria-label="Tutup menu" onClick={() => setMobileNavOpen(false)} />}
            <aside className={`sidebar ${mobileNavOpen ? 'is-open' : ''}`} aria-label="Navigasi utama">
                <div className="brand-lockup">
                    <span className="brand-mark"><GraduationCap size={23} strokeWidth={2.2} /></span>
                    <span className="brand-name">Classify<small>PORTAL SEKOLAH</small></span>
                    <button className="icon-button sidebar-close" aria-label="Tutup navigasi" onClick={() => setMobileNavOpen(false)}><X size={18} /></button>
                </div>

                <button className="school-switcher" aria-label={`Sekolah aktif: ${titleForHeader}`}>
                    <span className="school-avatar">CN</span>
                    <span className="school-switcher-copy"><strong>{titleForHeader}</strong><small>Administrator</small></span>
                    <ChevronDown size={15} />
                </button>

                {['Menu utama', 'Operasional'].map((group) => (
                    <div className="nav-group" key={group}>
                        <p className="nav-heading">{group}</p>
                        <nav>
                            {navigation.filter((item) => item.group === group).map(({ id, label, icon: Icon }) => (
                                <button key={id} className={`nav-link ${activePage === id ? 'active' : ''}`} onClick={() => { setActivePage(id); setMobileNavOpen(false); }} aria-current={activePage === id ? 'page' : undefined}>
                                    <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
                                    {id === 'attendance' && <span className="nav-dot" />}
                                </button>
                            ))}
                        </nav>
                    </div>
                ))}

                <div className="sidebar-bottom">
                    <div className="help-card">
                        <span className="help-icon"><CircleHelp size={17} /></span>
                        <strong>Butuh bantuan?</strong>
                        <span>Tim kami siap membantu.</span>
                        <button onClick={() => setNotice('Hubungi administrator sekolah untuk mendapatkan bantuan.')}>Hubungi kami <ArrowRight size={14} /></button>
                    </div>
                    <button className={`nav-link ${activePage === 'settings' ? 'active' : ''}`} onClick={() => { setActivePage('settings'); setMobileNavOpen(false); }} aria-current={activePage === 'settings' ? 'page' : undefined}>
                        <Settings2 size={18} strokeWidth={1.9} /><span>Pengaturan</span>
                    </button>
                    <button className="account-row" onClick={handleLogout} title="Keluar dari akun demo">
                        <span className="avatar avatar-user">{initials(user?.displayName || user?.email || 'Admin Demo')}</span>
                        <span><strong>{user?.displayName || 'Admin Demo'}</strong><small>Admin sekolah</small></span>
                        <LogOut size={16} />
                    </button>
                </div>
            </aside>

            <main className="main-area">
                <header className="topbar">
                    <div className="topbar-start">
                        <button className="icon-button mobile-menu" aria-label="Buka navigasi" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button>
                        <div className="breadcrumbs"><span>Portal sekolah</span><ChevronRight size={14} /><strong>{currentTitle}</strong></div>
                    </div>
                    <div className="topbar-actions">
                        <span className={`connection-pill ${connection}`}><span className="status-light" />{connection === 'emulator' ? 'Firebase lokal' : connection === 'connected' ? 'Terhubung' : connection === 'offline' ? 'Tidak terhubung' : 'Menyambungkan'}</span>
                        <button className="icon-button theme-button" aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} onClick={() => setDarkMode((value) => !value)}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button>
                        <button className="icon-button notification-button" aria-label="Notifikasi" onClick={() => setNotice('Belum ada notifikasi baru.')}><Bell size={18} /><span className="notification-dot" /></button>
                        <span className="avatar avatar-user topbar-avatar" aria-label="Alex Rahman">AR</span>
                    </div>
                </header>

                <div className="page-content">
                    <div className="page-heading-row">
                        <div>
                            <h1>{activePage === 'dashboard' ? 'Selamat pagi, Alex' : currentTitle}</h1>
                            <p>{activePage === 'dashboard' ? 'Ringkasan operasional sekolah hari ini.' : currentDescription}</p>
                        </div>
                        {activePage !== 'settings' && <div className="heading-actions">
                            <span className="date-chip"><CalendarDays size={16} />{formatDate()}</span>
                            {['members', 'classes', 'attendance', 'payments', 'events'].includes(activePage) && <button className="button button-primary" onClick={() => openDialog(pageToDialog(activePage))}><Plus size={17} />{getAddLabel(activePage)}</button>}
                        </div>}
                    </div>

                    {connection === 'emulator' && <div className="demo-banner"><span className="demo-spark"><ShieldCheck size={16} /></span><span><strong>Mode demo aktif</strong> — Data tersimpan di Firebase Emulator pada perangkat ini.</span><button aria-label="Tutup informasi mode demo" onClick={(event) => event.currentTarget.parentElement.remove()}><X size={15} /></button></div>}
                    {pageError && <div className="error-banner" role="alert"><span>{pageError}</span><button className="text-button" onClick={loadCurrentPage}>Coba lagi</button></div>}

                    {activePage === 'dashboard' && <DashboardView data={dashboard} loading={loading} onNavigate={setActivePage} onAdd={openDialog} />}
                    {activePage === 'members' && <MembersView rows={pageData.members || []} classes={pageData.classes || []} loading={loading} query={searchQuery} setQuery={setSearchQuery} />}
                    {activePage === 'classes' && <ClassesView rows={pageData.classes || []} loading={loading} />}
                    {activePage === 'attendance' && <AttendanceView rows={pageData.attendance || []} classes={pageData.classes || []} loading={loading} onRecord={() => openDialog('attendance')} />}
                    {activePage === 'payments' && <PaymentsView rows={pageData.payments || []} classes={pageData.classes || []} loading={loading} onAdd={() => openDialog('payment')} />}
                    {activePage === 'events' && <EventsView rows={pageData.events || []} loading={loading} />}
                    {activePage === 'reports' && <ReportsView members={pageData.reportMembers || []} attendance={pageData.reportAttendance || []} payments={pageData.reportPayments || []} summary={pageData.reportSummary} loading={loading} />}
                    {activePage === 'settings' && <SettingsView user={user} darkMode={darkMode} onToggleTheme={() => setDarkMode((value) => !value)} connection={connection} onLogout={handleLogout} />}

                    <footer className="page-footer"><span>© 2026 Classify</span><span className="footer-links"><button onClick={() => setNotice('Panduan admin sekolah sedang disiapkan.')}>Panduan</button><button onClick={() => setNotice('Hubungi administrator sekolah untuk mendapatkan bantuan.')}>Bantuan</button><span className="footer-version">Versi prototipe</span></span></footer>
                </div>
            </main>

            {dialog && <RecordDialog type={dialog.type} students={pageData.students || []} classes={pageData.classes || []} onClose={() => setDialog(null)} onSubmit={handleSave} />}
            {notice && <div className="toast" role="status"><span className="toast-check"><Check size={15} /></span>{notice}<button aria-label="Tutup pesan" onClick={() => setNotice('')}><X size={15} /></button></div>}
        </div>
    );
}

function LoginScreen({ email, setEmail, password, setPassword, onSubmit, error, busy, darkMode, onToggleTheme }) {
    return <main className="login-page">
        <button className="login-theme icon-button" aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} onClick={onToggleTheme}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button>
        <section className="login-card">
            <div className="login-brand"><span className="brand-mark"><GraduationCap size={24} /></span><span className="brand-name">Classify<small>PORTAL SEKOLAH</small></span></div>
            <div className="login-illustration" aria-hidden="true"><div className="orbit orbit-one" /><div className="orbit orbit-two" /><span className="login-book book-back" /><span className="login-book book-mid" /><span className="login-book book-front" /><span className="book-spark spark-a">✦</span><span className="book-spark spark-b">✦</span><span className="book-plant">⌁</span></div>
            <div className="login-copy"><span className="login-eyebrow">ADMINISTRATOR SEKOLAH</span><h1>Ruang sekolahmu,<br /><em>lebih tertata.</em></h1><p>Masuk untuk memantau aktivitas sekolah dan menjaga semuanya berjalan baik hari ini.</p></div>
            <form className="login-form" onSubmit={onSubmit}>
                <label htmlFor="login-email">Email admin</label>
                <input id="login-email" autoComplete="username" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
                <label htmlFor="login-password">Kata sandi</label>
                <input id="login-password" autoComplete="current-password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
                {error && <p className="form-error" role="alert">{error}</p>}
                <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy ? 'Menghubungkan…' : 'Masuk ke portal'}<ArrowRight size={17} /></button>
            </form>
            <div className="login-demo-note"><ShieldCheck size={16} /><span><strong>Akun demo tersedia</strong><small>Gunakan email demo yang dibagikan untuk mengakses data sintetis.</small></span></div>
            <p className="login-legal">Dengan masuk, kamu menyetujui ketentuan penggunaan Classify.</p>
        </section>
    </main>;
}

function DashboardView({ data, loading, onNavigate, onAdd }) {
    const totals = data?.totals || {};
    const attendance = data?.attendance || {};
    const history = attendance.history || [];
    const payments = data?.payments || [];
    const events = data?.upcomingEvents || [];
    const finance = data?.finance || {};
    const studentCount = totals.students || 0;
    const attendanceRate = studentCount ? Math.round((attendance.todayPresent / studentCount) * 100) : 0;
    const paymentTotal = (finance.paidAmount || 0) + (finance.pendingAmount || 0);
    const paymentRate = paymentTotal ? Math.round((finance.paidAmount / paymentTotal) * 100) : 0;
    const chartHistory = history.map((item) => ({ ...item, rate: studentCount ? Math.round((item.hadir / studentCount) * 1000) / 10 : 0 }));
    const financeChart = [
        { name: 'Lunas', value: finance.paidAmount || 0, color: 'var(--mint-strong)' },
        { name: 'Belum lunas', value: finance.pendingAmount || 0, color: 'var(--plum)' },
    ];

    return <div className="dashboard-content">
        <section className="metric-grid" aria-label="Statistik sekolah">
            <MetricCard tone="lavender" icon={<Users size={18} />} label="Total pengguna" value={loading ? '—' : totals.users ?? 0} detail={`${totals.students ?? 0} siswa · ${totals.teachers ?? 0} guru`} />
            <MetricCard tone="mint" icon={<BookOpen size={18} />} label="Total kelas" value={loading ? '—' : totals.classes ?? 0} detail="Rombongan belajar aktif" />
            <MetricCard tone="lilac" icon={<CalendarDays size={18} />} label="Kehadiran hari ini" value={loading ? '—' : `${attendanceRate}%`} detail={`${attendance.todayPresent || 0} dari ${studentCount} siswa hadir`} onClick={() => onNavigate('attendance')} />
            <MetricCard tone="green" icon={<Wallet size={18} />} label="Uang kas bulan ini" value={loading ? '—' : formatCurrency(finance.monthAmount || 0)} detail={`${finance.paidCount || 0} transaksi lunas`} onClick={() => onNavigate('payments')} />
        </section>

        <div className="dashboard-grid dashboard-middle">
            <section className="panel attendance-panel">
                <div className="panel-heading"><div><h2>Catatan kehadiran</h2><p>Tren kehadiran siswa selama 7 hari terakhir.</p></div><button className="select-pill" onClick={() => onNavigate('attendance')}>7 hari <ChevronDown size={14} /></button></div>
                <div className="chart-summary"><div><strong>{loading ? '—' : `${attendanceRate}%`}</strong><span>rata-rata hari ini</span></div><span className="trend-pill"><ArrowUpRightIcon />Hari ini</span></div>
                {chartHistory.length ? <div className="attendance-chart"><Suspense fallback={<div className="chart-empty">Menyiapkan grafik…</div>}><AttendanceChart history={chartHistory} /></Suspense></div> : <div className="chart-empty">{loading ? 'Memuat catatan kehadiran…' : 'Belum ada data kehadiran.'}</div>}
            </section>

            <section className="panel agenda-panel">
                <div className="panel-heading"><div><h2>Agenda terdekat</h2><p>Hal yang perlu disiapkan.</p></div><button className="panel-more" aria-label="Tambah agenda" onClick={() => onAdd('event')}><Plus size={18} /></button></div>
                {events.length ? <div className="agenda-list">{events.slice(0, 4).map((event, index) => <article className="agenda-item" key={event.id}>
                    <div className={`agenda-date date-tone-${index % 4}`}><strong>{getEventDate(event.startsAt).getDate()}</strong><span>{new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(getEventDate(event.startsAt))}</span></div>
                    <div className="agenda-detail"><strong>{event.title}</strong><span><Clock3 size={13} />{getEventDate(event.startsAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · {event.location || 'Sekolah'}</span></div>
                    <button aria-label={`Lihat agenda ${event.title}`} onClick={() => onNavigate('events')}><ArrowRight size={15} /></button>
                </article>)}</div> : <EmptyState message={loading ? 'Memuat agenda…' : 'Belum ada agenda terdekat.'} />}
                <button className="view-all-link" onClick={() => onNavigate('events')}>Lihat semua agenda <ArrowRight size={15} /></button>
            </section>

        </div>

        <div className="dashboard-bottom">
            <section className="panel finance-panel">
                <div className="panel-heading"><div><h2>Uang kas</h2><p>Ringkasan pembayaran terbaru.</p></div><button className="select-pill" onClick={() => onNavigate('payments')}>Bulan ini <ChevronDown size={14} /></button></div>
                <div className="finance-chart-layout">
                    <div className="donut-wrap"><Suspense fallback={<div className="chart-empty">Menyiapkan grafik…</div>}><FinanceDonut data={financeChart} /></Suspense><div className="donut-center"><strong>{paymentRate}%</strong><span>Lunas</span></div></div>
                    <div className="finance-legend"><div><span className="legend-label"><i className="legend-mint" />Lunas</span><strong>{formatCurrency(finance.paidAmount || 0)}</strong></div><div><span className="legend-label"><i className="legend-lilac" />Belum lunas</span><strong>{formatCurrency(finance.pendingAmount || 0)}</strong></div><div className="finance-total"><span className="legend-label"><Wallet size={14} />Terkumpul bulan ini</span><strong>{formatCurrency(finance.monthAmount || 0)}</strong></div></div>
                </div>
            </section>

            <section className="panel recent-payments-panel">
                <div className="panel-heading"><div><h2>Pembayaran terbaru</h2><p>Transaksi iuran dan kegiatan sekolah.</p></div><button className="view-all-link" onClick={() => onNavigate('payments')}>Lihat semua <ArrowRight size={14} /></button></div>
                <p className="table-scroll-cue"><ArrowRight size={13} aria-hidden="true" />Geser tabel untuk melihat kolom lainnya</p><div className="table-wrap" role="region" tabIndex={0} aria-label="Pembayaran terbaru, geser secara horizontal untuk melihat semua kolom"><table className="recent-payments-table"><thead><tr><th>Tanggal</th><th>Kelas</th><th>Uraian</th><th>Jumlah</th><th>Status</th></tr></thead><tbody>{payments.slice(0, 5).map((payment) => <tr key={payment.id}><td>{payment.createdAt?.seconds ? formatDate(new Date(payment.createdAt.seconds * 1000), { day: 'numeric', month: 'short' }) : payment.createdAt?._seconds ? formatDate(new Date(payment.createdAt._seconds * 1000), { day: 'numeric', month: 'short' }) : 'Hari ini'}</td><td>{classLabel(payment.classId, data?.classes)}</td><td><span className="recent-payment-name"><strong>{payment.studentName}</strong><small>{payment.note || 'Pembayaran sekolah'}</small></span></td><td><strong>{formatCurrency(payment.amount)}</strong></td><td><span className={`payment-status ${payment.status === 'lunas' ? 'paid' : 'pending'}`}><span />{payment.status === 'lunas' ? 'Lunas' : 'Menunggu'}</span></td></tr>)}{!payments.length && <tr><td colSpan="5"><EmptyState message={loading ? 'Memuat pembayaran…' : 'Belum ada pembayaran.'} /></td></tr>}</tbody></table></div>
            </section>
        </div>
    </div>;
}

function MetricCard({ tone, icon, label, value, detail, onClick }) {
    return <article className={`metric-card metric-${tone}`}><div className="metric-card-head"><span className="metric-card-icon">{icon}</span>{onClick && <button aria-label={`Buka ${label.toLocaleLowerCase('id-ID')}`} onClick={onClick}><ArrowRight size={15} /></button>}</div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-detail">{detail}</span></article>;
}

function ArrowUpRightIcon() { return <ArrowRight size={13} className="trend-arrow" />; }

function DataPanel({ children, className = '' }) { return <section className={`panel data-panel ${className}`}>{children}</section>; }

function MembersView({ rows, classes, loading, query, setQuery }) {
    const [filter, setFilter] = useState('Semua');
    const visibleRows = rows.filter((row) => filter === 'Semua' || row.role === (filter === 'Siswa' ? 'student' : 'teacher'));
    return <DataPanel>
        <div className="data-toolbar"><div className="filter-tabs" role="tablist" aria-label="Filter peran warga sekolah">{['Semua', 'Siswa', 'Guru'].map((tab) => <button key={tab} role="tab" aria-selected={filter === tab} className={filter === tab ? 'selected' : ''} onClick={() => setFilter(tab)}>{tab}<small>{tab === 'Semua' ? rows.length : rows.filter((row) => row.role === (tab === 'Siswa' ? 'student' : 'teacher')).length}</small></button>)}</div><label className="search-field"><Search size={17} /><span className="sr-only">Cari warga sekolah</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama atau nomor induk" /></label><button className="icon-button export-button" aria-label="Unduh daftar" onClick={() => downloadCsv(visibleRows, 'warga-sekolah.csv')}><Download size={17} /></button></div>
        <div className="table-wrap"><table><thead><tr><th>Nama</th><th>Peran</th><th>Kelas / bidang</th><th>Email</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr></thead><tbody>
            {visibleRows.map((person, index) => <tr key={person.id}><td><span className="person-cell"><span className={`avatar person-tone-${index % 5}`}>{initials(person.fullName)}</span><span><strong>{person.fullName}</strong><small>{person.nis ? `NIS ${person.nis}` : person.subject || 'Warga sekolah'}</small></span></span></td><td><span className={`role-pill ${person.role}`}>{person.role === 'student' ? 'Siswa' : 'Guru'}</span></td><td>{person.classId ? classLabel(person.classId, classes) : person.subject || '—'}</td><td>{person.email || '—'}</td><td><span className="status-label"><i />Aktif</span></td><td><button className="row-more" aria-label={`Aksi untuk ${person.fullName}`}><MoreHorizontal size={18} /></button></td></tr>)}
            {!visibleRows.length && <tr><td colSpan="6"><EmptyState message={loading ? 'Memuat data warga sekolah…' : 'Tidak ada warga sekolah yang cocok.'} /></td></tr>}
        </tbody></table></div>
        <div className="table-footer"><span>Menampilkan <strong>{visibleRows.length}</strong> warga sekolah</span><span className="pagination"><button disabled aria-label="Halaman sebelumnya"><ChevronLeft size={16} /></button><span>1</span><button disabled aria-label="Halaman selanjutnya"><ChevronRight size={16} /></button></span></div>
    </DataPanel>;
}

function ClassesView({ rows, loading }) {
    return <div className="classes-view">
        <div className="class-summary-row"><div><span className="class-summary-number">{rows.length}</span><span>kelas terdaftar</span></div><p>Setiap rombongan belajar punya ruang untuk bertumbuh.</p><span className="summary-flower">✳</span></div>
        {rows.length ? <div className="class-grid">{rows.map((item, index) => <article className={`class-card class-card-${item.accent || ['lavender', 'mint', 'peach', 'blue'][index % 4]}`} key={item.id}>
            <div className="class-card-top"><span className="class-card-icon"><BookOpen size={18} /></span><button aria-label={`Aksi kelas ${item.name}`}><MoreHorizontal size={18} /></button></div><span className="class-grade">{item.grade}</span><h2>{item.name}</h2><div className="class-card-divider" /><div className="class-card-info"><span><Users size={15} />{item.studentCount || 0} siswa</span><span><GraduationCap size={15} />{item.homeroomTeacher || 'Wali belum ditentukan'}</span></div>
        </article>)}</div> : <DataPanel><EmptyState message={loading ? 'Memuat data kelas…' : 'Belum ada kelas yang ditambahkan.'} /></DataPanel>}
    </div>;
}

function AttendanceView({ rows, classes, loading, onRecord }) {
    const today = new Date().toISOString().slice(0, 10);
    const todayRows = rows.filter((item) => item.date === today);
    const counts = { hadir: 0, izin: 0, sakit: 0, alpa: 0 };
    todayRows.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
    return <div className="content-stack">
        <div className="attendance-metrics"><div className="attendance-metric metric-mint"><span>Hadir</span><strong>{counts.hadir}</strong><small><Check size={14} />Siswa tercatat hadir</small></div><div className="attendance-metric metric-lilac"><span>Izin</span><strong>{counts.izin}</strong><small><ArrowDownLeft size={14} />Dengan keterangan</small></div><div className="attendance-metric metric-peach"><span>Sakit</span><strong>{counts.sakit}</strong><small><ArrowDownRight size={14} />Dengan keterangan</small></div><div className="attendance-metric metric-white"><span>Belum tercatat</span><strong>{Math.max(0, 6 - todayRows.length)}</strong><small><Clock3 size={14} />Perlu ditindaklanjuti</small></div></div>
        <DataPanel><div className="section-toolbar"><div><h2>Daftar kehadiran</h2><p>{formatDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long' })}</p></div><button className="button button-soft" onClick={onRecord}><Plus size={16} />Catat kehadiran</button></div>
            <div className="table-wrap"><table><thead><tr><th>Nama siswa</th><th>Kelas</th><th>Tanggal</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr></thead><tbody>{todayRows.map((item, index) => <tr key={item.id}><td><span className="person-cell"><span className={`avatar person-tone-${index % 5}`}>{initials(item.studentName)}</span><strong>{item.studentName}</strong></span></td><td>{classLabel(item.classId, classes)}</td><td>{formatDate(new Date(`${item.date}T12:00:00`), { day: 'numeric', month: 'long' })}</td><td><span className={`attendance-status ${item.status}`}>{attendanceLabel(item.status)}</span></td><td><button className="row-more" aria-label={`Ubah kehadiran ${item.studentName}`} onClick={onRecord}><MoreHorizontal size={18} /></button></td></tr>)}{!todayRows.length && <tr><td colSpan="5"><EmptyState message={loading ? 'Memuat kehadiran…' : 'Belum ada catatan untuk hari ini.'} /></td></tr>}</tbody></table></div>
            <div className="table-footer"><span>Catatan tersimpan di data sekolah.</span><span className="live-mini"><i />Terbaru</span></div>
        </DataPanel>
    </div>;
}

function PaymentsView({ rows, classes, loading, onAdd }) {
    const [filter, setFilter] = useState('semua');
    const filteredRows = rows.filter((item) => filter === 'semua' || item.status === filter);
    const paidTotal = rows.filter((item) => item.status === 'lunas').reduce((sum, item) => sum + (item.amount || 0), 0);
    const pendingCount = rows.filter((item) => item.status !== 'lunas').length;
    return <div className="content-stack">
        <div className="finance-summary"><div className="finance-summary-copy"><span>PEMBAYARAN TERCATAT</span><strong>{formatCurrency(paidTotal)}</strong><small>Dari {rows.length} transaksi terbaru</small></div><div className="finance-separator" /><div className="finance-pending"><span className="pending-icon"><Clock3 size={18} /></span><span><strong>{pendingCount}</strong><small>Transaksi menunggu</small></span><button className="button button-on-dark" onClick={onAdd}><Plus size={16} />Catat pembayaran</button></div><div className="finance-deco" aria-hidden="true"><span /><span /><span /></div></div>
        <DataPanel><div className="section-toolbar"><div><h2>Transaksi terbaru</h2><p>Pembayaran iuran dan kegiatan sekolah.</p></div><label className="sr-only" htmlFor="payment-filter">Filter transaksi</label><select id="payment-filter" className="filter-button" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="semua">Semua transaksi</option><option value="lunas">Lunas</option><option value="menunggu">Menunggu</option></select></div><p className="table-scroll-cue"><ArrowRight size={13} aria-hidden="true" />Geser tabel untuk melihat kolom lainnya</p><div className="table-wrap"><table><thead><tr><th>Siswa</th><th>Kelas</th><th>Catatan</th><th>Tanggal</th><th>Jumlah</th><th>Status</th></tr></thead><tbody>{filteredRows.map((item, index) => <tr key={item.id}><td><span className="person-cell"><span className={`avatar person-tone-${index % 5}`}>{initials(item.studentName)}</span><strong>{item.studentName}</strong></span></td><td>{classLabel(item.classId, classes)}</td><td>{item.note || 'Pembayaran sekolah'}</td><td>{item.createdAt?.seconds ? formatDate(new Date(item.createdAt.seconds * 1000), { day: 'numeric', month: 'short', year: 'numeric' }) : item.createdAt?._seconds ? formatDate(new Date(item.createdAt._seconds * 1000), { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td><td><strong>{formatCurrency(item.amount)}</strong></td><td><span className={`payment-status ${item.status === 'lunas' ? 'paid' : 'pending'}`}><span />{item.status === 'lunas' ? 'Lunas' : 'Menunggu'}</span></td></tr>)}{!filteredRows.length && <tr><td colSpan="6"><EmptyState message={loading ? 'Memuat transaksi…' : 'Belum ada transaksi pada filter ini.'} /></td></tr>}</tbody></table></div></DataPanel>
    </div>;
}

function EventsView({ rows, loading }) {
    const sorted = [...rows].sort((a, b) => getEventDate(a.startsAt) - getEventDate(b.startsAt));
    return <div className="events-layout"><DataPanel className="event-list-panel"><div className="section-toolbar"><div><h2>Jadwal mendatang</h2><p>Catatan agenda sekolah bersama.</p></div><span className="event-count">{rows.length} agenda</span></div>{sorted.length ? <div className="event-list">{sorted.map((item, index) => <article className="event-row" key={item.id}><div className={`agenda-date date-tone-${index % 4}`}><strong>{getEventDate(item.startsAt).getDate()}</strong><span>{new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(getEventDate(item.startsAt))}</span></div><div className="event-row-copy"><span>{item.type || 'Agenda sekolah'}</span><h3>{item.title}</h3><p><Clock3 size={14} />{getEventDate(item.startsAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · {item.location || 'Lokasi belum ditentukan'}</p></div><button className="row-more" aria-label={`Aksi agenda ${item.title}`}><MoreHorizontal size={18} /></button></article>)}</div> : <EmptyState message={loading ? 'Memuat agenda…' : 'Belum ada agenda yang ditambahkan.'} />}</DataPanel><aside className="event-note"><CalendarDays size={20} /><h2>Semua orang satu jadwal.</h2><p>Agenda yang dicatat di portal admin akan menjadi satu sumber informasi untuk guru dan siswa.</p><span className="event-note-bottom">Terhubung ke kalender sekolah <Check size={15} /></span></aside></div>;
}

function ReportsView({ members, attendance, payments, summary, loading }) {
    const students = members.filter((member) => member.role === 'student').length;
    const today = new Date().toISOString().slice(0, 10);
    const todayRecords = attendance.filter((item) => item.date === today);
    const present = todayRecords.filter((item) => item.status === 'hadir').length;
    const paid = payments.filter((item) => item.status === 'lunas').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    return <div className="reports-layout">
        <section className="reports-intro"><span className="reports-intro-icon"><Download size={19} /></span><div><h2>Angka yang membantu melihat lebih jelas.</h2><p>Ringkasan ini dibuat dari data sekolah yang tercatat hari ini.</p></div><span className="reports-period">Semester ganjil · 2026/2027</span></section>
        <div className="report-cards">
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-mint"><Check size={17} /></span><span className="report-category">KEHADIRAN</span></div><strong>{loading ? '—' : `${students ? Math.round((present / students) * 100) : 0}%`}</strong><h2>Kehadiran hari ini</h2><p>{present} dari {students} siswa tercatat hadir.</p><button className="report-download" onClick={() => downloadCsv(attendance, 'laporan-kehadiran.csv', ['date', 'studentName', 'classId', 'status'])}><Download size={14} />Unduh CSV<ArrowRight size={14} /></button></DataPanel>
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-lilac"><Wallet size={17} /></span><span className="report-category">UANG KAS</span></div><strong>{loading ? '—' : formatCurrency(paid)}</strong><h2>Pembayaran lunas</h2><p>{payments.filter((item) => item.status === 'lunas').length} transaksi dari {payments.length} catatan terakhir.</p><button className="report-download" onClick={() => downloadCsv(payments, 'laporan-pembayaran.csv', ['studentName', 'classId', 'note', 'amount', 'status'])}><Download size={14} />Unduh CSV<ArrowRight size={14} /></button></DataPanel>
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-peach"><Users size={17} /></span><span className="report-category">PENGGUNA</span></div><strong>{loading ? '—' : summary?.totals?.users ?? 0}</strong><h2>Warga sekolah aktif</h2><p>{summary?.totals?.students ?? 0} siswa dan {summary?.totals?.teachers ?? 0} guru.</p><button className="report-download" onClick={() => downloadCsv(members, 'laporan-pengguna.csv')}><Download size={14} />Unduh CSV<ArrowRight size={14} /></button></DataPanel>
        </div>
            <DataPanel className="report-footnote"><ShieldCheck size={17} /><span>Laporan ini berisi data sintetis untuk demonstrasi, bukan data sekolah nyata.</span></DataPanel>
    </div>;
}

function SettingsView({ user, darkMode, onToggleTheme, connection, onLogout }) {
    return <div className="settings-layout"><DataPanel className="settings-panel"><div className="section-toolbar"><div><h2>Preferensi tampilan</h2><p>Sesuaikan ruang kerja agar nyaman digunakan.</p></div></div><div className="setting-row"><span className="setting-icon"><Moon size={18} /></span><span className="setting-copy"><strong>Tampilan gelap</strong><small>Kurangi cahaya layar saat suasana lebih redup.</small></span><button className={`switch ${darkMode ? 'on' : ''}`} role="switch" aria-checked={darkMode} aria-label="Tampilan gelap" onClick={onToggleTheme}><span /></button></div><div className="setting-row"><span className="setting-icon connection-setting"><ShieldCheck size={18} /></span><span className="setting-copy"><strong>Koneksi data</strong><small>{connection === 'emulator' ? 'Firebase Emulator lokal — data hanya di perangkat ini.' : connection === 'connected' ? 'Firebase terhubung.' : 'Belum tersambung ke server lokal.'}</small></span><span className={`connection-pill ${connection}`}><span className="status-light" />{connection === 'emulator' ? 'Lokal' : connection === 'connected' ? 'Terhubung' : 'Offline'}</span></div><div className="setting-row"><span className="setting-icon"><ShieldCheck size={18} /></span><span className="setting-copy"><strong>Perlindungan data</strong><small>Akses API admin diverifikasi dengan Firebase Authentication.</small></span><span className="setting-verified"><Check size={14} />Aktif</span></div><div className="settings-footnote">Akun demo dan semua data yang tampil merupakan data sintetis untuk keperluan prototipe.</div></DataPanel><DataPanel className="account-settings"><span className="avatar avatar-large avatar-user">{initials(user?.displayName || user?.email || 'Admin Demo')}</span><h2>{user?.displayName || 'Admin Demo'}</h2><p>{user?.email || ''}</p><span className="role-pill admin">Administrator sekolah</span><button className="button button-soft logout-button" onClick={onLogout}><LogOut size={16} />Keluar dari akun demo</button></DataPanel></div>;
}

function RecordDialog({ type, students, classes, onClose, onSubmit }) {
    const ref = useRef(null);
    useEffect(() => {
        if (!ref.current?.open) ref.current?.showModal();
    }, []);
    const content = {
        member: { title: 'Tambah warga sekolah', subtitle: 'Isi informasi dasar untuk akun baru.', action: 'Simpan data' },
        class: { title: 'Tambah kelas', subtitle: 'Buat rombongan belajar baru.', action: 'Simpan kelas' },
        attendance: { title: 'Catat kehadiran', subtitle: 'Simpan status siswa untuk hari ini.', action: 'Simpan kehadiran' },
        payment: { title: 'Catat pembayaran', subtitle: 'Tambahkan transaksi ke catatan keuangan.', action: 'Simpan pembayaran' },
        event: { title: 'Tambah agenda', subtitle: 'Bagikan jadwal kegiatan sekolah.', action: 'Simpan agenda' },
    }[type];
    return <dialog className="dialog" ref={ref} onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === ref.current) onClose(); }}>
        <div className="dialog-heading"><div><span className="dialog-icon"><Plus size={19} /></span><h2>{content.title}</h2><p>{content.subtitle}</p></div><button className="icon-button" aria-label="Tutup" onClick={onClose}><X size={18} /></button></div>
        <form className="dialog-form" onSubmit={onSubmit}>
            {type === 'member' && <><label>Nama lengkap<input name="fullName" placeholder="Contoh: Dinda Maharani" required autoFocus /></label><label>Peran<select name="role" required><option value="student">Siswa</option><option value="teacher">Guru</option></select></label><label>Email (opsional)<input type="email" name="email" placeholder="nama@sekolah.sch.id" /></label><label>Kelas<select name="classId"><option value="">Belum ditentukan</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></>}
            {type === 'class' && <><label>Nama kelas<input name="name" placeholder="Contoh: XI-C" required autoFocus /></label><label>Tingkat<select name="grade"><option>Kelas X</option><option>Kelas XI</option><option>Kelas XII</option></select></label><label>Wali kelas<input name="homeroomTeacher" placeholder="Nama guru" /></label></>}
            {type === 'attendance' && <><label>Nama siswa<select name="studentId" required autoFocus><option value="">Pilih siswa</option>{students.map((item) => <option key={item.id} value={item.id}>{item.fullName} · {classLabel(item.classId, classes)}</option>)}</select></label><label>Status kehadiran<select name="status" required><option value="hadir">Hadir</option><option value="izin">Izin</option><option value="sakit">Sakit</option><option value="alpa">Tanpa keterangan</option></select></label><p className="form-hint">Tanggal dicatat sebagai hari ini.</p></>}
            {type === 'payment' && <><label>Nama siswa<select name="studentId" required autoFocus><option value="">Pilih siswa</option>{students.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label><label>Jumlah pembayaran<input name="amount" type="number" min="1" step="1000" placeholder="150000" required /></label><label>Catatan<input name="note" placeholder="Iuran kelas bulan ini" /></label></>}
            {type === 'event' && <><label>Nama agenda<input name="title" placeholder="Contoh: Pertemuan wali murid" required autoFocus /></label><label>Jenis kegiatan<select name="type"><option>Kegiatan sekolah</option><option>Akademik</option><option>Rapat</option><option>Ekstrakurikuler</option></select></label><div className="form-split"><label>Tanggal & waktu<input name="startsAt" type="datetime-local" required /></label><label>Lokasi<input name="location" placeholder="Aula sekolah" /></label></div></>}
            <div className="dialog-actions"><button className="button button-quiet" type="button" onClick={onClose}>Batal</button><button className="button button-primary" type="submit">{content.action}<ArrowRight size={16} /></button></div>
        </form>
    </dialog>;
}

function EmptyState({ message }) { return <div className="empty-state"><span><BookOpen size={19} /></span><p>{message}</p></div>; }
function downloadCsv(rows, filename, fields = ['fullName', 'role', 'nis', 'classId', 'subject', 'email', 'status']) {
    if (!rows.length) return;
    const csv = [fields.join(','), ...rows.map((row) => fields.map((field) => {
        const raw = row[field];
        const timestampSeconds = raw?.seconds ?? raw?._seconds;
        const value = raw instanceof Date ? raw.toISOString() : Number.isFinite(timestampSeconds) ? new Date(timestampSeconds * 1000).toISOString() : raw;
        return `"${String(value ?? '').replaceAll('"', '""')}"`;
    }).join(','))].join('\r\n');
    const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
}
function initials(name = '') { return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase(); }
function classLabel(classId = '', classes = []) {
    return ({ 'class-x-a': 'X-A', 'class-xi-a': 'XI-A', 'class-xi-b': 'XI-B', 'class-xii-a': 'XII-A' })[classId]
        || classes.find((item) => item.id === classId)?.name
        || (classId.startsWith('class-') ? classId.slice(6).toUpperCase() : '—');
}
function attendanceLabel(status) { return ({ hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', alpa: 'Tanpa keterangan' })[status] || status; }
function pageToDialog(page) { return ({ members: 'member', classes: 'class', attendance: 'attendance', payments: 'payment', events: 'event' })[page] || 'member'; }
function getAddLabel(page) { return ({ members: 'Tambah warga', classes: 'Tambah kelas', attendance: 'Catat kehadiran', payments: 'Catat pembayaran', events: 'Tambah agenda' })[page] || 'Tambah data'; }
export default App;
