import {useEffect} from 'react';

/**
 * Hide the breadcrumbs, since the data query is a single page
 */
function useBreadcrumbs() {
  useEffect(() => {
    const trail = document.getElementById('breadcrumbs');
    if (trail) {
      trail.hidden = true;
    }
  }, []);
}

export default useBreadcrumbs;
