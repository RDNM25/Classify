import { useEffect, useId, useRef, useState } from 'react';
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

function parseValue(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value || '');
    if (!match) return new Date();
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

function formatTime(value) {
    const [hours, minutes] = value.split(':').map(Number);
    const date = new Date();
    date.setHours(hours || 0, minutes || 0, 0, 0);
    return new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
}

function formatLocalValue(date, time, includeTime) {
    const datePart = dateKey(date);
    return includeTime ? (time ? `${datePart}T${time}` : '') : datePart;
}

export default function DateTimePicker({ name, value, includeTime = false, describedBy, onChange, className = '', triggerLabel, description, disabled = false }) {
    const pickerId = useId();
    const rootRef = useRef(null);
    const triggerRef = useRef(null);
    const focusDateAfterUpdate = useRef(false);
    const initialDate = useRef(parseValue(value)).current;
    const initialTime = /T(\d{2}:\d{2})/.exec(value || '')?.[1] || `${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
    const [selectedDate, setSelectedDate] = useState(initialDate);
    const [visibleMonth, setVisibleMonth] = useState(new Date(initialDate.getFullYear(), initialDate.getMonth(), 1, 12));
    const [time, setTime] = useState(includeTime ? initialTime : '');
    const [open, setOpen] = useState(false);
    const [openAbove, setOpenAbove] = useState(false);
    const selectedKey = dateKey(selectedDate);
    const selectedValue = formatLocalValue(selectedDate, time, includeTime);
    const selectedDateLabel = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(selectedDate);
    const selectedDateShortLabel = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }).format(selectedDate);
    const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(visibleMonth);
    const todayKey = dateKey(new Date());
    const weekdays = Array.from({ length: 7 }, (_, index) => new Intl.DateTimeFormat('id-ID', { weekday: 'short' }).format(new Date(2025, 0, 6 + index)));
    const monthStart = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1, 12);
    const firstVisibleDate = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1 - ((monthStart.getDay() + 6) % 7), 12);
    const days = Array.from({ length: 42 }, (_, index) => new Date(firstVisibleDate.getFullYear(), firstVisibleDate.getMonth(), firstVisibleDate.getDate() + index, 12));

    useEffect(() => {
        const nextDate = parseValue(value);
        setSelectedDate(nextDate);
        setVisibleMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1, 12));
        if (includeTime) {
            const nextTime = /T(\d{2}:\d{2})/.exec(value || '')?.[1];
            if (nextTime) setTime(nextTime);
        }
    }, [value, includeTime]);

    useEffect(() => {
        if (!open) return undefined;
        const closeOnOutsidePointer = (event) => {
            if (!rootRef.current?.contains(event.target)) setOpen(false);
        };
        document.addEventListener('pointerdown', closeOnOutsidePointer);
        return () => document.removeEventListener('pointerdown', closeOnOutsidePointer);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        const triggerBounds = triggerRef.current?.getBoundingClientRect();
        const dialogBounds = rootRef.current?.closest('dialog')?.getBoundingClientRect();
        if (triggerBounds && dialogBounds) setOpenAbove(dialogBounds.bottom - triggerBounds.bottom < 370);
    }, [open]);

    useEffect(() => {
        if (!focusDateAfterUpdate.current) return;
        rootRef.current?.querySelector(`[data-date="${selectedKey}"]`)?.focus();
        focusDateAfterUpdate.current = false;
    }, [selectedKey]);

    const selectDate = (date, focus = false) => {
        const normalizedDate = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
        setSelectedDate(normalizedDate);
        setVisibleMonth(new Date(normalizedDate.getFullYear(), normalizedDate.getMonth(), 1, 12));
        focusDateAfterUpdate.current = focus;
        onChange?.(formatLocalValue(normalizedDate, time, includeTime));
    };

    const shiftMonth = (amount) => setVisibleMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1, 12));

    const handleDayKeyDown = (event, date) => {
        let nextDate;
        if (event.key === 'ArrowLeft') nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1, 12);
        if (event.key === 'ArrowRight') nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12);
        if (event.key === 'ArrowUp') nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 7, 12);
        if (event.key === 'ArrowDown') nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 7, 12);
        if (event.key === 'Home') nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7), 12);
        if (event.key === 'End') nextDate = new Date(date.getFullYear(), date.getMonth(), date.getDate() + (6 - ((date.getDay() + 6) % 7)), 12);
        if (event.key === 'PageUp') nextDate = new Date(date.getFullYear(), date.getMonth() - 1, date.getDate(), 12);
        if (event.key === 'PageDown') nextDate = new Date(date.getFullYear(), date.getMonth() + 1, date.getDate(), 12);
        if (nextDate) {
            event.preventDefault();
            selectDate(nextDate, true);
        }
    };

    return <div className={`date-picker${className ? ` ${className}` : ''}`} ref={rootRef} onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            triggerRef.current?.focus();
        }
    }}>
        <input type="hidden" name={name} value={selectedValue} />
        <div className="date-picker-control">
            <button className="date-picker-trigger" ref={triggerRef} type="button" disabled={disabled} aria-label={`${triggerLabel || 'Pilih tanggal'}: ${selectedDateLabel}`} aria-expanded={open} aria-controls={pickerId} aria-describedby={describedBy} onClick={() => setOpen((current) => !current)}>
                <span className="date-picker-trigger-icon"><CalendarDays size={17} /></span>
                <span className="date-picker-trigger-copy"><strong>{selectedDateShortLabel}</strong><small>{description || (includeTime ? 'Tanggal kegiatan' : 'Tanggal penilaian')}</small></span>
                <ChevronDown className="date-picker-chevron" size={16} />
            </button>
            {includeTime && <div className="date-picker-time-badge"><span className="date-picker-time-prefix" aria-hidden="true">JAM</span><input type="time" aria-label="Waktu kegiatan" value={time} required onChange={(event) => setTime(event.target.value)} /></div>}
        </div>
        <div className={`date-picker-popover${openAbove ? ' opens-above' : ''}`} id={pickerId} role="group" aria-label="Pilih tanggal dan waktu" hidden={!open}>
            <div className="date-picker-popover-heading">
                <div><span className="date-picker-eyebrow">KALENDER</span><h3>{monthLabel}</h3></div>
                <div className="date-picker-month-actions">
                    <button type="button" className="date-picker-nav" aria-label="Bulan sebelumnya" onClick={() => shiftMonth(-1)}><ChevronLeft size={16} /></button>
                    <button type="button" className="date-picker-nav" aria-label="Bulan berikutnya" onClick={() => shiftMonth(1)}><ChevronRight size={16} /></button>
                </div>
            </div>
            <div className="date-picker-weekdays" aria-hidden="true">{weekdays.map((weekday, index) => <span key={`${weekday}-${index}`}>{weekday.replace('.', '')}</span>)}</div>
            <div className="date-picker-days" aria-label="Hari dalam bulan">
                {days.map((date) => {
                    const key = dateKey(date);
                    const isOutsideMonth = date.getMonth() !== visibleMonth.getMonth();
                    const isSelected = key === selectedKey;
                    return <button key={key} data-date={key} type="button" className={`date-picker-day${isOutsideMonth ? ' outside-month' : ''}${key === todayKey ? ' today' : ''}${isSelected ? ' selected' : ''}`} aria-label={new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date)} aria-current={key === todayKey ? 'date' : undefined} aria-pressed={isSelected} tabIndex={isSelected ? 0 : -1} onClick={() => selectDate(date)} onKeyDown={(event) => handleDayKeyDown(event, date)}>{date.getDate()}</button>;
                })}
            </div>
            <div className="date-picker-footer">
                <button type="button" className="date-picker-today" onClick={() => selectDate(new Date())}>Hari ini</button>
                <button type="button" className="date-picker-done" onClick={() => { setOpen(false); triggerRef.current?.focus(); }}>Selesai</button>
            </div>
        </div>
    </div>;
}
