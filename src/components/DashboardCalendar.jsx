import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin, Plus, Sun } from 'lucide-react';
import LoadingStatus from './LoadingStatus.jsx';
import { apiRequest } from '../services/api';

const weekdays = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const monthFormatter = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' });
const longDateFormatter = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeFormatter = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

function asDate(value) {
    if (value === null || value === undefined || value === '') return null;
    if (value instanceof Date) return Number.isNaN(value.valueOf()) ? null : value;
    if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
    if (typeof value?._seconds === 'number') return new Date(value._seconds * 1000);
    if (typeof value?.toDate === 'function') return value.toDate();
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? null : date;
}

function dateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function holidayTypeLabel(type = '') {
    return type.toLocaleLowerCase('id-ID').includes('cuti') ? 'Cuti bersama' : 'Libur nasional';
}

export default function DashboardCalendar({ events = [], focusEventId, onAddEvent }) {
    const today = new Date();
    const [visibleMonth, setVisibleMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
    const [selectedDate, setSelectedDate] = useState(() => new Date(today.getFullYear(), today.getMonth(), today.getDate()));
    const [holidayYear, setHolidayYear] = useState(null);
    const [holidays, setHolidays] = useState([]);
    const [holidaySource, setHolidaySource] = useState('');
    const [holidayState, setHolidayState] = useState('loading');
    const [highlightedEventId, setHighlightedEventId] = useState(null);
    const visibleYear = visibleMonth.getFullYear();

    useEffect(() => {
        let current = true;
        setHolidayState('loading');
        setHolidayYear(null);
        setHolidays([]);
        setHolidaySource('');
        apiRequest(`/holidays?year=${visibleYear}`)
            .then((result) => {
                if (!current) return;
                setHolidayYear(visibleYear);
                setHolidays(result.holidays || []);
                setHolidaySource(result.source || '');
                setHolidayState('ready');
            })
            .catch(() => {
                if (!current) return;
                setHolidayYear(visibleYear);
                setHolidays([]);
                setHolidaySource('');
                setHolidayState('error');
            });
        return () => { current = false; };
    }, [visibleYear]);

    const eventsByDate = useMemo(() => {
        const map = new Map();
        events.forEach((event) => {
            const date = asDate(event.startsAt);
            if (!date) return;
            const key = dateKey(date);
            map.set(key, [...(map.get(key) || []), event]);
        });
        map.forEach((items) => items.sort((a, b) => (asDate(a.startsAt)?.valueOf() || 0) - (asDate(b.startsAt)?.valueOf() || 0)));
        return map;
    }, [events]);

    const holidaysByDate = useMemo(() => {
        const map = new Map();
        holidays.forEach((holiday) => map.set(holiday.date, [...(map.get(holiday.date) || []), holiday]));
        return map;
    }, [holidays]);
    const monthCells = useMemo(() => {
        const firstDay = new Date(visibleYear, visibleMonth.getMonth(), 1);
        const mondayOffset = (firstDay.getDay() + 6) % 7;
        const firstCell = new Date(visibleYear, visibleMonth.getMonth(), 1 - mondayOffset);
        return Array.from({ length: 42 }, (_, index) => new Date(firstCell.getFullYear(), firstCell.getMonth(), firstCell.getDate() + index));
    }, [visibleMonth, visibleYear]);

    const selectedKey = dateKey(selectedDate);
    const selectedEvents = eventsByDate.get(selectedKey) || [];
    const selectedHolidays = holidaysByDate.get(selectedKey) || [];

    useEffect(() => {
        if (!focusEventId) return;
        const event = events.find((item) => item.id === focusEventId);
        const eventDate = event && asDate(event.startsAt);
        if (!eventDate) return;
        setHighlightedEventId(focusEventId);
        setVisibleMonth(new Date(eventDate.getFullYear(), eventDate.getMonth(), 1));
        setSelectedDate(new Date(eventDate.getFullYear(), eventDate.getMonth(), eventDate.getDate()));
    }, [events, focusEventId]);

    useEffect(() => {
        if (!focusEventId) return;
        const frame = window.requestAnimationFrame(() => {
            const target = document.getElementById(`dashboard-event-${focusEventId}`);
            if (!target) return;
            target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            target?.focus({ preventScroll: true });
        });
        return () => window.cancelAnimationFrame(frame);
    }, [focusEventId, selectedKey]);

    useEffect(() => {
        if (!highlightedEventId) return undefined;
        const timer = window.setTimeout(() => setHighlightedEventId(null), 5000);
        return () => window.clearTimeout(timer);
    }, [highlightedEventId]);

    const moveMonth = (offset) => {
        const nextMonth = new Date(visibleYear, visibleMonth.getMonth() + offset, 1);
        setVisibleMonth(nextMonth);
        setSelectedDate(new Date(nextMonth.getFullYear(), nextMonth.getMonth(), 1));
    };

    const selectToday = () => {
        const currentDate = new Date();
        setVisibleMonth(new Date(currentDate.getFullYear(), currentDate.getMonth(), 1));
        setSelectedDate(new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate()));
    };

    return (
        <section className="panel dashboard-calendar-panel" aria-labelledby="dashboard-calendar-title">
            <div className="calendar-widget-heading">
                <div>
                    <h2 id="dashboard-calendar-title">Kalender akademik</h2>
                    <p>Agenda kelas dan hari libur Indonesia dalam satu tampilan.</p>
                </div>
                <button className="button button-primary calendar-add-button" type="button" onClick={() => onAddEvent(selectedDate)}>
                    <Plus size={17} />Tambah agenda
                </button>
            </div>

            <div className="calendar-widget-body">
                <div className="calendar-month-area">
                    <div className="calendar-month-toolbar">
                        <h3>{monthFormatter.format(visibleMonth)}</h3>
                        <div className="calendar-month-actions">
                            <button className="calendar-icon-button" type="button" aria-label="Bulan sebelumnya" onClick={() => moveMonth(-1)}><ChevronLeft size={18} /></button>
                            <button className="calendar-icon-button" type="button" aria-label="Bulan berikutnya" onClick={() => moveMonth(1)}><ChevronRight size={18} /></button>
                            <button className="calendar-today-button" type="button" onClick={selectToday}>Hari ini</button>
                        </div>
                    </div>

                    <div className="calendar-grid" aria-label={`Kalender ${monthFormatter.format(visibleMonth)}`}>
                        {weekdays.map((day) => <span className="calendar-weekday" key={day} aria-hidden="true">{day}</span>)}
                        {monthCells.map((date) => {
                            const key = dateKey(date);
                            const dayEvents = eventsByDate.get(key) || [];
                            const dayHolidays = holidaysByDate.get(key) || [];
                            const isCurrentMonth = date.getMonth() === visibleMonth.getMonth();
                            const isToday = key === dateKey(today);
                            const label = [
                                longDateFormatter.format(date),
                                ...dayHolidays.map((holiday) => `${holidayTypeLabel(holiday.type)}: ${holiday.name}`),
                                dayEvents.length ? `${dayEvents.length} agenda` : '',
                            ].filter(Boolean).join(', ');
                            const classes = [
                                'calendar-day',
                                !isCurrentMonth && 'outside-month',
                                key === selectedKey && 'selected',
                                isToday && 'today',
                                dayHolidays.length > 0 && 'has-holiday',
                                dayEvents.length > 0 && 'has-events',
                            ].filter(Boolean).join(' ');

                            return (
                                <button className={classes} type="button" key={key} aria-label={label} aria-pressed={key === selectedKey} title={dayHolidays.map((holiday) => holiday.name).join(', ') || undefined} onClick={() => setSelectedDate(date)}>
                                    <span className="calendar-day-number">{date.getDate()}</span>
                                    <span className="calendar-day-markers" aria-hidden="true">
                                        {dayHolidays.length > 0 && <i className="holiday-marker" />}
                                        {dayEvents.length > 0 && <i className="event-marker" />}
                                    </span>
                                </button>
                            );
                        })}
                    </div>

                    <div className="calendar-legend" aria-label="Penanda kalender">
                        <span><i className="event-marker" />Agenda</span>
                        <span><i className="holiday-marker" />Hari libur</span>
                    </div>
                </div>

                <aside className="calendar-day-detail" aria-label={`Agenda ${longDateFormatter.format(selectedDate)}`}>
                    <div className="calendar-selected-heading">
                        <span>JADWAL TANGGAL PILIHAN</span>
                        <h3>{longDateFormatter.format(selectedDate)}</h3>
                    </div>
                    <div className="calendar-detail-list">
                        {selectedHolidays.map((holiday) => <article className="calendar-detail-item calendar-holiday-item" key={holiday.id}>
                            <span className="calendar-detail-icon"><Sun size={17} /></span>
                            <span className="calendar-detail-copy"><small>{holidayTypeLabel(holiday.type)}</small><strong>{holiday.name}</strong></span>
                        </article>)}
                        {selectedEvents.map((event) => {
                            const eventDate = asDate(event.startsAt);
                            return (
                                <article id={`dashboard-event-${event.id}`} className={`calendar-detail-item ${highlightedEventId === event.id ? 'calendar-event-focused' : ''}`} key={event.id} tabIndex="-1">
                                    <span className="calendar-detail-icon"><CalendarDays size={17} /></span>
                                    <span className="calendar-detail-copy"><small>{event.type || 'Kegiatan sekolah'}</small><strong>{event.title}</strong><span><Clock3 size={13} />{eventDate ? timeFormatter.format(eventDate) : 'Waktu belum ditentukan'}<MapPin size={13} />{event.location || 'Sekolah'}</span></span>
                                </article>
                            );
                        })}
                        {!selectedHolidays.length && !selectedEvents.length && <p className="calendar-empty-day">Belum ada agenda pada tanggal ini.</p>}
                    </div>
                    <div className="calendar-source-row">
                        {holidayState === 'loading' && <LoadingStatus>Memuat hari libur…</LoadingStatus>}
                        {holidayState === 'error' && <span role="status">Data hari libur sedang tidak tersedia.</span>}
                        {holidayState === 'ready' && holidayYear === visibleYear && <span>Sumber libur: {holidaySource}</span>}
                    </div>
                </aside>
            </div>
        </section>
    );
}
