import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { ChatApi, SubscriptionWindow } from '../../shared/chat';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 });

function windowLabel(minutes: number | null) {
  if (!minutes || minutes < 1) return 'Subscription';
  if (minutes === 1440) return 'Daily';
  if (minutes === 10_080) return 'Weekly';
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
  const popover = useRef<HTMLDivElement>(null);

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

  if (!reading || reading.provider !== provider || !reading.windows.length) {
    return <div className="subscription-usage" aria-hidden="true" />;
  }

  const remaining = Math.min(...reading.windows.map(({ remainingPercent }) => remainingPercent));
  const windows = reading.windows.map(({ remainingPercent, durationMinutes }) => ({
    label: windowLabel(durationMinutes),
    value: percent.format(remainingPercent / 100),
  }));
  const detail = windows.map(({ label, value }) => `${label}: ${value} remaining`).join(', ');
  return (
    <div
      className="subscription-usage"
      onPointerEnter={(event) => {
        if (event.pointerType !== 'touch') popover.current?.showPopover();
      }}
      onPointerLeave={(event) => {
        if (!event.currentTarget.matches(':focus-within')) popover.current?.hidePopover();
      }}
    >
      <span
        className="subscription-meter"
        style={{ '--subscription-remaining': `${remaining}%` } as CSSProperties}
        tabIndex={0}
        role="meter"
        aria-label="Subscription remaining"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={remaining}
        aria-valuetext={detail}
        onFocus={() => popover.current?.showPopover()}
        onBlur={(event) => {
          if (!event.currentTarget.parentElement?.matches(':hover')) {
            popover.current?.hidePopover();
          }
        }}
      />
      <div ref={popover} popover="auto" role="tooltip" className="subscription-popover">
        <p>Subscription remaining</p>
        <dl>
          {windows.map(({ label, value }, index) => (
            <div key={index}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
