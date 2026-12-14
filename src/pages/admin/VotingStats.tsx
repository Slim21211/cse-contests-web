import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { plural } from '../../utils/plural';
import { kindOf } from '../../utils/workKind';
import { toWork } from '../voting/toWork';
import type { ContestType } from '../../contests';
import type { Row } from '../voting/toWork';
import a from './admin.module.scss';

interface Stats {
  works: number;
  /** С какого числа лайков голос весит полностью. */
  k: number;
  voters: number;
  likes: number;
  /** Сколько человек отметили likes работ (последняя корзина — k и больше). */
  buckets: { likes: number; voters: number }[];
}

interface Top {
  row: Row;
  title: string;
  score: number;
  likes: number;
  place: number;
  placeByLikes: number;
}

interface ResultRow {
  place: number;
  likes: number;
  score: number;
  work: Row;
}

interface Props {
  contest: ContestType;
  onOpenWork: (row: Row) => void;
}

const TOP = 10;

/** Статистика голосования конкурса: насколько активно лайкают и как вес меняет места. */
const VotingStats = ({ contest, onOpenWork }: Props) => {
  const [data, setData] = useState<{ contest: ContestType; stats: Stats | null; top: Top[] } | null>(
    null,
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      supabase.rpc('voting_stats', { p_contest: contest }).overrideTypes<Stats, { merge: false }>(),
      supabase.rpc('get_results', { p_contest: contest }).overrideTypes<ResultRow[], { merge: false }>(),
    ]).then(([statsRes, resultsRes]) => {
      if (cancelled) return;
      if (statsRes.error) console.error('Статистика не загрузилась:', statsRes.error);
      if (resultsRes.error) console.error('Итоги не загрузились:', resultsRes.error);
      const rows = Array.isArray(resultsRes.data) ? resultsRes.data : [];
      const stats = statsRes.data && 'works' in statsRes.data ? statsRes.data : null;
      // Место «как если бы считали просто лайки»: одинаковое число лайков — одинаковое место.
      const top = rows.slice(0, TOP).map((result) => ({
        row: result.work,
        title: toWork(contest, result.work).title,
        score: Number(result.score),
        likes: result.likes,
        place: result.place,
        placeByLikes: 1 + rows.filter((candidate) => candidate.likes > result.likes).length,
      }));
      setData({ contest, stats, top });
    });
    return () => {
      cancelled = true;
    };
  }, [contest]);

  const current = data?.contest === contest ? data : null;
  const stats = current?.stats;
  const max = Math.max(1, ...(stats?.buckets.map((bucket) => bucket.voters) ?? []));
  const partial = stats?.buckets.filter((bucket) => bucket.likes < stats.k)
    .reduce((total, bucket) => total + bucket.voters, 0) ?? 0;

  return (
    <details className={a.stats}>
      <summary className={a.statsSummary}>Статистика голосования</summary>
      {!current ? (
        <p className={a.statsNote}>Загрузка…</p>
      ) : !stats || stats.voters === 0 ? (
        <p className={a.statsNote}>Пока никто не голосовал.</p>
      ) : (
        <div className={a.statsBody}>
          <p className={a.statsNote}>
            Голосующих: <b>{stats.voters}</b> · лайков: <b>{stats.likes}</b> · работ: {stats.works}.
            Полный вес голоса — с <b>{stats.k}</b> {plural(stats.k, 'лайка', 'лайков', 'лайков')};
            {` меньше отметили ${partial} ${plural(partial, 'человек', 'человека', 'человек')}`}
            {` (${Math.round((partial / stats.voters) * 100)}%).`}
          </p>

          <div className={a.bars}>
            {stats.buckets.map((bucket) => (
              <div key={bucket.likes} className={a.bar}>
                <span className={a.barLabel}>
                  {bucket.likes >= stats.k ? `${stats.k}+` : bucket.likes}{' '}
                  {plural(bucket.likes, 'лайк', 'лайка', 'лайков')}
                </span>
                <span className={a.barTrack}>
                  <span
                    className={bucket.likes >= stats.k ? a.barFillFull : a.barFill}
                    style={{ width: `${(bucket.voters / max) * 100}%` }}
                  />
                </span>
                <span className={a.barValue}>{bucket.voters}</span>
              </div>
            ))}
          </div>

          {current.top.length > 0 && (
            <div className={a.tableWrap}>
              <table className={a.table}>
                <thead>
                  <tr>
                    <th>Работа</th>
                    <th>Балл</th>
                    <th>Лайки</th>
                    <th>Место</th>
                    <th>По лайкам</th>
                  </tr>
                </thead>
                <tbody>
                  {current.top.map((entry) => {
                    const kind = kindOf(entry.row.file_url);
                    return (
                      <tr key={entry.row.id}>
                        <td>
                          {kind === 'image' || kind === 'video' ? (
                            <button
                              type="button"
                              className={a.workLink}
                              aria-haspopup="dialog"
                              onClick={() => onOpenWork(entry.row)}
                            >
                              {entry.title}
                            </button>
                          ) : (
                            <a
                              className={a.workLink}
                              href={entry.row.file_url}
                              target="_blank"
                              rel="noreferrer"
                            >
                              {entry.title}
                            </a>
                          )}
                        </td>
                        <td>{entry.score.toLocaleString('ru-RU')}</td>
                        <td>{entry.likes}</td>
                        <td>{entry.place}</td>
                        <td className={entry.placeByLikes !== entry.place ? a.changed : undefined}>
                          {entry.placeByLikes}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </details>
  );
};

export default VotingStats;
