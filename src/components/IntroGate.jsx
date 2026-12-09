import { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react';
import './intro.css';

const KEY = 'classify-intro-seen';
const spring = { type: 'spring', stiffness: 220, damping: 26 };
const pop = { type: 'spring', stiffness: 320, damping: 19 };
const curtain = { type: 'spring', stiffness: 110, damping: 22 };
const reveal = { duration: 0.85, ease: [0.7, 0, 0.2, 1] };

const QUESTIONS = [
    { text: 'Butuh aplikasi yang menghubungkan siswa dan guru?', accent: 'menghubungkan', from: (i) => ({ x: i % 2 ? 90 : -90, opacity: 0 }) },
    { text: 'Absensi siswa yang rapi dan real-time?', accent: 'real-time?', from: () => ({ y: '110%' }), mask: true },
    { text: 'Pengumpulan tugas, penilaian, dan manajemen kelas yang terstruktur?', accent: 'terstruktur?', from: () => ({ scale: 0.4, y: 24, opacity: 0 }) },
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
            <motion.span initial={item.from(i)} animate={{ x: 0, y: 0, scale: 1, opacity: 1 }} transition={{ ...spring, delay: i * 0.07 }}>
                {word === item.accent && <motion.i className="intro-mark" initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ ...spring, delay: 0.75 }} />}
                {word}
            </motion.span>
        </span>)}
    </motion.h2>;
}

function FeatureBurst() {
    return <div className="intro-layer intro-burst" aria-hidden="true">
        {[0, 1, 2].map((i) => <motion.i className="intro-wave" key={`wave-${i}`}
            initial={{ scale: 0.2, opacity: 0 }}
            animate={{ scale: 6, opacity: [0, 0.7, 0] }}
            transition={{ duration: 1.5, delay: 0.4 + i * 0.16, ease: 'easeOut' }} />)}
        {Array.from({ length: 36 }, (_, i) => {
            const angle = (i / 36) * Math.PI * 2;
            const distance = 190 + (i % 4) * 80;
            return <motion.i className="intro-spark" key={`spark-${i}`}
                initial={{ scale: 0 }}
                animate={{ x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, rotate: i * 47, scale: [0, 1.4, 0] }}
                transition={{ duration: 1.5, delay: 0.45, ease: [0.16, 1, 0.3, 1] }} />;
        })}
    </div>;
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
    const nearX = useTransform(sx, (value) => value * 28);
    const nearY = useTransform(sy, (value) => value * 20);
    const farX = useTransform(sx, (value) => value * -50);
    const farY = useTransform(sy, (value) => value * -36);
    const tiltX = useTransform(sy, (value) => value * -9);
    const tiltY = useTransform(sx, (value) => value * 12);
    const spotX = useTransform(sx, (value) => value * window.innerWidth);
    const spotY = useTransform(sy, (value) => value * window.innerHeight);
    const pullX = useSpring(0, pop);
    const pullY = useSpring(0, pop);
    const next = () => setPhase((current) => Math.min(current + 1, 4));

    useEffect(() => {
        if (phase >= 4 || !pageVisible) return undefined;
        const timer = window.setTimeout(next, phase === 3 ? 2600 : 2900);
        return () => window.clearTimeout(timer);
    }, [phase, pageVisible]);

    useEffect(() => {
        if (reduced) setPhase(4);
    }, [reduced]);

    useEffect(() => {
        const updateVisibility = () => setPageVisible(document.visibilityState === 'visible');
        document.addEventListener('visibilitychange', updateVisibility);
        return () => document.removeEventListener('visibilitychange', updateVisibility);
    }, []);

    useEffect(() => {
        skipRef.current?.focus({ preventScroll: true });
    }, []);

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                onDone();
            } else if (event.key === 'ArrowRight') {
                event.preventDefault();
                next();
            } else if (event.key === 'Tab') {
                const buttons = introRef.current?.querySelectorAll('button:not([disabled])');
                if (!buttons?.length) return;
                const first = buttons[0];
                const last = buttons[buttons.length - 1];
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onDone]);

    const handlePointerMove = (event) => {
        if (reduced || event.pointerType === 'touch') return;
        mx.set(event.clientX / window.innerWidth - 0.5);
        my.set(event.clientY / window.innerHeight - 0.5);
    };

    return <motion.div ref={introRef} className="intro" role="dialog" aria-modal="true" aria-label="Pengenalan Classify"
        initial={{ '--p': 0 }} animate={{ '--p': 0 }} exit={{ '--p': 1, transition: reduced ? { duration: 0 } : reveal }}
        onClick={next} onPointerMove={handlePointerMove}>
        <div className="intro-mesh" style={{ animationPlayState: pageVisible ? 'running' : 'paused' }} />
        {!reduced && <motion.div className="intro-spot" style={{ x: spotX, y: spotY }} aria-hidden="true" />}
        <motion.div className="intro-layer" style={{ x: farX, y: farY }} aria-hidden="true">
            <i className="intro-ring" /><i className="intro-tile" /><i className="intro-dot" />
        </motion.div>
        <button ref={skipRef} type="button" className="intro-skip" onClick={(event) => { event.stopPropagation(); onDone(event); }}>Lewati</button>

        <div className="intro-progress" role="group" aria-label="Progres pengenalan" onClick={(event) => event.stopPropagation()}>
            {[0, 1, 2, 3, 4].map((step) => <button type="button" key={step} aria-label={`Ke bagian ${step + 1}`} aria-current={phase === step ? 'step' : undefined} onClick={() => setPhase(step)}>
                <motion.i key={`${step}-${phase}`} initial={{ scaleX: step < phase ? 1 : 0 }}
                    animate={{ scaleX: step <= phase ? 1 : 0 }}
                    transition={step === phase && phase < 4 ? { duration: phase === 3 ? 2.6 : 2.9, ease: 'linear' } : { duration: 0 }} />
            </button>)}
        </div>

        {!reduced && pageVisible && phase === 3 && <FeatureBurst />}
        <AnimatePresence mode="wait">
            {phase < 3 && <Question key={phase} item={QUESTIONS[phase]} />}
        </AnimatePresence>

        <motion.div className="intro-layer intro-feature-layer" style={{ x: nearX, y: nearY }}>
            <AnimatePresence>
                {phase < 3 && FEATURES.map((_, i) => {
                    const item = FEATURES[[2, 0, 1][i]];
                    const offset = i - phase;
                    return i <= phase && <motion.div className="intro-float" key={item.name}
                        style={{ rotateX: reduced ? 0 : tiltX, rotateY: reduced ? 0 : tiltY, transformPerspective: 700 }}
                        initial={{ y: 260, opacity: 0, scale: 0.5, rotate: i % 2 ? 18 : -18 }}
                        animate={{ x: offset * 290, y: offset ? 30 : 0, rotate: offset * 5, scale: offset ? 0.78 : 1, opacity: offset ? 0.55 : 1 }}
                        exit={{ x: 0, y: -90, rotate: 0, scale: 0.15, opacity: 0 }}
                        whileHover={{ scale: 1.05, opacity: 1 }} transition={spring}>
                        <strong>{item.name}</strong><Preview feature={item} />
                    </motion.div>;
                })}
            </AnimatePresence>
        </motion.div>

        {phase >= 3 && <motion.div layout className="intro-final" transition={spring}>
            <motion.img layout src="/classify-mark.svg" alt="" initial={{ scale: 0, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} transition={{ ...pop, delay: 0.15 }} />
            <motion.p layout>Semua fitur itu tersedia dalam 1 aplikasi:</motion.p>
            <motion.h1 layout aria-label="CLASSIFY">
                {[...'CLASSIFY'].map((letter, i) => <motion.span key={i} aria-hidden="true"
                    style={{ transformPerspective: 600, animationDelay: `${1.2 + i * 0.12}s`, animationPlayState: pageVisible ? 'running' : 'paused' }}
                    initial={{ y: 80, rotateX: -100, scale: 0.5, opacity: 0 }} animate={{ y: 0, rotateX: 0, scale: 1, opacity: 1 }}
                    whileHover={{ y: -14, rotate: i % 2 ? 8 : -8, scale: 1.14, transition: pop }}
                    transition={{ ...pop, delay: 0.25 + i * 0.06 }}>{letter}</motion.span>)}
            </motion.h1>
            {phase === 4 && <motion.section className="intro-panel" onClick={(event) => event.stopPropagation()}
                style={{ rotateX: reduced ? 0 : tiltX, rotateY: reduced ? 0 : tiltY, transformPerspective: 1400 }}
                initial={{ y: 120, scale: 0.92, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} transition={spring}>
                <div className="intro-tabs">
                    {FEATURES.map((item, i) => <motion.button type="button" key={item.name} aria-pressed={active === i}
                        whileHover={{ y: -3 }} whileTap={{ scale: 0.96 }} onHoverStart={() => setActive(i)} onFocus={() => setActive(i)} onClick={() => setActive(i)}>
                        {active === i && <motion.i layoutId="intro-pill" transition={spring} />}<span>{item.name}</span>
                    </motion.button>)}
                </div>
                <p>{FEATURES[active].note}</p>
                <Preview feature={FEATURES[active]} />
                <button type="button" className="intro-start"
                    onPointerMove={(event) => {
                        if (reduced || event.pointerType === 'touch') return;
                        const box = event.currentTarget.getBoundingClientRect();
                        pullX.set((event.clientX - box.left - box.width / 2) * 0.06);
                        pullY.set((event.clientY - box.top - box.height / 2) * 0.12);
                    }}
                    onPointerLeave={() => { pullX.set(0); pullY.set(0); }}
                    onClick={(event) => { event.stopPropagation(); onDone(event); }}>
                    <motion.span style={{ x: pullX, y: pullY }} whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.96 }}>
                        Mulai Sekarang
                    </motion.span>
                </button>
            </motion.section>}
        </motion.div>}
    </motion.div>;
}

export default function IntroGate({ active, children }) {
    const appRef = useRef(null);
    const wasShowingRef = useRef(false);
    const reduced = useReducedMotion();
    const [open, setOpen] = useState(() => {
        try { return !localStorage.getItem(KEY); } catch { return true; }
    });
    const [modalOpen, setModalOpen] = useState(false);
    const [done] = useState(() => (event) => {
        const anchor = event?.currentTarget instanceof Element ? event.currentTarget.getBoundingClientRect() : null;
        const x = anchor ? anchor.left + anchor.width / 2 : window.innerWidth / 2;
        const y = anchor ? anchor.top + anchor.height / 2 : window.innerHeight / 2;
        const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 2;
        const { style } = document.documentElement;
        style.setProperty('--ox', `${x}px`);
        style.setProperty('--oy', `${y}px`);
        style.setProperty('--far', `${far}px`);
        try { localStorage.setItem(KEY, '1'); } catch { /* tetap lanjut tanpa penyimpanan */ }
        setOpen(false);
    });
    const show = active && open;
    const replayIntro = active && !open && !modalOpen ? () => setOpen(true) : null;
    const appContent = isValidElement(children) ? cloneElement(children, { onReplayIntro: replayIntro }) : children;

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
        <motion.div ref={appRef} inert={show || modalOpen} initial={false} animate={{ scale: show ? 0.92 : 1 }} transition={curtain}>{appContent}</motion.div>
        <AnimatePresence onExitComplete={handleExitComplete}>
            {show && <motion.div key="curtain" className="intro-curtain" initial={{ '--p': 0 }} animate={{ '--p': 0 }}
                exit={{ '--p': 1, transition: reduced ? { duration: 0 } : { ...reveal, delay: 0.16 } }} />}
            {show && <Intro key="intro" onDone={done} />}
        </AnimatePresence>
    </MotionConfig>;
}
