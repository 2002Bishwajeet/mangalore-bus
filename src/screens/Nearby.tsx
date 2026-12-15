import type { ComponentChildren } from 'preact';
import { useRef, useState } from 'preact/hooks';
import type { NetworkData } from '../data';
import { distance } from '../format';
import { haptic } from '../haptics';
import { getLang, t } from '../i18n/t';
import { nearby, routesAt, useLocation } from '../location';
import { stopAnswer } from '../map/answer';
import { ShowMap, useMapReachable } from '../map/ShowMap';
import { mapSupported } from '../map/support';
import { stopName } from '../names';
import { href } from '../router';
import type { LatLon } from '../routing/geo';
import { busFilter, pinned, type Pinned } from '../storage';
import type { Stop } from '../types';
import { EmptyState } from '../ui/EmptyState';
import { MyLocation } from '../ui/icons';
import { LocationPrompt } from '../ui/LocationPrompt';
import { useBusFilter } from '../ui/OperatorFilter';
import { showSnackbar } from '../ui/Snackbar';
import { StopCard } from '../ui/StopCard';
import { TwoPane } from '../ui/TwoPane';
import { SearchView } from './SearchView';
import { StopDetail } from './StopDetail';

interface NearbyProps {
  data: NetworkData;
  wide: boolean;
  selected?: string;
  pins: Pinned[];
  onPins: (pins: Pinned[]) => void;
  onSearch: () => void;
  searchOverlay: (near?: LatLon) => ComponentChildren;
}

export function Nearby({ data, wide, selected, pins, onPins, onSearch, searchOverlay }: NearbyProps) {
  const lang = getLang();
  const loc = useLocation();
  const reachable = useMapReachable();
  const [filter, setFilter] = useBusFilter();
  const [planningFrom, setPlanningFrom] = useState(false);
  const [lit, setLit] = useState<Stop>();
  const [mapFailed, setMapFailed] = useState(false);
  const planFrom = useRef<HTMLButtonElement>(null);
  const near = loc.fix && nearby(data.network, loc.fix);

  const togglePin = (stop: Stop) => {
    haptic();
    if (!pinned.toggle({ name: stopName(stop, lang), kind: 'stop', id: stop.id, lat: stop.lat, lon: stop.lon }, pins)) {
      showSnackbar({ message: 'nearby.pinsFull' });
    }
    onPins(pinned.get());
  };

  const routesNear = (stopId: string) => routesAt(data.network, stopId).filter((r) => busFilter.shows(filter, r.operator));

  const cardStop = (e: Event) => {
    const id = (e.target as Element).closest<HTMLElement>('[data-stop]')?.dataset.stop;
    return id ? data.stopById.get(id) : undefined;
  };

  const idle = loc.status === 'idle';
  const off = loc.status === 'off';
  const searching = t(loc.status === 'unavailable' ? 'here.off' : 'locating');
  let body;
  if (off) body = null;
  else if (!near)
    body = !idle && (
      <p class="nearby-status" aria-live="polite">
        {searching}
      </p>
    );
  else if (!near.stops.length && near.nearest)
    body = (
      <EmptyState
        message={t('state.noStopNearby', {
          name: stopName(near.nearest.stop, lang),
          distance: distance(near.nearest.metres, lang),
        })}
        action={t('nearby.search')}
        onAction={onSearch}
      />
    );
  else
    body = (
      <>
        {loc.status !== 'fresh' && (
          <p class="nearby-status" aria-live="polite">
            {idle ? t('location.lastKnown') : searching}
          </p>
        )}
        {filter !== 'all' &&
          near.stops.every(({ stop }) => !routesNear(stop.id).length) && (
            <EmptyState
              message={t('filter.noStops', { operator: t(`operator.${filter}`) })}
              action={t('filter.showAll')}
              onAction={() => setFilter('all')}
            />
          )}
        <ul
          class="stop-cards"
          onMouseOver={(e) => setLit(cardStop(e))}
          onFocusIn={(e) => setLit(cardStop(e))}
          onMouseLeave={() => setLit(undefined)}
          onFocusOut={() => setLit(undefined)}
        >
          {near.stops.map(({ stop, metres }) => (
            <StopCard
              key={stop.id}
              stop={stop}
              metres={metres}
              routes={routesNear(stop.id)}
              stopHref={href({ name: 'nearby', params: { stop: stop.id } })}
              wide={wide}
              selected={stop.id === selected}
              pinned={pins.some((p) => p.kind === 'stop' && p.id === stop.id)}
              onPin={() => togglePin(stop)}
              data={data}
            />
          ))}
        </ul>
      </>
    );

  const list = (
    <div class="page nearby">
      {(idle || off) && (
        <LocationPrompt title={t('location.nearbyTitle')} why={t('location.nearbyWhy')} off={off} onUse={loc.request}>
          {off && (
            <button class="btn-secondary" type="button" onClick={onSearch}>
              {t('nearby.search')}
            </button>
          )}
        </LocationPrompt>
      )}
      {body}
      {!idle && !off && (
        <button class="fab nearby-fab" type="button" aria-label={t('nearby.locate')} onClick={loc.request}>
          <MyLocation />
        </button>
      )}
    </div>
  );
  const picked = selected ? data.stopById.get(selected) : undefined;
  const listed = off || !near ? [] : near.stops.map(({ stop }) => stop);
  const mapped = picked && !listed.some((s) => s.id === picked.id) ? [picked, ...listed] : listed;
  const canMap = mapSupported() && reachable && !mapFailed;
  const stopsMap = (scrollZoom: boolean) => (
    <ShowMap
      answer={stopAnswer(...mapped)}
      title={t('nav.nearby')}
      scrollZoom={scrollZoom}
      lit={lit ?? picked}
      centre={picked}
      onReady={(view) => {
        setMapFailed(false);
        view.onPinTap((stop) => (location.hash = href({ name: 'nearby', params: { stop: stop.id } })));
      }}
      onFail={() => setMapFailed(true)}
      onRestore={() => setMapFailed(false)}
    />
  );
  const stopScreen = picked && (
    <StopDetail stop={picked} routes={routesNear(picked.id)} data={data} map={wide && stopsMap(false)}>
      <button class="btn" type="button" ref={planFrom} onClick={() => setPlanningFrom(true)}>
        {t('nearby.planFrom')}
      </button>
      {!wide && <ShowMap answer={stopAnswer(picked)} title={stopName(picked, lang)} />}
    </StopDetail>
  );
  const closePlanFrom = () => {
    setPlanningFrom(false);
    planFrom.current?.focus();
  };

  return (
    <>
      {wide ? (
        <TwoPane
          title={t('page.nearby')}
          list={list}
          detail={stopScreen || (!!listed.length && canMap && stopsMap(true))}
          selected={selected}
          empty={t(canMap ? 'pane.stop' : 'pane.noMap')}
        />
      ) : (
        stopScreen || list
      )}
      {searchOverlay(loc.fix)}
      {planningFrom && picked && (
        <SearchView data={data} near={loc.fix} from={{ kind: 'stop', id: picked.id }} onClose={closePlanFrom} />
      )}
    </>
  );
}
