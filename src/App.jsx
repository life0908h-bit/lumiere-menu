import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { MobileMenu } from './pages/MobileMenu';
import { PrivateAdmin } from './pages/PrivateAdmin';
import { ChefOrders } from './pages/ChefOrders';

function parseRoute() {
  const path = window.location.pathname || '/';
  const params = new URLSearchParams(window.location.search);

  const menuMatch = path.match(/^\/(?:m|v)\/([^/]+)(?:\/menu)?\/?$/);
  if (menuMatch) {
    return {
      page: 'menu',
      slug: decodeURIComponent(menuMatch[1]),
      table: params.get('table') || '',
    };
  }

  if (path === '/owner' || path === '/owner/') {
    return {
      page: 'owner-root',
      code: params.get('code') || '',
    };
  }

  const ownerMatch = path.match(/^\/owner\/([^/]+)\/?$/);
  if (ownerMatch) {
    return {
      page: 'owner',
      slug: decodeURIComponent(ownerMatch[1]),
      code: params.get('code') || '',
    };
  }

  if (path === '/chef' || path === '/chef/') {
    return {
      page: 'chef-root',
      code: params.get('code') || '',
    };
  }

  const chefMatch = path.match(/^\/chef\/([^/]+)\/?$/);
  if (chefMatch) {
    return {
      page: 'chef',
      slug: decodeURIComponent(chefMatch[1]),
      code: params.get('code') || '',
    };
  }

  if (path === '/admin' || path === '/admin/') {
    return { page: 'admin' };
  }

  return {
    page: 'root-menu',
    table: params.get('table') || '',
  };
}

export default function App() {
  const [route, setRoute] = useState(parseRoute);
  const [serverVenueSlug, setServerVenueSlug] = useState(null);
  const [chefMode, setChefMode] = useState(false);
  const [configLoaded, setConfigLoaded] = useState(false);

  const navigate = useCallback((to) => {
    window.history.pushState({}, '', to);
    setRoute(parseRoute());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    api
      .getConfig()
      .then((cfg) => {
        if (cfg?.venueSlug) {
          setServerVenueSlug(cfg.venueSlug);
        } else {
          setServerVenueSlug('roast-and-crumb');
        }
        setChefMode(Boolean(cfg?.chefMode));
      })
      .catch(() => setServerVenueSlug('roast-and-crumb'))
      .finally(() => setConfigLoaded(true));
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseRoute());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (!configLoaded) {
    return null;
  }

  if (route.page === 'admin') {
    return <PrivateAdmin navigate={navigate} />;
  }

  if (route.page === 'owner') {
    return (
      <PrivateAdmin
        ownerSlug={route.slug}
        urlCode={route.code}
        navigate={navigate}
      />
    );
  }

  if (route.page === 'owner-root') {
    return (
      <PrivateAdmin
        ownerSlug={serverVenueSlug}
        urlCode={route.code}
        navigate={navigate}
      />
    );
  }

  if (route.page === 'chef') {
    return <ChefOrders slug={route.slug} urlCode={route.code} />;
  }

  if (route.page === 'chef-root') {
    return <ChefOrders slug={serverVenueSlug} urlCode={route.code} />;
  }

  if (route.page === 'menu') {
    return (
      <MobileMenu
        slug={route.slug}
        tableParam={route.table}
        onBack={null}
      />
    );
  }

  // Root "/" automatically opens Chef view when CHEF_MODE=true, otherwise opens the restaurant's menu directly
  if (chefMode) {
    return <ChefOrders slug={serverVenueSlug} urlCode={route.code || ''} />;
  }

  return (
    <MobileMenu
      slug={serverVenueSlug}
      tableParam={route.table}
      onBack={null}
    />
  );
}
