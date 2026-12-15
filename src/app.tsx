import { useEffect, useRef, useState } from 'preact/hooks';
import { BRAND, HOME_TITLE } from './brand';
import { APP_VERSION } from './version';
import { currentId, useNetwork, withCurrentIds } from './data';
import { getLang, loadLang, setLang, t, type Lang } from './i18n/t';
import { autoDownloadOfflineMap } from './map/offline';
import { lastFix } from './location';
import { isNewVersion, startPwa } from './pwa';
import { startReportQueue } from './report-queue';
import { syncThemeColor } from './themeColor';
import { back, useRoute, type AppRoute } from './router';
import type { LatLon } from './routing/geo';
import { Nearby } from './screens/Nearby';
import { Plan } from './screens/Plan';
import { LazyPrivacy, LazySettings } from './screens/Lazy';
import { RouteDetail } from './screens/RouteDetail';
import { Routes } from './screens/Routes';
import { SearchView } from './screens/SearchView';
import { Shortcuts } from './screens/Shortcuts';
import { Trip } from './screens/Trip';
import { pinned } from './storage';
import { IosBanner } from './ui/Banner';
import { BrandMark } from './ui/BrandMark';
import { EmptyState } from './ui/EmptyState';
import { ArrowBack, Search, Settings as SettingsIcon } from './ui/icons';
import { Loading } from './ui/Loading';
import { NavBar, Rail } from './ui/Rail';
import { RoutePlate } from './ui/RoutePlate';
import { trackPress } from './ui/press';
import { opensSearch } from './ui/searchKeys';
import { SnackbarHost, showSnackbar, showUpdateSnackbar } from './ui/Snackbar';
import type { TopBar } from './ui/TopArea';
import { TwoPane, useWide } from './ui/TwoPane';

const NEARBY: AppRoute = { name: 'nearby', params: {} };

// Which tab a screen belongs to, and where its back button goes on a cold deep link.
const PARENT: Partial<Record<AppRoute['name'], AppRoute>> = {
  route: { name: 'routes', params: {} },
  trip: { name: 'plan', params: {} },
  settings: NEARBY,
  privacy: { name: 'settings', params: {} },
};

export function App() {
  const route = useRoute();
  const net = useNetwork();
  const wide = useWide();
  const [lang, setLangState] = useState(getLang);
  const [savedPins, setPins] = useState(pinned.get);
  const [searching, setSearching] = useState(false);
  const searchBar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(syncThemeColor, []);
  useEffect(autoDownloadOfflineMap, []);
  useEffect(() => {
    startPwa(showUpdateSnackbar);
    if (isNewVersion(APP_VERSION)) showSnackbar({ message: 'pwa.updatedTo', vars: { version: APP_VERSION } });
  }, []);
  useEffect(startReportQueue, []);
  useEffect(trackPress, []);
  useEffect(() => {
    const onSlash = (e: KeyboardEvent) => {
      const bar = searchBar.current;
      if (!bar || bar.disabled || !opensSearch(e)) return;
      e.preventDefault();
      bar.click();
    };
    addEventListener('keydown', onSlash);
    return () => removeEventListener('keydown', onSlash);
  }, []);

  const changeLang = (l: Lang) =>
    loadLang(l).then(() => {
      setLang(l);
      setLangState(l);
    });

  const ready = net.status === 'ready' ? net.data : undefined;
  const stopId = route.name === 'nearby' && route.params.stop && ready ? currentId(ready, 'stop', route.params.stop) : undefined;
  const stopScreen = !wide && !!stopId;
  const parent = stopScreen ? NEARBY : PARENT[route.name];
  const tab = parent && route.name !== 'settings' ? parent.name : route.name;
  const routeNumber = (route.name === 'route' && net.status === 'ready' && net.data.routeById.get(route.params.id)?.number) || '';
  const needsNoData = route.name === 'settings' || route.name === 'privacy';
  const heading =
    route.name === 'settings'
      ? t('nav.settings')
      : route.name === 'privacy'
        ? t('legal.title')
        : route.name === 'trip'
          ? t('nav.trip')
          : routeNumber;

  useEffect(() => {
    document.title = heading ? `${heading} · ${BRAND}` : HOME_TITLE;
  }, [heading]);

  const top: TopBar = wide
    ? { title: <BrandMark /> }
    : {
        start: parent && (
          <button class="icon-btn" type="button" aria-label={t('action.back')} onClick={() => back(parent)}>
            <ArrowBack />
          </button>
        ),
        title: routeNumber ? <RoutePlate number={routeNumber} size="large" /> : heading || <BrandMark />,
        end: route.name !== 'settings' && (
          <a class="icon-btn" href="#/settings" aria-label={t('nav.settings')}>
            <SettingsIcon />
          </a>
        ),
      };
  const nav = <NavBar tab={tab} wide={wide} />;

  const openSearch = () => setSearching(true);
  const closeSearch = () => {
    setSearching(false);
    searchBar.current?.focus();
  };
  const searchOverlay = (near?: LatLon) =>
    searching && net.status === 'ready' && <SearchView data={net.data} near={near} onClose={closeSearch} />;
  const nearbyData = route.name === 'nearby' && !stopScreen ? ready : undefined;

  const pins = ready ? withCurrentIds(ready, savedPins) : savedPins;
  const routeId = route.name === 'route' ? (ready && currentId(ready, 'route', route.params.id)) || route.params.id : undefined;
  const body =
    route.name === 'settings' ? (
      <LazySettings wide={wide} lang={lang} onLang={changeLang} net={net} pins={pins} onPins={setPins} />
    ) : route.name === 'privacy' ? (
      <LazyPrivacy wide={wide} lang={lang} />
    ) : net.status === 'error' ? (
      <div class="page">
        <EmptyState message={t('state.offlineFirst')} action={t('action.retry')} onAction={net.retry} />
      </div>
    ) : net.status !== 'ready' ? (
      <Loading />
    ) : route.name === 'nearby' ? (
      <Nearby
        data={net.data}
        wide={wide}
        selected={stopId}
        pins={pins}
        onPins={setPins}
        onSearch={openSearch}
        searchOverlay={searchOverlay}
      />
    ) : route.name === 'routes' || routeId ? (
      wide ? (
        <TwoPane
          title={t('nav.routes')}
          list={<Routes data={net.data} selected={routeId} />}
          detail={
            routeId && (
              <RouteDetail id={routeId} data={net.data}>
                <RoutePlate number={routeNumber} size="large" />
              </RouteDetail>
            )
          }
          selected={routeId}
          empty={t('pane.route')}
        />
      ) : routeId ? (
        <RouteDetail id={routeId} data={net.data} />
      ) : (
        <Routes data={net.data} />
      )
    ) : route.name === 'plan' ? (
      <Plan wide={wide} pins={pins} onPins={setPins} />
    ) : route.name === 'trip' ? (
      <Trip data={net.data} wide={wide} />
    ) : null;

  return (
    <>
      <Rail {...top} nav={wide && nav}>
        {(wide || nearbyData) && (
          <>
            <button
              class="search-bar"
              type="button"
              ref={searchBar}
              aria-keyshortcuts="/"
              disabled={net.status !== 'ready'}
              onClick={openSearch}
            >
              <Search />
              <span>{t('search.hint')}</span>
            </button>
            {nearbyData && <Shortcuts data={nearbyData} pins={pins} recent={!wide} />}
          </>
        )}
      </Rail>
      <main class="shell-main" aria-busy={net.status === 'loading' && !needsNoData}>
        <IosBanner />
        {body}
      </main>
      {!wide && nav}
      {route.name !== 'nearby' && searchOverlay(lastFix())}
      <SnackbarHost />
    </>
  );
}
