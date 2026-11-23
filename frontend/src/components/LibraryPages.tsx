import {
  ArrowClockwise,
  ArrowRight,
  CheckCircle,
  DownloadSimple,
  FolderOpen,
  X,
  Trash,
} from '@phosphor-icons/react';
import type { Job } from '../api';
import { names, size } from '../api';
import { ActionMenu, Artwork, Empty, PageHeading } from './shared';

export function DownloadsPage({
  jobs,
  action,
  onSearch,
}: {
  jobs: Job[];
  action: (path: string, method?: string) => void;
  onSearch: () => void;
}) {
  const visibleJobs = jobs.filter((job) => !job.history_hidden);
  const files = jobs.filter((job) => job.status === 'complete');
  const active = jobs.some((job) => ['queued', 'running'].includes(job.status));
  const statuses: Record<string, string> = {
    complete: 'Готово',
    failed: 'Ошибка',
    cancelled: 'Отменено',
    interrupted: 'Прервано',
    queued: 'В очереди',
    running: 'Скачивание',
  };
  return (
    <section className="standard-page">
      <div className="downloads-heading">
        <PageHeading title="Загрузки" description="Прогресс и история скачивания" />
        <ActionMenu
          label="Управление загрузками"
          actions={[
            {
              label: 'Очистить историю',
              disabled: !visibleJobs.some((job) => !['running', 'queued'].includes(job.status)),
              onClick: () => action('/jobs/clear-history'),
            },
            {
              label: 'Отменить все загрузки',
              disabled: !active,
              onClick: () => action('/jobs/cancel-all'),
            },
            {
              label: 'Удалить скачанные файлы',
              danger: true,
              disabled: !files.length,
              onClick: () => {
                if (
                  window.confirm(
                    `Удалить скачанные файлы (${files.length}, ${size(files.reduce((sum, job) => sum + (job.actual.size || 0), 0))})? Файлы будут удалены с диска.`,
                  )
                )
                  action('/files/delete-all');
              },
            },
          ]}
        />
      </div>
      {visibleJobs.length ? (
        <div className="jobs-list">
          {visibleJobs.map((job) => (
            <article className="job-row" key={job.id}>
              <Artwork item={job.item} />
              <div className="job-info">
                <strong>{job.item.title}</strong>
                <span>
                  {job.item.artist} · {names[job.item.source]} ·{' '}
                  {job.format.lossless
                    ? 'Lossless'
                    : job.format.codec.startsWith('mp4a')
                      ? 'AAC'
                      : job.format.codec.toUpperCase()}
                </span>
                {job.status === 'running' && (
                  <>
                    <progress max={100} value={job.progress} />
                    <small>
                      {job.stage} · {Math.round(job.progress)}%
                    </small>
                  </>
                )}
                {job.error && <p className="job-error">{job.error}</p>}
              </div>
              <span className={'job-status ' + job.status}>
                {job.status === 'complete' && <CheckCircle size={15} />} {statuses[job.status]}
              </span>
              <ActionMenu
                label={'Действия: ' + job.item.title}
                actions={
                  ['queued', 'running'].includes(job.status)
                    ? [
                        {
                          label: 'Отменить загрузку',
                          icon: <X size={17} />,
                          onClick: () => action('/jobs/' + job.id + '/cancel'),
                          danger: true,
                        },
                      ]
                    : ['failed', 'cancelled', 'interrupted'].includes(job.status)
                      ? [
                          {
                            label: 'Повторить загрузку',
                            icon: <ArrowClockwise size={17} />,
                            onClick: () => action('/jobs/' + job.id + '/retry'),
                          },
                          {
                            label: 'Убрать из истории',
                            onClick: () => action('/jobs/' + job.id + '/history', 'DELETE'),
                          },
                        ]
                      : [
                          {
                            label: 'Сохранить файл',
                            icon: <DownloadSimple size={17} />,
                            href: '/api/v1/files/' + job.id,
                          },
                          {
                            label: 'Показать в папке',
                            icon: <FolderOpen size={17} />,
                            onClick: () => action('/files/' + job.id + '/reveal'),
                          },
                          {
                            label: 'Убрать из истории',
                            onClick: () => action('/jobs/' + job.id + '/history', 'DELETE'),
                          },
                          {
                            label: 'Удалить файл',
                            danger: true,
                            icon: <Trash size={17} />,
                            onClick: () => {
                              if (window.confirm('Удалить файл «' + job.item.title + '» с диска?'))
                                action('/files/' + job.id, 'DELETE');
                            },
                          },
                        ]
                }
              />
            </article>
          ))}
        </div>
      ) : (
        <Empty title="Нет загрузок">
          Выберите запись и качество аудио.
          <button className="text-button empty-action" onClick={onSearch}>
            Найти музыку <ArrowRight size={16} />
          </button>
        </Empty>
      )}
    </section>
  );
}

export function LibraryPage({
  jobs,
  action,
}: {
  jobs: Job[];
  action: (path: string, method?: string) => void;
}) {
  const files = jobs.filter((job) => job.status === 'complete');
  return (
    <section className="standard-page">
      <PageHeading
        title="Моя музыка"
        description={files.length ? 'Недавно загружено' : 'Скачанные записи появятся здесь'}
      />
      {files.length ? (
        <div className="media-grid library-grid">
          {files.map((job) => (
            <article className="media-card library-card" key={job.id}>
              <Artwork item={job.item} large />
              <div className="media-card-title">
                <h2>{job.item.title}</h2>
                <ActionMenu
                  label={'Действия: ' + job.item.title}
                  actions={[
                    {
                      label: 'Сохранить файл',
                      icon: <DownloadSimple size={17} />,
                      href: '/api/v1/files/' + job.id,
                    },
                    {
                      label: 'Показать в папке',
                      icon: <FolderOpen size={17} />,
                      onClick: () => action('/files/' + job.id + '/reveal'),
                    },
                    {
                      label: 'Удалить файл',
                      danger: true,
                      icon: <Trash size={17} />,
                      onClick: () => {
                        if (window.confirm('Удалить файл «' + job.item.title + '» с диска?'))
                          action('/files/' + job.id, 'DELETE');
                      },
                    },
                  ]}
                />
              </div>
              <p>{job.item.artist}</p>
              <div className="library-meta">
                <span className={'quality-badge' + (job.actual.lossless ? ' lossless' : '')}>
                  {job.actual.lossless
                    ? 'Lossless'
                    : job.actual.codec?.startsWith('mp4a')
                      ? 'AAC'
                      : job.actual.codec?.toUpperCase()}
                </span>
                <span>{size(job.actual.size)}</span>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty title="Ваша медиатека пуста">Найдите музыку и скачайте выбранные записи.</Empty>
      )}
    </section>
  );
}
