import { readFileSync } from 'node:fs';
import type { ComponentChildren } from 'preact';
import { beforeEach, expect, test, vi } from 'vitest';
import { indexNetwork } from '../src/data';
import en from '../src/i18n/en.json';
import type { LocationState } from '../src/location';
import { ShowMap } from '../src/map/ShowMap';
import { Nearby } from '../src/screens/Nearby';
import { StopDetail } from '../src/screens/StopDetail';
import { AllBusesToggle } from '../src/ui/AllBuses';
import { RoutePlate } from '../src/ui/RoutePlate';
import { StopCard } from '../src/ui/StopCard';
import type { Route } from '../src/types';
import { TwoPane } from '../src/ui/TwoPane';
import { route, toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

const location = vi.hoisted(() => ({ state: {} as LocationState }));
const map = vi.hoisted(() => ({ reachable: true }));
const net = vi.hoisted(() => ({ online: false }));
const hooks = vi.hoisted(() => ({ state: [] as unknown[], i: 0 }));

vi.mock('../src/map/support', () => ({ mapSupported: () => true }));
vi.mock('../src/map/offline', () => ({ mapReachable: () => map.reachable }));
vi.mock('../src/ui/Report', async (actual) => ({
  ...(await actual<typeof import('../src/ui/Report')>()),
  useOnline: () => net.online,
}));
vi.mock('../src/location', async (actual) => ({
  ...(await actual<typeof import('../src/location')>()),
  useLocation: () => ({ ...location.state, request: () => {} }),
}));
vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T>(init: T | (() => T)) => {
    const i = hooks.i++;
    if (!(i in hooks.state)) hooks.state[i] = typeof init === 'function' ? (init as () => T)() : init;
    return [hooks.state[i], (v: T) => (hooks.state[i] = v)];
  },
  useRef: () => ({ current: null }),
}));

const data = indexNetwork(toyNetwork);
const a = toyNetwork.stops.find((s) => s.id === 'a')!;

beforeEach(() => {
  hooks.state = [];
  hooks.i = 0;
});

interface Render {
  wide?: boolean;
  status?: LocationState['status'];
  reachable?: boolean;
  online?: boolean;
  selected?: string;
}

function renderNearby({ wide = true, status = 'fresh', reachable = true, online = false, selected }: Render = {}) {
  map.reachable = reachable;
  net.online = online;
  location.state = { status, fix: { lat: a.lat, lon: a.lon, t: 0 } };
  hooks.i = 0;
  const page = Nearby({ data, wide, selected, pins: [], onPins: () => {}, onSearch: () => {}, searchOverlay: () => null }) as Node;
  const panes = ([] as ComponentChildren[]).concat(page.props.children as ComponentChildren) as Node[];
  const twoPane = panes.find((n) => n?.type === (TwoPane as unknown));
  return {
    list: (twoPane ? twoPane.props.list : panes[0]) as Node,
    detail: twoPane?.props.detail as Node | false,
    empty: twoPane?.props.empty,
  };
}

const detailPane = (status: LocationState['status'], reachable = true, online = false) => renderNearby({ status, reachable, online }).detail;

test('on desktop the detail pane maps the stops near me, and the wheel zooms that map (#139)', () => {
  const detail = detailPane('fresh') as Node;
  expect(detail.type).toBe(ShowMap);
  expect(detail.props.scrollZoom).toBe(true);
});

test('offline with no saved map, the detail pane falls back to its empty state (#139)', () => {
  expect(detailPane('fresh', false)).toBeFalsy();
});

test('offline with no saved map, the empty pane says why there is no map (#221)', () => {
  expect(renderNearby({ reachable: false }).empty).toBe(en['pane.noMap']);
});

test('with the map fine but no stops listed, the empty pane asks for a stop (#221)', () => {
  expect(renderNearby({ status: 'off' }).empty).toBe(en['pane.stop']);
});

test('when the pane map fails, the detail pane falls back to the map-unavailable message, never a blank pane (#221)', () => {
  const map = renderNearby().detail as Node;
  (map.props.onFail as () => void)();
  const { detail, empty } = renderNearby();
  expect(detail).toBeFalsy();
  expect(empty).toBe(en['pane.noMap']);
});

test('a map beside a chosen stop reports its failure too, so the pane falls back once the stop is closed (#221)', () => {
  const map = (renderNearby({ selected: 'a' }).detail as Node).props.map as Node;
  (map.props.onFail as () => void)();
  expect(renderNearby().detail).toBeFalsy();
});

test('a map that loads after a failure brings the pane map back, so one failure never hides it for the session (#221)', () => {
  ((renderNearby().detail as Node).props.onFail as () => void)();
  expect(renderNearby().detail).toBeFalsy();
  const map = (renderNearby({ selected: 'a' }).detail as Node).props.map as Node;
  (map.props.onReady as (view: { onPinTap: () => void }) => void)({ onPinTap: () => {} });
  const { detail, empty } = renderNearby();
  expect(detail).toBeTruthy();
  expect(empty).toBe(en['pane.stop']);
});

test('a stop map whose WebGL context comes back brings the pane map back once the stop is closed (#221)', () => {
  const map = (renderNearby({ selected: 'a' }).detail as Node).props.map as Node;
  (map.props.onFail as () => void)();
  (map.props.onRestore as () => void)();
  const { detail, empty } = renderNearby();
  expect(detail).toBeTruthy();
  expect(empty).toBe(en['pane.stop']);
});

const paneMap = (reachable: boolean, online = false) => {
  map.reachable = reachable;
  net.online = online;
  const consumer = ShowMap({ answer: { lines: [], stops: [a] }, title: '' }) as Node;
  return (consumer.props.children as (inPane: boolean) => Node)(true);
};
const drawn = (inline: Node) => (inline.type as (props: unknown) => Node | null)(inline.props);

test('a map drawn in the detail pane lets the pane scroll past it (#139)', () => {
  expect(paneMap(true).props.scrollZoom).toBe(false);
});

test('offline with no saved map, the detail pane draws no map (#139)', () => {
  expect(drawn(paneMap(false))).toBeNull();
});

test('a pane map whose code is stale reports the failure instead of leaving the pane blank (#221)', () => {
  map.reachable = true;
  const onFail = vi.fn();
  const consumer = ShowMap({ answer: { lines: [], stops: [a] }, title: '', onFail }) as Node;
  const inline = (consumer.props.children as (inPane: boolean) => Node)(true);
  const stage = nodes(drawn(inline)).find((n) => typeof n.props.onStale === 'function')!;
  (stage.props.onStale as () => void)();
  expect(onFail).toHaveBeenCalledOnce();
  expect(stage.props.onFail).toBe(onFail);
});

test('with location off, the detail pane maps no stops near an old fix (#139)', () => {
  expect(detailPane('off')).toBeFalsy();
});

test('back online with no saved map, the Nearby pane maps the stops near me again (#155)', () => {
  expect((detailPane('fresh', false, true) as Node).type).toBe(ShowMap);
});

test('back online with no saved map, a map in the detail pane is drawn again (#155)', () => {
  expect(drawn(paneMap(false, true))).not.toBeNull();
});

const hasLocateMe = (node: Node) => nodes(node).some((n) => n.props?.class === 'fab nearby-fab');
const fabHidden = /([^{}]*)\{\s*display:\s*none;?\s*\}/g;

test('Locate me stays in the list; only the pane map\'s own Locate button, once drawn, hides it, so a reloading or failed map never leaves Nearby without one (#208)', () => {
  expect(hasLocateMe(renderNearby().list)).toBe(true);
  expect(hasLocateMe(renderNearby({ selected: 'a' }).list)).toBe(true);
  const hiders = [...readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8').matchAll(fabHidden)]
    .map(([, selector]) => selector.trim())
    .filter((selector) => selector.includes('.nearby-fab'));
  expect(hiders).toEqual(['.two-pane:has(.pane-detail .map-locate) .nearby-fab']);
});

test('on desktop the Locate FAB stays fixed at the bottom right, never in the list flow (#221)', () => {
  const css = readFileSync(new URL('../src/styles/components.css', import.meta.url), 'utf8');
  const fabRules = [...css.matchAll(/[^{}]*\.nearby-fab[^{}]*\{([^}]*)\}/g)].map(([, body]) => body);
  expect(fabRules.some((body) => /position:\s*fixed/.test(body))).toBe(true);
  expect(fabRules.filter((body) => /position:(?!\s*fixed)/.test(body))).toEqual([]);
});

test('hovering or focusing a stop card lights its pin on the map, and leaving clears it (#208, #213)', () => {
  const cards = () => nodes(renderNearby().list).find((n) => n.props.class === 'stop-cards')!;
  const card = nodes(cards()).find((n) => n.type === (StopCard as unknown))!;
  const li = StopCard(card.props as unknown as Parameters<typeof StopCard>[0]) as Node;
  const event = { target: { closest: (sel: string) => (sel === '[data-stop]' ? { dataset: { stop: li.props['data-stop'] } } : null) } };
  const lit = () => ((renderNearby().detail as Node).props.lit as { id: string } | undefined)?.id;

  for (const [enter, leave] of [
    ['onMouseOver', 'onMouseLeave'],
    ['onFocusIn', 'onFocusOut'],
  ] as const) {
    (cards().props[enter] as (e: unknown) => void)(event);
    expect(lit(), enter).toBe((card.props.stop as { id: string }).id);
    (cards().props[leave] as () => void)();
    expect(lit(), leave).toBeUndefined();
  }
});

test('a click on a pin in the Nearby map opens that stop beside the list (#208)', () => {
  vi.stubGlobal('location', { hash: '' });
  const detail = detailPane('fresh') as Node;
  let tap: (stop: typeof a) => void = () => {};
  (detail.props.onReady as (view: { onPinTap: (cb: typeof tap) => void }) => void)({ onPinTap: (cb) => (tap = cb) });
  tap(a);
  expect(globalThis.location.hash).toBe('#/nearby?stop=a');
  vi.unstubAllGlobals();
});

const listedIds = (list: Node) => nodes(list).filter((n) => n.type === (StopCard as unknown)).map((n) => (n.props.stop as { id: string }).id);
const mapOfChosen = (selected: string) => {
  const { list, detail } = renderNearby({ selected });
  return { listed: listedIds(list), map: (detail as Node).props.map as Node };
};
const answerIds = (map: Node) => (map.props.answer as { stops: { id: string }[] }).stops.map((s) => s.id);

test('a chosen stop is lit and centred on the map of the listed stops, so the list stays linked to the map (#213)', () => {
  const { listed, map } = mapOfChosen('a');
  expect(listed.length).toBeGreaterThan(1);
  expect(map.type).toBe(ShowMap);
  expect(answerIds(map)).toEqual(listed);
  expect((map.props.lit as { id: string }).id).toBe('a');
  expect((map.props.centre as { id: string }).id).toBe('a');
  expect(map.props.scrollZoom).toBe(false);
});

test('a chosen stop far from me is mapped too, beside the listed ones (#213)', () => {
  const { listed, map } = mapOfChosen('l');
  expect(listed).not.toContain('l');
  expect(answerIds(map)).toEqual(['l', ...listed]);
  expect((map.props.centre as { id: string }).id).toBe('l');
});

test('a pointed-at card outranks the chosen stop for the light, but the map stays centred on the chosen one (#213)', () => {
  const cards = () => nodes(renderNearby({ selected: 'a' }).list).find((n) => n.props.class === 'stop-cards')!;
  const other = listedIds(renderNearby({ selected: 'a' }).list).find((id) => id !== 'a')!;
  (cards().props.onMouseOver as (e: unknown) => void)({ target: { closest: () => ({ dataset: { stop: other } }) } });
  const map = (renderNearby({ selected: 'a' }).detail as Node).props.map as Node;
  expect((map.props.lit as { id: string }).id).toBe(other);
  expect((map.props.centre as { id: string }).id).toBe('a');
});

test('a click on a pin in the map beside a chosen stop opens that stop (#213)', () => {
  vi.stubGlobal('location', { hash: '' });
  const { map } = mapOfChosen('a');
  let tap: (stop: { id: string }) => void = () => {};
  (map.props.onReady as (view: { onPinTap: (cb: typeof tap) => void }) => void)({ onPinTap: (cb) => (tap = cb) });
  tap({ id: 'b' });
  expect(globalThis.location.hash).toBe('#/nearby?stop=b');
  vi.unstubAllGlobals();
});

test('on a phone a stop card opens that stop on its own screen, as it does beside the list on desktop (#301)', () => {
  const { list } = renderNearby({ wide: false });
  const cards = nodes(list).filter((n) => n.type === (StopCard as unknown));
  expect(cards.length).toBeGreaterThan(1);
  for (const card of cards) expect(card.props.stopHref).toBe(`#/nearby?stop=${(card.props.stop as { id: string }).id}`);
});

test('on a phone a chosen stop fills the screen with its buses by direction, Plan from here and its own map (#301)', () => {
  const { list: screen, detail } = renderNearby({ wide: false, selected: 'a' });
  expect(detail).toBeUndefined();
  expect(screen.type).toBe(StopDetail);
  expect((screen.props.stop as { id: string }).id).toBe('a');
  expect(screen.props.map).toBeFalsy();
  const meta = nodes(screen.props.children);
  expect(meta.find((n) => n.type === 'button')!.props.children).toBe(en['nearby.planFrom']);
  const map = meta.find((n) => n.type === (ShowMap as unknown))!;
  expect(answerIds(map)).toEqual(['a']);
});

test('the list pane is titled for desktop, where no app bar names the screen (#213)', () => {
  hooks.i = 0;
  const page = Nearby({ data, wide: true, pins: [], onPins: () => {}, onSearch: () => {}, searchOverlay: () => null }) as Node;
  const twoPane = nodes(page).find((n) => n.type === (TwoPane as unknown))!;
  expect(twoPane.props.title).toBe('Nearby stops');
});

test('a stop card shows unconfirmed routes last as outline plates, and its fold names what it hides (#305)', () => {
  const sure = (n: number) => Array.from({ length: n }, (_, k) => route(`s${k}`, `${k}`, ['a', 'b']));
  const old = ['70', '80', '90'].map((n) => ({ ...route(`r${n}`, n, ['a', 'b']), numberConfidence: 'old' as const }));
  const card = (routes: Route[], wide: boolean) => {
    hooks.i = 0;
    return nodes(StopCard({ stop: a, metres: 0, routes, stopHref: '#', wide, selected: false, pinned: false, onPin: () => {}, data }) as Node);
  };
  const toggle = (routes: Route[]) => card(routes, false).find((n) => n.type === (AllBusesToggle as unknown))!.props.label;
  const link = (routes: Route[]) => card(routes, true).find((n) => n.props.class === 'btn-text all-routes')!.props.children;

  hooks.state = [true];
  const six = [...sure(6), ...old];
  expect(card(six, false).filter((n) => n.type === (RoutePlate as unknown)).map((n) => [n.props.number, n.props.unconfirmed])).toEqual([
    ...sure(6).map((r) => [r.number, false]),
    ...old.map((r) => [r.number, true]),
  ]);
  expect(toggle(six)).toBe('+1 unconfirmed');
  expect(link(six)).toBe('+1 unconfirmed');

  const ten = [...sure(10), ...old];
  expect(toggle(ten)).toBe('All 10 buses');
  expect(link(ten)).toBe('All 10 buses');
});
