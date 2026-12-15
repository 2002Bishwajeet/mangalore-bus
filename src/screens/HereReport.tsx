import type { ComponentChildren } from 'preact';
import { useId, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { headings } from '../direction';
import { distance, number } from '../format';
import { getLang, t } from '../i18n/t';
import { askOnNextScreen, routesAt, useLocation } from '../location';
import { stopLabel } from '../names';
import { PRIVACY_HREF } from '../router';
import { farFrom, isRough, stopMark, type StopMark } from '../report';
import { clientId, firstStopMark } from '../report-queue';
import type { Route } from '../types';
import { AllBusesToggle, allBusesLabel, BUS_FOLD } from '../ui/AllBuses';
import { ChipGroup } from '../ui/ChipGroup';
import { LocationHelp } from '../ui/LocationPrompt';
import { deliver, useRefocus } from '../ui/Report';
import { RoutePlate } from '../ui/RoutePlate';

interface HereReportProps {
  stopId?: string;
  name: string;
  route?: Route;
  toward?: string;
  data: NetworkData;
  onSent: () => void;
}

type Located = { lat: number; lon: number; accuracy: number };

export function HereReport({ stopId, name, route, toward: next, data, onSent }: HereReportProps) {
  const id = useId();
  const [bus, setBus] = useState(route?.id);
  const [toward, setToward] = useState(next);
  const [allBuses, setAllBuses] = useState(false);
  const lang = getLang();
  const routes = stopId ? routesAt(data.network, stopId) : route ? [route] : [];
  const shown = routes.filter((r, i) => allBuses || i < BUS_FOLD || r.id === bus);
  const picked = routes.find((r) => r.id === bus);
  const ways = picked && stopId ? headings(picked, stopId).map((h) => h.next) : [];
  const pickBus = (b: string) => {
    setBus(b);
    setToward(undefined);
  };

  return (
    <div class="here">
      {firstStopMark() && (
        <>
          <p>{t('mark.privacy')}</p>
          <a class="btn-text" href={PRIVACY_HREF}>
            {t('legal.read')}
          </a>
        </>
      )}
      {routes.length > 0 && (
        <ChipGroup
          name={`${id}-bus`}
          legend={t('mark.bus')}
          options={shown.map((r) => [r.id, <RoutePlate number={r.number} />])}
          value={bus}
          onChange={pickBus}
        />
      )}
      {routes.length > BUS_FOLD && (
        <AllBusesToggle open={allBuses} label={allBusesLabel(routes.length)} onToggle={setAllBuses} />
      )}
      {ways.length > 0 && (
        <ChipGroup
          name={`${id}-toward`}
          legend={t('mark.toward')}
          options={ways.map((w) => [w, stopLabel(data, w, lang)])}
          value={toward}
          onChange={setToward}
        />
      )}
      <HereFix>
        {(fix, rough) => <SendMark mark={{ stopId, stop: name, route: picked?.id, toward, ...fix }} rough={rough} data={data} onSent={onSent} />}
      </HereFix>
    </div>
  );
}

function SendMark({ mark, rough, data, onSent }: { mark: StopMark; rough: boolean; data: NetworkData; onSent: () => void }) {
  const lang = getLang();
  const far = farFrom(data, mark);
  const send = (m: StopMark) => () => {
    deliver(stopMark(m, clientId()));
    onSent();
  };
  if (!far) {
    return (
      <button class={rough ? 'btn-text' : 'btn'} type="button" onClick={send(mark)}>
        {t(rough ? 'here.sendAnyway' : 'here.send')}
      </button>
    );
  }
  const stop = stopLabel(data, mark.stopId!, lang);
  return (
    <>
      <p role="status">{t('here.far', { stop, distance: distance(far.metres, lang) })}</p>
      {far.instead && (
        <button class="btn" type="button" onClick={send(far.instead)}>
          {t('here.instead', { stop: stopLabel(data, far.instead.stopId!, lang) })}
        </button>
      )}
      <button class="btn-text" type="button" onClick={send(mark)}>
        {t('here.farAnyway', { stop })}
      </button>
    </>
  );
}

function HereFix({ children }: { children: (fix: Located, rough: boolean) => ComponentChildren }) {
  const { status, fix, request } = useLocation();
  if (status !== 'fresh' || !fix) {
    const failed = status === 'off' || status === 'unavailable';
    return (
      <>
        <p role="status">{t(failed ? 'here.off' : 'here.locating')}</p>
        {status === 'off' && <LocationHelp />}
        {failed && (
          <button class="btn-text" type="button" onClick={request}>
            {t('action.retry')}
          </button>
        )}
      </>
    );
  }

  const accuracy = fix.accuracy ?? Infinity;
  const rough = isRough(accuracy);
  return (
    <>
      <p role="status">{t(rough ? 'here.rough' : 'here.found', { m: number(Math.round(accuracy), getLang()) })}</p>
      {rough && (
        <button class="btn-text" type="button" onClick={request}>
          {t('action.retry')}
        </button>
      )}
      {children({ lat: fix.lat, lon: fix.lon, accuracy }, rough)}
    </>
  );
}

interface HereButtonProps {
  open: boolean;
  onToggle: (open: boolean) => void;
  name?: string;
  label?: 'here.button' | 'approx.mark';
}

export function HereButton({ open, onToggle, name, label = 'here.button' }: HereButtonProps) {
  const toggle = useRefocus<HTMLButtonElement>(open);
  const text = t(label);
  return (
    <button
      ref={toggle}
      class="btn-text here-btn"
      type="button"
      aria-label={name && `${text}: ${name}`}
      aria-expanded={open}
      onClick={() => {
        if (!open) askOnNextScreen();
        onToggle(!open);
      }}
    >
      {text}
    </button>
  );
}
