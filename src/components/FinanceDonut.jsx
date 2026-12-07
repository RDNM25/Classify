import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';

export default function FinanceDonut({ data }) {
    return <ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data} dataKey="value" nameKey="name" innerRadius={54} outerRadius={76} paddingAngle={2} stroke="none" isAnimationActive={false}>{data.map((entry) => <Cell key={entry.name} fill={entry.color} />)}</Pie></PieChart></ResponsiveContainer>;
}
