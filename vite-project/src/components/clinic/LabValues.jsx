import { labFlag } from '../../utils/labFlags.js';

/** A small table of lab values; anything outside the normal range is flagged. */
export default function LabValues({ values }) {
  return (
    <table className="lab-table">
      <tbody>
        {values.map((v, i) => {
          const f = labFlag(v);
          return (
            <tr key={i} className={f ? `lab-${f}` : ''}>
              <td>{v.name}</td>
              <td className="lab-num">{v.value ?? '—'} {v.unit ?? ''}</td>
              <td className="lab-range">{v.low != null || v.high != null ? `${v.low ?? ''}–${v.high ?? ''}` : ''}</td>
              <td>{f && <span className={`lab-flag lab-flag-${f}`}>{f === 'high' ? '▲ High' : '▼ Low'}</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
