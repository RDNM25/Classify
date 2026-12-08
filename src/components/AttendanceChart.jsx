import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

function ChartTooltip({ active, payload, label }) {
    if (!active || !payload?.length) return null;
    const date = new Date(`${label}T12:00:00`);
    const formatted = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long' }).format(date);
    const point = payload[0].payload;
    return <div className="chart-tooltip"><span>{formatted}</span>{point.recorded ? <strong><i />{payload[0].value}% kehadiran</strong> : <strong>Belum ada catatan</strong>}</div>;
}

export default function AttendanceChart({ history }) {
    return <ResponsiveContainer width="100%" height="100%"><AreaChart data={history} margin={{ top: 12, right: 8, left: -12, bottom: 0 }}>
        <defs><linearGradient id="attendanceFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--mint-strong)" stopOpacity={0.22} /><stop offset="100%" stopColor="var(--mint-strong)" stopOpacity={0} /></linearGradient></defs>
        <CartesianGrid vertical={false} stroke="var(--line-soft)" strokeDasharray="0" />
        <XAxis dataKey="date" interval="preserveStartEnd" tickFormatter={(value) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(new Date(`${value}T12:00:00`))} axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 11, fontFamily: 'Manrope' }} dy={12} />
        <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} tickFormatter={(value) => `${value}%`} axisLine={false} tickLine={false} tick={{ fill: 'var(--text-muted)', fontSize: 10, fontFamily: 'Manrope' }} />
        <Tooltip content={<ChartTooltip />} cursor={{ stroke: 'var(--line)', strokeDasharray: '3 3' }} />
        <Area type="monotone" dataKey="rate" name="Kehadiran" stroke="var(--mint-strong)" strokeWidth={2.6} fill="url(#attendanceFill)" activeDot={{ r: 5, fill: 'var(--mint-strong)', stroke: 'var(--surface)', strokeWidth: 2 }} />
    </AreaChart></ResponsiveContainer>;
}
