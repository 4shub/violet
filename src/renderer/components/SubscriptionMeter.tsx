import { useEffect, useState, type CSSProperties } from 'react';
import type { ChatApi, SubscriptionWindow } from '../../shared/chat';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

function windowLabel(minutes: number | null) {
  if (!minutes || minutes < 1) return 'Subscription';
  if (minutes % 1440 === 0) return `${minutes / 1440}-day window`;
  if (minutes % 60 === 0) return `${minutes / 60}-hour window`;
  return `${minutes}-minute window`;
}

export function SubscriptionMeter({
  model,
  load,
  busy,
}: {
  model?: string;
  load: ChatApi['getSubscriptionUsage'];
  busy: boolean;
}) {
  const provider = model?.includes('/') ? model.split('/')[0] : undefined;
  const [reading, setReading] = useState<{ provider: string; windows: SubscriptionWindow[] }>();

  useEffect(() => {
    if (!provider || busy) return;
    let active = true;
    let pending = false;

    async function refresh(providerName: string) {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const windows = await load(providerName);
        if (active) setReading({ provider: providerName, windows });
      } catch {
        if (active) setReading(undefined);
      } finally {
        pending = false;
      }
    }

    const update = () => void refresh(provider);
    update();
    const timer = setInterval(update, 60_000);
    document.addEventListener('visibilitychange', update);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [provider, busy, load]);

  if (!reading || reading.provider !== provider || !reading.windows.length) return null;

  const remaining = Math.min(...reading.windows.map(({ remainingPercent }) => remainingPercent));
  const detail = reading.windows
    .map(
      ({ remainingPercent, durationMinutes }) =>
        `${windowLabel(durationMinutes)} · ${percent.format(remainingPercent / 100)} remaining`,
    )
    .join('\n');
  return (
    <span
      className="subscription-meter"
      style={{ '--subscription-remaining': `${remaining}%` } as CSSProperties}
      role="meter"
      aria-label="Subscription remaining"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={remaining}
      aria-valuetext={detail}
      title={detail}
    />
  );
}
