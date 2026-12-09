import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import { ArrowLeft } from 'lucide-react';
import './intro.css';

const KEY = 'classify-intro-seen';
const spring = { type: 'spring', stiffness: 220, damping: 26 };
const curtain = { type: 'spring', stiffness: 110, damping: 22 };

const QUESTIONS = [
    { text: 'Butuh aplikasi yang menghubungkan siswa dan guru?', from: (i) => ({ x: i % 2 ? 90 : -90, opacity: 0 }) },
    { text: 'Absensi siswa yang rapi dan real-time?', from: () => ({ y: '110%' }), mask: true },
    { text: 'Pengumpulan tugas, penilaian, dan manajemen kelas yang terstruktur?', from: () => ({ scale: 0.4, y: 24, opacity: 0 }) },
];

const FEATURES = [
    { name: 'Kehadiran', note: 'Catat hadir, izin, sakit, dan alpa per kelas.', rows: [['Hadir', 92], ['Izin', 5], ['Sakit', 3]] },
    { name: 'Tugas & nilai', note: 'Pantau tugas, ujian, dan penilaian di satu tempat.', rows: [['Terkumpul', 78], ['Dinilai', 54]] },
    { name: 'Kelas & jadwal', note: 'Atur warga sekolah, kelas, mata pelajaran, dan jadwal.', rows: [['Kelas terisi', 85], ['Jadwal tersusun', 70]] },
];

function Preview({ feature }) {
    return <div className="intro-preview">
        {feature.rows.map(([label, value], i) => <div className="intro-row" key={feature.name + label}>
            <span>{label}</span>
            <i><motion.b initial={{ scaleX: 0 }} animate={{ scaleX: value / 100 }} transition={{ ...spring, delay: 0.15 + i * 0.08 }} /></i>
        </div>)}
        <small>Ilustrasi, bukan data sekolah</small>
    </div>;
}

function Question({ item }) {
    return <motion.h2 className="intro-question" aria-label={item.text} exit={{ opacity: 0, y: -40, scale: 0.96 }}>
        {item.text.split(' ').map((word, i) => <span className={item.mask ? 'intro-mask' : 'intro-word'} key={i} aria-hidden="true">
            <motion.span initial={item.from(i)} animate={{ x: 0, y: 0, scale: 1, opacity: 1 }} transition={{ ...spring, delay: i * 0.07 }}>{word}</motion.span>
        </span>)}
    </motion.h2>;
}

function Intro({ onDone }) {
    const reduced = useReducedMotion();
    const [phase, setPhase] = useState(reduced ? 4 : 0);
    const [active, setActive] = useState(0);
    const [pageVisible, setPageVisible] = useState(() => document.visibilityState === 'visible');
    const introRef = useRef(null);
    const skipRef = useRef(null);
    const mx = useMotionValue(0);
    const my = useMotionValue(0);
    const sx = useSpring(mx, { stiffness: 60, damping: 18 });
    const sy = useSpring(my, { stiffness: 60, damping: 18 });
    const nearX = useTransform(sx, (v) => v * 28);
    const nearY = useTransform(sy, (v) => v * 20);
    const farX = useTransform(sx, (v) => v * -50);
    const farY = useTransform(sy, (v) => v * -36);
    const next = () => setPhase((p) => Math.min(p + 1, 4));

    useEffect(() => {
        if (phase >= 4) return undefined;
        const delay = phase === 3 ? 2200 : 2500;
        let timer = null;
        const schedule = () => {
            if (timer === null && document.visibilityState === 'visible') {
                timer = window.setTimeout(() => {
                    timer = null;
                    next();
                }, delay);
            }
        };
        const onVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                window.clearTimeout(timer);
                timer = null;
            } else schedule();
        };
        schedule();
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', onVisibilityChange);
        };
    }, [phase]);

    useEffect(() => {
        if (reduced) setPhase(4);
    }, [reduced]);

    useEffect(() => {
        const onVisibilityChange = () => setPageVisible(document.visibilityState === 'visible');
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => document.removeEventListener('visibilitychange', onVisibilityChange);
    }, []);

    useEffect(() => {
        skipRef.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        const onKey = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                onDone();
            } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                next();
            } else if (e.key === 'Tab') {
                const buttons = introRef.current?.querySelectorAll('button:not([disabled])');
                if (!buttons?.length) return;
                const first = buttons[0];
                const last = buttons[buttons.length - 1];
                if (e.shiftKey && document.activeElement === first) {
                    e.preventDefault();
                    last.focus();
                } else if (!e.shiftKey && document.activeElement === last) {
                    e.preventDefault();
                    first.focus();
                }
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onDone]);

    return <motion.div ref={introRef} className="intro" role="dialog" aria-modal="true" aria-label="Pengenalan Classify"
        exit={{ y: '-102%', transition: curtain }} onClick={next}
        onPointerMove={(e) => { mx.set(e.clientX / window.innerWidth - 0.5); my.set(e.clientY / window.innerHeight - 0.5); }}>
        <div className="intro-mesh" style={{ animationPlayState: pageVisible ? 'running' : 'paused' }} />
        <motion.div className="intro-layer" style={{ x: farX, y: farY }}><i className="intro-ring" /><i className="intro-tile" /><i className="intro-dot" /></motion.div>
        <button ref={skipRef} type="button" className="intro-skip" onClick={(e) => { e.stopPropagation(); onDone(); }}>Lewati</button>

        <AnimatePresence mode="wait">
            {phase < 3 && <Question key={phase} item={QUESTIONS[phase]} />}
        </AnimatePresence>

        <motion.div className="intro-layer" style={{ x: nearX, y: nearY }}>
            <AnimatePresence>
                {phase < 3 && FEATURES.map((_, i) => {
                    const item = FEATURES[[2, 0, 1][i]];
                    const offset = i - phase;
                    return i <= phase && <motion.div className="intro-float" key={item.name}
                        initial={{ y: 160, opacity: 0, scale: 0.8 }}
                        animate={{ x: offset * 290, y: offset ? 30 : 0, rotate: offset * 5, scale: offset ? 0.78 : 1, opacity: offset ? 0.55 : 1 }}
                        exit={{ x: 0, y: -90, rotate: 0, scale: 0.15, opacity: 0 }}
                        whileHover={{ scale: 1.05, opacity: 1 }} transition={spring}>
                        <strong>{item.name}</strong><Preview feature={item} />
                    </motion.div>;
                })}
            </AnimatePresence>
        </motion.div>

        {phase >= 3 && <motion.div layout className="intro-final" transition={spring}>
            <motion.img layout src="/classify-mark.svg" alt="" initial={{ scale: 0, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} transition={spring} />
            <motion.p layout>Semua fitur itu tersedia dalam 1 aplikasi:</motion.p>
            <motion.h1 layout aria-label="CLASSIFY">
                {[...'CLASSIFY'].map((letter, i) => <motion.span key={i} aria-hidden="true" initial={{ y: 60, scale: 0.6, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} transition={{ ...spring, delay: 0.25 + i * 0.05 }}>{letter}</motion.span>)}
            </motion.h1>
            {phase === 4 && <motion.section className="intro-panel" onClick={(e) => e.stopPropagation()} initial={{ y: 120, scale: 0.92, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} transition={spring}>
                <div className="intro-tabs">
                    {FEATURES.map((item, i) => <motion.button type="button" key={item.name} aria-pressed={active === i} whileHover={{ y: -3 }} whileTap={{ scale: 0.96 }}
                        onHoverStart={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}>
                        {active === i && <motion.i layoutId="intro-pill" transition={spring} />}<span>{item.name}</span>
                    </motion.button>)}
                </div>
                <p>{FEATURES[active].note}</p>
                <Preview feature={FEATURES[active]} />
                <motion.button type="button" className="intro-start" whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.96 }} onClick={onDone}>Mulai Sekarang</motion.button>
            </motion.section>}
        </motion.div>}
    </motion.div>;
}

export default function IntroGate({ active, children }) {
    const appRef = useRef(null);
    const wasShowingRef = useRef(false);
    const [open, setOpen] = useState(() => {
        try { return !localStorage.getItem(KEY); } catch { return true; }
    });
    const [modalOpen, setModalOpen] = useState(false);
    const [done] = useState(() => () => {
        try { localStorage.setItem(KEY, '1'); } catch { /* tetap lanjut tanpa penyimpanan */ }
        setOpen(false);
    });
    const show = active && open;

    useEffect(() => {
        if (show) {
            wasShowingRef.current = true;
            setModalOpen(true);
        }
    }, [show]);

    const handleExitComplete = () => {
        setModalOpen(false);
        if (!wasShowingRef.current) return;
        wasShowingRef.current = false;
        appRef.current?.querySelector('input[type="email"]')?.focus({ preventScroll: true });
    };

    return <MotionConfig reducedMotion="user">
        <motion.div ref={appRef} inert={show || modalOpen} initial={false} animate={{ scale: show ? 0.92 : 1 }} transition={curtain}>{children}</motion.div>
        <AnimatePresence onExitComplete={handleExitComplete}>
            {show && <motion.div key="curtain" className="intro-curtain" exit={{ y: '-102%', transition: { ...curtain, delay: 0.1 } }} />}
            {show && <Intro key="intro" onDone={done} />}
        </AnimatePresence>
        {active && !open && !modalOpen && <button type="button" className="intro-replay" onClick={() => setOpen(true)}><ArrowLeft size={16} aria-hidden="true" /><span>Putar intro lagi</span></button>}
    </MotionConfig>;
}
