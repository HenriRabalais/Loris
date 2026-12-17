import {useEffect} from 'react';

/**
 * Hide the breadcrumbs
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
