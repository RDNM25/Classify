import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import {
    ArrowDownLeft, ArrowDownRight, ArrowLeft, ArrowRight, BookOpen, CalendarDays, Check, ClipboardCheck,
    ChevronDown, ChevronLeft, ChevronRight, Clock3, ClipboardList, Download,
    Eye, EyeOff, LayoutDashboard, LogOut, Menu, Monitor, Moon,
    PanelLeftClose, PanelLeftOpen, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sun, Users, Wallet, X,
} from 'lucide-react';
import { auth, onAuthStateChanged, requestPasswordReset, signInWithEmailAndPassword, signOut, updatePassword } from './lib/supabaseClient';
import { apiRequest } from './services/api';
import { BackupPanel, ClassManagementView, ClassStatsDialog, ManagementWorkspace, StudentProfileDialog } from './AdminFeatures.jsx';
import DashboardCalendar from './components/DashboardCalendar.jsx';
import DateTimePicker from './components/DateTimePicker.jsx';
import TableSkeleton from './components/TableSkeleton.jsx';
import LoadingStatus from './components/LoadingStatus.jsx';
import IntroGate from './components/IntroGate.jsx';
import UiloraSegmented from './components/UiloraSegmented.jsx';

const AttendanceChart = lazy(() => import('./components/AttendanceChart.jsx'));
const FinanceDonut = lazy(() => import('./components/FinanceDonut.jsx'));
gsap.registerPlugin(ScrollTrigger);

const navigation = [
    { id: 'dashboard', label: 'Ringkasan', icon: LayoutDashboard, group: 'Menu utama' },
    { id: 'members', label: 'Pengguna', icon: Users, group: 'Menu utama' },
    { id: 'classes', label: 'Kelas', icon: BookOpen, group: 'Menu utama' },
    { id: 'events', label: 'Akademik', icon: CalendarDays, group: 'Menu utama' },
    { id: 'attendance', label: 'Kehadiran', icon: Check, group: 'Operasional' },
    { id: 'payments', label: 'Uang kas', icon: Wallet, group: 'Operasional' },
    { id: 'admin', label: 'Administrasi', icon: ClipboardList, group: 'Operasional' },
    { id: 'reports', label: 'Laporan', icon: Download, group: 'Operasional' },
];

const pageMeta = {
    dashboard: { title: 'Ringkasan sekolah', description: 'Pantau hal-hal penting di sekolahmu hari ini.' },
    members: { title: 'Pengguna sekolah', description: 'Kelola data siswa dan guru dalam satu tempat.' },
    classes: { title: 'Data kelas', description: 'Atur rombongan belajar dan wali kelas.' },
    attendance: { title: 'Kehadiran', description: 'Catat dan pantau kehadiran siswa dan guru.' },
    payments: { title: 'Uang kas', description: 'Pantau pembayaran dan iuran sekolah.' },
    events: { title: 'Akademik & kalender', description: 'Kelola mata pelajaran, jadwal, penilaian, dan kalender akademik.' },
    admin: { title: 'Administrasi sekolah', description: 'Atur seragam, piket, kegiatan, hari libur, dan pengumuman.' },
    reports: { title: 'Laporan sekolah', description: 'Ringkasan untuk membantu sekolah mengambil langkah berikutnya.' },
    settings: { title: 'Pengaturan', description: 'Atur preferensi portal admin sekolah.' },
};

const formatDate = (date = new Date(), options = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) =>
    new Intl.DateTimeFormat('id-ID', options).format(date);
const formatCurrency = (amount = 0) => new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(amount);
const getEventDate = (value) => value?.seconds ? new Date(value.seconds * 1000) : value?._seconds ? new Date(value._seconds * 1000) : new Date(value);

function App() {
    const [user, setUser] = useState(undefined);
    const [authScreen, setAuthScreen] = useState(() => {
        const queryType = new URLSearchParams(window.location.search).get('type');
        const fragmentType = new URLSearchParams(window.location.hash.slice(1)).get('type');
        return queryType === 'recovery' || fragmentType === 'recovery' ? 'recovery' : 'login';
    });
    const [activePage, setActivePage] = useState('dashboard');
    const [themeMode, setThemeMode] = useState(() => {
        const savedTheme = localStorage.getItem('classify-theme');
        if (['light', 'dark', 'system'].includes(savedTheme)) return savedTheme;
        const legacyTheme = localStorage.getItem('tugasnih-theme');
        return ['light', 'dark'].includes(legacyTheme) ? legacyTheme : 'system';
    });
    const [systemDarkMode, setSystemDarkMode] = useState(() => window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
    const darkMode = themeMode === 'dark' || (themeMode === 'system' && systemDarkMode);
    const [mobileNavOpen, setMobileNavOpen] = useState(false);
    const [isMobileViewport, setIsMobileViewport] = useState(() => window.matchMedia?.('(max-width: 760px)').matches ?? false);
    const [sidebarExpanded, setSidebarExpanded] = useState(() => localStorage.getItem('classify-sidebar-mode') !== 'collapsed');
    const sidebarRef = useRef(null);
    const topbarRef = useRef(null);
    const reduceMotion = useReducedMotion();
    const pageTitleRef = useRef(null);
    const lenisRef = useRef(null);
    const sidebarCloseRef = useRef(null);
    const mobileMenuButtonRef = useRef(null);
    const mobileDrawerWasOpenRef = useRef(false);
    const [connection, setConnection] = useState('checking');
    const [school, setSchool] = useState(null);
    const [dashboard, setDashboard] = useState(null);
    const [focusedEventId, setFocusedEventId] = useState(null);
    const [pageData, setPageData] = useState({});
    const [attendanceMemberType, setAttendanceMemberType] = useState('student');
    const [attendanceSelectedDate, setAttendanceSelectedDate] = useState(() => dateInputValue());
    const [loading, setLoading] = useState(false);
    const [pageError, setPageError] = useState('');
    const [notice, setNotice] = useState('');
    const [dialog, setDialog] = useState(null);
    const [classStatsDialog, setClassStatsDialog] = useState(null);
    const [studentProfile, setStudentProfile] = useState(null);
    const classStatsRequestRef = useRef(0);
    const [accountSetupLink, setAccountSetupLink] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [loginEmail, setLoginEmail] = useState('');
    const [loginPassword, setLoginPassword] = useState('');
    const [loginError, setLoginError] = useState('');
    const [loginNotice, setLoginNotice] = useState('');
    const [loginBusy, setLoginBusy] = useState(false);

    useEffect(() => {
        if (!user || reduceMotion) return undefined;
        const lenis = new Lenis({ duration: 1.05, allowNestedScroll: true, autoRaf: false });
        lenisRef.current = lenis;
        const onScroll = (event) => {
            ScrollTrigger.update();
            topbarRef.current?.classList.toggle('is-scrolled', (event?.scroll ?? window.scrollY) > 1);
        };
        const tick = (time) => lenis.raf(time * 1000);
        lenis.on('scroll', onScroll);
        gsap.ticker.add(tick);
        return () => {
            gsap.ticker.remove(tick);
            lenis.off('scroll', onScroll);
            if (lenisRef.current === lenis) lenisRef.current = null;
            lenis.destroy();
        };
    }, [user, reduceMotion]);

    useEffect(() => {
        if (!user || !topbarRef.current || reduceMotion) return undefined;
        const context = gsap.context(() => {
            gsap.fromTo(topbarRef.current,
                { borderTopLeftRadius: 24, borderTopRightRadius: 24 },
                { borderTopLeftRadius: 0, borderTopRightRadius: 0, ease: 'none', scrollTrigger: { trigger: document.documentElement, start: 'top top', end: '+=100', scrub: 0.5 } });
        });
        return () => context.revert();
    }, [user, reduceMotion]);

    useEffect(() => {
        if (!user || !topbarRef.current) return undefined;
        const topbar = topbarRef.current;
        const updateShadow = () => topbar.classList.toggle('is-scrolled', window.scrollY > 1);
        updateShadow();
        window.addEventListener('scroll', updateShadow, { passive: true });
        return () => {
            window.removeEventListener('scroll', updateShadow);
            topbar.classList.remove('is-scrolled');
        };
    }, [user]);

    useEffect(() => {
        const media = window.matchMedia?.('(prefers-color-scheme: dark)');
        if (!media) return undefined;
        const updateSystemTheme = (event) => setSystemDarkMode(event.matches);
        setSystemDarkMode(media.matches);
        media.addEventListener?.('change', updateSystemTheme);
        return () => media.removeEventListener?.('change', updateSystemTheme);
    }, []);

    useEffect(() => {
        const media = window.matchMedia?.('(max-width: 760px)');
        if (!media) return undefined;
        const updateViewport = () => {
            setIsMobileViewport(media.matches);
            if (!media.matches) setMobileNavOpen(false);
        };
        media.addEventListener?.('change', updateViewport);
        return () => media.removeEventListener?.('change', updateViewport);
    }, []);

    useEffect(() => {
        const drawerIsOpen = isMobileViewport && mobileNavOpen;
        if (drawerIsOpen) {
            window.requestAnimationFrame(() => sidebarCloseRef.current?.focus());
        } else if (mobileDrawerWasOpenRef.current && mobileMenuButtonRef.current?.getClientRects().length) {
            mobileMenuButtonRef.current.focus();
        }
        mobileDrawerWasOpenRef.current = drawerIsOpen;
    }, [isMobileViewport, mobileNavOpen]);

    useEffect(() => {
        const syncThemeFromAnotherTab = (event) => {
            if (event.key === 'classify-theme' && ['light', 'dark', 'system'].includes(event.newValue)) {
                setThemeMode(event.newValue);
            }
        };
        window.addEventListener('storage', syncThemeFromAnotherTab);
        return () => window.removeEventListener('storage', syncThemeFromAnotherTab);
    }, []);

    useEffect(() => {
        document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
        document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light';
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darkMode ? '#111415' : '#F6F7F9');
        localStorage.setItem('classify-theme', themeMode);
        localStorage.setItem('tugasnih-theme', darkMode ? 'dark' : 'light');
    }, [darkMode, themeMode]);

    useEffect(() => {
        localStorage.setItem('classify-sidebar-mode', sidebarExpanded ? 'expanded' : 'collapsed');
    }, [sidebarExpanded]);

    useEffect(() => onAuthStateChanged(auth, (nextUser, event) => {
        setUser(nextUser);
        if (event === 'PASSWORD_RECOVERY') {
            setAuthScreen('recovery');
            setLoginError('');
            setLoginNotice('');
        }
    }), []);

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

    const loadCurrentPage = useCallback(async ({ silent = false } = {}) => {
        if (!user) return;
        if (!silent) {
            setLoading(true);
            setPageError('');
        }
        try {
            if (activePage === 'dashboard') {
                const [summary, profile, calendar] = await Promise.all([
                    loadDashboard(), apiRequest('/me'), apiRequest('/events').catch(() => ({ events: [] })),
                ]);
                setSchool(profile.school);
                setPageData((data) => ({ ...data, dashboard: summary, calendarEvents: calendar.events }));
            } else if (activePage === 'members') {
                const [result, classResult] = await Promise.all([
                    apiRequest(`/members?q=${encodeURIComponent(searchQuery)}`), apiRequest('/classes'),
                ]);
                setPageData((data) => ({ ...data, members: result.members, classes: classResult.classes }));
            } else if (activePage === 'classes') {
                const [classResult, studentResult, teacherResult] = await Promise.all([apiRequest('/classes'), apiRequest('/members?role=student'), apiRequest('/members?role=teacher')]);
                setPageData((data) => ({ ...data, classes: classResult.classes, students: studentResult.members, teachers: teacherResult.members }));
            } else if (activePage === 'attendance') {
                const [attendanceResult, studentsResult, teachersResult, classResult] = await Promise.all([
                    apiRequest('/attendance'), apiRequest('/members?role=student'), apiRequest('/members?role=teacher'), apiRequest('/classes'),
                ]);
                setPageData((data) => ({ ...data, attendance: attendanceResult.attendance, students: studentsResult.members, teachers: teachersResult.members, classes: classResult.classes }));
            } else if (activePage === 'payments') {
                const [paymentsResult, membersResult, classResult] = await Promise.all([apiRequest('/payments'), apiRequest('/members?role=student'), apiRequest('/classes')]);
                setPageData((data) => ({ ...data, payments: paymentsResult.payments, students: membersResult.members, classes: classResult.classes }));
            } else if (activePage === 'events') {
                const [events, subjects, schedules, assignments, grades, classes, teachers, students] = await Promise.all([
                    apiRequest('/events'), apiRequest('/resources/subjects'), apiRequest('/resources/schedules'),
                    apiRequest('/resources/assignments'), apiRequest('/resources/grades'), apiRequest('/classes'),
                    apiRequest('/members?role=teacher'), apiRequest('/members?role=student'),
                ]);
                setPageData((data) => ({ ...data, events: events.events, subjects: subjects.items, schedules: schedules.items, assignments: assignments.items, grades: grades.items, classes: classes.classes, teachers: teachers.members, students: students.members }));
            } else if (activePage === 'admin') {
                const [uniforms, duties, events, classes, uniformViolations, supportFeedback] = await Promise.all([apiRequest('/resources/uniforms'), apiRequest('/resources/duties'), apiRequest('/events'), apiRequest('/classes'), apiRequest('/resources/uniform-violations'), apiRequest('/support-feedback').catch(() => ({ items: [] }))]);
                setPageData((data) => ({ ...data, uniforms: uniforms.items, duties: duties.items, events: events.events, classes: classes.classes, uniformViolations: uniformViolations.items, supportFeedback: supportFeedback.items }));
            } else if (activePage === 'reports') {
                const [summary, members, attendance, payments, grades, events, assignments, auditLogs] = await Promise.all([
                    loadDashboard(), apiRequest('/members'), apiRequest('/attendance'), apiRequest('/payments'),
                    apiRequest('/resources/grades'), apiRequest('/events'), apiRequest('/resources/assignments'), apiRequest('/audit-logs?limit=100'),
                ]);
                setPageData((data) => ({ ...data, reportSummary: summary, reportMembers: members.members, reportAttendance: attendance.attendance, reportPayments: payments.payments, reportGrades: grades.items, reportEvents: events.events, reportAssignments: assignments.items, reportAuditLogs: auditLogs.logs }));
            } else if (activePage === 'settings') {
                const profile = await apiRequest('/me');
                setSchool(profile.school);
            }
        } catch (error) {
            if (!silent) setPageError(error.message || 'Data belum dapat dimuat.');
        } finally {
            if (!silent) setLoading(false);
        }
    }, [activePage, loadDashboard, searchQuery, user]);

    useEffect(() => { loadCurrentPage(); }, [loadCurrentPage]);

    useEffect(() => {
        if (!user) return undefined;
        const refreshData = () => {
            if (document.visibilityState !== 'visible') return;
            if (activePage !== 'reports') loadDashboard().catch(() => {});
            if (activePage === 'dashboard') {
                apiRequest('/events').then((result) => setPageData((data) => ({ ...data, calendarEvents: result.events }))).catch(() => {});
            } else {
                loadCurrentPage({ silent: true });
            }
        };
        const timer = window.setInterval(refreshData, 30_000);
        return () => window.clearInterval(timer);
    }, [activePage, loadCurrentPage, loadDashboard, user]);

    useEffect(() => {
        if (!notice) return undefined;
        const timer = window.setTimeout(() => setNotice(''), 3200);
        return () => window.clearTimeout(timer);
    }, [notice]);

    const currentTitle = pageMeta[activePage]?.title || 'Ringkasan sekolah';
    const currentDescription = pageMeta[activePage]?.description || '';

    const resetPageScroll = () => {
        topbarRef.current?.classList.remove('is-scrolled');
        if (lenisRef.current) {
            lenisRef.current.scrollTo(0, { immediate: true });
            return;
        }
        document.documentElement.scrollTop = 0;
        document.body.scrollTop = 0;
    };

    const navigateTo = (page) => {
        if (page !== 'dashboard') setFocusedEventId(null);
        const update = () => flushSync(() => {
            setActivePage(page);
            setMobileNavOpen(false);
            resetPageScroll();
        });
        if (page === activePage) {
            setMobileNavOpen(false);
            resetPageScroll();
            return;
        }

        const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        if (typeof document.startViewTransition === 'function' && !prefersReducedMotion) {
            try {
                const transition = document.startViewTransition(update);
                transition.finished
                    .then(() => {
                        resetPageScroll();
                        pageTitleRef.current?.focus({ preventScroll: true });
                    })
                    .catch(() => {});
                return;
            } catch {
                // A browser can decline a transition while another one is settling.
            }
        }

        setActivePage(page);
        setMobileNavOpen(false);
        window.requestAnimationFrame(() => {
            resetPageScroll();
            pageTitleRef.current?.focus({ preventScroll: true });
        });
    };

    const handleLogin = async (event) => {
        event.preventDefault();
        setLoginBusy(true);
        setLoginError('');
        setLoginNotice('');
        try {
            await signInWithEmailAndPassword(auth, loginEmail, loginPassword);
        } catch (error) {
            setLoginError(error.code === 'invalid_credentials'
                ? 'Email atau kata sandi tidak cocok.'
                : error.message || 'Koneksi ke Supabase belum tersedia.');
        } finally {
            setLoginBusy(false);
        }
    };

    const handleForgotPassword = async (event) => {
        event.preventDefault();
        setLoginBusy(true);
        setLoginError('');
        setLoginNotice('');
        try {
            await requestPasswordReset(loginEmail);
            setAuthScreen('login');
            setLoginNotice('Jika alamat email terdaftar, tautan pemulihan kata sandi akan dikirim.');
        } catch (error) {
            setLoginError(error.message || 'Tautan pemulihan belum dapat dikirim.');
        } finally {
            setLoginBusy(false);
        }
    };

    const handlePasswordReset = async (event, newPassword) => {
        event.preventDefault();
        setLoginBusy(true);
        setLoginError('');
        setLoginNotice('');
        try {
            await updatePassword(newPassword);
            await signOut();
            setUser(null);
            setLoginPassword('');
            setAuthScreen('login');
            setLoginNotice('Kata sandi berhasil diperbarui. Silakan masuk.');
        } catch (error) {
            setLoginError(error.message || 'Kata sandi belum berhasil diperbarui. Buka kembali tautan pemulihan terbaru.');
        } finally {
            setLoginBusy(false);
        }
    };

    const changeAuthScreen = (screen) => {
        setLoginError('');
        setLoginNotice('');
        setAuthScreen(screen);
    };

    const handleLogout = () => signOut(auth);

    const handleSave = async (event) => {
        event.preventDefault();
        if (!dialog) return;
        const formData = new FormData(event.currentTarget);
        const payload = Object.fromEntries(formData.entries());
        const recordId = dialog.record?.id;
        const method = recordId ? 'PATCH' : 'POST';
        try {
            let setupLink = '';
            if (dialog.type === 'member') {
                const result = await apiRequest(`/members${recordId ? `/${recordId}` : ''}`, { method, body: JSON.stringify(payload) });
                setupLink = result.setupLink || '';
            }
            if (dialog.type === 'class') await apiRequest(`/classes${recordId ? `/${recordId}` : ''}`, { method, body: JSON.stringify(payload) });
            if (dialog.type === 'payment') await apiRequest(`/payments${recordId ? `/${recordId}` : ''}`, { method, body: JSON.stringify(payload) });
            if (dialog.type === 'event') {
                payload.startsAt = new Date(payload.startsAt).toISOString();
                await apiRequest(`/events${recordId ? `/${recordId}` : ''}`, { method, body: JSON.stringify(payload) });
            }
            if (dialog.type === 'attendance') {
                const memberType = payload.memberType === 'teacher' ? 'teacher' : 'student';
                const memberId = payload.memberId || payload.studentId || payload.teacherId;
                const member = (memberType === 'teacher' ? pageData.teachers : pageData.students)?.find((entry) => entry.id === memberId);
                const attendanceDate = payload.date || dialog.record?.date || attendanceSelectedDate || dateInputValue();
                await apiRequest(`/attendance${recordId ? `/${recordId}` : ''}`, {
                    method,
                    body: JSON.stringify({ memberType, memberId, date: attendanceDate, status: payload.status, ...(memberType === 'student' ? { classId: member?.classId || '' } : {}) }),
                });
                setAttendanceMemberType(memberType);
                if (!recordId) setAttendanceSelectedDate(attendanceDate);
            }
            if (['subjects', 'schedules', 'assignments', 'grades', 'uniforms', 'duties'].includes(dialog.type)) {
                if (dialog.type === 'assignments') payload.dueAt = new Date(payload.dueAt).toISOString();
                await apiRequest(`/resources/${dialog.type}${recordId ? `/${recordId}` : ''}`, { method, body: JSON.stringify(payload) });
            }
            setDialog(null);
            setNotice(setupLink ? 'Akun dibuat. Bagikan tautan untuk mengatur kata sandi.' : recordId ? 'Perubahan berhasil disimpan.' : 'Data berhasil disimpan.');
            if (setupLink) setAccountSetupLink(setupLink);
            await Promise.all([loadCurrentPage(), loadDashboard()]);
        } catch (error) {
            setNotice(error.message || 'Data belum berhasil disimpan.');
        }
    };

    const openDialog = (type, record = null, initialValues = {}) => setDialog({ type, record, initialValues });

    const openAssignmentDialog = async () => {
        try {
            const [subjects, classes, teachers] = await Promise.all([
                apiRequest('/resources/subjects'), apiRequest('/classes'), apiRequest('/members?role=teacher'),
            ]);
            setPageData((data) => ({ ...data, subjects: subjects.items, classes: classes.classes, teachers: teachers.members }));
            openDialog('assignments');
        } catch (error) {
            setNotice(error.message || 'Data untuk tugas belum dapat dimuat.');
        }
    };

    const openClassStats = async (record) => {
        const requestId = ++classStatsRequestRef.current;
        setClassStatsDialog({ record, stats: null, loading: true, error: '' });
        try {
            const result = await apiRequest(`/classes?statsFor=${encodeURIComponent(record.id)}`);
            if (requestId === classStatsRequestRef.current) setClassStatsDialog({ record, stats: result.stats, loading: false, error: '' });
        } catch (error) {
            if (requestId === classStatsRequestRef.current) setClassStatsDialog({ record, stats: null, loading: false, error: error.message || 'Statistik kelas belum dapat dimuat.' });
        }
    };

    const closeClassStats = () => {
        classStatsRequestRef.current += 1;
        setClassStatsDialog(null);
    };

    const toggleMemberStatus = async (member) => {
        const status = member.status === 'inactive' ? 'active' : 'inactive';
        try {
            await apiRequest(`/members/${member.id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    fullName: member.fullName, role: member.role, email: member.email || '', nis: member.nis || '',
                    phone: member.phone || '', subject: member.subject || '', classId: member.classId || '', status,
                }),
            });
            setNotice(status === 'active' ? 'Pengguna diaktifkan kembali.' : 'Pengguna dinonaktifkan.');
            await Promise.all([loadCurrentPage(), loadDashboard()]);
        } catch (error) { setNotice(error.message || 'Status pengguna belum berhasil diperbarui.'); }
    };

    const createMemberAccess = async (member) => {
        try {
            const result = await apiRequest(`/members/${member.id}/account`, { method: 'POST' });
            setAccountSetupLink(result.setupLink);
            setNotice('Tautan pengaturan kata sandi siap dibagikan.');
            await loadCurrentPage();
        } catch (error) { setNotice(error.message || 'Akun belum berhasil dibuat.'); }
    };

    const saveSchoolSettings = async (payload) => {
        try {
            const result = await apiRequest('/school', { method: 'PATCH', body: JSON.stringify(payload) });
            setSchool((current) => ({ ...current, ...payload, ...result.school }));
            setNotice('Pengaturan sekolah berhasil disimpan.');
        } catch (error) { setNotice(error.message || 'Pengaturan sekolah belum berhasil disimpan.'); }
    };

    const downloadBackup = async () => {
        try {
            const backup = await apiRequest('/backup');
            downloadJson(backup, `classify-backup-${new Date().toISOString().slice(0, 10)}.json`);
            setNotice('Backup data berhasil diunduh.');
        } catch (error) { setNotice(error.message || 'Backup belum berhasil dibuat.'); }
    };

    const restoreBackup = async (file) => {
        try {
            const backup = JSON.parse(await file.text());
            const result = await apiRequest('/backup/restore', { method: 'POST', body: JSON.stringify(backup) });
            setNotice(`${result.restored} catatan dipulihkan.`);
            await Promise.all([loadCurrentPage(), loadDashboard()]);
            return true;
        } catch (error) { setNotice(error.message || 'File backup tidak dapat dipulihkan.'); return false; }
    };

    if (user === undefined) return <div className="boot-screen"><span className="brand-mark"><ClassifyMark /></span><span>Menyiapkan ruang kerja…</span></div>;
    if (!user || authScreen !== 'login') return <IntroGate active={!user && authScreen === 'login'}><LoginScreen
        screen={authScreen}
        email={loginEmail}
        setEmail={setLoginEmail}
        password={loginPassword}
        setPassword={setLoginPassword}
        onSubmit={authScreen === 'forgot' ? handleForgotPassword : authScreen === 'recovery' ? handlePasswordReset : handleLogin}
        onScreenChange={changeAuthScreen}
        error={loginError}
        notice={loginNotice}
        busy={loginBusy}
        darkMode={darkMode}
        reduceMotion={reduceMotion}
        onToggleTheme={() => setThemeMode(darkMode ? 'light' : 'dark')}
    /></IntroGate>;

    const handleSidebarKeyDown = (event) => {
        if (!isMobileViewport || !mobileNavOpen) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            setMobileNavOpen(false);
            return;
        }
        if (event.key !== 'Tab') return;

        const focusable = [...(sidebarRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]') || [])]
            .filter((element) => element.getClientRects().length > 0);
        if (!focusable.length) {
            event.preventDefault();
            return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!sidebarRef.current?.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
        } else if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
        }
    };

    return (
        <motion.div
            className={`app-shell ${sidebarExpanded ? 'sidebar-expanded' : 'sidebar-collapsed'}`}
            initial={reduceMotion ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.48, ease: [0.16, 1, 0.3, 1] }}
        >
            {mobileNavOpen && isMobileViewport && <button type="button" className="mobile-scrim" aria-label="Tutup menu" onClick={() => setMobileNavOpen(false)} />}
            <aside ref={sidebarRef} id="classify-sidebar" className={`sidebar ${sidebarExpanded ? 'is-expanded' : 'is-collapsed'} ${mobileNavOpen && isMobileViewport ? 'is-open' : ''}`} aria-label="Navigasi utama" role={mobileNavOpen && isMobileViewport ? 'dialog' : undefined} aria-modal={mobileNavOpen && isMobileViewport ? 'true' : undefined} onKeyDown={handleSidebarKeyDown}>
                <div className="brand-lockup">
                    <span className="brand-mark"><ClassifyMark /></span>
                    <span className="brand-name">Classify<small>PORTAL SEKOLAH</small></span>
                    <button type="button" className="icon-button sidebar-toggle" aria-label={sidebarExpanded ? 'Ciutkan navigasi' : 'Perluas navigasi'} aria-expanded={sidebarExpanded} aria-controls="classify-sidebar-navigation" title={sidebarExpanded ? 'Ciutkan navigasi' : 'Perluas navigasi'} onClick={() => setSidebarExpanded((expanded) => !expanded)}>
                        {sidebarExpanded ? <PanelLeftClose size={18} aria-hidden="true" /> : <PanelLeftOpen size={18} aria-hidden="true" />}
                    </button>
                    <button ref={sidebarCloseRef} type="button" className="icon-button sidebar-close" aria-label="Tutup navigasi" onClick={() => setMobileNavOpen(false)}><X size={18} aria-hidden="true" /></button>
                </div>

                <div className="sidebar-nav-content" id="classify-sidebar-navigation">
                    <div className="sidebar-menu-scroll">
                        {['Menu utama', 'Operasional'].map((group) => {
                            const items = navigation.filter((item) => item.group === group);
                            return <div className="nav-group" key={group}>
                                <p className="nav-heading"><span className={`nav-group-dot ${group === 'Menu utama' ? 'nav-group-dot-plum' : 'nav-group-dot-mint'}`} aria-hidden="true" /><span>{group}</span></p>
                                <nav aria-label={`Navigasi ${group.toLocaleLowerCase('id-ID')}`}>
                                    {items.map(({ id, label, icon: Icon }) => (
                                        <button type="button" key={id} className={`nav-link ${activePage === id ? 'active' : ''}`} onClick={() => navigateTo(id)} aria-label={!sidebarExpanded ? label : undefined} title={!sidebarExpanded ? label : undefined} aria-current={activePage === id ? 'page' : undefined}>
                                            <Icon size={18} strokeWidth={1.9} aria-hidden="true" /><span>{label}</span>
                                            {id === 'attendance' && <span className="nav-dot" aria-hidden="true" />}
                                        </button>
                                    ))}
                                </nav>
                            </div>;
                        })}
                    </div>
                </div>

                <div className="sidebar-bottom">
                    <button type="button" className={`nav-link settings-nav-link ${activePage === 'settings' ? 'active' : ''}`} onClick={() => navigateTo('settings')} aria-label={!sidebarExpanded ? 'Pengaturan' : undefined} title={!sidebarExpanded ? 'Pengaturan' : undefined} aria-current={activePage === 'settings' ? 'page' : undefined}>
                        <Settings2 size={18} strokeWidth={1.9} aria-hidden="true" /><span>Pengaturan</span>
                    </button>
                    <button type="button" className="account-row" onClick={handleLogout} title={`Keluar dari akun ${user?.displayName || 'Admin Demo'}`}>
                        <span className="avatar avatar-user">{initials(user?.displayName || user?.email || 'Admin Demo')}</span>
                        <span><strong>{user?.displayName || 'Admin Demo'}</strong><small>Admin sekolah</small></span>
                        <LogOut size={16} aria-hidden="true" /><span className="sr-only">Keluar</span>
                    </button>
                </div>
            </aside>

            <main className="main-area" inert={isMobileViewport && mobileNavOpen}>
                <header ref={topbarRef} className="topbar">
                    <div className="topbar-start">
                        <button ref={mobileMenuButtonRef} type="button" className="icon-button mobile-menu" aria-label="Buka navigasi" aria-controls="classify-sidebar" aria-expanded={mobileNavOpen} onClick={() => setMobileNavOpen(true)}><Menu size={20} aria-hidden="true" /></button>
                        <motion.div key={activePage} className="breadcrumbs" initial={reduceMotion ? false : { opacity: 0.55, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduceMotion ? 0 : 0.25, ease: 'easeOut' }}><span>Portal sekolah</span><ChevronRight size={14} /><strong>{currentTitle}</strong></motion.div>
                    </div>
                </header>

                <div className="page-content">
                    <div className="page-heading-row">
                        <div>
                            <h1 ref={pageTitleRef} tabIndex="-1">{activePage === 'dashboard' ? 'Selamat pagi, Alex' : currentTitle}</h1>
                            <p>{activePage === 'dashboard' ? 'Ringkasan operasional sekolah hari ini.' : currentDescription}</p>
                        </div>
                        {activePage !== 'settings' && <div className="heading-actions">
                            <span className="date-chip"><CalendarDays size={16} />{formatDate()}</span>
                            {activePage === 'classes' && <button type="button" className="button button-soft" onClick={() => { setSearchQuery(''); navigateTo('members'); }}><Users size={17} aria-hidden="true" />Kelola penempatan kelas</button>}
                            {['members', 'classes', 'attendance', 'payments'].includes(activePage) && <button className="button button-primary" onClick={() => openDialog(pageToDialog(activePage), null, activePage === 'attendance' ? { memberType: attendanceMemberType, date: attendanceSelectedDate } : {})}><Plus size={17} />{getAddLabel(activePage)}</button>}
                        </div>}
                    </div>

                    {connection === 'emulator' && <div className="demo-banner"><span className="demo-spark"><ShieldCheck size={16} /></span><span><strong>Mode demo aktif</strong> — Autentikasi memakai Firebase Emulator; data sekolah tersimpan di Supabase.</span><button aria-label="Tutup informasi mode demo" onClick={(event) => event.currentTarget.parentElement.remove()}><X size={15} /></button></div>}

                    {pageError && <div className="error-banner" role="alert"><span>{pageError}</span><button className="text-button" onClick={loadCurrentPage}>Coba lagi</button></div>}

                    <div className="workspace-view">
                        {activePage === 'dashboard' && <DashboardView data={dashboard} calendarEvents={pageData.calendarEvents || []} focusedEventId={focusedEventId} loading={loading} onNavigate={navigateTo} onAdd={openDialog} onAddAssignment={openAssignmentDialog} onFocusEvent={(event) => { setFocusedEventId(event.id); document.getElementById('dashboard-calendar-title')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />}
                        {activePage === 'members' && <MembersView rows={pageData.members || []} classes={pageData.classes || []} loading={loading} query={searchQuery} setQuery={setSearchQuery} onEdit={(record) => openDialog('member', record)} onToggleStatus={toggleMemberStatus} onCreateAccess={createMemberAccess} onViewProfile={setStudentProfile} />}
                        {activePage === 'classes' && <ClassManagementView rows={pageData.classes || []} students={pageData.students || []} loading={loading} onEdit={(record) => openDialog('class', record)} onViewStats={openClassStats} onViewStudent={setStudentProfile} />}
                        {activePage === 'attendance' && <AttendanceView rows={pageData.attendance || []} students={pageData.students || []} teachers={pageData.teachers || []} classes={pageData.classes || []} memberType={attendanceMemberType} onMemberTypeChange={setAttendanceMemberType} selectedDate={attendanceSelectedDate} onDateChange={setAttendanceSelectedDate} loading={loading} onRecord={() => openDialog('attendance', null, { memberType: attendanceMemberType, date: attendanceSelectedDate })} onEdit={(record) => openDialog('attendance', record)} />}
                        {activePage === 'payments' && <PaymentsView rows={pageData.payments || []} students={pageData.students || []} classes={pageData.classes || []} loading={loading} onEdit={(record) => openDialog('payment', record)} />}
                        {activePage === 'events' && <ManagementWorkspace variant="academic" data={pageData} loading={loading} school={school} onAdd={openDialog} onEdit={(type, record) => openDialog(type, record)} onSaveSchool={saveSchoolSettings} />}
                        {activePage === 'admin' && <ManagementWorkspace variant="admin" data={pageData} loading={loading} school={school} onAdd={openDialog} onEdit={(type, record) => openDialog(type, record)} onSaveSchool={saveSchoolSettings} onRefreshViolations={async () => { const result = await apiRequest('/resources/uniform-violations'); setPageData((data) => ({ ...data, uniformViolations: result.items })); }} onRefreshFeedback={async () => { const result = await apiRequest('/support-feedback'); setPageData((data) => ({ ...data, supportFeedback: result.items })); }} onUpdateFeedback={async (id, status) => { const result = await apiRequest('/support-feedback/' + id, { method: 'PATCH', body: JSON.stringify({ status }) }); setPageData((data) => ({ ...data, supportFeedback: (data.supportFeedback || []).map((item) => item.id === id ? { ...item, ...result.item } : item) })); }} />}
                        {activePage === 'reports' && <ReportsView members={pageData.reportMembers || []} attendance={pageData.reportAttendance || []} payments={pageData.reportPayments || []} grades={pageData.reportGrades || []} events={pageData.reportEvents || []} assignments={pageData.reportAssignments || []} auditLogs={pageData.reportAuditLogs || []} summary={pageData.reportSummary} loading={loading} onBackup={downloadBackup} onRestore={restoreBackup} />}
                        {activePage === 'settings' && <SettingsView user={user} themeMode={themeMode} onSetThemeMode={setThemeMode} onLogout={handleLogout} />}
                    </div>

                    <footer className="page-footer"><span>© 2026 Classify</span><span className="footer-links"><button onClick={() => setNotice('Panduan admin sekolah sedang disiapkan.')}>Panduan</button><button onClick={() => setNotice('Hubungi administrator sekolah untuk mendapatkan bantuan.')}>Bantuan</button><span className="footer-version">Versi prototipe</span></span></footer>
                </div>
            </main>

            {dialog && <RecordDialog type={dialog.type} record={dialog.record} initialValues={dialog.initialValues} students={pageData.students || []} classes={pageData.classes || dashboard?.classes || []} teachers={pageData.teachers || pageData.members?.filter((item) => item.role === 'teacher') || []} subjects={pageData.subjects || []} school={school} onClose={() => setDialog(null)} onSubmit={handleSave} />}
            {classStatsDialog && <ClassStatsDialog key={classStatsDialog.record.id} record={classStatsDialog.record} stats={classStatsDialog.stats} loading={classStatsDialog.loading} error={classStatsDialog.error} onClose={closeClassStats} onRetry={() => openClassStats(classStatsDialog.record)} />}
            <StudentProfileDialog student={studentProfile} classes={pageData.classes || []} onClose={() => setStudentProfile(null)} />
            {accountSetupLink && <AccountSetupDialog link={accountSetupLink} onClose={() => setAccountSetupLink('')} />}
            {notice && <div className="toast" role="status"><span className="toast-check"><Check size={15} /></span>{notice}<button aria-label="Tutup pesan" onClick={() => setNotice('')}><X size={15} /></button></div>}
        </motion.div>
    );
}

function LoginScreen({ screen, email, setEmail, password, setPassword, onSubmit, onScreenChange, onReplayIntro, error, notice, busy, darkMode, reduceMotion, onToggleTheme }) {
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [passwordError, setPasswordError] = useState('');
    const photoX = useMotionValue(0);
    const photoY = useMotionValue(0);
    const smoothPhotoX = useSpring(photoX, { stiffness: 90, damping: 24, mass: 0.55 });
    const smoothPhotoY = useSpring(photoY, { stiffness: 90, damping: 24, mass: 0.55 });

    const handleVisualPointerMove = (event) => {
        if (reduceMotion || event.pointerType !== 'mouse') return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const horizontalPosition = (event.clientX - bounds.left) / bounds.width - 0.5;
        const verticalPosition = (event.clientY - bounds.top) / bounds.height - 0.5;
        photoX.set(horizontalPosition * 14);
        photoY.set(verticalPosition * 10);
    };

    const resetVisualPosition = () => {
        photoX.set(0);
        photoY.set(0);
    };

    useEffect(() => {
        setNewPassword('');
        setConfirmPassword('');
        setPasswordError('');
    }, [screen]);

    const submitAuthForm = (event) => {
        if (screen !== 'recovery') return onSubmit(event);
        event.preventDefault();
        if (newPassword.length < 8) {
            setPasswordError('Kata sandi baru harus berisi minimal 8 karakter.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setPasswordError('Konfirmasi kata sandi belum cocok.');
            return;
        }
        setPasswordError('');
        onSubmit(event, newPassword);
    };

    const title = screen === 'recovery' ? 'Atur kata sandi baru' : screen === 'forgot' ? 'Pulihkan akses' : 'Ruang sekolahmu,';
    const description = screen === 'recovery'
        ? 'Buat kata sandi baru untuk melanjutkan menggunakan Classify.'
        : screen === 'forgot'
            ? 'Masukkan email akunmu. Kami akan mengirim tautan pemulihan jika alamat tersebut terdaftar.'
            : 'Masuk untuk memantau aktivitas sekolah dan menjaga semuanya berjalan baik hari ini.';

    return <main className="login-page">
        <div className="login-layout">
            <aside className="login-visual" onPointerMove={handleVisualPointerMove} onPointerLeave={resetVisualPosition}>
                <motion.img className="login-photo" src="/classify-login-photo.png" alt="Tumpukan buku dan catatan dengan perlengkapan belajar berwarna pastel." width="736" height="920" fetchPriority="high" style={{ x: smoothPhotoX, y: smoothPhotoY, scale: reduceMotion ? 1 : 1.04 }} />
                <div className="login-visual-content">
                    <div className="login-brand"><span className="brand-mark"><ClassifyMark /></span><span className="brand-name">Classify<small>PORTAL SEKOLAH</small></span></div>
                    <div className="login-copy"><h1 id="login-heading">{screen === 'login' ? <>Ruang sekolahmu,<br /><em>lebih tertata.</em></> : title}</h1><p>{description}</p></div>
                </div>
                {onReplayIntro && <button type="button" className="intro-replay" onClick={onReplayIntro}><ArrowLeft size={16} aria-hidden="true" /><span>Putar intro lagi</span></button>}
            </aside>
            <section className="login-card" aria-label="Formulir autentikasi Classify">
                <button className="login-theme icon-button" aria-label={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'} onClick={onToggleTheme}>{darkMode ? <Sun size={18} /> : <Moon size={18} />}</button>
                <form className="login-form" onSubmit={submitAuthForm} aria-labelledby="login-heading">
                    {screen !== 'recovery' && <>
                        <label htmlFor="login-email">Email admin</label>
                        <input id="login-email" autoComplete="email" autoCapitalize="none" spellCheck={false} type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="admin@sekolah.sch.id" required />
                    </>}
                    {screen === 'login' && <>
                        <label htmlFor="login-password">Kata sandi</label>
                        <PasswordInput id="login-password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
                        <button className="login-text-button" type="button" onClick={() => onScreenChange('forgot')}>Lupa kata sandi?</button>
                    </>}
                    {screen === 'recovery' && <>
                        <label htmlFor="new-password">Kata sandi baru</label>
                        <PasswordInput id="new-password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={8} required />
                        <label htmlFor="confirm-password">Ulangi kata sandi baru</label>
                        <PasswordInput id="confirm-password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={8} required />
                    </>}
                    {(error || passwordError) && <p className="form-error" role="alert">{passwordError || error}</p>}
                    {notice && <p className="form-success" role="status">{notice}</p>}
                    <button className="button button-primary login-submit" type="submit" disabled={busy}>{busy ? 'Menghubungkan…' : screen === 'recovery' ? 'Simpan kata sandi' : screen === 'forgot' ? 'Kirim tautan pemulihan' : 'Masuk ke portal'}<ArrowRight size={17} /></button>
                </form>
                {screen !== 'login' && <button className="login-text-button login-back-button" type="button" onClick={() => onScreenChange('login')}>Kembali ke masuk</button>}
                <p className="login-legal">Dengan masuk, kamu menyetujui ketentuan penggunaan Classify.</p>
            </section>
        </div>
    </main>;
}

function PasswordInput(props) {
    const [visible, setVisible] = useState(false);
    const toggleLabel = visible ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi';

    return <div className="login-password-control">
        <input {...props} type={visible ? 'text' : 'password'} />
        <button className="login-password-toggle" type="button" aria-label={toggleLabel} title={toggleLabel} onClick={() => setVisible((current) => !current)}>
            {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
    </div>;
}

function ClassifyMark() {
    return <img className="classify-mark" src="/classify-mark.svg" alt="" aria-hidden="true" />;
}

function DashboardView({ data, calendarEvents, focusedEventId, loading, onNavigate, onAdd, onAddAssignment, onFocusEvent }) {
    const totals = data?.totals || {};
    const attendance = data?.attendance || {};
    const history = attendance.history || [];
    const [attendanceRange, setAttendanceRange] = useState(7);
    const [financePeriod, setFinancePeriod] = useState('thisMonth');
    const payments = data?.payments || [];
    const events = data?.upcomingEvents || [];
    const assignments = data?.ongoingAssignments || [];
    const assignmentCount = data?.ongoingAssignmentCount ?? assignments.length;
    const finance = data?.finance || {};
    const periodFinance = finance.periods?.[financePeriod] || { paidAmount: 0, pendingAmount: 0, paidCount: 0 };
    const financePeriodLabel = { thisMonth: 'Bulan ini', lastMonth: 'Bulan lalu', all: 'Semua waktu' }[financePeriod];
    const studentCount = totals.students || 0;
    const attendanceRate = studentCount ? Math.round((attendance.todayPresent / studentCount) * 100) : 0;
    const paymentTotal = periodFinance.paidAmount + periodFinance.pendingAmount;
    const paymentRate = paymentTotal ? Math.round((periodFinance.paidAmount / paymentTotal) * 100) : 0;
    const rangeEnd = new Date();
    rangeEnd.setUTCHours(0, 0, 0, 0);
    const historyByDate = new Map(history.map((item) => [item.date, item]));
    const chartHistory = Array.from({ length: attendanceRange }, (_, index) => {
        const date = new Date(rangeEnd);
        date.setUTCDate(rangeEnd.getUTCDate() - attendanceRange + index + 1);
        const dateKey = date.toISOString().slice(0, 10);
        const item = historyByDate.get(dateKey);
        return item
            ? { ...item, recorded: true, rate: studentCount ? Math.round((item.hadir / studentCount) * 1000) / 10 : 0 }
            : { date: dateKey, recorded: false, rate: 0 };
    });
    const recordedChartHistory = chartHistory.filter((item) => item.recorded);
    const averageRangeRate = recordedChartHistory.length ? Math.round(recordedChartHistory.reduce((sum, item) => sum + item.rate, 0) / recordedChartHistory.length) : 0;
    const financeChart = [
        { name: 'Lunas', value: periodFinance.paidAmount, color: 'var(--mint-strong)' },
        { name: 'Belum lunas', value: periodFinance.pendingAmount, color: 'var(--plum)' },
    ];

    return <div className="dashboard-layout-container">
      <div className="dashboard-content">
        <div className="dashboard-overview-main">
          <section className="metric-grid" aria-label="Statistik sekolah">
            <MetricCard tone="lavender" icon={<Users size={18} />} label="Total pengguna" value={loading ? '—' : totals.users ?? 0} detail={`${totals.students ?? 0} siswa · ${totals.teachers ?? 0} guru`} />
            <MetricCard tone="mint" icon={<BookOpen size={18} />} label="Total kelas" value={loading ? '—' : totals.classes ?? 0} detail="Rombongan belajar aktif" />
            <MetricCard tone="lilac" icon={<CalendarDays size={18} />} label="Kehadiran hari ini" value={loading ? '—' : `${attendanceRate}%`} detail={`${attendance.todayPresent || 0} dari ${studentCount} siswa hadir`} onClick={() => onNavigate('attendance')} />
            <MetricCard tone="green" icon={<Wallet size={18} />} label="Uang kas bulan ini" value={loading ? '—' : formatCurrency(finance.monthAmount || 0)} detail={`${finance.periods?.thisMonth?.paidCount || 0} transaksi lunas`} onClick={() => onNavigate('payments')} />
          </section>

          <div className="dashboard-grid dashboard-middle">
            <section className="panel attendance-panel">
                <div className="panel-heading"><div><h2>Catatan kehadiran</h2><p>Tren kehadiran siswa selama {attendanceRange} hari terakhir.</p></div><UiloraSegmented className="dashboard-range-control" ariaLabel="Rentang catatan kehadiran" value={attendanceRange} onChange={setAttendanceRange} options={[{ value: 7, label: '7 hari' }, { value: 30, label: '30 hari' }, { value: 90, label: '90 hari' }]} /></div>
                <div className="chart-summary"><div><strong>{loading ? '—' : `${averageRangeRate}%`}</strong><span>rata-rata hari tercatat</span></div><span className="trend-pill"><ArrowUpRightIcon />Hari ini</span></div>
                {loading ? <div className="chart-empty"><LoadingStatus>Memuat catatan kehadiran…</LoadingStatus></div> : <div className={`attendance-chart${recordedChartHistory.length ? '' : ' is-empty'}`}><Suspense fallback={<div className="chart-empty"><LoadingStatus>Menyiapkan grafik…</LoadingStatus></div>}><AttendanceChart history={chartHistory} /></Suspense>{!recordedChartHistory.length && <span className="attendance-chart-empty">Belum ada data kehadiran pada rentang ini.</span>}</div>}
            </section>
          </div>

          <div className="dashboard-followups">
            <section className="panel agenda-panel">
                <div className="panel-heading"><div><h2>Agenda terdekat</h2><p>Hal yang perlu disiapkan.</p></div><button className="panel-more" aria-label="Tambah agenda" onClick={() => onAdd('event')}><Plus size={18} /></button></div>
                {events.length ? <div className="agenda-list">{events.slice(0, 4).map((event, index) => <button type="button" className="agenda-item" key={event.id} onClick={() => onFocusEvent(event)} aria-label={`Buka agenda ${event.title}`}>
                    <div className={`agenda-date date-tone-${index % 4}`}><strong>{getEventDate(event.startsAt).getDate()}</strong><span>{new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(getEventDate(event.startsAt))}</span></div>
                    <div className="agenda-detail"><strong>{event.title}</strong><span><Clock3 size={13} />{getEventDate(event.startsAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · {event.location || 'Sekolah'}</span></div>
                    <span className="agenda-open-indicator" aria-hidden="true"><ArrowRight size={15} /></span>
                </button>)}</div> : loading ? <div className="empty-state is-loading"><LoadingStatus>Memuat agenda…</LoadingStatus></div> : <EmptyState message="Belum ada agenda terdekat." />}
                <button className="view-all-link" onClick={() => onNavigate('events')}>Lihat semua agenda <ArrowRight size={15} /></button>
            </section>

            <section className="panel assignments-panel">
                <div className="panel-heading"><div><h2>Tugas berjalan</h2><p>{loading ? 'Memuat tenggat yang masih aktif.' : `${assignmentCount} tugas atau ujian masih aktif.`}</p></div><button className="panel-more" aria-label="Tambah tugas atau ujian" onClick={onAddAssignment}><Plus size={18} /></button></div>
                {assignments.length ? <div className="assignment-list">{assignments.slice(0, 4).map((assignment) => {
                    const dueDate = getEventDate(assignment.dueAt);
                    return <article className="assignment-item" key={assignment.id}>
                        <span className={`assignment-icon${assignment.type === 'ujian' ? ' is-exam' : ''}`}><ClipboardCheck size={16} /></span>
                        <div className="assignment-detail"><strong>{assignment.title}</strong><span className="assignment-meta"><span>{assignment.subjectName || 'Mata pelajaran'} · {assignment.className || 'Kelas'}</span>{isGroupAssignment(assignment) && <span className="assignment-mode-label">Kelompok</span>}</span></div>
                        <time className="assignment-due" dateTime={dueDate.toISOString()}><strong>{formatDate(dueDate, { day: 'numeric', month: 'short' })}</strong><span>{assignment.type === 'ujian' ? 'Ujian' : 'Tugas'}</span></time>
                    </article>;
                })}</div> : loading ? <div className="empty-state is-loading"><LoadingStatus>Memuat tugas…</LoadingStatus></div> : <EmptyState message="Belum ada tugas yang tenggatnya masih aktif." />}
                <button className="view-all-link" onClick={() => onNavigate('events')}>Buka akademik <ArrowRight size={15} /></button>
            </section>
          </div>
        </div>

        <DashboardCalendar events={calendarEvents} focusEventId={focusedEventId} onAddEvent={(date) => onAdd('event', null, { startsAt: datetimeLocalAt(date, 9) })} />

        <div className="dashboard-bottom">
            <section className="panel finance-panel">
                <div className="panel-heading"><div><h2>Uang kas</h2><p>Ringkasan pembayaran {financePeriodLabel.toLowerCase()}.</p></div><select className="select-pill" aria-label="Periode uang kas" value={financePeriod} onChange={(event) => setFinancePeriod(event.target.value)}><option value="thisMonth">Bulan ini</option><option value="lastMonth">Bulan lalu</option><option value="all">Semua waktu</option></select></div>
                <div className="finance-chart-layout">
                    <div className="donut-wrap"><Suspense fallback={<div className="chart-empty"><LoadingStatus>Menyiapkan grafik…</LoadingStatus></div>}><FinanceDonut data={financeChart} /></Suspense><div className="donut-center"><strong>{paymentRate}%</strong><span>Lunas</span></div></div>
                    <div className="finance-legend"><div><span className="legend-label"><i className="legend-mint" />Lunas</span><strong>{formatCurrency(periodFinance.paidAmount)}</strong></div><div><span className="legend-label"><i className="legend-lilac" />Belum lunas</span><strong>{formatCurrency(periodFinance.pendingAmount)}</strong></div><div className="finance-total"><span className="legend-label"><Wallet size={14} />Terkumpul {financePeriodLabel.toLowerCase()}</span><strong>{formatCurrency(periodFinance.paidAmount)}</strong></div></div>
                </div>
            </section>

            <section className="panel recent-payments-panel">
                <div className="panel-heading"><div><h2>Pembayaran terbaru</h2><p>Transaksi iuran dan kegiatan sekolah.</p></div><button className="view-all-link" onClick={() => onNavigate('payments')}>Lihat semua <ArrowRight size={14} /></button></div>
                <p className="table-scroll-cue"><ArrowRight size={13} aria-hidden="true" />Geser tabel untuk melihat kolom lainnya</p><div className="table-wrap" role="region" tabIndex={0} aria-label="Pembayaran terbaru, geser secara horizontal untuk melihat semua kolom"><table className="recent-payments-table" aria-busy={loading}><thead><tr><th>Tanggal</th><th>Kelas</th><th>Uraian</th><th>Jumlah</th><th>Status</th></tr></thead><tbody>{payments.slice(0, 5).map((payment) => <tr key={payment.id}><td>{payment.createdAt?.seconds ? formatDate(new Date(payment.createdAt.seconds * 1000), { day: 'numeric', month: 'short' }) : payment.createdAt?._seconds ? formatDate(new Date(payment.createdAt._seconds * 1000), { day: 'numeric', month: 'short' }) : 'Hari ini'}</td><td>{classLabel(payment.classId, data?.classes)}</td><td><span className="recent-payment-name"><strong>{payment.studentName}</strong><small>{payment.note || 'Pembayaran sekolah'}</small></span></td><td><strong>{formatCurrency(payment.amount)}</strong></td><td><span className={`payment-status ${payment.status === 'lunas' ? 'paid' : 'pending'}`}><span />{payment.status === 'lunas' ? 'Lunas' : 'Menunggu'}</span></td></tr>)}{!payments.length && (loading ? <TableSkeleton columns={5} label="Memuat pembayaran…" /> : <tr><td colSpan="5"><EmptyState message="Belum ada pembayaran." /></td></tr>)}</tbody></table></div>
            </section>
        </div>
      </div>
    </div>;
}

function MetricCard({ tone, icon, label, value, detail, onClick }) {
    return <article className={`metric-card metric-${tone}`}><div className="metric-card-head"><span className="metric-card-icon">{icon}</span>{onClick && <button aria-label={`Buka ${label.toLocaleLowerCase('id-ID')}`} onClick={onClick}><ArrowRight size={15} /></button>}</div><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-detail">{detail}</span></article>;
}

function ArrowUpRightIcon() { return <ArrowRight size={13} className="trend-arrow" />; }

function DataPanel({ children, className = '' }) { return <section className={`panel data-panel ${className}`}>{children}</section>; }

function MembersView({ rows, classes, loading, query, setQuery, onEdit, onToggleStatus, onCreateAccess, onViewProfile }) {
    const [filter, setFilter] = useState('Semua');
    const [classFilter, setClassFilter] = useState('all');
    const [presence, setPresence] = useState({ state: 'loading', userIds: new Set(), onlineCount: 0, studentOnlineCount: 0, studentLinkedCount: 0, studentCount: 0, checkedAt: null });
    const [presenceRefreshing, setPresenceRefreshing] = useState(false);
    const [presenceAnnouncement, setPresenceAnnouncement] = useState('');
    const presenceRequestRef = useRef(false);
    const presenceMountedRef = useRef(true);

    useEffect(() => {
        presenceMountedRef.current = true;
        return () => { presenceMountedRef.current = false; };
    }, []);

    const refreshPresence = useCallback(async (announce = false) => {
        if (document.visibilityState !== 'visible' || presenceRequestRef.current) return;
        presenceRequestRef.current = true;
        if (presenceMountedRef.current) setPresenceRefreshing(true);
        try {
            const result = await apiRequest('/resources/presence');
            if (presenceMountedRef.current) setPresence({
                state: 'ready',
                userIds: new Set(result.userIds || []),
                onlineCount: result.onlineCount || 0,
                studentOnlineCount: result.studentOnlineCount || 0,
                studentLinkedCount: result.studentLinkedCount || 0,
                studentCount: result.studentCount || 0,
                checkedAt: new Date(),
            });
            if (announce && presenceMountedRef.current) setPresenceAnnouncement(`${result.onlineCount || 0} pengguna online. ${result.studentOnlineCount || 0} siswa online, ${Math.max(0, (result.studentLinkedCount || 0) - (result.studentOnlineCount || 0))} siswa offline, dan ${Math.max(0, (result.studentCount || 0) - (result.studentLinkedCount || 0))} belum terhubung.`);
        } catch {
            if (presenceMountedRef.current) setPresence((current) => ({ ...current, state: 'error' }));
            if (announce && presenceMountedRef.current) setPresenceAnnouncement('Status online gagal diperbarui.');
        } finally {
            presenceRequestRef.current = false;
            if (presenceMountedRef.current) setPresenceRefreshing(false);
        }
    }, []);

    useEffect(() => {
        void refreshPresence();
        const timer = window.setInterval(() => { void refreshPresence(); }, 15_000);
        const onVisibilityChange = () => { if (document.visibilityState === 'visible') void refreshPresence(); };
        document.addEventListener('visibilitychange', onVisibilityChange);
        window.addEventListener('focus', onVisibilityChange);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            window.removeEventListener('focus', onVisibilityChange);
        };
    }, [refreshPresence]);
    const classRows = rows.filter((row) => classFilter === 'all'
        || (classFilter === 'unassigned' && row.role === 'student' && !row.classId)
        || row.classId === classFilter);
    const visibleRows = classRows.filter((row) => filter === 'Semua'
        || (filter === 'Siswa' && row.role === 'student' && row.status !== 'inactive')
        || (filter === 'Guru' && row.role === 'teacher' && row.status !== 'inactive')
        || (filter === 'Nonaktif' && row.status === 'inactive'));
    const countForFilter = (tab) => tab === 'Semua' ? classRows.length
        : tab === 'Nonaktif' ? classRows.filter((row) => row.status === 'inactive').length
            : classRows.filter((row) => row.role === (tab === 'Siswa' ? 'student' : 'teacher') && row.status !== 'inactive').length;
    return <DataPanel>
        <search className="data-toolbar" aria-label="Cari dan filter warga sekolah">
            <UiloraSegmented className="filter-tabs member-filter-tabs" ariaLabel="Filter peran" value={filter} onChange={setFilter} options={['Semua', 'Siswa', 'Guru', 'Nonaktif'].map((tab) => ({ value: tab, label: tab, count: countForFilter(tab) }))} />
            <label className="member-class-filter"><span className="sr-only">Filter berdasarkan kelas</span><select className="filter-button member-class-select" name="classFilter" value={classFilter} onChange={(event) => setClassFilter(event.target.value)}><option value="all">Semua kelas</option>{classes.filter((item) => item.status !== 'inactive').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="unassigned">Belum ditempatkan</option></select></label>
            <label className="search-field"><Search size={17} /><span className="sr-only">Cari warga sekolah</span><input type="search" name="q" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Cari nama atau nomor induk" /></label>
            <button type="button" className="icon-button export-button" aria-label="Unduh daftar" onClick={() => downloadCsv(visibleRows, 'warga-sekolah.csv')}><Download size={17} /></button>
        </search>
        <div className={`member-live-summary ${presence.state}`} role="group" aria-label="Status online warga sekolah">
            <div className="member-live-details">
                <span className="member-live-total"><i aria-hidden="true" />{presence.state === 'ready' ? `${presence.onlineCount} pengguna online` : presence.state === 'error' ? 'Status online tidak tersedia' : 'Memuat status online'}</span>
                {presence.state === 'ready' && <span className="member-live-students">Siswa: {presence.studentOnlineCount} online · {Math.max(0, presence.studentLinkedCount - presence.studentOnlineCount)} offline · {Math.max(0, presence.studentCount - presence.studentLinkedCount)} belum terhubung</span>}
            </div>
            <div className="member-live-actions">
                {presence.checkedAt && <span className="member-live-time">Diperbarui {presence.checkedAt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}</span>}
                <button type="button" className="member-presence-refresh" aria-label="Perbarui status online" title="Perbarui status online" disabled={presenceRefreshing} onClick={() => { void refreshPresence(true); }}><RefreshCw size={15} className={presenceRefreshing ? 'is-refreshing' : ''} aria-hidden="true" /></button>
            </div>
            <span className="sr-only" role="status" aria-live="polite">{presenceAnnouncement}</span>
        </div>
        <p className="table-scroll-cue member-table-scroll-cue"><ArrowRight size={13} aria-hidden="true" />Geser tabel untuk melihat kolom lainnya</p>
        <div className="table-wrap member-table-wrap" role="region" tabIndex={0} aria-label="Daftar warga sekolah. Gulir secara horizontal untuk melihat semua kolom."><table aria-busy={loading}><thead><tr><th>Nama</th><th>Peran</th><th>Kelas / bidang</th><th>Email</th><th>Status akun / aplikasi</th><th><span className="sr-only">Aksi</span></th></tr></thead><tbody>
            {visibleRows.map((person, index) => {
                const isOnline = Boolean(person.authUid && presence.userIds.has(person.authUid));
                const presenceState = presence.state !== 'ready' ? 'unknown' : !person.authUid ? 'unlinked' : isOnline ? 'online' : 'offline';
                return <tr key={person.id}><td><span className="person-cell"><span className={`avatar person-tone-${index % 5}`}>{initials(person.fullName)}</span><span>{person.role === 'student' ? <button type="button" className="person-profile-trigger" aria-label={`Lihat profil ${person.fullName}`} onClick={() => onViewProfile(person)}>{person.fullName}</button> : <strong>{person.fullName}</strong>}<small>{person.nis ? `NIS ${person.nis}` : person.subject || 'Warga sekolah'}</small></span></span></td><td><span className={`role-pill ${person.role}`}>{person.role === 'student' ? 'Siswa' : 'Guru'}</span></td><td>{person.classId ? classLabel(person.classId, classes) : person.subject || '—'}</td><td>{person.email || '—'}</td><td><div className="member-status-stack"><span className={`status-label ${person.status === 'inactive' ? 'inactive' : ''}`}><i />{person.status === 'inactive' ? 'Nonaktif' : 'Aktif'}</span><span className={`presence-label ${presenceState}`}><i />{presence.state !== 'ready' ? 'Tidak diketahui' : !person.authUid ? 'Belum terhubung' : isOnline ? 'Online' : 'Offline'}</span></div></td><td><div className="member-actions"><button className="row-more" aria-label={`Ubah data ${person.fullName}`} onClick={() => onEdit(person)}><Settings2 size={16} /></button>{!person.authUid && person.email && person.status !== 'inactive' && <button className="member-status-button member-access-button" onClick={() => onCreateAccess(person)}>Buat akses</button>}<button className="member-status-button" onClick={() => onToggleStatus(person)}>{person.status === 'inactive' ? 'Aktifkan' : 'Nonaktifkan'}</button></div></td></tr>;
            })}
            {!visibleRows.length && (loading ? <TableSkeleton columns={6} label="Memuat warga sekolah…" /> : <tr><td colSpan="6"><EmptyState message="Tidak ada warga sekolah yang cocok." /></td></tr>)}
        </tbody></table></div>
        <div className="table-footer"><span>Menampilkan <strong>{visibleRows.length}</strong> warga sekolah</span></div>
    </DataPanel>;
}

function AttendanceView({ rows, students, teachers, classes, memberType, onMemberTypeChange, selectedDate, onDateChange, loading, onRecord, onEdit }) {
    const selectedDateRows = rows.filter((item) => item.date === selectedDate);
    const selectedRows = selectedDateRows.filter((item) => (item.memberType || (item.teacherId ? 'teacher' : 'student')) === memberType);
    const people = memberType === 'teacher' ? teachers : students;
    const personNames = new Map(people.map((person) => [person.id, person.fullName]));
    const activePeople = people.filter((person) => person.status !== 'inactive');
    const memberIdForRow = (item) => memberType === 'teacher' ? item.teacherId : item.studentId;
    const recordedCount = new Set(selectedRows.map(memberIdForRow).filter(Boolean)).size;
    const totalStudents = students.filter((person) => person.status !== 'inactive').length;
    const totalTeachers = teachers.filter((person) => person.status !== 'inactive').length;
    const counts = { hadir: 0, izin: 0, sakit: 0, alpa: 0 };
    selectedRows.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
    const typeOptions = [
        { value: 'student', label: 'Siswa', count: totalStudents },
        { value: 'teacher', label: 'Guru', count: totalTeachers },
    ];
    const peopleLabel = memberType === 'teacher' ? 'guru' : 'siswa';
    return <div className="content-stack">
        <search className="attendance-controls" aria-label="Filter daftar kehadiran">
            <div className="attendance-type-filter"><UiloraSegmented className="attendance-role-segment" ariaLabel="Jenis kehadiran" value={memberType} onChange={onMemberTypeChange} options={typeOptions} /></div>
            <div className="attendance-date-filter" role="group" aria-label="Pilih tanggal kehadiran">
                <button type="button" className="attendance-date-step" aria-label="Hari sebelumnya" title="Hari sebelumnya" onClick={() => onDateChange(shiftDateValue(selectedDate, -1))}><ChevronLeft size={17} aria-hidden="true" /></button>
                <DateTimePicker name="attendanceDate" value={selectedDate} onChange={onDateChange} className="attendance-date-picker" triggerLabel="Pilih tanggal kehadiran" description="Lihat tanggal" />
                <button type="button" className="attendance-date-step" aria-label="Hari berikutnya" title="Hari berikutnya" onClick={() => onDateChange(shiftDateValue(selectedDate, 1))}><ChevronRight size={17} aria-hidden="true" /></button>
            </div>
        </search>
        <div className="attendance-metrics"><div className="attendance-metric metric-mint"><span>Hadir</span><strong>{counts.hadir}</strong><small><Check size={14} />{peopleLabel[0].toUpperCase() + peopleLabel.slice(1)} tercatat hadir</small></div><div className="attendance-metric metric-lilac"><span>Izin</span><strong>{counts.izin}</strong><small><ArrowDownLeft size={14} />Dengan keterangan</small></div><div className="attendance-metric metric-peach"><span>Sakit</span><strong>{counts.sakit}</strong><small><ArrowDownRight size={14} />Dengan keterangan</small></div><div className="attendance-metric metric-white"><span>Belum tercatat</span><strong>{Math.max(0, activePeople.length - recordedCount)}</strong><small><Clock3 size={14} />Dari {activePeople.length} {peopleLabel} aktif</small></div></div>
        <DataPanel><div className="section-toolbar"><div><h2>Daftar kehadiran {peopleLabel}</h2><p>{formatDate(new Date(`${selectedDate}T12:00:00`), { weekday: 'long', day: 'numeric', month: 'long' })}</p></div><button className="button button-soft" onClick={onRecord}><Plus size={16} />Catat kehadiran</button></div>
            <div className="table-wrap"><table aria-busy={loading}><thead><tr><th>Nama {peopleLabel}</th><th>{memberType === 'teacher' ? 'Mata pelajaran' : 'Kelas'}</th><th>Tanggal</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr></thead><tbody>{selectedRows.map((item, index) => { const personName = (memberType === 'teacher' ? item.teacherName : item.studentName) || personNames.get(memberIdForRow(item)) || `${peopleLabel[0].toUpperCase() + peopleLabel.slice(1)} tidak ditemukan`; return <tr key={item.id}><td><span className="person-cell"><span className={`avatar person-tone-${index % 5}`}>{initials(personName)}</span><strong>{personName}</strong></span></td><td>{memberType === 'teacher' ? (teachers.find((teacher) => teacher.id === item.teacherId)?.subject || '—') : classLabel(item.classId, classes)}</td><td>{formatDate(new Date(`${item.date}T12:00:00`), { day: 'numeric', month: 'long' })}</td><td><span className={`attendance-status ${item.status}`}>{attendanceLabel(item.status)}</span></td><td><button className="row-more" aria-label={`Ubah kehadiran ${personName}`} onClick={() => onEdit({ ...item, [memberType === 'teacher' ? 'teacherName' : 'studentName']: personName })}><Settings2 size={16} /></button></td></tr>; })}{!selectedRows.length && (loading ? <TableSkeleton columns={5} label="Memuat kehadiran…" /> : <tr><td colSpan="5"><EmptyState message={`Belum ada catatan kehadiran ${peopleLabel} pada tanggal ini.`} /></td></tr>)}</tbody></table></div>
            <div className="table-footer"><span>Catatan tersimpan di data sekolah.</span><span className="live-mini"><i />Terbaru</span></div>
        </DataPanel>
    </div>;
}

function PaymentsView({ rows, students = [], classes, loading, onEdit }) {
    const [filter, setFilter] = useState('semua');
    const studentsById = new Map(students.map((student) => [student.id, student]));
    const filteredRows = rows
        .filter((item) => filter === 'semua' || item.status === filter)
        .map((item) => ({
            ...item,
            studentName: item.studentName || studentsById.get(item.studentId)?.fullName || 'Siswa tidak ditemukan',
        }));
    const paidTotal = rows.filter((item) => item.status === 'lunas').reduce((sum, item) => sum + (item.amount || 0), 0);
    const pendingCount = rows.filter((item) => item.status !== 'lunas').length;
    return <div className="content-stack">
        <div className="finance-summary"><div className="finance-summary-copy"><span>PEMBAYARAN TERCATAT</span><strong>{formatCurrency(paidTotal)}</strong><small>Dari {rows.length} transaksi terbaru</small></div><div className="finance-separator" /><div className="finance-pending"><span className="pending-icon"><Clock3 size={18} /></span><span><strong>{pendingCount}</strong><small>Transaksi menunggu</small></span></div></div>
        <DataPanel><div className="section-toolbar"><div><h2>Riwayat transaksi</h2><p>Pembayaran iuran dan kegiatan sekolah.</p></div><label className="sr-only" htmlFor="payment-filter">Filter transaksi</label><select id="payment-filter" className="filter-button" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="semua">Semua transaksi</option><option value="lunas">Lunas</option><option value="menunggu">Menunggu</option></select></div><p className="table-scroll-cue"><ArrowRight size={13} aria-hidden="true" />Geser tabel untuk melihat kolom lainnya</p><div className="table-wrap"><table aria-busy={loading}><thead><tr><th>Siswa</th><th>Kelas</th><th>Catatan</th><th>Tanggal</th><th>Jumlah</th><th>Status</th><th><span className="sr-only">Aksi</span></th></tr></thead><tbody>{filteredRows.map((item, index) => <tr key={item.id}><td><span className="person-cell"><span className={`avatar person-tone-${index % 5}`}>{initials(item.studentName)}</span><strong>{item.studentName}</strong></span></td><td>{classLabel(item.classId, classes)}</td><td>{item.note || 'Pembayaran sekolah'}</td><td>{item.createdAt?.seconds ? formatDate(new Date(item.createdAt.seconds * 1000), { day: 'numeric', month: 'short', year: 'numeric' }) : item.createdAt?._seconds ? formatDate(new Date(item.createdAt._seconds * 1000), { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}</td><td><strong>{formatCurrency(item.amount)}</strong></td><td><span className={`payment-status ${item.status === 'lunas' ? 'paid' : 'pending'}`}><span />{item.status === 'lunas' ? 'Lunas' : 'Menunggu'}</span></td><td><button className="row-more" aria-label={`Ubah pembayaran ${item.studentName}`} onClick={() => onEdit(item)}><Settings2 size={16} /></button></td></tr>)}{!filteredRows.length && (loading ? <TableSkeleton columns={7} label="Memuat transaksi…" /> : <tr><td colSpan="7"><EmptyState message="Belum ada transaksi pada filter ini." /></td></tr>)}</tbody></table></div></DataPanel>
    </div>;
}

function ReportsView({ members, attendance, payments, grades, events, assignments, auditLogs, summary, loading, onBackup, onRestore }) {
    const students = members.filter((member) => member.role === 'student' && member.status !== 'inactive').length;
    const activeStudentIds = new Set(members.filter((member) => member.role === 'student' && member.status !== 'inactive').map((member) => member.id));
    const today = new Date().toISOString().slice(0, 10);
    const todayRecords = attendance.filter((item) => item.date === today);
    const present = todayRecords.filter((item) => item.status === 'hadir' && activeStudentIds.has(item.studentId)).length;
    const paid = payments.filter((item) => item.status === 'lunas').reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const gradePercentages = grades.filter((item) => Number(item.maxScore) > 0).map((item) => (Number(item.score) / Number(item.maxScore)) * 100);
    const averageGrade = gradePercentages.length ? Math.round(gradePercentages.reduce((sum, item) => sum + item, 0) / gradePercentages.length) : null;
    const activityRows = [...events, ...assignments.map((item) => ({ ...item, startsAt: item.dueAt, type: item.type === 'ujian' ? 'Ujian' : 'Tugas' }))];
    return <div className="reports-layout">
        <div className="report-cards">
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-mint"><Check size={17} /></span><span className="report-category">KEHADIRAN</span></div><strong>{loading ? '—' : `${students ? Math.round((present / students) * 100) : 0}%`}</strong><h2>Kehadiran hari ini</h2><p>{present} dari {students} siswa tercatat hadir.</p><button className="report-download" onClick={() => downloadCsv(attendance, 'laporan-kehadiran.csv', ['date', 'memberType', 'studentName', 'teacherName', 'classId', 'status'])}><Download size={14} />Unduh CSV</button></DataPanel>
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-lilac"><Wallet size={17} /></span><span className="report-category">UANG KAS</span></div><strong>{loading ? '—' : formatCurrency(paid)}</strong><h2>Pembayaran lunas</h2><p>{payments.filter((item) => item.status === 'lunas').length} transaksi lunas dari {payments.length} transaksi tercatat.</p><button className="report-download" onClick={() => downloadCsv(payments, 'laporan-pembayaran.csv', ['studentName', 'classId', 'note', 'amount', 'status'])}><Download size={14} />Unduh CSV</button></DataPanel>
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-peach"><Users size={17} /></span><span className="report-category">PENGGUNA</span></div><strong>{loading ? '—' : summary?.totals?.users ?? 0}</strong><h2>Warga sekolah aktif</h2><p>{summary?.totals?.students ?? 0} siswa dan {summary?.totals?.teachers ?? 0} guru.</p><button className="report-download" onClick={() => downloadCsv(members, 'laporan-pengguna.csv')}><Download size={14} />Unduh CSV</button></DataPanel>
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-mint"><BookOpen size={17} /></span><span className="report-category">AKADEMIK</span></div><strong>{loading || averageGrade === null ? '—' : `${averageGrade}%`}</strong><h2>Rata-rata nilai</h2><p>{grades.length} catatan nilai siswa.</p><button className="report-download" onClick={() => downloadCsv(grades, 'laporan-nilai.csv', ['studentName', 'className', 'subjectName', 'assessmentName', 'score', 'maxScore', 'semester', 'academicYear'])}><Download size={14} />Unduh CSV</button></DataPanel>
            <DataPanel className="report-card"><div className="report-card-top"><span className="report-icon report-icon-lilac"><CalendarDays size={17} /></span><span className="report-category">AKTIVITAS</span></div><strong>{loading ? '—' : activityRows.length}</strong><h2>Agenda & penilaian</h2><p>{assignments.filter((item) => item.type === 'ujian').length} ujian · {events.length} kegiatan kalender.</p><button className="report-download" onClick={() => downloadCsv(activityRows, 'laporan-aktivitas.csv', ['title', 'type', 'startsAt', 'className', 'location'])}><Download size={14} />Unduh CSV</button></DataPanel>
        </div>
        <AuditLogPanel rows={auditLogs} loading={loading} />
        <BackupPanel onBackup={onBackup} onRestore={onRestore} />
    </div>;
}

function SettingsView({ user, themeMode, onSetThemeMode, onLogout }) {
    const themeOptions = [
        { value: 'light', label: 'Terang', leading: <Sun size={15} /> },
        { value: 'dark', label: 'Gelap', leading: <Moon size={15} /> },
        { value: 'system', label: 'Perangkat', leading: <Monitor size={15} /> },
    ];
    return <div className="settings-layout"><DataPanel className="settings-panel"><div className="section-toolbar"><div><h2>Preferensi tampilan</h2><p>Sesuaikan ruang kerja agar nyaman digunakan.</p></div></div><div className="setting-row appearance-setting"><span className="setting-icon"><Sun size={18} /></span><span className="setting-copy"><strong>Tema tampilan</strong><small>Pilih tampilan terang, gelap, atau ikuti pengaturan perangkat.</small></span><UiloraSegmented className="theme-segment" ariaLabel="Tema tampilan" value={themeMode} onChange={onSetThemeMode} options={themeOptions} /></div><div className="settings-footnote">Pengguna dan data mengikuti pengaturan sekolah.</div></DataPanel><DataPanel className="account-settings"><span className="avatar avatar-large avatar-user">{initials(user?.displayName || user?.email || 'Admin Demo')}</span><h2>{user?.displayName || 'Admin Demo'}</h2><p>{user?.email || ''}</p><span className="role-pill admin">Administrator sekolah</span><button className="button button-soft logout-button" onClick={onLogout}><LogOut size={16} />Keluar dari akun sekolah</button></DataPanel></div>;

}

function AccountSetupDialog({ link, onClose }) {
    const dialogRef = useRef(null);
    const linkRef = useRef(null);
    const [copyMessage, setCopyMessage] = useState('');
    useEffect(() => {
        if (!dialogRef.current?.open) dialogRef.current?.showModal();
    }, []);
    const copyLink = async () => {
        try {
            await navigator.clipboard.writeText(link);
            setCopyMessage('Tautan berhasil disalin.');
        } catch {
            linkRef.current?.select();
            setCopyMessage('Tautan dipilih. Tekan Ctrl+C atau ⌘C untuk menyalin.');
        }
    };
    return <dialog className="dialog account-setup-dialog" ref={dialogRef} aria-labelledby="account-setup-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === dialogRef.current) onClose(); }}>
        <div className="dialog-heading"><div><span className="dialog-icon"><ShieldCheck size={19} /></span><h2 id="account-setup-title">Akun siap diaktifkan</h2><p>Bagikan tautan ini agar pengguna dapat mengatur kata sandi.</p></div><button className="icon-button" type="button" aria-label="Tutup" onClick={onClose}><X size={18} /></button></div>
        <div className="account-setup-body"><label htmlFor="account-setup-link">Tautan pengaturan kata sandi</label><div className="account-setup-link-row"><input id="account-setup-link" ref={linkRef} value={link} readOnly onFocus={(event) => event.currentTarget.select()} /><button className="button button-primary" type="button" onClick={copyLink}><ClipboardList size={15} />Salin tautan</button></div>
            {copyMessage && <p className="account-copy-message" role="status">{copyMessage}</p>}
            <a href={link} target="_blank" rel="noreferrer">Buka tautan di tab baru <ArrowRight size={14} /></a>
            <div className="dialog-actions"><button className="button button-quiet" type="button" onClick={onClose}>Selesai</button></div>
        </div>
    </dialog>;
}

function AuditLogPanel({ rows, loading }) {
    return <DataPanel className="audit-panel">
        <div className="section-toolbar"><div><h2>Riwayat aktivitas admin</h2><p>Perubahan penting yang tercatat di sekolah, terbaru hingga 100 aktivitas.</p></div><ShieldCheck size={18} /></div>
        <div className="table-wrap" role="region" aria-label="Riwayat aktivitas admin" tabIndex={0}><table aria-busy={loading}><caption className="sr-only">Riwayat aktivitas admin</caption><thead><tr><th scope="col">Waktu</th><th scope="col">Aktivitas</th><th scope="col">Data</th><th scope="col">Admin</th></tr></thead><tbody>
            {rows.map((row) => <tr key={row.id}><td>{formatAuditTime(row.createdAt)}</td><td>{auditActionLabel(row.action)}</td><td>{row.detail?.fullName || row.detail?.name || row.detail?.title || `${auditEntityLabel(row.entity)} · ${row.entityId}`}</td><td>{row.actorEmail || 'Administrator'}</td></tr>)}
            {!rows.length && (loading ? <TableSkeleton columns={4} label="Memuat riwayat aktivitas…" /> : <tr><td colSpan="4"><EmptyState message="Belum ada aktivitas yang tercatat." /></td></tr>)}
        </tbody></table></div>
        <div className="resource-footer"><span>{rows.length} aktivitas terbaru</span><span><Check size={14} />Tersimpan di data sekolah</span></div>
    </DataPanel>;
}

function RecordDialog({ type, record, initialValues = {}, students, classes, teachers, subjects, school, onClose, onSubmit }) {
    const ref = useRef(null);
    const [role, setRole] = useState(record?.role || initialValues.role || 'student');
    const [attendanceMemberType, setAttendanceMemberType] = useState(record?.memberType || (record?.teacherId ? 'teacher' : initialValues.memberType || 'student'));
    const [attendanceMemberId, setAttendanceMemberId] = useState(record?.teacherId || record?.studentId || initialValues.memberId || '');
    useEffect(() => {
        if (!ref.current?.open) ref.current?.showModal();
    }, []);
    const value = (field, fallback = '') => record?.[field] ?? initialValues[field] ?? fallback;
    const currentAcademicYear = school?.academicYear || schoolYear();
    const currentSemester = school?.semester || 'Ganjil';
    const activeStudents = students.filter((student) => student.status !== 'inactive');
    const activeTeachers = teachers.filter((teacher) => teacher.status !== 'inactive');
    const homeroomTeacherId = value('homeroomTeacherId') || activeTeachers.find((teacher) => teacher.fullName === record?.homeroomTeacher)?.id || '';
    const content = {
        member: { title: record ? 'Ubah data warga' : 'Tambah warga sekolah', subtitle: 'Kelola profil siswa atau guru.', action: 'Simpan data' },
        class: { title: record ? 'Ubah kelas' : 'Tambah kelas', subtitle: 'Atur tingkat, tahun ajaran, dan wali kelas.', action: 'Simpan kelas' },
        attendance: { title: record ? 'Ubah kehadiran' : 'Catat kehadiran', subtitle: `Simpan status kehadiran ${attendanceMemberType === 'teacher' ? 'guru' : 'siswa'} untuk tanggal yang dipilih.`, action: 'Simpan kehadiran' },
        payment: { title: 'Catat pembayaran', subtitle: 'Tambahkan transaksi ke catatan keuangan.', action: 'Simpan pembayaran' },
        event: { title: record ? 'Ubah agenda' : 'Tambah agenda', subtitle: 'Bagikan kegiatan dan informasi sekolah.', action: 'Simpan agenda' },
        subjects: { title: record ? 'Ubah mata pelajaran' : 'Tambah mata pelajaran', subtitle: 'Tentukan guru pengampu dan periode belajar.', action: 'Simpan mapel' },
        schedules: { title: record ? 'Ubah jadwal pelajaran' : 'Tambah jadwal pelajaran', subtitle: 'Pilih mapel, guru, kelas, dan waktu belajar.', action: 'Simpan jadwal' },
        assignments: { title: record ? 'Ubah tugas atau ujian' : 'Tambah tugas atau ujian', subtitle: 'Catat kelas tujuan dan tenggat penilaian.', action: 'Simpan akademik' },
        grades: { title: record ? 'Ubah nilai' : 'Catat nilai', subtitle: 'Simpan nilai siswa untuk satu penilaian.', action: 'Simpan nilai' },
        uniforms: { title: record ? 'Ubah jadwal seragam' : 'Tambah jadwal seragam', subtitle: 'Bagikan pakaian yang digunakan setiap hari.', action: 'Simpan seragam' },
        duties: { title: record ? 'Ubah jadwal piket' : 'Tambah jadwal piket', subtitle: 'Tentukan kelas, hari, dan daftar petugas.', action: 'Simpan jadwal' },
    }[type];
    if (!content) return null;
    const subjectOptions = subjects.filter((subject) => subject.status !== 'inactive');
    const attendancePeople = attendanceMemberType === 'teacher' ? activeTeachers : activeStudents;
    const savedAttendanceId = record?.teacherId || record?.studentId || attendanceMemberId;
    const savedAttendanceName = record?.teacherName || record?.studentName || 'Warga sekolah';
    return <dialog className="dialog" ref={ref} aria-labelledby="record-dialog-title" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === ref.current) onClose(); }}>
        <div className="dialog-heading"><div><span className="dialog-icon"><Plus size={19} /></span><h2 id="record-dialog-title">{content.title}</h2><p>{content.subtitle}</p></div><button className="icon-button" type="button" aria-label="Tutup" onClick={onClose}><X size={18} /></button></div>
        <form className="dialog-form" onSubmit={onSubmit}>
            {type === 'member' && <>
                <label>Nama lengkap<input name="fullName" defaultValue={value('fullName')} placeholder="Contoh: Dinda Maharani" required autoFocus /></label>
                <label>Peran<select name="role" value={role} required onChange={(event) => setRole(event.target.value)}><option value="student">Siswa</option><option value="teacher">Guru</option></select></label>
                <label>Email<input type="email" name="email" defaultValue={value('email')} autoComplete="email" placeholder="nama@sekolah.sch.id" required={!record || Boolean(record.authUid)} /></label>
                <label>Nomor telepon<input type="tel" name="phone" defaultValue={value('phone')} autoComplete="tel" placeholder="08…" /></label>
                {role === 'student' ? <><label>NIS<input name="nis" defaultValue={value('nis')} placeholder="Nomor induk siswa" /></label><label>Kelas<select name="classId" defaultValue={value('classId')}><option value="">Belum ditentukan</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></> : <label>Mata pelajaran yang diampu<input name="subject" defaultValue={value('subject')} placeholder="Contoh: Matematika" /></label>}
            </>}
            {type === 'class' && <>
                <label>Nama kelas<input name="name" defaultValue={value('name')} placeholder="Contoh: XI-C" required autoFocus /></label>
                <label>Tingkat<select name="grade" defaultValue={value('grade', 'Kelas X')}><option>Kelas X</option><option>Kelas XI</option><option>Kelas XII</option></select></label>
                <label>Tahun ajaran<input name="academicYear" defaultValue={value('academicYear', currentAcademicYear)} placeholder="2026/2027" required /></label>
                <label>Wali kelas<select name="homeroomTeacherId" defaultValue={homeroomTeacherId}><option value="">Belum ditentukan</option>{activeTeachers.map((item) => <option key={item.id} value={item.id}>{item.fullName}</option>)}</select></label>
            </>}
            {type === 'attendance' && <>
                <label>Peran<select aria-label="Jenis warga sekolah" value={attendanceMemberType} disabled={Boolean(record)} onChange={(event) => { setAttendanceMemberType(event.target.value); setAttendanceMemberId(''); }}><option value="student">Siswa</option><option value="teacher">Guru</option></select></label>
                <input type="hidden" name="memberType" value={attendanceMemberType} />
                <label>Nama {attendanceMemberType === 'teacher' ? 'guru' : 'siswa'}<select name={record ? undefined : 'memberId'} value={savedAttendanceId} required autoFocus={!record} disabled={Boolean(record)} onChange={(event) => setAttendanceMemberId(event.target.value)}><option value="">Pilih {attendanceMemberType === 'teacher' ? 'guru' : 'siswa'}</option>{record && !attendancePeople.some((person) => person.id === savedAttendanceId) && <option value={savedAttendanceId}>{savedAttendanceName}</option>}{attendancePeople.map((person) => <option key={person.id} value={person.id}>{person.fullName}{attendanceMemberType === 'teacher' ? (person.subject ? ` · ${person.subject}` : '') : ` · ${classLabel(person.classId, classes)}`}</option>)}</select></label>
                {record && <input type="hidden" name="memberId" value={savedAttendanceId} />}
                <label>Tanggal kehadiran<input type="date" name="date" defaultValue={value('date', dateInputValue())} required disabled={Boolean(record)} /></label>
                <label>Status kehadiran<select name="status" defaultValue={value('status', 'hadir')} required><option value="hadir">Hadir</option><option value="izin">Izin</option><option value="sakit">Sakit</option><option value="alpa">Tanpa keterangan</option></select></label><p className="form-hint">{record ? 'Tanggal catatan tidak diubah saat mengedit.' : 'Tanggal awal mengikuti filter. Anda dapat memilih tanggal lain.'}</p>
            </>}
            {type === 'payment' && <><label>Nama siswa<select name="studentId" defaultValue={value('studentId')} required autoFocus><option value="">Pilih siswa</option>{activeStudents.map((item) => <option key={item.id} value={item.id}>{item.fullName} · {classLabel(item.classId, classes)}</option>)}</select></label><label>Jumlah pembayaran<input name="amount" type="number" min="1" step="1000" defaultValue={value('amount')} placeholder="150000" required /></label><label>Catatan<input name="note" defaultValue={value('note')} placeholder="Iuran kelas bulan ini" /></label><label>Status pembayaran<select name="status" defaultValue={value('status', 'lunas')}><option value="lunas">Lunas</option><option value="menunggu">Menunggu</option></select></label></>}
            {type === 'event' && <>
                <label>Nama agenda<input name="title" defaultValue={value('title')} placeholder="Contoh: Pertemuan wali murid" required autoFocus /></label>
                <label>Jenis kegiatan<select name="type" defaultValue={value('type', 'Kegiatan sekolah')}><option>Kegiatan sekolah</option><option>Rapat</option><option>Akademik</option><option>Tugas</option><option>Ujian</option><option>Ekstrakurikuler</option><option>Libur</option><option>Pengumuman</option></select></label>
                <div className="form-split"><div className="form-field"><span className="form-field-label">Tanggal & waktu</span><DateTimePicker name="startsAt" value={datetimeLocalValue(value('startsAt'))} includeTime /></div><label>Lokasi<input name="location" defaultValue={value('location')} placeholder="Aula sekolah" /></label></div>
                <label>Kelas terkait<select name="classId" defaultValue={value('classId')}><option value="">Semua kelas</option>{classes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Deskripsi<textarea name="description" defaultValue={value('description')} rows="3" placeholder="Informasi tambahan untuk siswa dan guru" /></label>
            </>}
            {type === 'subjects' && <>
                <label>Nama mata pelajaran<input name="name" defaultValue={value('name')} placeholder="Contoh: Matematika" required autoFocus /></label>
                <div className="form-split"><label>Kode mapel<input name="code" defaultValue={value('code')} placeholder="MAT-XI" /></label><label>Tingkat<select name="grade" defaultValue={value('grade', 'Semua tingkat')}><option>Semua tingkat</option><option>Kelas X</option><option>Kelas XI</option><option>Kelas XII</option></select></label></div>
                <label>Guru pengampu<select name="teacherId" defaultValue={value('teacherId')}><option value="">Belum ditentukan</option>{activeTeachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}</select></label>
                <div className="form-split"><label>Semester<select name="semester" defaultValue={value('semester', currentSemester)}><option>Ganjil</option><option>Genap</option></select></label><label>Tahun ajaran<input name="academicYear" defaultValue={value('academicYear', currentAcademicYear)} required /></label></div>
            </>}
            {type === 'schedules' && <>
                <label>Mata pelajaran<select name="subjectId" defaultValue={value('subjectId')} required autoFocus><option value="">Pilih mapel</option>{subjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
                <label>Kelas<select name="classId" defaultValue={value('classId')} required><option value="">Pilih kelas</option>{classes.filter((item) => item.status !== 'inactive').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Guru<select name="teacherId" defaultValue={value('teacherId')} required><option value="">Pilih guru</option>{activeTeachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}</select></label>
                <div className="form-split"><label>Hari<select name="dayOfWeek" defaultValue={value('dayOfWeek', 'Senin')}>{['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => <option key={day}>{day}</option>)}</select></label><label>Lokasi<input name="location" defaultValue={value('location')} placeholder="Ruang kelas" /></label></div>
                <div className="form-split"><label>Mulai<input name="startTime" type="time" defaultValue={value('startTime', '07:00')} required /></label><label>Selesai<input name="endTime" type="time" defaultValue={value('endTime', '08:00')} required /></label></div>
                <div className="form-split"><label>Semester<select name="semester" defaultValue={value('semester', currentSemester)}><option>Ganjil</option><option>Genap</option></select></label><label>Tahun ajaran<input name="academicYear" defaultValue={value('academicYear', currentAcademicYear)} required /></label></div>
            </>}
            {type === 'assignments' && <>
                <label>Nama tugas atau ujian<input name="title" defaultValue={value('title')} placeholder="Contoh: Ulangan bab aljabar" required autoFocus /></label>
                <div className="form-split"><label>Jenis<select name="type" defaultValue={value('type', 'tugas')}><option value="tugas">Tugas</option><option value="ujian">Ujian</option></select></label><label>Jenis pengerjaan<select name="workMode" defaultValue={isGroupAssignment(record || initialValues) ? 'group' : 'individual'}><option value="individual">Individu</option><option value="group">Kelompok</option></select></label></div>
                <label>Mata pelajaran<select name="subjectId" defaultValue={value('subjectId')} required><option value="">Pilih mapel</option>{subjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
                <label>Kelas<select name="classId" defaultValue={value('classId')} required><option value="">Pilih kelas</option>{classes.filter((item) => item.status !== 'inactive').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Guru<select name="teacherId" defaultValue={value('teacherId')}><option value="">Belum ditentukan</option>{activeTeachers.map((teacher) => <option key={teacher.id} value={teacher.id}>{teacher.fullName}</option>)}</select></label>
                <div className="form-split"><div className="form-field"><span className="form-field-label">Tenggat</span><DateTimePicker name="dueAt" value={datetimeLocalValue(value('dueAt'))} includeTime /></div><label>Nilai maksimal<input name="maxScore" type="number" min="1" max="1000" defaultValue={value('maxScore', 100)} required /></label></div>
                <label>Instruksi<textarea name="description" defaultValue={value('description')} rows="3" placeholder="Petunjuk untuk siswa" /></label>
                <div className="form-split"><label>Semester<select name="semester" defaultValue={value('semester', currentSemester)}><option>Ganjil</option><option>Genap</option></select></label><label>Tahun ajaran<input name="academicYear" defaultValue={value('academicYear', currentAcademicYear)} required /></label></div>
            </>}
            {type === 'grades' && <>
                <label>Siswa<select name="studentId" defaultValue={value('studentId')} required autoFocus><option value="">Pilih siswa</option>{activeStudents.map((student) => <option key={student.id} value={student.id}>{student.fullName} · {classLabel(student.classId, classes)}</option>)}</select></label>
                <label>Mata pelajaran<select name="subjectId" defaultValue={value('subjectId')} required><option value="">Pilih mapel</option>{subjectOptions.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
                <label>Nama penilaian<input name="assessmentName" defaultValue={value('assessmentName')} placeholder="Contoh: Ulangan bab 1" required /></label>
                <div className="form-split"><label>Nilai<input name="score" type="number" min="0" defaultValue={value('score')} required /></label><label>Nilai maksimal<input name="maxScore" type="number" min="1" defaultValue={value('maxScore', 100)} required /></label></div>
                <div className="form-split"><div className="form-field"><span className="form-field-label">Tanggal</span><DateTimePicker name="date" value={dateInputValue(value('date'))} describedBy="grade-date-hint" /><span className="form-field-hint" id="grade-date-hint">Pilih tanggal penilaian di kalender.</span></div><label>Semester<select name="semester" defaultValue={value('semester', currentSemester)}><option>Ganjil</option><option>Genap</option></select></label></div>
                <label>Tahun ajaran<input name="academicYear" defaultValue={value('academicYear', currentAcademicYear)} required /></label>
            </>}
            {type === 'uniforms' && <>
                <label>Jenis seragam<input name="name" defaultValue={value('name')} placeholder="Contoh: Putih abu-abu" required autoFocus /></label>
                <label>Hari<select name="day" defaultValue={value('day', 'Senin')} required>{['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => <option key={day}>{day}</option>)}</select></label>
                <label>Keterangan<input name="description" defaultValue={value('description')} placeholder="Seragam lengkap dan atribut" /></label>
                <label>Catatan<input name="notes" defaultValue={value('notes')} placeholder="Informasi tambahan" /></label>
            </>}
            {type === 'duties' && <>
                <label>Kelas<select name="classId" defaultValue={value('classId')} required autoFocus><option value="">Pilih kelas</option>{classes.filter((item) => item.status !== 'inactive').map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
                <label>Hari<select name="dayOfWeek" defaultValue={value('dayOfWeek', 'Senin')}>{['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((day) => <option key={day}>{day}</option>)}</select></label>
                <label>Nama petugas<textarea name="studentNames" defaultValue={value('studentNames')} rows="3" placeholder="Pisahkan nama dengan koma" required /></label>
                <label>Catatan<input name="notes" defaultValue={value('notes')} placeholder="Area atau tugas piket" /></label>
            </>}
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
function auditActionLabel(action) { return ({ create: 'Menambahkan data', update: 'Mengubah data', delete: 'Menghapus data', upsert: 'Mencatat kehadiran', 'create-access': 'Membuat akses masuk', restore: 'Memulihkan backup' })[action] || action || 'Aktivitas'; }
function auditEntityLabel(entity) { return ({ member: 'pengguna', class: 'kelas', attendance: 'kehadiran', payment: 'pembayaran', event: 'agenda', subjects: 'mata pelajaran', schedules: 'jadwal', assignments: 'tugas atau ujian', grades: 'nilai', uniforms: 'seragam', duties: 'piket', backup: 'backup', school: 'pengaturan sekolah' })[entity] || entity || 'data'; }
function formatAuditTime(value) {
    const date = getEventDate(value);
    return Number.isNaN(date.valueOf()) ? '—' : new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function schoolYear() {
    const now = new Date();
    const year = now.getFullYear();
    return now.getMonth() >= 6 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
}
function dateInputValue(value) {
    const date = value ? getEventDate(value) : new Date();
    if (Number.isNaN(date.valueOf())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
function shiftDateValue(value, amount) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
    if (!match) return dateInputValue();
    return dateInputValue(new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + amount, 12));
}
function datetimeLocalValue(value) {
    const date = value ? getEventDate(value) : new Date();
    if (Number.isNaN(date.valueOf())) return '';
    return `${dateInputValue(date)}T${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
function datetimeLocalAt(value, hour = 9) {
    const date = new Date(value);
    date.setHours(hour, 0, 0, 0);
    return datetimeLocalValue(date);
}
function downloadJson(value, filename) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
}
function classLabel(classId = '', classes = []) {
    return ({ 'class-x-a': 'X-A', 'class-xi-a': 'XI-A', 'class-xi-b': 'XI-B', 'class-xii-a': 'XII-A' })[classId]
        || classes.find((item) => item.id === classId)?.name
        || (classId.startsWith('class-') ? classId.slice(6).toUpperCase() : '—');
}
function isGroupAssignment(assignment = {}) {
    if ([assignment.isGroup, assignment.is_group, assignment.isGroupAssignment, assignment.is_group_assignment, assignment.groupAssignment].some((value) => value === true)) return true;
    const workModes = [assignment.workMode, assignment.assignmentMode, assignment.submissionMode, assignment.assignmentType, assignment.groupType, assignment.jenisPengerjaan, assignment.jenis_pengerjaan, assignment.mode_pengerjaan];
    return workModes.some((value) => ['group', 'groups', 'team', 'kelompok', 'berkelompok'].includes(String(value || '').trim().toLocaleLowerCase('id-ID')));
}
function attendanceLabel(status) { return ({ hadir: 'Hadir', izin: 'Izin', sakit: 'Sakit', alpa: 'Tanpa keterangan' })[status] || status; }
function pageToDialog(page) { return ({ members: 'member', classes: 'class', attendance: 'attendance', payments: 'payment', events: 'event' })[page] || 'member'; }
function getAddLabel(page) { return ({ members: 'Tambah warga', classes: 'Tambah kelas', attendance: 'Catat kehadiran', payments: 'Catat pembayaran', events: 'Tambah agenda' })[page] || 'Tambah data'; }
export default App;
