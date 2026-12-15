import type { ComponentChildren, FunctionComponent } from 'preact';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_VERSION as version } from '../src/version';
import { indexNetwork } from '../src/data';
import { NO_LONGER_RUNS } from '../src/no-longer-runs';
import fix from '../src/i18n/fix.json';
import { addStrings, setLang, t } from '../src/i18n/t';
import { MapPick } from '../src/map/MapPick';
import { buildSearchIndex } from '../src/routing/search';
import { FixStop } from '../src/screens/FixStop';
import { HereReport } from '../src/screens/HereReport';
import { Pick, ProblemReport } from '../src/screens/ProblemReport';
import { RouteStops } from '../src/screens/RouteStops';
import { StopDetail } from '../src/screens/StopDetail';
import { ChipGroup } from '../src/ui/ChipGroup';
import { FixStopButton } from '../src/ui/FixStopButton';
import { NoLongerRuns, Report, ReportForm } from '../src/ui/Report';
import { StopCard } from '../src/ui/StopCard';
import { route, toyNetwork } from './fixtures/toy-network';
import { nodes, type Node } from './helpers/vnodes';

const queue = vi.hoisted(() => ({ sent: [] as unknown[] }));
const roots = vi.hoisted(() => new Map<unknown, unknown>());
const map = vi.hoisted(() => ({ reachable: true, supported: true }));
const NEAR_B = { lat: 12.8501234, lon: 74.8401234, accuracy: 9 };
const here = vi.hoisted(() => ({ fix: { lat: 12.8501234, lon: 74.8401234, accuracy: 9 } }));
let hooks: unknown[] = [];
let hook = 0;

vi.mock('preact/hooks', async (actual) => ({
  ...(await actual<typeof import('preact/hooks')>()),
  useState: <T,>(init: T) => {
    const at = hook++;
    if (!(at in hooks)) hooks[at] = init;
    return [hooks[at], (v: unknown) => (hooks[at] = typeof v === 'function' ? v(hooks[at]) : v)];
  },
  useId: () => 'id',
  useRef: (current: unknown) => ({ current }),
  useEffect: () => {},
}));
vi.mock('preact', async (actual) => ({
  ...(await actual<typeof import('preact')>()),
  render: (tree: unknown, host: unknown) => roots.set(host, tree),
}));
vi.mock('../src/location', async (actual) => ({
  ...(await actual<typeof import('../src/location')>()),
  useLocation: () => ({ status: 'fresh', fix: here.fix, request: () => {} }),
}));
vi.mock('../src/map/ShowMap', async (actual) => ({
  ...(await actual<typeof import('../src/map/ShowMap')>()),
  useMapReachable: () => map.reachable,
}));
vi.mock('../src/map/support', () => ({ mapSupported: () => map.supported }));
vi.mock('../src/report-queue', async (actual) => ({
  ...(await actual<typeof import('../src/report-queue')>()),
  firstStopMark: () => false,
  clientId: () => 'c-test',
  sendReport: async (report: unknown) => {
    queue.sent.push(report);
    return 'sent';
  },
}));

beforeAll(() => {
  setLang('en');
  addStrings(fix);
});
beforeEach(() => {
  queue.sent = [];
  here.fix = NEAR_B;
  hooks = [];
  map.reachable = true;
  map.supported = true;
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
});

const data = indexNetwork(toyNetwork);
const stopB = data.stopById.get('b')!;
const r1 = data.routeById.get('r1')!;
type FixStopButtonProps = Parameters<typeof FixStopButton>[0];

/** Calls a component as Preact would, from its first hook, with the state it left last time. */
function draw<P>(component: (props: P) => ComponentChildren, props: P): Node[] {
  hook = 0;
  return render(component(props));
}
function render(tree: ComponentChildren, seen = new Set<Node>()): Node[] {
  return nodes(tree).flatMap((n) => {
    if (seen.has(n)) return [];
    seen.add(n);
    return typeof n.type === 'function' ? [n, ...render((n.type as FunctionComponent)(n.props), seen)] : [n];
  });
}
const text = (tree: ComponentChildren): string =>
  typeof tree === 'string' ? tree : Array.isArray(tree) ? tree.map(text).join('') : tree && typeof tree === 'object' ? text((tree as Node).props.children) : '';
const ofType = (tree: Node[], type: unknown) => tree.find((n) => n.type === type)!;
const button = (tree: Node[], label: string) => tree.find((n) => n.type === 'button' && text(n.props.children).includes(label))!;

describe('Fix this stop sheet (#244)', () => {
  const sheet = (step: string, route?: typeof r1) => {
    const onClose = vi.fn();
    hooks = [step];
    hook = 0;
    const drawn = FixStop({ stop: stopB, route, data, onClose });
    return { tree: step === 'map' ? nodes(drawn) : render(drawn), onClose };
  };

  it('offers three ways: at the stop now, the right spot on the map, something else wrong', () => {
    const { tree } = sheet('choose');
    const choices = tree.filter((n) => n.type === 'button' && n.props.class === 'list-item').map((n) => text(n.props.children));
    expect(choices).toEqual([
      "I'm at the stop now",
      'Show the right spot on the mapSends only the spot you choose, not your location',
      'Something else is wrongWrong name, buses missing, stop closed',
    ]);
    expect(text(tree.find((n) => n.type === 'h2' && n.props.id === 'fix-stop-title')!.props.children)).toBe('Fix this stop: Stop B');
  });

  it.each([
    ['cannot draw the map (no WebGL2 or Object.hasOwn)', { reachable: true, supported: false }],
    ['is offline without the saved map', { reachable: false, supported: true }],
  ])('hides the map choice when the phone %s, as search does', (_, can) => {
    Object.assign(map, can);
    const { tree } = sheet('choose');
    const choices = tree.filter((n) => n.type === 'button' && n.props.class === 'list-item').map((n) => text(n.props.children));
    expect(choices).toEqual(["I'm at the stop now", 'Something else is wrongWrong name, buses missing, stop closed']);
  });

  it("at the stop: sends a gps stop mark with the rider's location", async () => {
    const { tree, onClose } = sheet('here');
    expect(ofType(tree, HereReport).props).toMatchObject({ stopId: 'b', name: 'Stop B' });
    expect(tree.find((n) => n.props.class === 'sheet-body')!.props.tabIndex).toBe(-1);
    (button(tree, t('here.send')).props.onClick as () => void)();
    await Promise.resolve();
    expect(queue.sent).toEqual([
      expect.objectContaining({ kind: 'stop-mark', stopId: 'b', lat: 12.85012, lon: 74.84012, accuracy: 9 }),
    ]);
    expect(queue.sent[0]).not.toHaveProperty('source', 'map');
    expect(onClose).toHaveBeenCalled();
  });

  it('at the stop: offers every way a bus that passes the stop twice leaves it (#297)', () => {
    const loop = { ...toyNetwork, routes: [route('r7', '7', ['a', 'b', 'c', 'd', 'b', 'x'])] };
    hooks = ['r7'];
    const tree = draw(HereReport, { stopId: 'b', name: 'Stop B', data: indexNetwork(loop), onSent: () => {} });
    const ways = tree.find((n) => n.type === (ChipGroup as unknown) && n.props.name === 'id-toward')!.props.options as [string, unknown][];
    expect(ways.map(([id]) => id)).toEqual(['c', 'a', 'x', 'd']);
  });

  describe('at the stop, more than 400 m from it (#319)', () => {
    const farMark = (fix: { lat: number; lon: number }, bus?: string) => {
      here.fix = { ...fix, accuracy: 4 };
      hooks = [bus, bus && 'a'];
      const onSent = vi.fn();
      return { tree: draw(HereReport, { stopId: 'b', name: 'Stop B', data, onSent }), onSent };
    };
    const near = (id: string) => ({ lat: data.stopById.get(id)!.lat + 0.001, lon: data.stopById.get(id)!.lon });

    it('says how far the stop is instead of the send button, and sends the mark as it is on send anyway', () => {
      const { tree, onSent } = farMark({ lat: 12.855, lon: 74.845 });
      expect(tree.filter((n) => n.props.role === 'status').map((n) => text(n.props.children))).toContain('Stop B is 780 m from you.');
      expect(button(tree, t('here.send'))).toBeUndefined();
      expect(tree.filter((n) => n.type === 'button' && n.props.class === 'btn')).toEqual([]);
      (button(tree, 'Stop B is here: send anyway').props.onClick as () => void)();
      expect(queue.sent).toEqual([expect.objectContaining({ kind: 'stop-mark', stopId: 'b', lat: 12.855, lon: 74.845 })]);
      expect(onSent).toHaveBeenCalled();
    });

    it('offers the stop on the picked bus near the rider first, keeping the bus', () => {
      const { tree, onSent } = farMark(near('c'), 'r1');
      const instead = button(tree, 'Mark Stop C instead');
      expect(instead.props.class).toBe('btn');
      expect(button(tree, 'Stop B is here: send anyway').props.class).toBe('btn-text');
      (instead.props.onClick as () => void)();
      expect(queue.sent).toEqual([expect.objectContaining({ kind: 'stop-mark', stopId: 'c', route: 'r1', toward: undefined })]);
      expect(onSent).toHaveBeenCalled();
    });
  });

  it('on the map: starts on the stop and sends only the picked point, as a map mark', () => {
    const { tree, onClose } = sheet('map', r1);
    const pick = ofType(tree, MapPick).props;
    expect(pick.at).toBe(stopB);
    (pick.onPick as (at: { lat: number; lon: number }) => void)({ lat: 12.8501234, lon: 74.8401234 });
    expect(queue.sent).toEqual([
      { kind: 'stop-mark', appVersion: version, clientId: 'c-test', lat: 12.85012, lon: 74.84012, stopId: 'b', route: 'r1', source: 'map' },
    ]);
    expect(onClose).toHaveBeenCalled();
  });

  it("something else: sends a problem report about the stop in the rider's words", () => {
    const { tree, onClose } = sheet('other');
    const form = tree.find((n) => n.type === 'form')!;
    expect(ofType(tree, ReportForm)).toBeDefined();
    const event = { preventDefault: () => {}, currentTarget: { text: { value: ' Name is spelt wrong ' }, reportValidity: () => true } };
    (form.props.onSubmit as (e: unknown) => void)(event);
    expect(queue.sent).toEqual([{ kind: 'problem', appVersion: version, clientId: 'c-test', stopId: 'b', route: undefined, text: 'Name is spelt wrong' }]);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('where Fix this stop is found (#244)', () => {
  it('the stop detail ends with a labelled text button', () => {
    const fixRow = ofType(draw(StopDetail, { stop: stopB, routes: [], data, map: null }), FixStopButton);
    expect(fixRow.props.class).toBe('btn-text');
    expect(text(fixRow.props.children)).toBe('Wrong place or name? Fix this stop');
  });

  it('the Nearby card icon is named Fix this stop, shows the words on wide screens, and opens one sheet in its own root, out of the card, even on a double tap (#262)', async () => {
    const fixIn = (wide: boolean) => {
      hooks = [];
      hook = 0;
      const card = StopCard({ stop: stopB, metres: 120, routes: [], stopHref: '#', wide, selected: false, pinned: false, onPin: () => {}, data });
      return ofType(nodes(card), FixStopButton);
    };
    const phone = fixIn(false);
    expect(phone.props.class).toBe('icon-btn');
    hooks = [];
    const drawn = draw(FixStopButton, phone.props as unknown as FixStopButtonProps);
    const icon = drawn.find((n) => n.type === 'button')!;
    expect(icon.props['aria-label']).toBeUndefined();
    expect(text(icon.props.children)).toBe('Fix this stop');
    expect(drawn.find((n) => n.props.class === 'visually-hidden')).toBeDefined();

    const body = new Set<object>();
    vi.stubGlobal('document', { body: { appendChild: (el: object) => (body.add(el), el) }, createElement: () => ({ remove: () => body.clear() }) });
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('removeEventListener', () => {});
    const tap = icon.props.onClick as () => Promise<void>;
    await Promise.all([tap(), tap()]);
    expect(ofType(draw(FixStopButton, phone.props as unknown as FixStopButtonProps), FixStop)).toBeUndefined();
    expect(roots.size).toBe(1);
    const [[host, sheet]] = roots;
    expect([...body]).toEqual([host]);
    expect((sheet as Node).type).toBe(FixStop);
    expect((sheet as Node).props).toMatchObject({ stop: stopB, data });

    ((sheet as Node).props.onClose as () => void)();
    expect(roots.get(host)).toBeNull();
    expect(body.size).toBe(0);
    vi.unstubAllGlobals();

    const wide = fixIn(true);
    expect(wide.props.class).toBe('btn-text');
    expect(text(wide.props.children)).toBe('Fix this stop');
    expect(nodes(wide.props.children).some((n) => n.props.class === 'visually-hidden')).toBe(false);
  });

  it('a route page stop row opens the same sheet, with the route', () => {
    const tree = draw(RouteStops, { route: r1, data, name: (id: string) => data.stopById.get(id)!.name.en });
    const rows = tree.filter((n) => (n.type as unknown) === FixStopButton);
    expect(rows.map((n) => n.props.label)).toEqual(['Fix this stop: Stop A', 'Fix this stop: Stop B', 'Fix this stop: Stop C', 'Fix this stop: Stop D']);
    expect(rows[1].props).toMatchObject({ stop: stopB, route: r1 });
  });
});

describe("Doesn't run anymore sheet (#304)", () => {
  it('asks about the route in a modal sheet whose note is optional, and sends with or without one', () => {
    hooks = [true];
    const tree = draw(NoLongerRuns, { route: 'r1', number: '1' });
    expect(text(tree.find((n) => n.type === 'h2' && n.props.id === 'gone-title')!.props.children)).toBe('Tell us route 1 no longer runs?');
    expect(tree.find((n) => n.type === 'dialog')!.props.class).toBe('sheet-dialog modal-sheet');
    expect(tree.find((n) => n.type === 'textarea')!.props.required).toBe(false);
    const submit = tree.find((n) => n.type === 'form')!.props.onSubmit as (e: unknown) => void;
    const send = (value: string) => submit({ preventDefault: () => {}, currentTarget: { text: { value }, reportValidity: () => false } });
    send('   ');
    send(' Stopped in March. ');
    expect(queue.sent).toEqual([
      { kind: 'problem', appVersion: version, clientId: 'c-test', route: 'r1', text: NO_LONGER_RUNS },
      { kind: 'problem', appVersion: version, clientId: 'c-test', route: 'r1', text: `${NO_LONGER_RUNS}\n\nStopped in March.` },
    ]);
    expect(hooks[0]).toBe(false);
  });
});

describe('Report a problem in Settings → About (#244)', () => {
  const searchable = indexNetwork({
    ...toyNetwork,
    searchIndex: buildSearchIndex([
      { kind: 'stop', id: 'b', names: ['Stop B'] },
      { kind: 'route', id: 'r1', names: ['1'] },
    ]),
  });

  it('sends a problem report in the rider’s words', () => {
    const tree = draw(ProblemReport, { data: undefined });
    expect(ofType(tree, Report).props.label).toBe('report.problem');
    const toReport = ofType(tree, Report).props.toReport as (text: string, client: string) => unknown;
    expect(toReport('Fares look wrong', 'c-1')).toEqual({ kind: 'problem', appVersion: version, clientId: 'c-1', text: 'Fares look wrong' });
  });

  it('names the stop and bus the rider found with the search', () => {
    hooks = [undefined, undefined, true];
    const tree = draw(ProblemReport, { data: searchable });
    const [stop, bus] = tree.filter((n) => (n.type as unknown) === Pick);
    expect(stop.props.kind).toBe('stop');
    expect(bus.props.kind).toBe('route');
    (stop.props.onChange as (id: string) => void)('b');
    (bus.props.onChange as (id: string) => void)('r1');
    const toReport = ofType(draw(ProblemReport, { data: searchable }), Report).props.toReport as (text: string, client: string) => unknown;
    expect(toReport('Bus 1 skips this stop', 'c-1')).toMatchObject({ kind: 'problem', stopId: 'b', route: 'r1', text: 'Bus 1 skips this stop' });
  });

  it('forgets the stop and bus once the report is sent, so the next report starts clear', () => {
    hooks = ['b', 'r1', true];
    const toReport = ofType(draw(ProblemReport, { data: searchable }), Report).props.toReport as (text: string, client: string) => unknown;
    toReport('Bus 1 skips this stop', 'c-1');
    const next = ofType(draw(ProblemReport, { data: searchable }), Report).props.toReport as (text: string, client: string) => unknown;
    expect(next('Fares look wrong', 'c-1')).toEqual({ kind: 'problem', appVersion: version, clientId: 'c-1', text: 'Fares look wrong' });
  });

  it('Enter in a picker search box finds, without sending the report half-written', () => {
    const input = draw(Pick, { kind: 'stop' as const, data: searchable, onChange: vi.fn() }).find((n) => n.type === 'input' && n.props.type === 'search')!;
    const onKeyDown = input.props.onKeyDown as (e: { key: string; preventDefault: () => void }) => void;
    const enter = { key: 'Enter', preventDefault: vi.fn() };
    onKeyDown(enter);
    expect(enter.preventDefault).toHaveBeenCalled();
    const letter = { key: 'a', preventDefault: vi.fn() };
    onKeyDown(letter);
    expect(letter.preventDefault).not.toHaveBeenCalled();
  });

  const chips = (tree: Node[]) => tree.filter((n) => n.type === 'input' && n.props.type === 'radio');

  it('the stop picker lists what the search finds as chips, after None', () => {
    const onChange = vi.fn();
    hooks = ['stop b'];
    const found = chips(draw(Pick, { kind: 'stop' as const, data: searchable, onChange }));
    expect(found).toHaveLength(2);
    expect(found[0].props.checked).toBe(true);
    (found[1].props.onChange as () => void)();
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('a chosen stop can be cleared with the None chip', () => {
    const onChange = vi.fn();
    const tree = draw(Pick, { kind: 'stop' as const, data: searchable, value: 'b', onChange });
    expect(tree.some((n) => n.type === 'span' && text(n.props.children).includes('None'))).toBe(true);
    const [none, chosen] = chips(tree);
    expect(chosen.props.checked).toBe(true);
    (none.props.onChange as () => void)();
    expect(onChange).toHaveBeenCalledWith(undefined);
  });
});
