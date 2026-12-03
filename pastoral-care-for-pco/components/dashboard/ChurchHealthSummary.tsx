import React from 'react';
import { Link } from 'react-router-dom';
import { ChurchHealthEvaluation, HealthMetricStatus } from '../../services/churchHealthService';
import { Card, Section, SectionControls } from './DashboardPrimitives';

interface ChurchHealthSummaryProps extends SectionControls {
    evaluation: ChurchHealthEvaluation;
}

const VALUE_TONE: Record<HealthMetricStatus, string> = {
    excellent: 'text-emerald-600 dark:text-emerald-400',
    healthy: 'text-emerald-600 dark:text-emerald-400',
    good: 'text-sky-600 dark:text-sky-400',
    below_target: 'text-amber-600 dark:text-amber-400',
    poor: 'text-rose-600 dark:text-rose-400',
    insufficient_data: 'text-slate-400 dark:text-slate-500',
};

const PILL_TONE: Record<HealthMetricStatus, string> = {
    excellent: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    healthy: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    good: 'bg-sky-500/10 text-sky-700 dark:text-sky-400',
    below_target: 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
    poor: 'bg-rose-500/10 text-rose-700 dark:text-rose-400',
    insufficient_data: 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
};

export const ChurchHealthSummary: React.FC<ChurchHealthSummaryProps> = ({
    evaluation,
    ...controls
}) => {
    const caption =
        evaluation.evaluableCount > 0
            ? `${evaluation.healthyCount} of ${evaluation.evaluableCount} benchmarks healthy · pastors & admins`
            : 'pastors & admins';

    return (
        <Section title="Church health benchmarks" caption={caption} {...controls}>
            <Card className="p-6 print:p-3 space-y-5">
                <div
                    className="grid gap-6"
                    style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))' }}
                >
                    {evaluation.metrics.map(metric => (
                        <div key={metric.id} className="space-y-1.5">
                            <div className="flex items-baseline justify-between gap-2">
                                <p
                                    className={`text-2xl font-black tracking-tight tabular-nums ${VALUE_TONE[metric.status]}`}
                                >
                                    {metric.formattedActual}
                                </p>
                                <span
                                    className={`text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full ${PILL_TONE[metric.status]}`}
                                >
                                    {metric.statusLabel}
                                </span>
                            </div>
                            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                {metric.shortLabel}
                                <span className="text-slate-400 dark:text-slate-500 font-semibold">
                                    {' '}
                                    · target {metric.formattedTarget}
                                </span>
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                                {metric.gapSummary}
                            </p>
                        </div>
                    ))}
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 print:hidden">
                    <span className="text-[11px] text-slate-400">
                        Benchmarks are customizable per church in Metrics & Settings.
                    </span>
                    <Link
                        to="/metrics"
                        className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline shrink-0"
                    >
                        Open full scorecard →
                    </Link>
                </div>
            </Card>
        </Section>
    );
};
