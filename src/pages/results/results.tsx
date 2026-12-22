import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { supabase } from '../../lib/supabase';
import { useCurrentUser, useIsAdmin, AuthRequired } from '../../auth';
import { useSiteSettings } from '../../settings/siteSettings';
import PageLayout, { PageNotice } from '../../components/pageLayout/PageLayout';
import ContestTabs from '../../components/contestTabs/ContestTabs';
import WorkCard from '../voting/WorkCard';
import MediaViewer from '../voting/MediaViewer';
import { toWork } from '../voting/toWork';
import { festiveYear } from '../../utils/festiveYear';
import { plural } from '../../utils/plural';
import { cx } from '../../utils/cx';
import type { ContestType } from '../../contests';
import type { Row } from '../voting/toWork';
import v from '../voting/voting.module.scss';
import s from './results.module.scss';

/** Данные работы из get_results; порядок итогового рейтинга сохраняется. */
interface ResultRow {
  place: number;
  likes: number | null;
  score: number | null;
  work: Row;
}

/** Сколько работ показываем в итогах каждого конкурса. */
const LIMITS: Record<ContestType, number> = { child: 10, team: 7, individual: 4 };

/** Призовые места в сезоне 2026. */
const PRIZE_2026: Record<ContestType, number> = { child: 7, team: 4, individual: 4 };

const noop = () => {};

const Place = ({ place, contest }: { place: number; contest: ContestType }) => (
  <span
    className={cx(s.place, place === 1 && s.placeFirst, place <= PRIZE_2026[contest] && s.placePrize)}
  >
    {place} место
  </span>
);

const Score = ({ row }: { row: ResultRow }) => {
  if (row.score !== null) {
    const score = Number(row.score);
    return (
      <span className={s.stat}>
        <span className={s.statValue}>
          {score.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}
        </span>
        <span className={s.statLabel}>
          {Number.isInteger(score) ? plural(score, 'балл', 'балла', 'баллов') : 'балла'}
          {row.likes !== null && ` · ${row.likes} ${plural(row.likes, 'лайк', 'лайка', 'лайков')}`}
        </span>
      </span>
    );
  }
  const likes = row.likes ?? 0;
  return (
    <span className={s.stat}>
      <span className={s.statValue}>{likes}</span>
      <span className={s.statLabel}>{plural(likes, 'лайк', 'лайка', 'лайков')}</span>
    </span>
  );
};

const Skeletons = () => (
  <div className={v.grid} aria-busy="true">
    {[0, 1, 2].map((index) => (
      <div key={index} className={`${v.card} ${v.cardSkeleton}`}>
        <div className={`${v.media} ${v.skeletonBlock}`} />
        <div className={v.caption}>
          <div className={v.captionText}>
            <span className={v.skeletonLine} style={{ width: '60%' }} />
            <span className={v.skeletonLine} style={{ width: '35%' }} />
          </div>
        </div>
      </div>
    ))}
  </div>
);

/** Прошлые сезоны, по которым есть итоги (новые сверху). */
const useSeasons = (userId: number | undefined) => {
  const [seasons, setSeasons] = useState<number[]>([]);
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    supabase.rpc('results_seasons').then(({ data, error }) => {
      if (cancelled) return;
      if (error) console.error('Список сезонов не загрузился:', error);
      else setSeasons((data ?? []) as number[]);
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);
  return seasons;
};

const Results = () => {
  const { year: yearParam } = useParams();
  const current = festiveYear();
  const year = yearParam ? Number(yearParam) : current;
  const archive = year !== current;
  const showRanking = year === 2026;

  const [contest, setContest] = useState<ContestType>('child');
  const [openId, setOpenId] = useState<string | null>(null);
  const { user } = useCurrentUser();
  const isAdmin = useIsAdmin(user);
  const { settings, loaded: settingsLoaded } = useSiteSettings();
  const seasons = useSeasons(user?.id);

  // Прошлые годы видны всем вошедшим; текущий — после публикации (админам — сразу, это же проверяет база).
  const canView = !!user && (archive || settings.resultsPublished || isAdmin === true);
  const checking = !archive && (!settingsLoaded || (!settings.resultsPublished && isAdmin === null));

  // Итоги вместе с конкурсом и годом, к которым относятся: при переключении старые не показываем.
  const key = `${year}:${contest}`;
  const [loaded, setLoaded] = useState<{ key: string; rows: ResultRow[]; error: boolean } | null>(
    null,
  );

  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    supabase
      .rpc('get_results', { p_contest: contest, p_season: year })
      .overrideTypes<ResultRow[], { merge: false }>()
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) console.error('Итоги не загрузились:', error);
        const rows = Array.isArray(data) ? data : [];
        setLoaded({
          key: `${year}:${contest}`,
          rows: year === 2026
            ? rows.filter((result) => contest !== 'child' || result.place <= PRIZE_2026.child)
            : rows.slice(0, LIMITS[contest]),
          error: !!error,
        });
      });
    return () => {
      cancelled = true;
    };
  }, [contest, year, canView]);

  const closeViewer = useCallback(() => setOpenId(null), []);

  if (yearParam && (!/^\d{4}$/.test(yearParam) || year > current)) {
    return <Navigate to="/results" replace />;
  }
  if (!user) {
    return <AuthRequired showBackLink message="Войдите, чтобы посмотреть итоги." />;
  }

  const rows = loaded?.key === key ? loaded.rows : null;
  const loadError = loaded?.key === key && loaded.error;
  const openRow = rows?.find((result) => result.work.id === openId);

  // «Незаметные» ссылки на итоги других лет.
  const otherYears = [
    ...(archive ? [current] : []),
    ...seasons.filter((candidateYear) => candidateYear !== year),
  ];
  const yearLinks = otherYears.length > 0 && (
    <nav className={s.years} aria-label="Итоги других лет">
      {otherYears.map((candidateYear) => (
        <Link key={candidateYear} to={candidateYear === current ? '/results' : `/results/${candidateYear}`} className={s.yearLink}>
          Результаты {candidateYear}
        </Link>
      ))}
    </nav>
  );

  let content;
  if (checking) {
    content = <Skeletons />;
  } else if (!canView) {
    content = (
      <PageNotice
        title="Итоги ещё не подведены"
        text="Результаты появятся здесь после окончания голосования."
        action={{ to: '/', label: 'На главную' }}
      />
    );
  } else {
    content = (
      <>
        <ContestTabs
          value={contest}
          onChange={(selectedContest) => {
            setContest(selectedContest);
            setOpenId(null);
          }}
        />
        {!rows ? (
          <Skeletons />
        ) : rows.length === 0 ? (
          <PageNotice
            title={loadError ? 'Не удалось загрузить итоги' : 'Пока нет результатов'}
            text={loadError ? 'Обновите страницу.' : undefined}
          />
        ) : (
          <div className={v.grid}>
            {rows.map((result) => (
              <WorkCard
                key={result.work.id}
                work={toWork(contest, result.work)}
                liked={false}
                canVote={false}
                onLike={noop}
                onOpen={() => setOpenId(result.work.id)}
                badge={showRanking ? <Place place={result.place} contest={contest} /> : undefined}
                aside={showRanking ? <Score row={result} /> : undefined}
              />
            ))}
          </div>
        )}
      </>
    );
  }

  return (
    <PageLayout
      title={archive ? `Итоги ${year}` : 'Итоги конкурсов'}
      subtitle={archive ? 'Новогодние конкурсы КСЭ' : 'Победители новогодних конкурсов'}
      year={year}
    >
      {content}
      {yearLinks}
      {openRow && (
        <MediaViewer
          work={toWork(contest, openRow.work)}
          liked={false}
          canVote={false}
          onLike={noop}
          onClose={closeViewer}
        />
      )}
    </PageLayout>
  );
};

export default Results;
