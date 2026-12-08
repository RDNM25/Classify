export default function TableSkeleton({ columns = 5, rows = 4, label = 'Memuat data…' }) {
    return <>
        {Array.from({ length: rows }, (_, row) => <tr className="table-skeleton-row" aria-hidden="true" key={`skeleton-${row}`}>
            {Array.from({ length: columns }, (_, column) => <td key={`skeleton-${row}-${column}`}>
                <span className="table-skeleton-bar" />
            </td>)}
        </tr>)}
        <tr className="table-skeleton-announcer"><td colSpan={columns}><span className="sr-only" role="status">{label}</span></td></tr>
    </>;
}
