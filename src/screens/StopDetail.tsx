import { Fragment, type ComponentChildren } from 'preact';
import type { NetworkData } from '../data';
import { byDirection, type DirectionGroup } from '../direction';
import { getLang, t } from '../i18n/t';
import { stopLabel, stopName } from '../names';
import type { Route, Stop } from '../types';
import { FixStopButton } from '../ui/FixStopButton';
import { LocationOn } from '../ui/icons';
import { RouteList } from './Routes';

interface StopDetailProps {
  stop: Stop;
  routes: Route[];
  data: NetworkData;
  map: ComponentChildren;
  children?: ComponentChildren;
}

function groupTitle({ next, far }: DirectionGroup, data: NetworkData): string {
  const lang = getLang();
  if (!next) return t('nearby.endsHere');
  const stop = stopLabel(data, next, lang);
  return far ? t('nearby.towardThen', { stop, far: stopLabel(data, far, lang) }) : t('nearby.toward', { stop });
}

export function StopDetail({ stop, routes, data, map, children }: StopDetailProps) {
  const name = stopName(stop, getLang());
  const groups = byDirection(routes, stop.id);
  return (
    <article>
      <header class="route-head">
        <h2 class="title">{name}</h2>
        <div class="route-meta">{children}</div>
      </header>
      {groups.length === 1 ? (
        <RouteList routes={groups[0].routes} back={groups[0].back} data={data} label={t('nearby.routesAt', { name })} />
      ) : (
        groups.map((g) => {
          const title = groupTitle(g, data);
          return (
            <Fragment key={g.next ?? ''}>
              <h3 class="list-header">{title}</h3>
              <RouteList routes={g.routes} back={g.back} data={data} label={title} />
            </Fragment>
          );
        })
      )}
      {map}
      <div class="report">
        <FixStopButton stop={stop} data={data} class="btn-text">
          <LocationOn />
          {t('fix.row')}
        </FixStopButton>
      </div>
    </article>
  );
}
